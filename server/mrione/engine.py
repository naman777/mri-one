"""The MRI-one processing engine: frozen scanner editor and scanner readers.

- Editor: epoch-110 EMA conditional diffusion model (Duke axial T1, 128x128), SDEdit-style
  partial noising and classifier-free guidance at the paper operating points
  (field strength t=100, w=5; manufacturer t=300, w=5). EchoTime stays at the source value.
- Readers: the original scanner CNN and three held-out ResNet-18 judges.

Model code and checkpoints come from the research repository (config.RESEARCH_ROOT) and
are only read. Noise is drawn from a per-item CPU generator seeded with the item seed, so a
batch gives the same noise as single-item runs, on CPU or GPU.
"""
from __future__ import annotations

import hashlib
import json
import sys
import threading
from collections.abc import Callable
from functools import lru_cache

import numpy as np
import torch
from torch import nn
from torchvision.models import resnet18

from . import config

if str(config.RESEARCH_ROOT) not in sys.path:
    sys.path.insert(0, str(config.RESEARCH_ROOT))

torch.set_num_threads(config.TORCH_THREADS)
LOCK = threading.Lock()

MANUFACTURERS = ("GE", "Siemens")
FIELD_STRENGTHS = (1.5, 3.0)
PRESETS = {
    "fs_t100_w5": dict(axis="field_strength_t", timestep=100, guidance=5.0),
    "mfg_t300_w5": dict(axis="manufacturer", timestep=300, guidance=5.0),
}
DEFAULT_PRESET = {"field_strength_t": "fs_t100_w5", "manufacturer": "mfg_t300_w5"}
PREPROCESSING_VERSION = "duke-axt1-128-v1 (rescale, 1st-99th percentile clip, [0,1], 128x128)"


@lru_cache(maxsize=1)
def model_version() -> str:
    """Stable model id with a short checkpoint hash, so exports can be traced to the weights."""
    h = hashlib.sha256()
    try:
        with open(config.EDITOR_CKPT, "rb") as f:
            for chunk in iter(lambda: f.read(1 << 20), b""):
                h.update(chunk)
        short = h.hexdigest()[:12]
    except OSError:
        short = "missing"
    return f"mrione-duke-axt1-128-ep110-ema@{short}"


READERS = [
    dict(id="original_cnn", name="Original CNN", independent=False),
    dict(id="heldout_resnet18_s0", name="Independent ResNet-18 (seed 0)", independent=True),
    dict(id="heldout_resnet18_s1", name="Independent ResNet-18 (seed 1)", independent=True),
    dict(id="heldout_resnet18_s2", name="Independent ResNet-18 (seed 2)", independent=True),
]


class HeldoutJudge(nn.Module):
    def __init__(self):
        super().__init__()
        self.backbone = resnet18(weights=None)
        self.backbone.conv1 = nn.Conv2d(1, 64, 7, 2, 3, bias=False)
        self.backbone.fc = nn.Identity()
        self.drop = nn.Dropout(.3)
        self.mfg = nn.Linear(512, 2)
        self.fs = nn.Linear(512, 2)

    def forward(self, x):
        f = self.drop(self.backbone((x - .5) / .25))
        return dict(mfg=self.mfg(f), fs=self.fs(f))


@lru_cache(maxsize=1)
def readers():
    from src.explainability.validation import PredictorValidator
    models = {"original_cnn": PredictorValidator(checkpoint_path=str(config.PREDICTOR_CKPT), device="cpu").model.eval()}
    for seed in range(3):
        path = config.JUDGE_DIR / f"orientation_robust_seed{seed}/judge_heldout_resnet18_seed{seed}.pt"
        judge = HeldoutJudge()
        judge.load_state_dict(torch.load(path, map_location="cpu", weights_only=True))
        models[f"heldout_resnet18_s{seed}"] = judge.eval()
    return models


@torch.inference_mode()
def read_scanner(images: list[np.ndarray]) -> dict[str, dict[str, list[float]]]:
    """For each reader: P(Siemens) and P(3.0 T) for every image."""
    x = torch.from_numpy(np.stack(images).astype(np.float32)).unsqueeze(1)
    out = {}
    with LOCK:
        for rid, model in readers().items():
            p = model(x)
            original = rid == "original_cnn"
            out[rid] = dict(
                p_siemens=p["manufacturer_logits" if original else "mfg"].softmax(1)[:, 1].tolist(),
                p_3t=p["field_strength_logits" if original else "fs"].softmax(1)[:, 1].tolist())
    return out


def verdicts(source: np.ndarray, edited: np.ndarray, target: dict) -> list[dict]:
    """Per reader: probability of the requested target setting before and after the edit."""
    probs = read_scanner([source, edited])
    if "manufacturer" in target:
        key, positive = "p_siemens", target["manufacturer"] == "Siemens"
    else:
        key, positive = "p_3t", float(target["field_strength_t"]) == 3.0
    rows = []
    for r in READERS:
        before, after = probs[r["id"]][key]
        if not positive:
            before, after = 1 - before, 1 - after
        rows.append(dict(reader_id=r["id"], reader_name=r["name"], independent=r["independent"],
                         source_score=round(before, 4), edited_score=round(after, 4), agrees=after >= .5))
    return rows


def classify_source(image: np.ndarray) -> list[dict]:
    """What each reader thinks the source scanner is (used on the inventory and review screens)."""
    probs = read_scanner([image])
    return [dict(reader_id=r["id"], reader_name=r["name"], independent=r["independent"],
                 manufacturer="Siemens" if probs[r["id"]]["p_siemens"][0] >= .5 else "GE",
                 field_strength_t=3.0 if probs[r["id"]]["p_3t"][0] >= .5 else 1.5,
                 p_siemens=round(probs[r["id"]]["p_siemens"][0], 4), p_3t=round(probs[r["id"]]["p_3t"][0], 4))
            for r in READERS]


@lru_cache(maxsize=1)
def editor():
    from src.inference.counterfactual_editor import CounterfactualEditor

    class EMAEditor(CounterfactualEditor):
        def _load_checkpoint(self):
            ck = torch.load(self.checkpoint_path, map_location="cpu", weights_only=False)
            key = "ema_" if "ema_unet_state_dict" in ck else ""
            self.unet.load_state_dict(ck[f"{key}unet_state_dict"])
            self.conditioner.load_state_dict(ck[f"{key}conditioning_state_dict"])

    device = config.EDIT_DEVICE
    if device == "auto":
        device = "cuda" if torch.cuda.is_available() else "cpu"
    ed = EMAEditor(checkpoint_path=str(config.EDITOR_CKPT), device=device)
    ed.unet.eval()
    ed.conditioner.eval()
    return ed


@lru_cache(maxsize=1)
def echo_stats():
    return json.loads(config.ECHO_STATS.read_text())


def echo_norm(echo_ms: float) -> float:
    s = echo_stats()
    return (echo_ms - s["min"]) / (s["max"] - s["min"])


def target_labels(source: dict, target: dict) -> tuple[int, int]:
    m = MANUFACTURERS.index(target.get("manufacturer", source["manufacturer"]))
    f = FIELD_STRENGTHS.index(float(target.get("field_strength_t", source["field_strength_t"])))
    return m, f


@torch.inference_mode()
def sample(model, images, mfg, fs, echo, timestep: int, guidance: float, seeds, trace: dict | None = None,
           progress: Callable[[int, np.ndarray], None] | None = None) -> list[np.ndarray]:
    """SDEdit + CFG for a batch. Each item uses its own seeded CPU generator.

    trace: optional dict that receives the trajectory of item 0 for display: "forward" (the source noised to
    timestep with the same noise draw), "t", "x" (noisy image at t) and "x0" (the model's estimate of the
    clean image at t), as uint8 arrays. Tracing draws no extra random numbers, so the edit is unchanged."""
    device = model.device
    n = len(images)
    gens = [torch.Generator().manual_seed(int(s)) for s in seeds]

    def noise():
        return torch.stack([torch.randn((1, 128, 128), generator=g) for g in gens]).to(device)

    m = torch.tensor(mfg, dtype=torch.long, device=device)
    f = torch.tensor(fs, dtype=torch.long, device=device)
    e = torch.tensor(echo, dtype=torch.float32, device=device)
    ce = model.conditioner(m, f, e)
    ue = model.conditioner(m, f, e, force_unconditional=True)
    clean = torch.from_numpy(np.stack(images).astype(np.float32)).to(device).view(n, 1, 128, 128) * 2 - 1
    eps0 = noise()
    x = model.scheduler.q_sample(clean, torch.full((n,), timestep, device=device, dtype=torch.long), eps0)
    s = model.scheduler
    every = max(1, timestep // 25)

    def u8(img):
        return (((img[0, 0].clamp(-1, 1) + 1) * 127.5).round().to(torch.uint8).cpu().numpy())

    if trace is not None:
        trace.update(forward=[], t=[], x=[], x0=[], every=every)
        for k in np.linspace(0, timestep, 9)[1:].round().astype(int):
            ab = s.alphas_cumprod[int(k)]
            trace["forward"].append(u8(torch.sqrt(ab) * clean[:1] + torch.sqrt(1 - ab) * eps0[:1]))
    for t in range(timestep, -1, -1):
        if progress is not None and (t == timestep or t % every == 0):
            progress(t, u8(x[:1]))
        ts = torch.full((n,), t, device=device, dtype=torch.long)
        uncond, cond = model.unet(torch.cat([x, x]), torch.cat([ts, ts]), torch.cat([ue, ce])).chunk(2)
        eps = uncond + guidance * (cond - uncond)
        beta, alpha, abar = s.betas[t], s.alphas[t], s.alphas_cumprod[t]
        if trace is not None and (t % every == 0 or t == timestep):
            trace["t"].append(t)
            trace["x"].append(u8(x[:1]))
            trace["x0"].append(u8((x[:1] - torch.sqrt(1 - abar) * eps[:1]) / torch.sqrt(abar)))
        x = torch.rsqrt(alpha) * (x - beta / torch.sqrt(1 - abar) * eps)
        if t > 0:
            x = x + torch.sqrt(beta) * noise()
    out = ((x.clamp(-1, 1) + 1) / 2).squeeze(1).cpu().numpy().astype(np.float32)
    if not np.isfinite(out).all():
        raise ValueError("Non-finite model output")
    return list(out)


def edit_batch(images, sources: list[dict], target: dict, preset_id: str, seeds, *,
               progress: Callable[[int, np.ndarray], None] | None = None) -> list[np.ndarray]:
    """Edit several slices towards one target. sources: ScanMetadata dicts (GE/Siemens, 1.5/3.0, echo)."""
    preset = PRESETS[preset_id]
    labels = [target_labels(s, target) for s in sources]
    with LOCK:
        return sample(editor(), images, [l[0] for l in labels], [l[1] for l in labels],
                      [echo_norm(float(s["echo_time_ms"])) for s in sources],
                      preset["timestep"], preset["guidance"], seeds, progress=progress)


def edit_trace(image: np.ndarray, source: dict, target: dict, preset_id: str, seed: int) -> tuple[np.ndarray, dict]:
    """One edit with its denoising trajectory (see sample). Same result as edit_batch for the same seed."""
    preset = PRESETS[preset_id]
    m, f = target_labels(source, target)
    trace: dict = {}
    with LOCK:
        out = sample(editor(), [image], [m], [f], [echo_norm(float(source["echo_time_ms"]))],
                     preset["timestep"], preset["guidance"], [seed], trace=trace)
    return out[0], trace


def metrics(source: np.ndarray, edited: np.ndarray) -> dict:
    from skimage.metrics import structural_similarity
    return dict(ssim=round(float(structural_similarity(source, edited, data_range=1.0)), 4),
                mean_abs_change=round(float(np.abs(edited - source).mean()), 4))
