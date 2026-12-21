"""Sample only measured geometry for the wordless process film."""

import numpy as np
from plyfile import PlyData


def samples(root):
    folder = root / "process"
    folder.mkdir(exist_ok=True)
    rng = np.random.default_rng(72)
    for filename, label, count in [
        ("seed.ply", "sparse", 110000),
        ("Scene.ply", "dense", 640000),
    ]:
        v = PlyData.read(root / filename)["vertex"].data
        ids = np.arange(len(v))
        if label == "dense":
            ids = ids[v["opacity"] > -2.8]
        ids = rng.choice(ids, min(count, len(ids)), replace=False)
        xyz = np.stack([v[k][ids] for k in "xyz"], axis=1)
        if label == "sparse":
            rgb = np.stack([v[k][ids] for k in ["red", "green", "blue"]], axis=1) / 255
        else:
            rgb = (
                np.stack([v["f_dc_" + str(k)][ids] for k in range(3)], axis=1)
                * 0.28209479
                + 0.5
            )
        keep = (np.linalg.norm(xyz, axis=1) < 10) & np.isfinite(xyz).all(axis=1)
        if not keep.any():
            raise ValueError("No points in the calibrated volume.")
        xyz = xyz[keep]
        order = xyz[:, 2] + 0.3 * xyz[:, 0] + rng.normal(0, 0.14, len(xyz))
        rank = order.argsort().argsort() / len(order)
        np.column_stack([xyz, rgb[keep].clip(0, 1), rank]).astype("<f4").tofile(
            folder / (label + ".bin")
        )
