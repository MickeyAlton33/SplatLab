"""Orient, tone-map, sample and register an arbitrary single-lens recording."""

import json
import math
import os
import subprocess

import cv2
import numpy as np
import pycolmap as colmap

from . import hdr, revisit

THREADS = min(os.cpu_count() or 4, 8)


def frames(src, root, config):
    raw = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_streams",
            "-show_format",
            "-of",
            "json",
            str(src),
        ]
    )
    probe = json.loads(raw)
    if not probe.get("streams"):
        raise ValueError("No video stream")
    stream = probe["streams"][0]
    seconds = float(probe["format"].get("duration") or stream["duration"])
    if not math.isfinite(seconds) or seconds <= 0:
        raise ValueError("Missing duration")
    fps = min(config["fps"], config["limit"] / seconds)
    w, h = stream["width"], stream["height"]
    angle = next(
        (s["rotation"] for s in stream.get("side_data_list", []) if "rotation" in s), 0
    )
    if round(angle / 90) % 2:
        w, h = h, w
    scale = min(1, config["edge"] / max(w, h))
    w, h = [2 * round(x * scale / 2) for x in (w, h)]
    if min(w, h) < 150:
        raise ValueError("Video resolution too low")
    color = stream.get("color_transfer", "unknown")
    filters = []
    if color in ("arib-std-b67", "smpte2084"):
        filters.append(
            hdr.make_lut(
                pq=color == "smpte2084", full_range=stream.get("color_range") == "pc"
            )
        )
    filters.append(f"scale={w}:{h}:flags=lanczos:out_range=full,format=yuvj444p")
    # Group consecutive decoded frames in memory so a 3-minute phone movie
    # does not leave thousands of redundant full-size images on disk.
    rate = stream.get("avg_frame_rate", "0/0").split("/")
    rate = float(rate[0]) / max(1, float(rate[-1])) or 30
    window = max(1, math.ceil(rate / fps))
    folder = root / "keys"
    folder.mkdir()
    cmd = [
        "ffmpeg",
        "-v",
        "error",
        "-nostdin",
        "-i",
        str(src),
        "-map",
        "0:v:0",
        "-vf",
        ",".join(filters),
        "-fps_mode",
        "passthrough",
        "-q:v",
        "2",
        "-vcodec",
        "mjpeg",
        "-f",
        "image2pipe",
        "-",
    ]
    keys = {}
    peak = -1
    best = None

    def keep(candidate):
        i, sharp, data = candidate
        (folder / f"{i:06}.jpg").write_bytes(data)
        keys[str(i)] = sharp

    def packets(pipe):
        buf = bytearray()
        while data := pipe.read(262144):
            buf.extend(data)
            while (end := buf.find(b"\xff\xd9")) >= 0:
                yield bytes(buf[: end + 2])
                del buf[: end + 2]
            if len(buf) > 64 * 1024**2:
                raise ValueError("Invalid MJPEG frame")

    with subprocess.Popen(cmd, stdout=subprocess.PIPE) as ff:
        for i, data in enumerate(packets(ff.stdout)):
            if i % window == 0 and best is not None:
                keep(best)
                best = None
                peak = -1
            gray = cv2.imdecode(
                np.frombuffer(data, np.uint8), cv2.IMREAD_REDUCED_GRAYSCALE_2
            )
            if gray is None:
                continue
            sharp = float(
                np.minimum(
                    cv2.Laplacian(gray[7:-7, 7:-7], cv2.CV_32F) ** 2, 2500
                ).mean()
            )
            score = sharp * (1 - 0.16 * abs((i % window + 0.5) / window - 0.5))
            if score > peak:
                best = (i, sharp, data)
                peak = score
        if ff.wait():
            raise RuntimeError(
                "Video decoding failed. Check FFmpeg filters and input format."
            )
    if best is not None:
        keep(best)
    if len(keys) < 10:
        raise ValueError("Too few distinct views. Film a longer move or raise --fps.")
    (root / "capture.json").write_text(
        json.dumps(dict(width=w, height=h, seconds=seconds, transfer=color, focus=keys))
    )
    print(f"{len(keys)} selected frames at {w} × {h}", flush=True)


def register(root):
    opts = json.loads((root / "capture.json").read_text())
    w, h = opts["width"], opts["height"]
    keys = root / "keys"
    db = root / "matches.db"
    read = colmap.ImageReaderOptions(
        camera_model="SIMPLE_RADIAL",
        camera_params=f"{0.72 * max(w, h)},{w / 2},{h / 2},0",
    )
    ext = colmap.FeatureExtractionOptions(num_threads=THREADS, max_image_size=1440)
    ext.sift.max_num_features = 4096
    colmap.extract_features(
        db,
        keys,
        camera_mode=colmap.CameraMode.SINGLE,
        reader_options=read,
        extraction_options=ext,
        device=colmap.Device.cpu,
    )
    match = colmap.FeatureMatchingOptions(num_threads=THREADS)
    colmap.match_sequential(
        db,
        matching_options=match,
        pairing_options=colmap.SequentialPairingOptions(
            overlap=7, quadratic_overlap=True
        ),
        device=colmap.Device.cpu,
    )
    pairs = revisit.candidates(db, keys)
    if pairs:
        path = root / "pairs.txt"
        path.write_text("".join(f"{a} {b}\n" for a, b in pairs))
        colmap.match_image_pairs(
            db,
            matching_options=match,
            pairing_options=colmap.ImportedPairingOptions(
                match_list_path=path, block_size=256
            ),
            device=colmap.Device.cpu,
        )
    out = root / "sparse"
    out.mkdir()
    opt = colmap.GlobalPipelineOptions(
        num_threads=THREADS, random_seed=3, min_model_size=8
    )
    opt.mapper.global_positioning.use_gpu = False
    opt.mapper.bundle_adjustment.ceres.use_gpu = False
    opt.mapper.bundle_adjustment.ceres.solver_options.max_num_iterations = 35
    opt.mapper.track_required_tracks_per_view = 550
    try:
        models = colmap.global_mapping(db, keys, out, options=opt)
    except (RuntimeError, ValueError) as exc:
        print("Global mapping failed:", exc, flush=True)
        models = {}
    if max([m.num_reg_images() for m in models.values()] + [0]) < max(
        10, len(opts["focus"]) * 0.45
    ):
        inc = colmap.IncrementalPipelineOptions(
            num_threads=THREADS, min_model_size=8, random_seed=8
        )
        inc.mapper.init_min_tri_angle = 5.0
        extra = root / "incremental"
        extra.mkdir()
        more = colmap.incremental_mapping(db, keys, extra, options=inc)
        models = list(models.values()) + list(more.values())
    else:
        models = list(models.values())
    if not models:
        raise RuntimeError(
            "No connected camera path. Keep a fixed lens, overlap views and move sideways."
        )
    m = max(models, key=lambda m: (m.num_reg_images(), m.num_points3D()))
    if m.num_reg_images() < 10 or m.num_points3D() < 60:
        raise RuntimeError(
            "Insufficient 3D support. Record a slower translation with more visible texture."
        )
    path = root / "solution"
    path.mkdir()
    m.write(path)
    print(m.summary(), flush=True)
