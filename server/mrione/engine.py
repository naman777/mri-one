"""Field-strength editing and scoring with the original acquisition predictor."""
from __future__ import annotations

import hashlib
import json
import sys
import threading
from collections.abc import Callable
from functools import lru_cache

import numpy as np
import torch

from . import config

if str(config.RESEARCH_ROOT) not in sys.path:
    sys.path.insert(0, str(config.RESEARCH_ROOT))

torch.set_num_threads(config.TORCH_THREADS)
LOCK = threading.Lock()

MANUFACTURERS = ("GE", "Siemens")
FIELD_STRENGTHS = (1.5, 3.0)
DEFAULT_PRESET = "fs_t100_w3"
PRESETS = {DEFAULT_PRESET: dict(axis="field_strength_t", timestep=100, guidance=3.0)}
DETECTION_PRESET = dict(timestep=100, guidance=5.0)
PREPROCESSING_VERSION = "duke-axt1-128-v1 (rescale, 1st-99th percentile clip, [0,1], 128x128)"


@lru_cache(maxsize=2)
def model_version(*, detection: bool = False) -> str:
    """Stable model id with a short checkpoint hash, so exports can be traced to the weights."""
    h = hashlib.sha256()
    try:
        with open(config.DETECTION_EDITOR_CKPT if detection else config.EDITOR_CKPT, "rb") as f:
            for chunk in iter(lambda: f.read(1 << 20), b""):
                h.update(chunk)
        short = h.hexdigest()[:12]
    except OSError:
        short = "missing"
    recipe = "ep110-ema" if detection else "ep10"
    return f"mrione-duke-axt1-128-{recipe}@{short}"


PREDICTOR = dict(id="original_cnn", name="Original predictor")


def original_verdicts(rows: list[dict]) -> list[dict]:
    """Expose the original predictor from both current and archived run records."""
    return [{k: row[k] for k in ("reader_id", "source_score", "edited_score", "agrees")}
            | {"reader_name": PREDICTOR["name"]} for row in rows if row["reader_id"] == PREDICTOR["id"]]


@lru_cache(maxsize=1)
def predictor():
    from src.explainability.validation import PredictorValidator
    return PredictorValidator(checkpoint_path=str(config.PREDICTOR_CKPT), device="cpu").model.eval()


@torch.inference_mode()
def field_probabilities(images: list[np.ndarray]) -> list[list[float]]:
    x = torch.from_numpy(np.stack(images).astype(np.float32)).unsqueeze(1)
    with LOCK:
        return predictor()(x)["field_strength_logits"].softmax(1).tolist()


def verdicts(source: np.ndarray, edited: np.ndarray, target: dict) -> list[dict]:
    target_index = FIELD_STRENGTHS.index(float(target["field_strength_t"]))
    before, after = field_probabilities([source, edited])
    return [dict(reader_id=PREDICTOR["id"], reader_name=PREDICTOR["name"],
                 source_score=round(before[target_index], 4), edited_score=round(after[target_index], 4),
                 agrees=after.index(max(after)) == target_index)]


def classify_source(image: np.ndarray) -> list[dict]:
    (probs,) = field_probabilities([image])
    return [dict(reader_id=PREDICTOR["id"], reader_name=PREDICTOR["name"],
                 field_strength_t=FIELD_STRENGTHS[probs.index(max(probs))], p_3t=round(probs[1], 4))]


@lru_cache(maxsize=2)
def editor(*, detection: bool = False):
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
    editor_class = EMAEditor if detection else CounterfactualEditor
    checkpoint = config.DETECTION_EDITOR_CKPT if detection else config.EDITOR_CKPT
    ed = editor_class(checkpoint_path=str(checkpoint), device=device)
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
    if set(target) != {"field_strength_t"}:
        raise ValueError("A field-strength target is required.")
    m = MANUFACTURERS.index(source["manufacturer"])
    f = FIELD_STRENGTHS.index(float(target["field_strength_t"]))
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
               progress: Callable[[int, np.ndarray], None] | None = None,
               detection: bool = False) -> list[np.ndarray]:
    """Edit several slices towards one target. sources: ScanMetadata dicts (GE/Siemens, 1.5/3.0, echo)."""
    preset = DETECTION_PRESET if detection else PRESETS[preset_id]
    labels = [target_labels(s, target) for s in sources]
    with LOCK:
        return sample(editor(detection=detection), images, [l[0] for l in labels], [l[1] for l in labels],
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
