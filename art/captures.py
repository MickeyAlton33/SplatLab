"""Bake the calibrated depth of a Gaussian scan into a lightweight local stage."""

import ctypes as c
import json
import math
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory

import cv2
import numpy as np

from pipeline.field import make
from .resources import HOME, ROOT, ensure_room, exclusive


def unit(vec):
    return vec / max(np.linalg.norm(vec), 1e-8)


def paths(project, index):
    # Accept current runs and legacy projects which kept their fields under outputs.
    project = Path(project).expanduser().resolve(strict=True)
    if project.suffix.lower() == ".ply" and project.is_file():
        ply = project
        root = project.parent
        if root.name == "outputs":
            root = root.parent
    else:
        root = project
        ply = root / "Scene.ply"
    shotfile = root / "shots.json"
    if not shotfile.exists():
        shotfile = root / "build/shots.json"
    shots = json.loads(shotfile.read_text())
    shot = shots[index - 1]
    center = len(shot) // 2
    pose = shot[center]
    jpg = root / "cuts" / f"{index - 1}.jpg"
    if not jpg.exists():
        jpg = (
            root
            / "film/plates"
            / f"{sum(map(len, shots[: index - 1])) + center:04}.jpg"
        )
    return ply, jpg, pose


def bake(project, index, folder, key, lib):
    ply, jpg, pose = paths(project, index)
    image = cv2.imread(str(jpg))
    if image is None:
        raise ValueError(f"Missing camera still {jpg}")
    H, W = image.shape[:2]
    scale = min(1, 1024 / W)
    rw, rh = round(W * scale), round(H * scale)
    fov = float(pose["fov"])
    focal = rh * 0.5 / math.tan(math.radians(fov) * 0.5)
    eye = np.array(pose["eye"])
    front = unit(np.array(pose["dir"]))
    right = unit(np.cross(front, [0, 0, 1]))
    down = unit(np.cross(front, right))
    basis = np.stack([right, down, front])
    camera = np.ascontiguousarray(np.column_stack([basis, -basis @ eye]), dtype="f")
    raster = lib.raster
    mat = np.ctypeslib.ndpointer(np.float32, flags="C_CONTIGUOUS")
    raster.argtypes = [mat, c.c_int, mat, c.c_float, c.c_float, c.c_int, c.c_int, mat]
    raster.restype = None
    cloud = make(ply)
    out = np.zeros((rh, rw, 6), "f")
    raster(cloud, len(cloud), camera, focal, 1.0, rw, rh, out)
    print(f"View {index} · {len(cloud):,} ellipsoids · {W} × {H}", flush=True)
    del cloud
    z = out[:, :, 0].copy()
    good = (out[:, :, 3] > 0.17) & (z > 0.12)
    if not np.any(good):
        raise ValueError("No projected points in the selected view.")
    z[~good] = np.median(z[good])
    z = cv2.medianBlur(z, 5)
    w, h = 321, round(320 * H / W) + 1
    inv = cv2.bilateralFilter(1 / np.maximum(z, 0.12), 9, 0.036, 2.9)
    smaller = cv2.resize(inv, (w, h), interpolation=cv2.INTER_AREA)
    depth = 1 / cv2.bilateralFilter(smaller, 5, 0.028, 1.7)
    np.rint(depth * 1000).astype("<u2").tofile(folder / (key + ".depth"))
    shutil.copyfile(jpg, folder / (key + ".jpg"))
    return dict(w=w, h=h, fov=fov, aspect=W / H, focus=float(np.median(depth)))


def prepare(scans, shots, performer=None, stance=None):
    with exclusive(), TemporaryDirectory(dir=HOME) as tmp:
        cv2.setNumThreads(2)
        stage = Path(tmp)
        data = {}
        if scans:
            subprocess.run(
                [
                    "clang++",
                    "-std=c++17",
                    "-O3",
                    "-ffast-math",
                    "-dynamiclib",
                    ROOT / "native/depth.cpp",
                    "-o",
                    stage / "raster.dylib",
                ],
                check=True,
            )
            lib = c.CDLL(str(stage / "raster.dylib"))
            for path, index, key in zip(scans, shots, ["a", "b"]):
                ensure_room()
                data[key] = bake(path, index, stage, key, lib)
            (stage / "pair.json").write_text(json.dumps(data))
        if performer:
            model = Path(performer).expanduser().resolve(strict=True)
            with model.open("rb") as f:
                if f.read(4) != b"glTF":
                    raise ValueError("Supply a binary .glb performer.")
            # Store only an explicit local reference. The model never enters the source tree.
            config = {"model": str(model)}
            if stance:
                config["stance"] = str(Path(stance).expanduser().resolve(strict=True))
            (stage / "performer.json").write_text(json.dumps(config))
        for item in stage.iterdir():
            if item.suffix in (".jpg", ".depth", ".json"):
                item.replace(HOME / item.name)
        print("Local assets ready.", flush=True)
