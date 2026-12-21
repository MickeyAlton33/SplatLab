"""Convert a COLMAP camera track to an upright, rectified Brush dataset."""

import json
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np
import pycolmap
from plyfile import PlyData, PlyElement
from scipy.ndimage import percentile_filter


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-10)


def upright(keys, cams, rotations, camera):
    # Refine the phone's up direction from lines on a subset of the views.
    # A line back-projects to a plane through the optical center.
    up = unit(np.median(-rotations[:, 1], axis=0))
    if np.linalg.norm(up) < 0.9:
        up = -rotations[0, 1]
    step = max(1, len(cams) // 60)
    normals = []
    detector = cv2.createLineSegmentDetector(cv2.LSD_REFINE_STD)
    for im, r in zip(cams[::step], rotations[::step]):
        pic = cv2.imread(str(keys / im.name), cv2.IMREAD_REDUCED_GRAYSCALE_2)
        lines = detector.detect(pic)[0]
        if lines is None:
            continue
        ends = lines.reshape(-1, 2, 2) * 2 + 1.0
        size = np.linalg.norm(ends[:, 0] - ends[:, 1], axis=1)
        ends = ends[np.argsort(-size)[:48]]
        xy = camera.cam_from_img(ends.reshape(-1, 2))
        v = np.column_stack((xy, np.ones(len(xy)))) @ r
        normals.extend(unit(np.cross(v[0::2], v[1::2])))
    if len(normals) > 45:
        n = np.array(normals)
        rng = np.random.default_rng(7)
        pairs = n[rng.integers(0, len(n), (3200, 2))]
        choices = unit(np.cross(pairs[:, 0], pairs[:, 1]))
        choices = choices[abs(choices @ up) > 0.864]
        if len(choices):
            scores = (abs(choices @ n.T) < 0.022).mean(1)
            if scores.max() > 0.18:
                v = choices[scores.argmax()]
                up = v * np.sign(v @ up)
    right = unit(np.cross(rotations[0, 2], up))
    if np.linalg.norm(right) < 0.99:
        right = unit(np.cross(rotations[0, 1], up))
    return np.stack([right, np.cross(up, right), up])


def mask_for(meta, height, width):
    mask = np.full((height, width), 255, "uint8")
    for l, t, r, b in meta.get("masks", []):
        mask[
            int(t * height) : int(np.ceil(b * height)),
            int(l * width) : int(np.ceil(r * width)),
        ] = 0
    return mask


def prepare(root, config):
    cv2.setNumThreads(1)
    m = pycolmap.Reconstruction(root / "solution")
    cams = sorted(m.images.values(), key=lambda i: i.name)
    frames = np.array([int(i.name[:-4]) for i in cams])
    pos = np.stack([i.projection_center() for i in cams])
    rot = np.stack([i.cam_from_world().rotation.matrix() for i in cams])
    camera = m.camera(cams[0].camera_id)
    width, height = camera.width, camera.height
    f, cx, cy, k = camera.params
    if not np.isfinite([f, cx, cy, k]).all() or f <= 0:
        raise ValueError("Invalid camera calibration")
    capture = json.loads((root / "capture.json").read_text())
    focus = np.array([capture["focus"][str(i)] for i in frames])
    basis = upright(root / "keys", cams, rot, camera)
    cloud = list(m.points3D.values())
    xyz = np.array([p.xyz for p in cloud])
    origin = np.median(pos, axis=0)
    # No known ruler. Set a typical camera-to-scene distance to 2.5 scene units.
    scale = 2.5 / max(0.00001, np.median(np.linalg.norm(xyz - origin, axis=-1)))
    points = (xyz - origin) @ basis.T * scale
    eyes = (pos - origin) @ basis.T * scale
    counts = np.array([i.num_points3D for i in cams])
    quality = focus / np.maximum(0.1, percentile_filter(focus, 65, size=9))
    eligible = (counts >= 24) & (quality > 0.48) & (focus > 5)
    jumps = np.linalg.norm(np.diff(eyes, axis=0), axis=1)
    eligible &= np.minimum(np.r_[0, jumps], np.r_[jumps, 0]) < max(
        0.55, np.median(jumps) * 6
    )
    good = np.flatnonzero(eligible)
    if len(good) < 10:
        raise ValueError(
            "Fewer than 10 supported sharp poses. Move more slowly or add texture."
        )
    masks = [
        [v[2:] for v in config.get("masks", []) if v[0] <= i <= v[1]] for i in frames
    ]
    candidates = [i for i in good[1:-1] if not masks[i]]
    nval = min(24, max(1, len(good) // 12), len(candidates))
    if not nval:
        raise ValueError("Leave some unobstructed frames for validation.")
    val = set(
        np.array(candidates)[
            np.linspace(0, len(candidates), 2 * nval + 1, dtype=int)[1::2]
        ]
    )
    dest = root / "train"
    (dest / "images").mkdir(parents=True)
    (dest / "masks").mkdir()
    F = f + max(0, k) * (np.hypot(width, height) / 2) ** 2 / f + 1.0
    K = np.array([[f, 0, cx - 0.5], [0, f, cy - 0.5], [0, 0, 1.0]])
    new = K.copy()
    new[0, 0] = new[1, 1] = F
    maps = cv2.initUndistortRectifyMap(
        K, np.array([k, 0.0, 0.0, 0.0]), None, new, (width, height), cv2.CV_16SC2
    )
    settings = dict(w=width, h=height, fl_x=F, fl_y=F, cx=cx, cy=cy)
    train = dict(settings, frames=[])
    test = dict(settings, frames=[])
    meta = {}
    for i in good:
        M = rot[i] @ basis.T
        transform = np.eye(4)
        transform[:3, :3] = M.T @ np.diag([1, -1, -1])
        transform[:3, 3] = eyes[i]
        name = cams[i].name
        (test if i in val else train)["frames"].append(
            dict(file_path="images/" + name, transform_matrix=transform.tolist())
        )
        meta[str(frames[i])] = dict(
            matrix=np.column_stack([M, -M @ eyes[i]]).tolist(),
            eye=eyes[i].tolist(),
            dir=M[2].tolist(),
            up=(-M[1]).tolist(),
            f=F,
            score=focus[i],
            obs=int(counts[i]),
            val=i in val,
            masks=masks[i],
            name=name,
        )

    def rectify(i):
        name = cams[i].name
        if masks[i]:
            mask = mask_for(meta[str(frames[i])], height, width)
            if not cv2.imwrite(str(dest / "masks" / (name[:-4] + ".png")), mask):
                raise IOError(name)
        raw = cv2.imread(str(root / "keys" / name))
        fixed = cv2.remap(
            raw, *maps, cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_REPLICATE
        )
        if not cv2.imwrite(
            str(dest / "images" / name),
            fixed,
            [
                cv2.IMWRITE_JPEG_QUALITY,
                98,
                cv2.IMWRITE_JPEG_SAMPLING_FACTOR,
                cv2.IMWRITE_JPEG_SAMPLING_FACTOR_444,
            ],
        ):
            raise IOError(name)

    with ThreadPoolExecutor(5) as pool:
        list(pool.map(rectify, good))
    for path, data in [
        (dest / "transforms.json", train),
        (dest / "transforms_val.json", test),
        (root / "meta.json", meta),
    ]:
        path.write_text(json.dumps(data))
    ok = (np.linalg.norm(points, axis=-1) < 30) & np.array(
        [p.error < 2.55 for p in cloud]
    )
    colors = np.array([p.color for p in cloud])
    data = np.empty(
        ok.sum(),
        dtype=[(x, "f4") for x in "xyz"]
        + [(x, "u1") for x in ["red", "green", "blue"]],
    )
    for name, col in zip(data.dtype.names, [*points[ok].T, *colors[ok].T]):
        data[name] = col
    if len(data) < 40:
        raise RuntimeError("Too few reliable landmarks for initialization")
    PlyData([PlyElement.describe(data, "vertex")], text=False).write(
        str(root / "seed.ply")
    )
    print(
        "Rectified",
        len(train["frames"]),
        "training +",
        len(test["frames"]),
        "validation frames from",
        len(cams),
        "registered views.",
        flush=True,
    )
