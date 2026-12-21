"""Package a self-contained, network-free WebGL viewer with the selected scene."""

import base64
import html
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent
LIB = ROOT / "node_modules"
MODULES = {
    "three/core": "three/build/three.core.js",
    "three": "three/build/three.module.js",
    "three/addons/postprocessing/Pass.js": "three/examples/jsm/postprocessing/Pass.js",
    "spark": "@sparkjsdev/spark/dist/spark.module.min.js",
}


def enc(raw):
    return base64.b64encode(raw).decode("ascii")


def viewer(path):
    source = path / "scene.spz"
    if not source.exists():
        tmp = path / "temp.spz"
        subprocess.run(
            [
                str(LIB / ".bin/splat-transform"),
                "-q",
                "-w",
                "--spz-version",
                "3",
                str(path / "scene.ply"),
                str(tmp),
            ],
            check=True,
            timeout=160,
        )
        tmp.replace(source)
    data = json.loads((path / "scene.json").read_text())
    meta = {k: data[k] for k in ("pano", "width", "height", "center", "near", "focal")}
    modules = {
        name: enc((LIB / file).read_bytes().replace(b"./three.core.js", b"three/core"))
        for name, file in MODULES.items()
    }
    terms = "\n".join(
        (LIB / name / "LICENSE").read_text() for name in ("three", "@sparkjsdev/spark")
    )
    doc = (
        (ROOT / "web/offline.html")
        .read_text()
        .replace("@@MODULES@@", json.dumps(modules))
        .replace("@@META@@", json.dumps(meta))
        .replace("@@LICENSE@@", html.escape(terms))
        .replace("@@CONTENT@@", enc(source.read_bytes()))
        .replace("@@TITLE@@", html.escape(data["name"]))
    )
    tmp = path / "temp.html"
    tmp.write_text(doc)
    tmp.replace(path / "viewer.html")
