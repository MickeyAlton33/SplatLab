"""Automatically design eight short camera moves inside the measured capture path."""

import json
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter1d

BASE = Path(__file__).resolve().parents[1]


def design(root, frames):
    meta = json.loads((root / "meta.json").read_text())
    cameras = [v for v in meta.values() if not v["val"]]
    quality = json.loads((root / "quality.json").read_text())
    info = json.loads((root / "sources.json").read_text())
    h, w = info["imageHeight"], info["imageWidth"]
    f = cameras[0]["f"]
    # Protect the short axis of a portrait recording when outputting a landscape view.
    fov = float(
        np.clip(np.degrees(2 * np.arctan(min(h, w * 9 / 16) / (2 * f))) * 1.09, 30, 78)
    )
    pos = np.array([v["eye"] for v in cameras])
    dirs = np.array([v["dir"] for v in cameras])
    scores = np.array([v["score"] for v in cameras])
    edges = np.r_[
        0,
        np.linalg.norm(np.diff(pos, axis=0), axis=1)
        + 0.7 * np.linalg.norm(np.diff(dirs, axis=0), axis=1),
    ]
    shots = []
    for j, subset in enumerate(np.array_split(np.arange(len(pos)), 8)):
        # Stay on the sharpest continuous stretch of each eighth of the recording.
        middle = subset[len(subset) // 2]
        rank = (scores[subset] / (np.median(scores) + 0.01)) ** 0.33
        rank *= np.maximum(0.5, 1.0 - np.abs(subset - middle) / len(subset))
        rank /= 1 + edges[subset]
        idx = int(subset[rank.argmax()])
        a = b = idx
        while (
            a > 0
            and idx - a < 8
            and edges[a] < 0.22
            and edges[a : idx + 1].sum() < 0.31
        ):
            a -= 1
        while (
            b + 1 < len(pos)
            and b - idx < 8
            and edges[b + 1] < 0.22
            and edges[idx + 1 : b + 2].sum() < 0.31
        ):
            b += 1
        points = gaussian_filter1d(
            np.hstack([pos, dirs])[a : b + 1], 0.8, axis=0, mode="nearest"
        )
        path = []
        for t in np.linspace(0, 1, frames):
            t = 0.45 * t + 0.55 * t * t * (3 - 2 * t)
            k = t * (len(points) - 1)
            i = int(k)
            p = points[i] * (1 - (k - i)) + points[min(i + 1, len(points) - 1)] * (
                k - i
            )
            d = p[3:] / np.linalg.norm(p[3:])
            path.append(
                dict(
                    eye=p[:3].tolist(),
                    dir=d.tolist(),
                    fov=fov * (1.03 - t * 0.065),
                    name=f"View {j + 1:02}",
                )
            )
        shots.append(path)
    model = dict(
        count=quality["count"],
        mip=True,
        train=quality["train"],
        low=float(pos[:, 2].min() - 0.55),
        high=float(pos[:, 2].max() + 0.55),
    )
    (root / "model.json").write_text(json.dumps(model))
    (root / "shots.json").write_text(json.dumps(shots, separators=(",", ":")))
    code = (BASE / "player/path.js").read_text()
    (root / "shots.js").write_text(
        "const path = " + json.dumps(shots, separators=(",", ":")) + ";\n" + code
    )
