"""Build one offline, portable document. No server, paths or links to private files."""

import json
import re
from base64 import b64encode
from pathlib import Path

import cv2
import numpy as np

BASE = Path(__file__).resolve().parents[1]
W = BASE / "player"
N = BASE / "node_modules"


def compact(o):
    return json.dumps(o, separators=(",", ":"), ensure_ascii=True).replace(
        "<", r"\u003c"
    )


def b64(data):
    return b64encode(data).decode("ascii")


def fileurl(data, kind="jpeg"):
    return "data:image/" + kind + ";base64," + b64(data)


def jpg(p, w, q):
    a = cv2.imread(str(p))
    if a.shape[1] != w:
        a = cv2.resize(
            a, (w, round(a.shape[0] * w / a.shape[1])), interpolation=cv2.INTER_AREA
        )
    return cv2.imencode(".jpg", a, [1, q])[1].tobytes()


def representative(views):
    poses = json.loads(Path("shots.json").read_text())
    weights = {v["k"]: 0 for v in views}
    p, d, u = [np.array([v[key] for v in views]) for key in ("eye", "dir", "up")]
    scores = np.clip(
        np.power(np.array([v["score"] for v in views]) / 123, 0.26), 0.73, 1.26
    )
    for shot in poses:
        for frame in np.linspace(0, len(shot) - 1, 7, dtype=int):
            a = shot[frame]
            dist = np.linalg.norm(a["eye"] - p, axis=-1)
            cs = d @ a["dir"] / np.linalg.norm(a["dir"])
            rank = (
                np.clip((1.22 - dist) * 1.32, 0, 1)
                * np.clip((cs - 0.01) * 2.45, 0, 1)
                * (0.41 + 0.59 * cs**2)
                * scores
                / (0.115 + dist)
            )
            picked = []
            for i in np.argsort(-rank):
                if not rank[i]:
                    continue
                if any(
                    d[j] @ d[i] > 0.968
                    and np.linalg.norm(p[j] - p[i]) < 0.13
                    and abs(u[j] @ u[i]) > 0.95
                    for j in picked
                ):
                    continue
                weights[views[i]["k"]] += 1 / (len(picked) + 1)
                picked.append(i)
                if len(picked) >= 8:
                    break
    # Farthest camera sampling gives the free walk coverage outside those eight paths.
    order = sorted(
        (i for i, v in enumerate(views) if weights[v["k"]]),
        key=lambda i: -weights[views[i]["k"]],
    )
    order = order[:36] or [int(scores.argmax())]
    while len(order) < min(48, len(views)):
        distances = (
            np.linalg.norm(p[:, None] - p[order], axis=2)
            + 0.4 * np.maximum(1 - d @ d[order].T, 0)
        ).min(axis=1)
        distances[order] = -1
        order.append(int(np.argmax(distances * scores)))
    return [views[i] for i in order]


scene = json.loads(Path("sources.json").read_text())
best = representative(scene["views"])
h, w = scene["height"], scene["width"]
scene.update(width=(w + 1) // 2, height=(h + 1) // 2, views=[])
files = {
    "/room.spz": Path("Scene.spz").read_bytes(),
    "/walk.mp4": Path("Tour.mp4").read_bytes(),
}
for i in range(8):
    files[f"/cuts/{i}.jpg"] = Path(f"cuts/{i}.jpg").read_bytes()
total = sum(map(len, files.values()))
for j, v in enumerate(best):
    k = v["k"]
    stem = "/detail/" + str(k)
    width = scene["imageWidth"]
    height = scene["imageHeight"]
    scaled = round(width * min(1, (1728 if j < 16 else 1344) / max(width, height)))
    photo = jpg(Path(f"detail/{k}.jpg"), scaled, 92 if j < 16 else 87)
    grid = (
        np.fromfile(Path(f"detail/{k}.bin"), "<u2")
        .reshape(h, w, 2)[::2, ::2]
        .copy()
        .tobytes()
    )
    total += len(photo) + len(grid)
    scene["views"].append(v)
    files[stem + ".bin"] = grid
    files[stem + ".jpg"] = photo
print("Selected", len(scene["views"]), "local depth cameras,", total, "bytes of media")
index = (W / "index.html").read_text()
seconds = round(len(json.loads(Path("shots.json").read_text())[0]) / 3)
intro = (
    (W / "guest.html").read_text().replace("0:28", f"{seconds // 60}:{seconds % 60:02}")
)
css = ((W / "viewer.css").read_text() + (W / "guest.css").read_text()).replace(
    "COVER", fileurl(Path("Cover.jpg").read_bytes())
)
csp = """<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; object-src 'none'; connect-src blob: data:; media-src blob: data:; img-src blob: data:; style-src 'unsafe-inline'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; worker-src blob: data:; form-action 'none'">"""
index = index.replace('<meta charset="utf-8">', '<meta charset="utf-8">' + csp)
index = re.sub('<script type="importmap">.*?</script>', "", index)
index = index.replace(
    '<link rel="stylesheet" href="/viewer.css">', "<style>" + css + "</style>"
)
index = index.split('<script type="module"')[0] + intro
index = (
    index.replace("/iris.svg", fileurl((W / "iris.svg").read_bytes(), "svg+xml"))
    .replace("Back to the opening view", "Back to menu")
    .replace("Reset view (R)", "Back to menu")
)
modules = []


def mod(name, src, imports=()):
    if isinstance(src, Path):
        src = src.read_text()
    modules.append((name, src, imports))


mod("./three.core.js", N / "three/build/three.core.js")
mod("three", N / "three/build/three.module.js", ["./three.core.js"])
mod(
    "three/addons/postprocessing/Pass.js",
    N / "three/examples/jsm/postprocessing/Pass.js",
    ["three"],
)
mod(
    "spark",
    N / "@sparkjsdev/spark/dist/spark.module.min.js",
    ["three", "three/addons/postprocessing/Pass.js"],
)
mod("./shots.js", Path("shots.js"))
mod("./assets.js", W / "assets.js")
mod("./lens.js", W / "lens.js", ["three", "./assets.js"])
mod("./renderer.js", W / "renderer.js", ["three", "spark", "./lens.js", "./assets.js"])
mod("viewer", W / "viewer.js", ["three", "./renderer.js", "./shots.js", "./assets.js"])
payload = dict(sources=scene, model=json.loads(Path("model.json").read_text()))
licenses = {n: (N / n / "LICENSE").read_text() for n in ["three", "@sparkjsdev/spark"]}
target = Path("Share.html")
with target.with_suffix(".partial").open("w") as out:
    out.write(index)
    out.write(
        '<script type="application/json" id="capture-data">'
        + compact(payload)
        + "</script>\n"
    )
    out.write(
        '<script type="application/json" id="licenses">'
        + compact(licenses)
        + "</script>\n"
    )
    out.write(
        '<script type="application/json" id="package">'
        + compact(modules)
        + "</script>\n"
    )
    for key, data in files.items():
        out.write(
            '<script type="application/octet-stream" id="embed'
            + key
            + '">'
            + b64(data)
            + "</script>\n"
        )
    out.write("<script>" + (W / "guest.js").read_text() + "</script></body></html>")
target.with_suffix(".partial").replace(target)
print(target, target.stat().st_size, "bytes")
