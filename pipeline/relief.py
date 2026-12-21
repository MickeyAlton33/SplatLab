"""Record surface measurements from the actual trained multi-view splats."""

import ctypes as c
import json
import sys
import time
from pathlib import Path

import cv2
import numpy as np
from plyfile import PlyData
from scipy.spatial.transform import Rotation
from scipy.special import expit

from .calibrate import mask_for

Q = Path.cwd()
A = Q / "detail"
cv2.setNumThreads(3)


def make(path):
    verts = PlyData.read(path)["vertex"].data
    cloud = np.empty((len(verts), 13), "f")
    for i in range(0, len(verts), 131072):
        pts = verts[i : i + 131072]
        dst = cloud[i : i + len(pts)]

        def cat(names):
            return np.stack([pts[n] for n in names], axis=1)

        quat = cat(["rot_" + str(j) for j in range(4)])
        scales = np.exp(cat(["scale_" + str(j) for j in range(3)]))
        axes = (
            Rotation.from_quat(quat, scalar_first=True).as_matrix().transpose(0, 2, 1)
            * scales[..., None]
        )
        dst[:, :3] = cat("xyz")
        dst[:, 3] = expit(pts["opacity"])
        dst[:, 4:] = axes.reshape(-1, 9)
    return cloud


lib = c.CDLL(str(Q / "depth.dylib"))
raster = lib.raster
mat = np.ctypeslib.ndpointer(np.float32, flags="C_CONTIGUOUS")
raster.argtypes = [mat, c.c_int, mat, c.c_float, c.c_float, c.c_int, c.c_int, mat]
raster.restype = None
from concurrent.futures import ThreadPoolExecutor


def select(meta, num):
    # Prefer well-resolved sources but retain coverage when the phone rotates rapidly.
    names = [n for n, v in meta.items() if not v["val"]]

    def values(n):
        return np.array([meta[k][n] for k in names])

    pos = values("eye")
    fwd = values("dir")
    up = values("up")
    weight = np.clip((values("score") / 118) ** 0.365, 0.5, 1.23) * np.clip(
        (values("obs") / 400) ** 0.24, 0.39, 1.04
    )

    dist = np.full(len(names), 100.0)
    selected = []

    def selectIndex(idx):
        d = (
            (np.linalg.norm(pos - pos[idx], axis=1) / 0.53) ** 2
            + np.sum((fwd - fwd[idx]) ** 2, axis=1)
            + 0.18 * np.sum((up - up[idx]) ** 2, axis=1)
        )
        np.minimum(dist, d, out=dist)
        if idx not in selected:
            selected.append(idx)

    # Cover the full path and bias the rest to sharp, well-supported angles.
    anchors = np.array_split(np.arange(len(names)), min(max(1, num // 3), len(names)))
    for group in anchors:
        selectIndex(int(group[np.argmax(weight[group])]))
    while len(selected) < min(num, len(names)):
        ranks = weight * np.sqrt(dist)
        ranks[selected] = -1
        selectIndex(int(np.argmax(ranks)))
    return {n: meta[n] for i, n in enumerate(names) if i in selected}


capture = json.loads((Q / "capture.json").read_text())
W, H = capture["width"], capture["height"]
ratio = min(1.0, 960 / max(W, H))
rw, rh = round(W * ratio), round(H * ratio)
w, h = [2 * round(160 * d / max(W, H)) + 1 for d in [W, H]]
yy, xx = np.mgrid[0:h, 0:w].astype("f")


def depth_for(k):
    m = meta[k]
    out = np.zeros((rh, rw, 6), "f")
    raster(cloud, len(cloud), np.float32(m["matrix"]), m["f"] * ratio, 1.0, rw, rh, out)
    z, front, far, alpha, peak, mean = np.moveaxis(out, -1, 0)
    z = cv2.medianBlur(np.clip(z, 0.12, 8.0), 5)
    spread = (np.maximum(z, far) - np.minimum(z, np.where(front > 0.01, front, z))) / z
    valid = np.clip((alpha - 0.245) * 2.3, 0, 1) * np.exp(-1.16 * np.minimum(spread, 3))
    inv = cv2.bilateralFilter(1 / z, 9, 0.029, 2.6)
    grid = cv2.resize(inv, (w, h), interpolation=cv2.INTER_AREA)
    z = 1 / cv2.bilateralFilter(grid, 5, 0.048, 2.1)
    conf = cv2.resize(valid, (w, h), interpolation=cv2.INTER_AREA)
    gy, gx = np.gradient(z)
    slope = np.hypot(gx, gy) / z
    conf *= np.clip((0.185 - slope) / 0.128, 0, 1) * np.clip(9 * (z - 0.13), 0, 1)
    return k, (z, conf)


def consistency(k):
    m = meta[k]
    M = np.array(m["matrix"], "f")
    z, conf = records[k]
    rel = np.stack(
        [
            (xx / (w - 1) - 0.5) * W / m["f"],
            (yy / (h - 1) - 0.5) * H / m["f"],
            np.ones_like(xx),
        ],
        axis=-1,
    )
    p = np.array(m["eye"], "f")
    world = (rel * z[..., None]) @ M[:, :3] + p

    def cost(j):
        t = meta[j]
        return np.linalg.norm(t["eye"] - p) + 0.6 * (1.0 - np.dot(m["dir"], t["dir"]))

    seen = np.zeros_like(z)
    agreement = np.zeros_like(z)
    for j in sorted(meta, key=cost)[1:8]:
        v = meta[j]
        V = np.array(v["matrix"], "f")
        proj = world @ V[:, :3].T + V[:, 3]
        x = (
            proj[..., 0] / np.maximum(0.03, proj[..., 2]) * (v["f"] / W) * (w - 1)
            + (w - 1) / 2
        )
        y = (
            proj[..., 1] / np.maximum(0.03, proj[..., 2]) * (v["f"] / H) * (h - 1)
            + (h - 1) / 2
        )
        vdepth = cv2.remap(records[j][0], x, y, cv2.INTER_LINEAR)
        vis = (
            (proj[..., 2] > 0.15)
            & (vdepth > 0.12)
            & (vdepth > proj[..., 2] * 0.89 - 0.02)
        )
        err = np.abs(vdepth - proj[..., 2]) / (0.009 + z * 0.033)
        seen += vis
        agreement += vis * np.exp(-err * err)
    confidence = conf * (0.42 + 0.58 * (agreement + 0.8) / (seen + 1.1))
    if m["masks"]:
        bad = mask_for(m, h, w) == 0
        confidence[bad] = 0
        z[bad] = 0
    grid = np.stack([np.rint(z * 1000), np.rint(confidence * 4095)], axis=-1).astype(
        "<u2"
    )
    grid.tofile(A / (k + ".bin"))
    im = cv2.imread(str(Q / "train/images" / m["name"]))
    view = cv2.addWeighted(im, 1.33, cv2.GaussianBlur(im, (0, 0), 1.05), -0.33, 0)
    if m["masks"]:
        view[mask_for(m, H, W) == 0] = 0
    if not cv2.imwrite(str(A / (k + ".jpg")), view, [1, 96]):
        raise IOError(k)
    return dict(
        k=int(k),
        eye=m["eye"],
        dir=m["dir"],
        up=m["up"],
        f=m["f"],
        score=round(m["score"], 2),
        support=round(float(confidence.mean()), 3),
    )


if __name__ == "__main__":
    cv2.setNumThreads(1)
    A.mkdir(exist_ok=True, parents=True)
    stages = int(sys.argv[2]) if len(sys.argv) > 2 else 145
    meta = select(json.loads((Q / "meta.json").read_text()), stages)
    start = time.perf_counter()
    cloud = make(sys.argv[1])
    records = {}
    print("Reprojecting", len(cloud), "Gaussians over", len(meta), "views", flush=True)
    with ThreadPoolExecutor(3) as pool:
        for k, r in pool.map(depth_for, meta):
            records[k] = r
            if len(records) % 16 == 0:
                print(
                    len(records),
                    "measured",
                    round(time.perf_counter() - start, 2),
                    flush=True,
                )
        del cloud
        result = list(pool.map(consistency, meta))
    (A.parent / "sources.json").write_text(
        json.dumps(
            dict(width=w, height=h, imageWidth=W, imageHeight=H, views=result),
            separators=(",", ":"),
        )
    )
    print(
        "Reprojection complete",
        len(result),
        "views",
        round(time.perf_counter() - start, 2),
    )
