"""Native depth-sorted radiance field renderer, soft optical glow and film response."""

import ctypes as ct
from pathlib import Path

import cv2
import numpy as np

cv2.setNumThreads(2)
root = Path.cwd()
field = np.memmap(root / "cache/field.bin", "f", "r").reshape(-1, 36)
lib = ct.CDLL(str(root / "flow.dylib"))
render = lib.render
array = np.ctypeslib.ndpointer(np.float32, flags="C_CONTIGUOUS")
render.argtypes = [array, ct.c_int, ct.c_float, ct.c_int, ct.c_int, ct.c_int, array]
render.restype = None


def smooth(x):
    x = np.clip(x, 0.0, 1.0)
    return x * x * (3 - 2 * x)


def paint(t, w=1088, threads=5):
    h = w * 9 // 16
    pixels = np.zeros((h, w, 3), "f")
    render(field, len(field), float(t), w, h, threads, pixels)
    intensity = smooth(t / 0.31) * smooth((1 - t) / 0.32)
    m = cv2.resize(pixels, (w // 4, h // 4), interpolation=cv2.INTER_AREA)
    high = np.maximum(m - 0.59, 0.0)
    rad = (
        cv2.GaussianBlur(high, (0, 0), w / 550) * 0.45
        + cv2.GaussianBlur(high, (0, 0), w / 138) * 0.52
    )
    pixels += cv2.resize(rad, (w, h)) * (0.072 + 0.68 * intensity)
    # compress over-range highlights smoothly while keeping specular color
    excess = np.maximum(pixels - 0.828, 0.0)
    pixels += (excess / (1 + excess * 5.76) - excess) * intensity
    y, x = np.ogrid[-1 : 1 : complex(h), -1 : 1 : complex(w)]
    pixels *= 1 - ((0.10 * x * x + 0.07 * y * y) * intensity).astype("f")[:, :, None]
    return np.uint8(np.clip(pixels * 255 + 0.5, 0, 255))
