"""Local photo / panorama -> degree-zero 3D Gaussian PLY. OpenCV coordinates."""

import os

os.environ.update(
    HF_HUB_OFFLINE="1",
    HF_HUB_DISABLE_TELEMETRY="1",
    TOKENIZERS_PARALLELISM="false",
    PYTORCH_ENABLE_MPS_FALLBACK="1",
    MPLBACKEND="Agg",
)
import argparse
import gc
import json
import math
import secrets
import shutil
import sys
import time
from pathlib import Path

import cv2
import numpy as np
import torch
from PIL import Image, ImageFilter, ImageOps
from pillow_heif import register_heif_opener

BASE = Path(__file__).resolve().parent
MODELS = BASE / "models"
sys.path[:0] = [
    str(BASE / "engine/ml-sharp/src"),
    str(BASE / "engine/depth-anything-v2"),
]
register_heif_opener()
DEVICE = "mps" if torch.backends.mps.is_available() else "cpu"
torch.set_num_threads(5)
cv2.setNumThreads(3)
MODES = ("photo", "sharp", "panorama", "imagine")
FIELDS = "x y z f_dc_0 f_dc_1 f_dc_2 opacity scale_0 scale_1 scale_2 rot_0 rot_1 rot_2 rot_3".split()


def progress(message):
    print("STEP " + message, flush=True)


def write_ply(path, data):
    valid = (
        np.isfinite(data).all(axis=1)
        & (data[:, 6] > -6)
        & (np.linalg.norm(data[:, 10:], axis=-1) > 1e-6)
    )
    if valid.mean() < 0.1 or valid.sum() == 0:
        raise ValueError("No useful splats. Try another photo.")
    if not valid.all():
        data = data[valid]
    head = "ply\nformat binary_little_endian 1.0\nelement vertex %d\n" % len(data)
    head += "".join(f"property float {field}\n" for field in FIELDS) + "end_header\n"
    with path.open("wb") as f:
        f.write(head.encode("ascii"))
        np.ascontiguousarray(data, dtype="<f4").tofile(f)
    return len(data)


def clip01(x):
    lo, hi = np.percentile(x, [1, 99])
    return np.clip((x - lo) / max(hi - lo, 1e-6), 0, 1).astype(np.float32)


@torch.inference_mode()
def predict_sharp(rgb, f):
    # Call Apple's prediction API directly. The official CLI also imports CUDA rendering.
    from sharp.models import PredictorParams, create_predictor
    from sharp.utils.color_space import linearRGB2sRGB
    from sharp.utils.gaussians import unproject_gaussians

    h, w = rgb.shape[:2]
    net = create_predictor(PredictorParams())
    state = torch.load(
        MODELS / "sharp-fp16.pt", weights_only=True, map_location="cpu", mmap=True
    )
    net.load_state_dict(state, strict=True)
    del state
    net.eval().to(DEVICE)
    progress("Predicting two layers with Apple SHARP")
    x = torch.from_numpy(rgb.copy()).permute(2, 0, 1)[None].float().to(DEVICE) / 255
    x = torch.nn.functional.interpolate(
        x, (1536, 1536), mode="bilinear", align_corners=True
    )
    raw = net(x, torch.tensor([f / w], device=DEVICE, dtype=torch.float32)).to("cpu")
    del net, x
    if DEVICE == "mps":
        torch.mps.empty_cache()
    progress("Transforming Gaussians into camera space")
    k = torch.eye(4)
    k[0, 0], k[1, 1] = f * 1536 / w, f * 1536 / h
    k[0, 2] = k[1, 2] = 768.0
    g = unproject_gaussians(raw, torch.eye(4), k, (1536, 1536))
    xyz = g.mean_vectors[0].numpy()
    out = np.empty((len(xyz), 14), dtype=np.float32)
    out[:, :3] = xyz
    out[:, 3:6] = (linearRGB2sRGB(g.colors[0]).numpy().clip(0, 1) - 0.5) / 0.2820947918
    a = g.opacities.flatten().numpy().clip(0.00001, 0.99999)
    out[:, 6] = np.log(a / (1 - a))
    out[:, 7:10] = np.log(g.singular_values[0].numpy().clip(1e-7, 1e4))
    out[:, 10:] = g.quaternions[0].numpy()
    keep = (xyz[:, 2] > 0.001) & (a > 0.003)
    # Project nearest visible centers to make a camera-aligned inverse-depth preview.
    small = xyz[keep & (a > 0.15)]
    z = small[:, 2]
    u = np.clip(np.floor(f * small[:, 0] / z + w / 2).astype(int), 0, w - 1)
    v = np.clip(np.floor(f * small[:, 1] / z + h / 2).astype(int), 0, h - 1)
    depth = np.zeros((h, w), np.float32)
    np.maximum.at(depth, (v, u), 1 / z)
    depth = cv2.dilate(depth, np.ones((5, 5), np.uint8))
    depth = cv2.medianBlur(depth, 5)
    depth = clip01(depth)
    return out[keep], depth, float(np.median(z)), float(np.percentile(z, 7))


@torch.inference_mode()
def distance(rgb, pano):
    from depth_anything_v2.dpt import DepthAnythingV2

    net = DepthAnythingV2(encoder="vits", features=64, out_channels=[48, 96, 192, 384])
    net.load_state_dict(
        torch.load(
            MODELS / "depth_anything_v2_vits.pth", map_location="cpu", weights_only=True
        )
    )
    net = net.eval().to(DEVICE)
    h, w = rgb.shape[:2]
    edge = int(min(574, 1150 * min(h, w) / max(h, w)) // 14) * 14

    def infer(arr):
        return clip01(net.infer_image(np.ascontiguousarray(arr[:, :, ::-1]), edge))

    d = infer(rgb)
    if pano:
        progress("Reconciling depth across the wrap seam")
        d2 = np.roll(infer(np.roll(rgb, w // 2, axis=1)), -(w // 2), axis=1)
        t = (np.arange(w, dtype=np.float32) + 0.5) / w
        mask = np.sin(np.pi * t) ** 2
        d = d * mask + d2 * (1 - mask)
        # Collapse the singularity at either pole to a single radius.
        pole = np.clip(
            np.sin(np.pi * (np.arange(h, dtype=np.float32) + 0.5) / h) * 5, 0, 1
        )[:, None]
        d = d * pole + (1 - pole) * np.mean(d, axis=1, keepdims=True)
    d = cv2.bilateralFilter(d.astype(np.float32), 7, 0.04, 3)
    return d


def make_surface(rgb, d, f, pano):
    """Project one ellipsoid per ray. Add an occluded layer near depth jumps."""
    from scipy.ndimage import distance_transform_edt

    h, w = d.shape
    v, u = np.indices((h, w), dtype=np.float32) + 0.5
    # Relative disparity -> bounded, arbitrary scene units.
    radius = 1 / (0.14 + 0.80 * d)
    rot = np.zeros((h, w, 4), np.float32)
    if pano:
        yaw = (u / w - 0.5) * (2 * np.pi)
        down = (v / h - 0.5) * np.pi
        along = np.cos(down)
        ray = np.stack((np.sin(yaw) * along, np.sin(down), np.cos(yaw) * along), axis=2)
        # Quaternions are real-first. Align each disc with its sphere tangent.
        sy, cy = np.sin(yaw * 0.5), np.cos(yaw * 0.5)
        sx, cx = np.sin(-down * 0.5), np.cos(-down * 0.5)
        rot[..., 0], rot[..., 1], rot[..., 2], rot[..., 3] = (
            cy * cx,
            cy * sx,
            sy * cx,
            -sy * sx,
        )
        pixel = np.pi / h
        dx = along.clip(0.18, 1)
    else:
        ray = np.stack(((u - w / 2) / f, (v - h / 2) / f, np.ones_like(u)), axis=2)
        rot[:, :, 0] = 1
        dx = 1.0
        pixel = 1 / f
    # Match projected footprint, keeping visible surfaces dense at full zoom.
    out = np.empty((h, w, 14), np.float32)
    out[..., :3] = ray * radius[..., None]
    out[..., 3:6] = (rgb.astype(np.float32) / 255.0 - 0.5) / 0.2820947918
    out[..., 6] = 4.85
    out[..., 7] = np.log(0.76 * pixel * radius * dx)
    out[..., 8] = np.log(0.76 * pixel * radius)
    out[..., 9] = np.log(0.38 * pixel * radius)
    out[..., 10:] = rot
    # Extend just the background into silhouettes using nearest far-side colors.
    # This is a narrow guard against small disocclusions, not inferred hidden detail.
    k = np.ones((9, 9), np.uint8)
    far = (cv2.dilate(d, k) - d > 0.065) & (d - cv2.erode(d, k) < 0.038)
    if far.any():
        dist, (iy, ix) = distance_transform_edt(~far, return_indices=True)
        band = (dist < min(32, w * 0.024)) & (d > d[iy, ix] + 0.047)
        back = out[iy[band], ix[band]].copy()
        back[:, :3] = ray[band] * radius[iy[band], ix[band], None] * 1.008
        back[:, 7:10] += np.float32(0.31)
        back[:, 6] = 3
        result = np.concatenate((out.reshape(-1, 14), back))
    else:
        result = out.reshape(-1, 14)
    return result, float(np.median(radius)), float(np.percentile(radius, 7))


def read_photo(path, mode, enhance):
    with Image.open(path) as original:
        if original.width * original.height > 66_000_000 or min(original.size) < 96:
            raise ValueError(
                "Choose an image between 96 pixels per side and 66 megapixels."
            )
        try:
            mm = float(original.getexif().get_ifd(34665).get(41989, 0))
        except Exception:
            mm = 0
        im = ImageOps.exif_transpose(original).convert("RGB")
    w, h = im.size
    if mode == "panorama" and abs(w / h - 2) > 0.04:
        raise ValueError(
            "A 360° panorama must span the full sphere, with width twice its height. Try Photo instead."
        )
    if mode != "panorama" and max(w / h, h / w) > 3.5:
        raise ValueError("Try a less extreme crop, up to 3.5 to 1.")
    if enhance:
        im = ImageOps.autocontrast(im, cutoff=0.25, preserve_tone=True).filter(
            ImageFilter.UnsharpMask(1.6, 95, 3)
        )
    im.thumbnail((3000, 3000), Image.Resampling.LANCZOS)
    focal = mm if 12 <= mm <= 180 else 30.0
    return im, focal


def build(source, out, mode="photo", name=None, enhance=False, prompt="", seed=42):
    start = time.perf_counter()
    if mode not in MODES:
        raise ValueError("Unknown mode")
    if shutil.disk_usage(BASE).free < 1.5 * 1024**3:
        raise ValueError(
            "Less than 1.5 GB free. Make space before generating another scene."
        )
    progress("Reading photo on this Mac")
    im, mm = read_photo(source, mode, enhance)
    pano = mode in ("imagine", "panorama")
    out.mkdir(parents=True, exist_ok=True)
    if (out / "scene.json").exists():
        raise ValueError("Scene already exists.")
    im.save(out / "input.jpg", quality=94, exif=b"")
    if mode == "imagine":
        from expand import surround

        im = surround(im, prompt, seed, MODELS / "inpaint", DEVICE, progress)
        im.save(out / "panorama.jpg", quality=96)
        gc.collect()
        if DEVICE == "mps":
            torch.mps.empty_cache()
    thumb = im.copy()
    thumb.thumbnail((620, 400))
    thumb.save(out / "cover.jpg", quality=87)
    if pano:
        im = im.resize((2048, 1024), Image.Resampling.LANCZOS)
    else:
        factor = (
            min(1.0, math.sqrt(1_150_000 / (im.width * im.height)))
            if mode == "photo"
            else min(1.0, 2048 / max(im.size))
        )
        im = im.resize(
            (round(im.width * factor), round(im.height * factor)),
            Image.Resampling.LANCZOS,
        )
    w, h = im.size
    f = float(mm * math.hypot(w, h) / math.hypot(36, 24))
    rgb = np.array(im)
    if mode == "sharp":
        progress("Loading SHARP on " + DEVICE.upper())
        data, d, center, near = predict_sharp(rgb, f)
    else:
        progress("Estimating relative depth on " + DEVICE.upper())
        d = distance(rgb, pano)
        progress("Fitting ellipsoids and filling silhouette gaps")
        data, center, near = make_surface(rgb, d, f, pano)
    progress("Saving the Gaussian PLY and depth map")
    count = write_ply(out / "scene.ply", data)
    Image.fromarray(np.round(65535 * d).astype(np.uint16)).save(out / "depth.png")
    info = dict(
        id=out.name,
        name=(name or source.stem)[:88],
        created=time.time(),
        device=DEVICE,
        mode=mode,
        width=w,
        height=h,
        pano=pano,
        focal=f,
        center=center,
        near=near,
        count=count,
        enhance=enhance,
        seconds=round(time.perf_counter() - start, 2),
        bytes=(out / "scene.ply").stat().st_size,
    )
    if mode == "imagine":
        info.update(prompt=prompt, seed=seed)
    tmp = out / "meta.tmp"
    tmp.write_text(json.dumps(info, indent=2, allow_nan=False))
    tmp.replace(out / "scene.json")
    print(json.dumps(info), flush=True)
    return info


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("photo", type=Path)
    p.add_argument("--mode", choices=MODES, default="photo")
    p.add_argument("--name")
    p.add_argument("--out", type=Path)
    p.add_argument("--enhance", action="store_true")
    p.add_argument("--prompt", default="")
    p.add_argument("--seed", default=42, type=int)
    a = p.parse_args()
    dest = a.out or BASE / "scenes" / secrets.token_hex(6)
    build(a.photo, dest, a.mode, a.name, a.enhance, a.prompt, a.seed)
