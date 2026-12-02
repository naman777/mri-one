"""Saved results of the same frozen editor ("replay").

A saved edit is keyed by the uploaded file's SHA-256, the requested target, the preset, the seed
and the model version. When a job item matches a saved key, the worker uses the saved array and
marks the item and the job as replay, so the UI and the export say so.
"""
from __future__ import annotations

import hashlib
import json

import numpy as np

from . import config, engine, imaging


def key(sha256: str, target: dict, preset_id: str, seed: int) -> str:
    payload = json.dumps(dict(sha=sha256, target={k: (float(v) if k == "field_strength_t" else v) for k, v in target.items()},
                              preset=preset_id, seed=int(seed), model=engine.model_version()), sort_keys=True)
    return hashlib.sha256(payload.encode()).hexdigest()


def path(k: str):
    return config.REPLAY_DIR / k[:2] / f"{k}.npy"


def has(sha256: str, target: dict, preset_id: str, seed) -> bool:
    if seed is None:
        return False
    return path(key(sha256, target, preset_id, seed)).exists()


def load(sha256: str, target: dict, preset_id: str, seed: int) -> np.ndarray | None:
    p = path(key(sha256, target, preset_id, seed))
    return imaging.load_npy(p) if p.exists() else None


def save(sha256: str, target: dict, preset_id: str, seed: int, edited: np.ndarray) -> None:
    imaging.atomic_save_npy(path(key(sha256, target, preset_id, seed)), edited)


# Live edits are cached under the same key, so a batch reuses the slice its preview already edited.
# Cached items are not marked as replay: they were computed live by this service with the same seed.

def cache_path(k: str):
    return config.DATA_DIR / "edit_cache" / k[:2] / f"{k}.npy"


def cache_load(sha256: str, target: dict, preset_id: str, seed: int) -> np.ndarray | None:
    p = cache_path(key(sha256, target, preset_id, seed))
    return imaging.load_npy(p) if p.exists() else None


def cache_save(sha256: str, target: dict, preset_id: str, seed: int, edited: np.ndarray) -> None:
    try:
        imaging.atomic_save_npy(cache_path(key(sha256, target, preset_id, seed)), edited)
    except OSError:
        pass
