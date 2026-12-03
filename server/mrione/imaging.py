"""File intake, preprocessing and rendering.

Intake keeps only acquisition fields (manufacturer, field strength, EchoTime, series
description). No patient-identifying DICOM tag is stored, and the raw upload is not kept:
only the preprocessed 128x128 array and the SHA-256 of the uploaded bytes.
Preprocessing matches the training pipeline: rescale, 1st-99th percentile clip, [0,1], 128x128.
"""
from __future__ import annotations

import io
import os
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

from . import config, engine  # engine puts the research root on sys.path
from .errors import ApiError

SUPPORTED_SEQUENCES = {"ax t1", "axial t1", "ax_t1", "ax-t1", "t1 ax", "t1 axial"}


def normalise_sequence(value) -> str | None:
    if value is None:
        return None
    s = " ".join(str(value).strip().lower().split())
    return s or None


def sequence_supported(seq: str | None) -> bool:
    return seq in SUPPORTED_SEQUENCES


def normalise_manufacturer(value) -> str | None:
    if value is None or str(value).strip() == "":
        return None
    v = str(value).strip().lower()
    if v.startswith("ge") or "general electric" in v:
        return "GE"
    if "siemens" in v:
        return "Siemens"
    return "other:" + str(value).strip()[:40]


def normalise_field(value) -> float | None:
    if value is None or str(value).strip() == "":
        return None
    try:
        v = float(str(value).lower().replace("t", "").strip())
    except ValueError:
        return -1.0
    if v > 100:  # some headers store mT or gauss-like values
        v = v / 1000.0
    for allowed in engine.FIELD_STRENGTHS:
        if abs(v - allowed) < 0.11:
            return allowed
    return v


def _preprocess(pixels: np.ndarray) -> np.ndarray:
    from src.data.preprocess import percentile_clip_and_normalize, resize_image
    if pixels.ndim != 2 or not np.isfinite(pixels).all():
        raise ApiError(422, "unsupported_scan", "The file must hold one finite 2-D image (one slice).")
    return resize_image(percentile_clip_and_normalize(pixels.astype(np.float32)), 128).astype(np.float32)


def read_file(content: bytes, filename: str) -> tuple[np.ndarray, dict, list[str]]:
    """Return (preprocessed image, metadata read from the file, notes)."""
    if len(content) > config.MAX_UPLOAD_BYTES:
        raise ApiError(413, "file_too_large", f"Files are limited to {config.MAX_UPLOAD_BYTES // (1024 * 1024)} MB.")
    name = filename.lower()
    notes: list[str] = []
    meta: dict = {}
    if name.endswith(".png"):
        try:
            with Image.open(io.BytesIO(content)) as im:
                if im.format != "PNG" or im.width * im.height > 16_000_000:
                    raise ApiError(422, "unsupported_scan", "Use a PNG smaller than 16 megapixels.")
                pixels = np.asarray(im.convert("L"), dtype=np.float32)
        except ApiError:
            raise
        except Exception:
            raise ApiError(422, "unsupported_scan", "The PNG could not be read.")
        notes.append("PNG has no scanner header: scanner details come from the CSV or form.")
    elif name.endswith((".dcm", ".dicom")):
        import pydicom
        from src.data.preprocess import apply_rescale_if_present
        try:
            ds = pydicom.dcmread(io.BytesIO(content))
            pixels = apply_rescale_if_present(ds, ds.pixel_array.astype(np.float32))
        except Exception:
            raise ApiError(422, "unsupported_scan", "The DICOM file could not be read or has no pixel data.")
        meta["manufacturer"] = normalise_manufacturer(getattr(ds, "Manufacturer", None))
        meta["field_strength_t"] = normalise_field(getattr(ds, "MagneticFieldStrength", None))
        echo = getattr(ds, "EchoTime", None)
        meta["echo_time_ms"] = float(echo) if echo not in (None, "") else None
        meta["sequence"] = normalise_sequence(getattr(ds, "SeriesDescription", None))
        del ds  # nothing else from the header is kept
        meta = {k: v for k, v in meta.items() if v is not None}
        notes.append("Scanner details read from the DICOM header; identifying tags were discarded.")
    elif name.endswith(".npy"):
        try:
            pixels = np.load(io.BytesIO(content), allow_pickle=False)
        except Exception:
            raise ApiError(422, "unsupported_scan", "The .npy file could not be read.")
        if pixels.ndim == 3 and pixels.shape[0] == 1:
            pixels = pixels[0]
        notes.append("Numeric array: scanner details come from the CSV or form.")
    else:
        raise ApiError(422, "unsupported_format", "Upload a single-slice DICOM (.dcm), PNG or .npy file.")
    return _preprocess(np.asarray(pixels, dtype=np.float32)), meta, notes


def atomic_save_npy(path: Path, image: np.ndarray) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, suffix=".tmp")
    with os.fdopen(fd, "wb") as f:
        np.save(f, image.astype(np.float32), allow_pickle=False)
    os.replace(tmp, path)


def atomic_write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, suffix=".tmp")
    with os.fdopen(fd, "wb") as f:
        f.write(data)
    os.replace(tmp, path)


def load_npy(path: Path) -> np.ndarray:
    return np.load(path, allow_pickle=False).astype(np.float32)


def to_png(image: np.ndarray, size: int = 384) -> bytes:
    im = Image.fromarray((np.clip(image, 0, 1) * 255).astype(np.uint8)).resize((size, size), Image.BICUBIC)
    buf = io.BytesIO()
    im.save(buf, format="PNG")
    return buf.getvalue()


def diff_png(a: np.ndarray, b: np.ndarray, size: int = 384) -> bytes:
    """Signed difference: red = brighter after the edit, blue = darker. Scaled to the 99th percentile."""
    d = b - a
    scale = max(float(np.percentile(np.abs(d), 99)), 1e-6)
    d = np.clip(d / scale, -1, 1)
    rgb = np.zeros((*d.shape, 3), dtype=np.float32)
    rgb[..., 0] = np.clip(d, 0, 1)
    rgb[..., 2] = np.clip(-d, 0, 1)
    rgb += (1 - np.abs(d))[..., None] * .06
    im = Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8)).resize((size, size), Image.NEAREST)
    buf = io.BytesIO()
    im.save(buf, format="PNG")
    return buf.getvalue()


def ssim_map(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """Local SSIM (7x7 window, skimage defaults), one value per pixel."""
    from skimage.metrics import structural_similarity
    return structural_similarity(a.astype(np.float32), b.astype(np.float32), data_range=1.0, full=True)[1]


def ssim_png(a: np.ndarray, b: np.ndarray, size: int = 384) -> bytes:
    """Where local structure changed: 1 - local SSIM on a fixed 0..1 scale (dark = kept, amber to white = changed)."""
    c = np.clip(1 - ssim_map(a, b), 0, 1)
    stops = np.array([[0.02, 0.05, 0.05], [0.10, 0.28, 0.24], [0.95, 0.62, 0.15], [1.0, 0.97, 0.85]], dtype=np.float32)
    pos = np.array([0, .25, .6, 1], dtype=np.float32)
    rgb = np.stack([np.interp(c, pos, stops[:, k]) for k in range(3)], -1)
    im = Image.fromarray((rgb * 255).astype(np.uint8)).resize((size, size), Image.BICUBIC)
    buf = io.BytesIO()
    im.save(buf, format="PNG")
    return buf.getvalue()


def u8_png(image: np.ndarray) -> bytes:
    """A uint8 grey image as PNG, at its own size (the browser scales it)."""
    buf = io.BytesIO()
    Image.fromarray(image.astype(np.uint8)).save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def npy_bytes(image: np.ndarray) -> bytes:
    buf = io.BytesIO()
    np.save(buf, image.astype(np.float32), allow_pickle=False)
    return buf.getvalue()
