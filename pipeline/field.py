"""Load Gaussian geometry for the ray depth rasterizer."""

import numpy as np
from plyfile import PlyData
from scipy.spatial.transform import Rotation
from scipy.special import expit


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
