"""One-off Modal run for the edit strength sweep (server/scripts/build_strength_sweep.py).

Runs the service's own sampler (server/mrione/engine.py: sample, fp32, per-item seeded CPU noise) on T4 GPUs for
every (axis, t, chunk) task the sweep script prepares, and saves the edited slices locally. Readers, metrics and
statistics are then computed locally by build_strength_sweep.py --from-edits.

    python -m modal run modal/sweep_editor.py          # from the repo root; writes server/strength_sweep/edits.pkl

GPU cap: at most 8 containers (workspace limit is 10 GPUs; the deployed editor app may use 2).
"""
from __future__ import annotations

import os
import pickle
import sys
from pathlib import Path

import modal

REPO = Path(__file__).resolve().parents[1]
RESEARCH = Path(os.environ.get("MRIONE_RESEARCH_ROOT", REPO.parent / "counterfactual-mri-generation"))
CKPT_REL = "checkpoints/diffusion/ax_t1_128_v4/b1_20261016_01/selected_epoch_0110.pt"
ECHO_REL = "data/processed/ax_t1_128/label_maps/echo_time_stats.json"

image = (
    modal.Image.debian_slim(python_version="3.12")
    .pip_install("torch==2.5.1", "torchvision==0.20.1", "numpy<2.3", "pyyaml", "scikit-image", "pandas", "pydicom", "tqdm")
    .env({"MRIONE_RESEARCH_ROOT": "/research", "MRIONE_DATA_DIR": "/tmp/mrione", "MRIONE_EDIT_DEVICE": "cuda"})
)
if modal.is_local():
    image = (image.add_local_dir(str(RESEARCH / "src"), "/research/src")
             .add_local_dir(str(RESEARCH / "configs"), "/research/configs")
             .add_local_file(str(RESEARCH / CKPT_REL), f"/research/{CKPT_REL}")
             .add_local_file(str(RESEARCH / ECHO_REL), f"/research/{ECHO_REL}")
             .add_local_dir(str(REPO / "server" / "mrione"), "/root/mrione"))

app = modal.App("mri-one-strength-sweep", image=image)


@app.cls(gpu="T4", max_containers=8, timeout=1800)
class SweepEditor:
    @modal.enter()
    def load(self):
        sys.path.insert(0, "/root")
        from mrione import engine
        self.engine = engine
        engine.editor()

    @modal.method()
    def run(self, task: dict):
        import numpy as np
        e = self.engine
        out = e.sample(e.editor(), list(task["images"]), task["mfg"], task["fs"], task["echo"], task["t"], task["w"], task["seeds"])
        return task["key"], [np.asarray(o, np.float32) for o in out], e.model_version()


@app.local_entrypoint()
def main():
    sys.path.insert(0, str(REPO / "server"))
    sys.path.insert(0, str(REPO / "server" / "scripts"))
    from build_strength_sweep import OUT, prepare_tasks
    tasks = prepare_tasks()
    print(f"{len(tasks)} tasks, {sum(len(t['seeds']) for t in tasks)} edits")
    results, versions = {}, set()
    for key, outs, version in SweepEditor().run.map(tasks, order_outputs=False):
        results[key] = outs
        versions.add(version)
        print(f"done {key} ({len(results)}/{len(tasks)})", flush=True)
    OUT.mkdir(exist_ok=True)
    (OUT / "edits.pkl").write_bytes(pickle.dumps(dict(results=results, model_versions=sorted(versions))))
    print("saved", OUT / "edits.pkl", versions)
