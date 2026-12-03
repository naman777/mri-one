"""Page data for /showcase/detection from the detection study in the research repo.

Reads counterfactual-mri-generation/reports/v32_detection_demo/{summary/summary.json, summary/demo_cases.csv,
detector/detector_seed0.{pt,json}, arms/edits}. For each demo case it writes
  web/public/detection/<id>_{a,b,d,s}.png      original, MRI-one 3.0 T edit, signed difference, 1 - local SSIM
  web/public/detection/<id>_{ha,hb}.png        Grad-CAM of the detector on original / edit (transparent overlay)
and web/src/data/detection-demo.json with the cohort numbers, the threshold and per-case scores and box.

    python scripts/build_detection_demo.py
"""
from __future__ import annotations

import io
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import torch
import torch.nn.functional as F
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from mrione import config, engine, imaging  # noqa: E402

STUDY = config.RESEARCH_ROOT / "reports/v32_detection_demo"
sys.path.insert(0, str(config.RESEARCH_ROOT / "scripts/v32_detection_demo"))
from train_detector import load_detector  # noqa: E402

WEB = Path(__file__).resolve().parents[2] / "web"
OUT_IMG = WEB / "public/detection"
OUT_JSON = WEB / "src/data/detection-demo.json"
SHOWCASE_EDITS = Path(__file__).resolve().parents[1] / "showcase_full/edits"


def gradcam(model, img: np.ndarray, dev) -> np.ndarray:
    """Grad-CAM on the last ResNet block for the tumour logit; returns [128,128] in [0,1]."""
    feats = {}
    layer = model.net.layer4
    h1 = layer.register_forward_hook(lambda m, i, o: feats.__setitem__("a", o))
    h2 = layer.register_full_backward_hook(lambda m, gi, go: feats.__setitem__("g", go[0]))
    x = torch.from_numpy(img[None, None].astype(np.float32)).to(dev)
    model.zero_grad()
    model(x).sum().backward()
    h1.remove()
    h2.remove()
    w = feats["g"].mean(dim=(2, 3), keepdim=True)
    cam = F.relu((w * feats["a"]).sum(1, keepdim=True))
    cam = F.interpolate(cam, size=img.shape, mode="bilinear", align_corners=False)[0, 0].detach().cpu().numpy()
    return cam / cam.max() if cam.max() > 0 else cam


def heat_png(cam: np.ndarray, size: int = 384) -> bytes:
    """Transparent overlay: warm colours where the detector's evidence is strongest."""
    c = np.clip(cam, 0, 1)
    r = np.clip(1.5 * c, 0, 1)
    g = np.clip(1.5 * c - 0.5, 0, 1)
    b = np.clip(0.4 - c, 0, 1) * 0.3
    a = np.clip((c - 0.35) / 0.65, 0, 1) * 0.75
    rgba = (np.stack([r, g, b, a], -1) * 255).astype(np.uint8)
    im = Image.fromarray(rgba, "RGBA").resize((size, size), Image.BILINEAR)
    buf = io.BytesIO()
    im.save(buf, format="PNG")
    return buf.getvalue()


def edit_path(r) -> Path:
    if r.split == "test":
        p = SHOWCASE_EDITS / f"{int(r.row):04d}_field_strength.npy"
        if p.exists():
            return p
    return STUDY / "arms/edits" / f"{r.split}_{int(r.row):04d}_target.npy"


def main() -> None:
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    summary = json.loads((STUDY / "summary/summary.json").read_text())
    det_meta = json.loads((STUDY / "detector/detector_seed0.json").read_text())
    cases = pd.read_csv(STUDY / "summary/demo_cases.csv")
    model = load_detector(STUDY / "detector/detector_seed0.pt", dev)
    OUT_IMG.mkdir(parents=True, exist_ok=True)
    for old in OUT_IMG.glob("*.png"):
        old.unlink()

    out_cases = []
    for k, r in enumerate(cases.itertuples(), 1):
        cid = f"DET-{k:02d}"
        src = np.load(config.RESEARCH_ROOT / r.image_path.replace("\\", "/")).astype(np.float32)
        ed = np.load(edit_path(r)).astype(np.float32)
        (OUT_IMG / f"{cid}_a.png").write_bytes(imaging.to_png(src))
        (OUT_IMG / f"{cid}_b.png").write_bytes(imaging.to_png(ed))
        (OUT_IMG / f"{cid}_d.png").write_bytes(imaging.diff_png(src, ed))
        (OUT_IMG / f"{cid}_s.png").write_bytes(imaging.ssim_png(src, ed))
        (OUT_IMG / f"{cid}_ha.png").write_bytes(heat_png(gradcam(model, src, dev)))
        (OUT_IMG / f"{cid}_hb.png").write_bytes(heat_png(gradcam(model, ed, dev)))
        verdicts = {v["reader_id"]: v for v in engine.verdicts(src, ed, {"field_strength_t": 3.0})}
        judges_ok = sum(1 for v in verdicts.values() if v["reader_id"].startswith("heldout") and v["edited_score"] >= 0.5)
        out_cases.append(dict(
            id=cid, patient=r.patient_id, split=r.split, scanner="Siemens", source_field="1.5 T", target_field="3.0 T",
            preset="fs_t100_w5", seed=42 + int(r.row), ssim=round(float(r.ssim_target), 3),
            scores=dict(original=float(r.p_original), target=float(r.p_target),
                        replay=float(r.p_replay), histmatch=float(r.p_histmatch)),
            box=dict(r0=r.box128_r0 / 128, r1=r.box128_r1 / 128, c0=r.box128_c0 / 128, c1=r.box128_c1 / 128),
            judges_confirm_3t=judges_ok,
            images={x: f"/detection/{cid}_{x}.png" for x in ("a", "b", "d", "s", "ha", "hb")}))

    data = dict(
        detector=dict(id="tumour-slice-resnet18-3T-seed0", trained_on="3.0 T axial T1 slices only",
                      train_patients=det_meta["train_patients"], train_slices=det_meta["train_slices"],
                      train_tumour_slices=det_meta["train_tumour_slices"], val_auc=det_meta["best_val_auc"],
                      threshold=det_meta["threshold"], threshold_rule=det_meta["threshold_rule"]),
        editor=dict(model=engine.model_version(), preset="fs_t100_w5"),
        summary=summary, cases=out_cases)
    OUT_JSON.write_text(json.dumps(data, indent=2))
    print(f"wrote {len(out_cases)} cases -> {OUT_JSON}")


if __name__ == "__main__":
    main()
