"""Two-stage Brush training and held-out checkpoint selection."""

import json
import math
import os
import re
import shutil
import subprocess
from pathlib import Path

import cv2
import numpy as np
from plyfile import PlyData

BASE = Path(__file__).resolve().parents[1]


def compare(gt, pred):
    edge = min(1440, max(gt.shape[:2]))
    size = tuple(round(x * edge / max(gt.shape[:2])) for x in gt.shape[:2][::-1])
    gt, pred = [cv2.resize(x, size, interpolation=cv2.INTER_AREA) for x in (gt, pred)]
    mse = float(np.mean((gt.astype("f") - pred) ** 2))
    a, b = [cv2.cvtColor(x, cv2.COLOR_BGR2GRAY).astype("f") for x in (gt, pred)]

    def blur(x):
        return cv2.GaussianBlur(x, (11, 11), 1.5)

    x, y = blur(a), blur(b)
    cov = blur(a * b) - x * y
    var = blur(a * a) + blur(b * b) - x * x - y * y
    ssim = (
        (2 * x * y + 6.5025)
        * (2 * cov + 58.5225)
        / ((x * x + y * y + 6.5025) * (var + 58.5225))
    )
    return (
        math.sqrt(mse),
        10 * math.log10(255**2 / max(mse, 1e-9)),
        float(ssim[5:-5, 5:-5].mean()),
    )


def checkpoints(folder):
    return {int(f.stem.split("_")[-1]): f for f in folder.glob("export_*.ply")}


def fit(root, config):
    brush = os.environ.get("BRUSH_CLI", str(BASE / "engine/brush-cli"))

    def phase(stage, seed, args, steps, period):
        path = root / stage
        path.mkdir()
        shutil.copyfile(seed, root / "train/init.ply")
        cmd = [
            brush,
            "--total-train-iters",
            str(steps),
            "--eval-every",
            str(period),
            "--eval-save-to-disk",
            "--export-every",
            str(period),
            "--export-path",
            str(path),
            "--alpha-mode",
            "masked",
            *args,
            str(root / "train"),
        ]
        print(stage, steps, "iterations. Log:", root / (stage + ".log"), flush=True)
        with (root / (stage + ".log")).open("w") as log:
            subprocess.run(
                cmd,
                stdout=log,
                stderr=subprocess.STDOUT,
                env=dict(os.environ, RUST_LOG="info"),
                check=True,
            )
        files = checkpoints(path)
        if steps not in files:
            raise RuntimeError("Missing final Brush output. See " + str(log.name))
        return files[steps]

    warm = config["warm"]
    fine = config["fine"]
    period = fine // config["checks"]
    start = phase(
        "warm",
        root / "seed.ply",
        [
            "--max-resolution",
            str(min(config["edge"], 1280)),
            "--max-splats",
            str(min(1420000, config["splats"])),
            "--sh-degree",
            "1",
            "--lr-mean",
            ".000024",
            "--lr-mean-end",
            ".000005",
            "--mean-noise-weight",
            "21",
            "--growth-stop-iter",
            str(int(warm * 0.93)),
            "--refine-every",
            "120",
            "--growth-select-fraction",
            ".149",
        ],
        warm,
        warm,
    )
    phase(
        "fine",
        start,
        [
            "--render-mode",
            "mip",
            "--min-scale-factor",
            ".09",
            "--max-resolution",
            str(config["edge"]),
            "--sh-degree",
            "2",
            "--max-splats",
            str(config["splats"]),
            "--max-scene-batch-cache-size",
            "7100MiB",
            "--lr-mean",
            ".000008",
            "--lr-mean-end",
            ".00000024",
            "--mean-noise-weight",
            "16",
            "--lr-scale",
            ".004",
            "--opac-decay",
            ".0028",
            "--growth-stop-iter",
            str(int(fine * 0.75)),
            "--refine-every",
            "216",
            "--growth-select-fraction",
            ".092",
        ],
        fine,
        period,
    )
    meta = json.loads((root / "meta.json").read_text())
    wanted = [v["name"] for v in meta.values() if v["val"]]
    scores = {}
    files = checkpoints(root / "fine")
    for d in sorted((root / "fine").glob("eval_*")):
        n = int(d.name.split("_")[-1])
        if n not in files:
            continue
        measures = []
        for name in wanted:
            src = cv2.imread(str(root / "train/images" / name))
            pred = cv2.imread(str(d / "images" / Path(name).with_suffix(".png")))
            if pred is None:
                break
            measures.append(compare(src, pred))
        if len(measures) == len(wanted):
            scores[n] = dict(
                zip(["rmse", "psnr", "ssim"], np.mean(measures, 0).tolist())
            )
    if not scores:
        raise RuntimeError("No complete validation renders in the Brush output.")
    winner = min(scores, key=lambda n: scores[n]["rmse"] + 85 * (1 - scores[n]["ssim"]))
    scene = root / "Scene.ply"
    with files[winner].open("rb") as source, scene.open("wb") as target:
        header = source.read(8192).split(b"end_header\n")[0]
        if len(header) >= 8192:
            raise ValueError("Malformed PLY header")
        target.write(
            re.sub(
                rb"comment Vertical axis:[^\n]*",
                b"comment Vertical axis: 0 0 1",
                header,
            )
        )
        source.seek(len(header))
        shutil.copyfileobj(source, target)
    verts = PlyData.read(scene)["vertex"].data
    if len(verts) == 0 or not all(
        np.isfinite(verts[k]).all() for k in verts.dtype.names
    ):
        raise ValueError("Invalid Gaussian values")
    summary = dict(
        winner=winner,
        count=len(verts),
        train=len(meta) - len(wanted),
        validation=len(wanted),
        metrics=scores,
    )
    (root / "quality.json").write_text(json.dumps(summary, indent=2))
    print("Selected", winner, "with", len(verts), "Gaussians", flush=True)
    subprocess.run(
        [
            str(BASE / "node_modules/.bin/splat-transform"),
            "-q",
            "-w",
            "--spz-version",
            "3",
            str(scene),
            str(root / "Scene.spz"),
        ],
        check=True,
    )
