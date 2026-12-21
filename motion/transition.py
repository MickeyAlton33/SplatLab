"""Pair two measured anisotropic Gaussian fields in camera-local coordinates.
The two fields are independently calibrated. A recursive equal-mass transport
assigns local correspondences without identifying rooms as a common space.
"""

import json
import subprocess
from pathlib import Path

import numpy as np
from plyfile import PlyData
from scipy.spatial.transform import Rotation as R
from scipy.special import expit


def unit(x):
    return x / np.linalg.norm(x, axis=-1, keepdims=True).clip(0.0001)


def cloud(path, shot):
    eye = np.array(shot["eye"])
    ahead = unit(np.array(shot["dir"]))
    right = unit(np.cross(ahead, [0, 0, 1]))
    up = unit(np.cross(right, ahead))
    f = 1 / (2 * np.tan(np.deg2rad(shot["fov"]) / 2))
    basis = np.stack([right * f, up * f, ahead], axis=1)
    ply = PlyData.read(str(path))["vertex"].data

    def cat(s):
        return np.stack([ply[c] for c in s], axis=-1)

    xyz = cat("xyz")
    cv = (xyz - eye) @ basis
    z = cv[:, 2]
    uv = cv[:, :2] / np.maximum(z[:, None], 0.01)
    visible = (np.abs(uv) < [0.89, 0.5]).all(axis=1) & (z > 0.01)
    if not np.any(visible):
        raise ValueError("Selected camera has no visible points.")
    dist = float(np.median(z[visible]))
    cv /= dist
    basis /= dist
    scale = np.exp(cat(["scale_" + str(k) for k in range(3)]))
    a = expit(ply["opacity"])
    crop = (
        (np.abs(uv) < [1.34, 0.79]).all(axis=-1)
        & (z > 0.127)
        & (z < 4.18)
        & (a > 0.0043)
    )
    idx = np.flatnonzero(crop)
    if len(idx) < 16:
        raise ValueError("Choose a shot with more visible Gaussians.")
    pos = cv[idx]
    q = cat(["rot_" + str(k) for k in range(4)])[idx]
    rot = R.from_quat(q, scalar_first=True).as_matrix()
    axes = (np.swapaxes(rot, 1, 2) * scale[idx, :, None]) @ basis
    x, y, z = unit(xyz[idx] - eye).T
    base = cat(["f_dc_" + str(k) for k in range(3)])[idx] * 0.28209479 + 0.5
    h = np.stack(
        [
            -0.48860252 * y,
            0.48860252 * z,
            -0.48860252 * x,
            1.09254843 * x * y,
            -1.09254843 * y * z,
            0.31539156 * (2 * z * z - x * x - y * y),
            -1.09254843 * x * z,
            0.5462742 * (x * x - y * y),
        ],
        axis=-1,
    )
    for channel in range(3):
        c = np.stack(
            [ply["f_rest_" + str(k + channel * 8)][idx] for k in range(8)], axis=-1
        )
        base[:, channel] += (h * c).sum(1)
    out = np.column_stack([pos, a[idx], axes.reshape(-1, 9), base.clip(0, 1)]).astype(
        "f"
    )
    print(
        path.name,
        "filtered",
        len(out),
        "depth",
        np.percentile(pos[:, 2], [4, 50, 95]).round(2),
        flush=True,
    )
    return out


def expand(p, total, rng):
    n = len(p)
    count = np.ones(n, dtype=np.int32)
    if n == total:
        return p
    # Preserve integrated opacity when a source has to supply several destinations.
    size = np.linalg.norm(p[:, 4:13], axis=1)
    w = np.sqrt(p[:, 3] / p[:, 2] * np.minimum(0.04, size))
    np.add.at(count, rng.choice(n, total - n, p=w / w.sum()), 1)
    p = p.copy()
    p[:, 3] = 1 - (1 - p[:, 3]) ** (1 / count)
    return np.repeat(p, count, axis=0)


def key(p):
    z = p[:, 2]
    return np.column_stack(
        [p[:, 0] / z, p[:, 1] / z, np.log(z) * 0.33, p[:, 13:].mean(axis=1) * 0.1]
    ).astype("f")


def pair(a, b):
    rng = np.random.default_rng(42)
    n = max(len(a), len(b))
    a = expand(a, n, rng)
    b = expand(b, n, rng)
    ka, kb = key(a), key(b)
    ia = np.arange(n)
    ib = ia.copy()

    def rec(lo, hi, depth):
        count = hi - lo
        if count < 16:
            for f, k in [(ia, ka), (ib, kb)]:
                ids = f[lo:hi]
                f[lo:hi] = ids[np.argsort(k[ids, 2] + k[ids, 3] * 0.45)]
            return
        mid = lo + count // 2
        sample = ia[lo : hi : max(1, count // 45)]
        sampleB = ib[lo : hi : max(1, count // 45)]
        dim = (
            np.argmax(np.ptp(ka[sample], axis=0) + np.ptp(kb[sampleB], axis=0))
            if depth > 1
            else depth
        )
        for f, k in [(ia, ka), (ib, kb)]:
            idx = f[lo:hi]
            f[lo:hi] = idx[np.argpartition(k[idx, dim], mid - lo)]
        rec(lo, mid, depth + 1)
        rec(mid, hi, depth + 1)

    rec(0, n, 0)
    return np.hstack([a[ia], b[ib], rng.random((n, 4), dtype="f")]).astype("f")


def movie(roots, shots, seconds, width):
    def load(root, index):
        path = json.loads((root / "shots.json").read_text())[index - 1]
        return cloud(root / "Scene.ply", path[len(path) // 2])

    cache = Path("cache")
    cache.mkdir()
    a, b = [load(root, index) for root, index in zip(roots, shots)]
    field = pair(a, b)
    print("Matched", len(field), "pairs", flush=True)
    field.tofile(cache / "field.bin")
    del field, a, b
    from .paint import paint

    ff = [
        "ffmpeg",
        "-nostdin",
        "-v",
        "error",
        "-n",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "bgr24",
        "-s:v",
        f"{width}x{width * 9 // 16}",
        "-r",
        "24",
        "-i",
        "pipe:0",
        "-an",
        "-vf",
        "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
        "-c:v",
        "libx264",
        "-crf",
        "15",
        "-preset",
        "fast",
        "-threads",
        "5",
        "-movflags",
        "+faststart",
        "Melt.mp4",
    ]
    frames = seconds * 24
    with subprocess.Popen(ff, stdin=subprocess.PIPE) as encoder:
        for i in range(frames):
            t = np.clip((i / (frames - 1) - 0.08) / 0.84, 0.0, 1.0)
            encoder.stdin.write(paint(t * t * (3 - 2 * t), width).tobytes())
            if i % 24 == 23:
                print(i + 1, "/", frames, flush=True)
        encoder.stdin.close()
        if encoder.wait():
            raise RuntimeError("Melt render failed")
