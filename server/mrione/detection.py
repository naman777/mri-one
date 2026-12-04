"""Request-time original scoring, 3.0 T editing and edited scoring for one slice."""
from __future__ import annotations

import asyncio
import base64
import json
import logging
import math
import threading
from dataclasses import dataclass
from functools import lru_cache

import numpy as np

from . import config, demo, engine, imaging, tumour_detector
from .errors import ApiError

log = logging.getLogger(__name__)
BUNDLE = config.SERVER_DIR / "detection_bundle"
TARGET = {"field_strength_t": 3.0}
PRESET_ID = "fs_t100_w5"
UPLOAD_SEED = 42


@dataclass(frozen=True)
class Scan:
    image: np.ndarray
    source: dict
    seed: int


@lru_cache(maxsize=1)
def examples() -> dict[str, Scan]:
    meta = json.loads((BUNDLE / "cases.json").read_text(encoding="utf-8"))
    with np.load(BUNDLE / "sources.npz", allow_pickle=False) as arrays:
        return {case["id"]: Scan(arrays[case["id"]], case["source"], case["seed"]) for case in meta}


def example(case_id: str) -> Scan:
    scan = examples().get(case_id)
    if scan is None:
        raise ApiError(404, "not_found", "No detection demo slice with that ID.")
    return scan


def upload(data: bytes, filename: str, manufacturer: str | None, echo_time_ms: float | None) -> Scan:
    try:
        image, header, _ = imaging.read_file(data, filename)
    except (ValueError, TypeError, OverflowError) as exc:
        raise ApiError(422, "unsupported_scan", "The slice or its scanner metadata could not be read.") from exc
    if not np.isfinite(image).all() or float(np.ptp(image)) == 0:
        raise ApiError(422, "unsupported_scan", "Upload a slice with finite, varying image intensities.")
    if header.get("field_strength_t", 1.5) != 1.5:
        raise ApiError(422, "unsupported_scan", "Choose a slice acquired at 1.5 T.")
    header_manufacturer = header.get("manufacturer")
    header_echo = header.get("echo_time_ms")
    if manufacturer and header_manufacturer and manufacturer != header_manufacturer:
        raise ApiError(422, "metadata_conflict", "Manufacturer must match the DICOM header.")
    if echo_time_ms is not None and header_echo is not None and not math.isclose(echo_time_ms, header_echo):
        raise ApiError(422, "metadata_conflict", "Echo time must match the DICOM header.")
    manufacturer = header_manufacturer or manufacturer
    echo_time_ms = header_echo if header_echo is not None else echo_time_ms
    if manufacturer not in engine.MANUFACTURERS or echo_time_ms is None or not math.isfinite(echo_time_ms) or echo_time_ms <= 0:
        raise ApiError(422, "metadata_required", "Provide a GE or Siemens manufacturer and a positive echo time in milliseconds.")
    return Scan(image, dict(manufacturer=manufacturer, field_strength_t=1.5, echo_time_ms=echo_time_ms), UPLOAD_SEED)


def ensure_ready() -> None:
    files = (config.DETECTION_EDITOR_CKPT, config.ECHO_STATS, config.DETECTOR_DIR / "detector_seed0.pt",
             config.DETECTOR_DIR / "detector_seed0.json")
    if not all(path.is_file() for path in files):
        raise ApiError(503, "models_unavailable", "The live detection models are unavailable on this server.")


def image_url(png: bytes) -> str:
    return "data:image/png;base64," + base64.b64encode(png).decode("ascii")


def read_slice(image: np.ndarray) -> dict:
    probability, threshold, heat = tumour_detector.score(image)
    return dict(score=probability, threshold=threshold, flagged=probability >= threshold,
                image=image_url(imaging.to_png(image)), heat=image_url(heat))


class RunCancelled(Exception):
    pass


async def stream(scan: Scan):
    """Run blocking inference in a worker thread and stream events as each stage finishes."""
    loop = asyncio.get_running_loop()
    events: asyncio.Queue[dict | None] = asyncio.Queue()
    cancelled = threading.Event()

    def emit(event: dict) -> None:
        if cancelled.is_set():
            raise RunCancelled
        loop.call_soon_threadsafe(events.put_nowait, event)

    def progress(t: int, frame: np.ndarray) -> None:
        emit(dict(type="frame", t=t, image=image_url(imaging.u8_png(frame))))

    def run() -> None:
        try:
            with demo.edit_slot():
                emit(dict(type="stage", stage="original"))
                emit(dict(type="original", result=read_slice(scan.image)))
                preset = engine.DETECTION_PRESET
                emit(dict(type="stage", stage="editing", timestep=preset["timestep"], guidance=preset["guidance"],
                          seed=scan.seed, source=scan.source))
                (edited,) = engine.edit_batch([scan.image], [scan.source], TARGET, PRESET_ID, [scan.seed], progress=progress, detection=True)
                emit(dict(type="stage", stage="edited"))
                result = read_slice(edited)
                metrics = engine.metrics(scan.image, edited)
                emit(dict(type="completed", result=result, ssim=metrics["ssim"], detector=tumour_detector.DETECTOR_ID,
                          editor=engine.model_version(detection=True)))
        except RunCancelled:
            pass
        except Exception as exc:
            if isinstance(exc, ApiError):
                error = dict(type="error", code=exc.code, message=exc.message)
            else:
                log.exception("Live tumour detection failed")
                error = dict(type="error", code="run_failed", message="The detection run stopped. Try again.")
            if not cancelled.is_set():
                loop.call_soon_threadsafe(events.put_nowait, error)
        finally:
            loop.call_soon_threadsafe(events.put_nowait, None)

    worker = asyncio.create_task(asyncio.to_thread(run))
    try:
        while (event := await events.get()) is not None:
            yield json.dumps(event, allow_nan=False) + "\n"
    finally:
        cancelled.set()
        await worker
