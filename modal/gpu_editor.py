"""MRI-one GPU editor on Modal: a web endpoint the EC2 worker calls for larger batches.

It runs the same engine code (server/mrione/engine.py) and the same pinned checkpoint, and returns
the model version so the worker can refuse a mismatched deployment. Requests need a bearer secret.

Deploy (from the repo root):
    python -m modal secret create mrione-gpu MRIONE_MODAL_SECRET=<random secret>
    python -m modal deploy modal/gpu_editor.py
Then set on the server: MRIONE_MODAL_URL=<printed URL>  MRIONE_MODAL_SECRET=<same secret>

The research code and checkpoint are added to the image from the local research checkout
(MRIONE_RESEARCH_ROOT, default ../counterfactual-mri-generation). Scales to zero when idle.
"""
from __future__ import annotations

import os
from pathlib import Path

import modal
from fastapi import Request

REPO = Path(__file__).resolve().parents[1]
RESEARCH = Path(os.environ.get("MRIONE_RESEARCH_ROOT", REPO.parent / "counterfactual-mri-generation"))
CKPT_REL = "checkpoints/diffusion/ax_t1_128_v4/b1_20261016_01/selected_epoch_0110.pt"
ECHO_REL = "data/processed/ax_t1_128/label_maps/echo_time_stats.json"

image = (
    modal.Image.debian_slim(python_version="3.12")
    .pip_install("torch==2.5.1", "torchvision==0.20.1", "numpy<2.3", "pyyaml", "scikit-image", "fastapi[standard]", "pandas", "pydicom", "tqdm")
    .env({"MRIONE_RESEARCH_ROOT": "/research", "MRIONE_DATA_DIR": "/tmp/mrione", "MRIONE_EDIT_DEVICE": "cuda"})
    .add_local_dir(str(RESEARCH / "src"), "/research/src")
    .add_local_dir(str(RESEARCH / "configs"), "/research/configs")
    .add_local_file(str(RESEARCH / CKPT_REL), f"/research/{CKPT_REL}")
    .add_local_file(str(RESEARCH / ECHO_REL), f"/research/{ECHO_REL}")
    .add_local_dir(str(REPO / "server" / "mrione"), "/root/mrione")
)

app = modal.App("mri-one-gpu-editor", image=image)


@app.cls(gpu="T4", secrets=[modal.Secret.from_name("mrione-gpu")], scaledown_window=120, max_containers=2, timeout=900)
class Editor:
    @modal.enter()
    def load(self):
        import sys
        sys.path.insert(0, "/root")
        from mrione import engine
        self.engine = engine
        engine.editor()  # load weights once per container

    @modal.fastapi_endpoint(method="POST")
    async def edit(self, request: Request):
        import hmac

        from fastapi.responses import JSONResponse
        expected = f"Bearer {os.environ.get('MRIONE_MODAL_SECRET', '')}"
        if len(expected) < 20 or not hmac.compare_digest(request.headers.get("authorization", ""), expected):
            return JSONResponse({"error": "unauthorized"}, status_code=401)
        return self._edit(await request.json())

    def _edit(self, body: dict):
        import base64
        import io

        import numpy as np
        if body.get("model_version") and body["model_version"] != self.engine.model_version():
            return {"error": "model_mismatch", "model_version": self.engine.model_version()}
        imgs = [np.load(io.BytesIO(base64.b64decode(s)), allow_pickle=False).astype(np.float32) for s in body["images"]]

        def enc(a, dtype=np.float32):
            buf = io.BytesIO()
            np.save(buf, np.asarray(a).astype(dtype), allow_pickle=False)
            return base64.b64encode(buf.getvalue()).decode()

        if body.get("trace"):  # one slice with its denoising trajectory (landing-page live edit)
            out, tr = self.engine.edit_trace(imgs[0], body["sources"][0], body["target"], body["preset_id"], body["seeds"][0])
            trace = dict(forward=enc(np.stack(tr["forward"]), np.uint8), t=[int(t) for t in tr["t"]],
                         x=enc(np.stack(tr["x"]), np.uint8), x0=enc(np.stack(tr["x0"]), np.uint8), every=tr["every"])
            return {"edited": [enc(out)], "trace": trace, "model_version": self.engine.model_version()}
        out = self.engine.edit_batch(imgs, body["sources"], body["target"], body["preset_id"], body["seeds"])
        return {"edited": [enc(a) for a in out], "model_version": self.engine.model_version()}
