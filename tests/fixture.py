"""Generate a short calibration clip offline. No media files are needed."""

import argparse
import subprocess
from pathlib import Path

import cv2
import numpy as np


def make_clip(target, width, height):
    target.parent.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(2026)
    layers = []
    for n, (x, y, z) in enumerate(
        [
            (0, 0, 6.8),
            (-1.9, -0.15, 4.7),
            (1.8, 0, 4.5),
            (-0.45, 0.83, 3.8),
            (0.6, -0.6, 3.4),
        ]
    ):
        size = 1280 if n == 0 else 440
        im = np.empty((size, size, 3), np.uint8)
        im[:] = [
            (37, 31, 21),
            (57, 97, 195),
            (132, 92, 29),
            (65, 55, 44),
            (77, 129, 99),
        ][n]
        for _ in range(4600 if not n else 360):
            u, v = rng.integers(0, size, 2).tolist()
            col = rng.integers(28, 245, 3).tolist()
            cv2.circle(im, (u, v), int(rng.integers(3, 15)), col, -1, cv2.LINE_AA)
            cv2.line(im, (u - 6, v + 9), (u + 8, v + 2), (30, 30, 25), 2, cv2.LINE_AA)
        layers.append((x, y, z, im, 12 if n == 0 else 1.55))
    cmd = [
        "ffmpeg",
        "-v",
        "error",
        "-n",
        "-f",
        "rawvideo",
        "-s",
        f"{width}x{height}",
        "-pix_fmt",
        "bgr24",
        "-r",
        "24",
        "-i",
        "-",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-crf",
        "13",
        str(target),
    ]
    with subprocess.Popen(cmd, stdin=subprocess.PIPE) as ff:
        for i in range(120):
            t = i / 119
            eye = np.array(
                [2.15 * (t - 0.5), 0.22 * np.sin(6 * t), 0.14 * np.sin(4 * t)]
            )
            front = np.array([0, 0, 4.4]) - eye
            front /= np.linalg.norm(front)
            right = np.cross([0, 1, 0], front)
            right /= np.linalg.norm(right)
            view = np.stack([right, np.cross(front, right), front], axis=1)
            buf = np.zeros((height, width, 3), np.uint8)
            for x, y, z, image, side in layers:
                quad = np.float32([[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0]])
                corners = (quad * side * 0.5 + [x, y, z] - eye) @ view
                uv = corners[:, :2] / corners[:, 2:] * max(width, height) * 0.82 + [
                    width / 2,
                    height / 2,
                ]
                transform = cv2.getPerspectiveTransform(
                    (quad[:, :2] + 1) * 0.5 * (len(image) - 1), uv.astype("f")
                )
                cv2.warpPerspective(
                    image,
                    transform,
                    (width, height),
                    dst=buf,
                    borderMode=cv2.BORDER_TRANSPARENT,
                )
            ff.stdin.write(buf.tobytes())
        ff.stdin.close()
        if ff.wait():
            raise RuntimeError("FFmpeg could not write the fixture")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("target", type=Path)
    parser.add_argument("--portrait", action="store_true")
    args = parser.parse_args()
    make_clip(args.target, *((540, 960) if args.portrait else (960, 540)))
