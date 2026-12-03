"""Inference for the frozen 3.0 T ResNet-18 from scripts/v32_detection_demo/train_detector.py."""
from functools import lru_cache
import io
import json
import math

import numpy as np
from PIL import Image
import torch
from torch import nn
from torch.nn import functional as F
from torchvision.models import resnet18

from . import config

DETECTOR_ID = "tumour-slice-resnet18-3T-seed0"


@lru_cache(maxsize=1)
def load():
    # Keep the module names and input normalisation used by the training checkpoint.
    model = nn.Module()
    model.net = resnet18(weights=None)
    model.net.conv1 = nn.Conv2d(1, 64, kernel_size=7, stride=2, padding=3, bias=False)
    model.net.fc = nn.Linear(512, 1)
    model.load_state_dict(torch.load(config.DETECTOR_DIR / "detector_seed0.pt", map_location="cpu", weights_only=True))
    meta = json.loads((config.DETECTOR_DIR / "detector_seed0.json").read_text(encoding="utf-8"))
    threshold = float(meta["threshold"])
    if not math.isfinite(threshold) or not 0 < threshold < 1:
        raise ValueError("Invalid detector threshold")
    return model.net.eval().requires_grad_(False), threshold


def score(image: np.ndarray) -> tuple[float, float, bytes]:
    """Score a preprocessed slice and render Grad-CAM for the same tumour logit."""
    model, threshold = load()
    features = []
    x = torch.from_numpy(image[np.newaxis, np.newaxis].astype(np.float32))
    with torch.enable_grad():
        hook = model.layer4.register_forward_hook(lambda _m, _i, output: features.append(output))
        try:
            logit = model((x.requires_grad_() - 0.5) / 0.25).squeeze()
        finally:
            hook.remove()
        activation = features[0]
        (gradient,) = torch.autograd.grad(logit, activation)
        weights = gradient.mean(dim=(2, 3), keepdim=True)
        cam = F.relu((weights * activation.detach()).sum(1, keepdim=True))
        cam = F.interpolate(cam, size=image.shape, mode="bilinear", align_corners=False)[0, 0].numpy()
    probability = float(logit.detach().sigmoid())
    if not math.isfinite(probability):
        raise ValueError("Non-finite detector score")
    if cam.max() > 0:
        cam /= cam.max()
    return probability, threshold, heat_png(cam)


def heat_png(cam: np.ndarray) -> bytes:
    red = np.clip(1.5 * cam, 0, 1)
    green = np.clip(1.5 * cam - 0.5, 0, 1)
    blue = np.clip(0.4 - cam, 0, 1) * 0.3
    alpha = np.clip((cam - 0.35) / 0.65, 0, 1) * 0.75
    rgba = (np.stack((red, green, blue, alpha), axis=-1) * 255).astype(np.uint8)
    overlay = Image.fromarray(rgba).resize((384, 384), Image.Resampling.BILINEAR)
    buf = io.BytesIO()
    overlay.save(buf, format="PNG")
    return buf.getvalue()
