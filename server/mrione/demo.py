"""Live edit for the landing page: one best-case slice, edited on request, with its denoising trajectory.

The source slices come from server/demo_bundle (scripts/build_demo_bundle.py). Edits run on the Modal GPU
worker when it is configured, otherwise on this machine's CPU. A result is stored per (case, seed), so a
repeat request returns the stored run and says so. Only one fresh edit runs at a time, and fresh edits are
capped per hour (MRIONE_DEMO_EDITS_PER_HOUR) to keep GPU use small.
"""
from __future__ import annotations

import base64
import io
import json
import threading
import time
import urllib.request
from collections import deque
from contextlib import contextmanager
from datetime import datetime, timezone
from functools import lru_cache

import numpy as np

from . import config, engine, imaging
from .errors import ApiError

BUNDLE = config.SERVER_DIR / "demo_bundle"
CACHE = config.DATA_DIR / "demo"
CACHE.mkdir(parents=True, exist_ok=True)
RUN_LOCK = threading.Lock()
RECENT: deque[float] = deque()


@lru_cache(maxsize=1)
def bundle() -> tuple[dict, dict]:
    meta = {c["id"]: c for c in json.loads((BUNDLE / "cases.json").read_text(encoding="utf-8"))
            if c["preset_id"] in engine.PRESETS and set(c["target"]) == {"field_strength_t"}}
    with np.load(BUNDLE / "sources.npz", allow_pickle=False) as z:
        arrays = {k: z[k].astype(np.float32) for k in meta}
    return meta, arrays


def cases() -> list[dict]:
    try:
        meta, _ = bundle()
    except FileNotFoundError:
        return []
    return [dict(id=c["id"], axis=c["axis"], direction=c["direction"], preset_id=c["preset_id"], seed=c["seed"])
            for c in meta.values()]


def _url(png: bytes) -> str:
    return "data:image/png;base64," + base64.b64encode(png).decode()


def _dec(s: str) -> np.ndarray:
    return np.load(io.BytesIO(base64.b64decode(s)), allow_pickle=False)


def _modal(image, source, target, preset_id, seed) -> tuple[np.ndarray, dict]:
    body = json.dumps(dict(images=[base64.b64encode(imaging.npy_bytes(image)).decode()], sources=[source], target=target,
                           preset_id=preset_id, seeds=[int(seed)], model_version=engine.model_version(), trace=True)).encode()
    req = urllib.request.Request(config.MODAL_URL, data=body, method="POST",
                                 headers={"Content-Type": "application/json", "Authorization": f"Bearer {config.MODAL_SECRET}"})
    with urllib.request.urlopen(req, timeout=240) as r:
        out = json.loads(r.read())
    if out.get("model_version") != engine.model_version():
        raise RuntimeError(f"GPU worker model {out.get('model_version')} does not match {engine.model_version()}")
    tr = out["trace"]
    trace = dict(forward=list(_dec(tr["forward"])), t=tr["t"], x=list(_dec(tr["x"])), x0=list(_dec(tr["x0"])), every=tr["every"])
    return _dec(out["edited"][0]).astype(np.float32), trace


def _budget_ok() -> bool:
    now = time.time()
    while RECENT and now - RECENT[0] > 3600:
        RECENT.popleft()
    return len(RECENT) < config.DEMO_EDITS_PER_HOUR


@contextmanager
def edit_slot():
    """Share the public live-demo concurrency and hourly budget across both pages."""
    if not RUN_LOCK.acquire(blocking=False):
        raise ApiError(429, "demo_busy", "Another visitor's edit is running. Try again in a few seconds.")
    try:
        if not _budget_ok():
            raise ApiError(429, "limit_reached", "The live demo has reached its hourly edit limit. Try again later.")
        RECENT.append(time.time())
        yield
    finally:
        RUN_LOCK.release()


def run(case_id: str, seed: int | None) -> dict:
    meta, arrays = bundle()
    if case_id not in meta:
        raise ApiError(404, "not_found", "No demo slice with that id.")
    c = meta[case_id]
    seed = c["seed"] if seed is None else int(seed)
    revision = engine.model_version().rsplit("@", 1)[-1]
    path = CACHE / f"{case_id}_{c['preset_id']}_{revision}_{seed}.json"
    if path.exists():
        out = json.loads(path.read_text(encoding="utf-8"))
        return dict(out, cached=True)
    with edit_slot():
        src = arrays[case_id]
        preset = engine.PRESETS[c["preset_id"]]
        t0 = time.time()
        backend = "cpu"
        if config.MODAL_URL and config.MODAL_SECRET:
            try:
                edited, trace = _modal(src, c["source"], c["target"], c["preset_id"], seed)
                backend = "modal_gpu"
            except Exception:  # GPU worker down: fall back to CPU so the demo still works
                edited, trace = engine.edit_trace(src, c["source"], c["target"], c["preset_id"], seed)
        else:
            edited, trace = engine.edit_trace(src, c["source"], c["target"], c["preset_id"], seed)
        if backend != "modal_gpu" and engine.editor().device.type == "cuda":
            backend = "local_gpu"
        elapsed = round(time.time() - t0, 1)
        verdicts = engine.verdicts(src, edited, c["target"])
        out = dict(
            case_id=case_id, seed=seed, preset_id=c["preset_id"], timestep=preset["timestep"], guidance=preset["guidance"],
            direction=c["direction"], target=c["target"], backend=backend, elapsed_s=elapsed,
            ran_at=datetime.now(timezone.utc).isoformat(timespec="seconds"), model_version=engine.model_version(),
            metrics=engine.metrics(src, edited), readers=verdicts,
            images=dict(source=_url(imaging.to_png(src)), edited=_url(imaging.to_png(edited)),
                        diff=_url(imaging.diff_png(src, edited)), ssim=_url(imaging.ssim_png(src, edited))),
            forward=[_url(imaging.u8_png(f)) for f in trace["forward"]],
            reverse=[dict(t=int(t), x=_url(imaging.u8_png(x)), x0=_url(imaging.u8_png(x0)))
                     for t, x, x0 in zip(trace["t"], trace["x"], trace["x0"])])
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(out), encoding="utf-8")
        tmp.replace(path)
        for old in sorted(CACHE.glob("*.json"), key=lambda f: f.stat().st_mtime)[:-config.DEMO_CACHE_KEEP]:
            old.unlink(missing_ok=True)
        return dict(out, cached=False)
