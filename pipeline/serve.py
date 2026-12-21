"""Serve only selected player files. The camera source, weights and logs remain private."""

import mimetypes
import re
import shutil
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

BASE = Path(__file__).resolve().parents[1]
PLAYER = BASE / "player"
N = BASE / "node_modules"
LIBS = {
    "three.js": N / "three/build/three.module.js",
    "three.core.js": N / "three/build/three.core.js",
    "Pass.js": N / "three/examples/jsm/postprocessing/Pass.js",
    "spark.js": N / "@sparkjsdev/spark/dist/spark.module.min.js",
}
STATIC = {
    "index.html",
    "proof.html",
    "renderer.js",
    "assets.js",
    "assembly.js",
    "lens.js",
    "viewer.js",
    "viewer.css",
    "iris.svg",
}


def server(root, port=0):
    class Viewer(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            if self.headers.get("Host") != f"127.0.0.1:{self.server.server_port}":
                return self.send_error(403)
            req = urlsplit(self.path).path[1:] or "index.html"
            if req in LIBS:
                p = LIBS[req]
            elif req in STATIC:
                p = PLAYER / req
            elif req in {"process/sparse.bin", "process/dense.bin"}:
                p = root / req
            elif req == "room.ply":
                p = root / "Scene.ply"
            elif req in {"shots.js", "model.json", "sources.json"} or re.fullmatch(
                r"(?:cuts/[0-7]\.jpg|detail/\d+\.(?:bin|jpg))", req
            ):
                p = root / req
            else:
                return self.send_error(404)
            if (
                not p.is_file()
                or p.is_symlink()
                or not any(p.resolve().is_relative_to(x) for x in (root, BASE))
            ):
                return self.send_error(404)
            self.send_response(200)
            self.send_header(
                "Content-Type",
                mimetypes.guess_type(p.name)[0] or "application/octet-stream",
            )
            self.send_header("Content-Length", str(p.stat().st_size))
            self.send_header("Cross-Origin-Resource-Policy", "same-origin")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            try:
                with p.open("rb") as f:
                    shutil.copyfileobj(f, self.wfile, 524288)
            except (BrokenPipeError, ConnectionResetError):
                pass

    return ThreadingHTTPServer(("127.0.0.1", port), Viewer)
