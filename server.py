"""Photo Lab. Serve local tools and generated scenes on loopback."""

import json
import mimetypes
import os
import re
import secrets
import shutil
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

BASE = Path(__file__).resolve().parent
SC = BASE / "scenes"
PORT = int(os.environ.get("SPLAT_PORT", "8769"))
HOST = f"127.0.0.1:{PORT}"
os.environ["PATH"] = "/opt/homebrew/bin:/usr/local/bin:" + os.environ.get("PATH", "")
FILES = {
    "/": "web/lab.html",
    "/lab": "web/lab.html",
    "/lab.js": "web/lab.js",
    "/lab.css": "web/lab.css",
    "/addons/postprocessing/Pass.js": "node_modules/three/examples/jsm/postprocessing/Pass.js",
    "/three.js": "node_modules/three/build/three.module.js",
    "/three.core.js": "node_modules/three/build/three.core.js",
    "/spark.js": "node_modules/@sparkjsdev/spark/dist/spark.module.min.js",
    "/guide": "web/guide.html",
    "/model-license": "engine/ml-sharp/LICENSE_MODEL",
}
JOBS = {}
BUSY = threading.Lock()
NAME = r"[a-z0-9-]{1,48}"
TYPES = ("photo", "sharp", "panorama", "imagine")


def info():
    result = []
    for path in SC.glob("*/scene.json"):
        if not re.fullmatch(NAME, path.parent.name) or path.parent.is_symlink():
            continue
        try:
            result.append(json.loads(path.read_text()))
        except (OSError, ValueError):
            pass
    return sorted(result, key=lambda s: -s["created"])


def job(jobid, src, cmd):
    data = JOBS[jobid]
    errors = []
    try:
        with subprocess.Popen(
            cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, cwd=BASE
        ) as p:
            for line in p.stdout:
                if line.startswith("STEP "):
                    data["step"] = line[5:].strip()
                elif line.strip():
                    errors.append(line.strip())
            p.wait()
        if p.returncode != 0:
            raise RuntimeError(
                errors[-1][:260] if errors else "Insufficient memory. Try Photo mode."
            )
        data.update(done=True, step="Ready")
    except Exception as exc:
        data.update(error=str(exc))
        path = SC / jobid
        if path.is_dir() and not (path / "scene.json").exists():
            for f in path.iterdir():
                if f.is_file():
                    f.unlink()
            path.rmdir()
    finally:
        src.unlink(missing_ok=True)
        BUSY.release()


class Handler(BaseHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        super().end_headers()

    def send_json(self, data, code=200):
        raw = json.dumps(data).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def file(self, path, attachment=False):
        if (
            not path.is_file()
            or path.is_symlink()
            or BASE not in path.resolve().parents
        ):
            return self.send_error(404)
        mimetype = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        if path.name == "LICENSE_MODEL":
            mimetype = "text/plain"
        self.send_response(200)
        self.send_header("Content-Type", mimetype)
        if attachment:
            self.send_header(
                "Content-Disposition", f'attachment; filename="{path.name}"'
            )
        self.send_header("Content-Length", str(path.stat().st_size))
        self.end_headers()
        try:
            with path.open("rb") as f:
                shutil.copyfileobj(f, self.wfile, 256 * 1024)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_GET(self):
        if self.headers.get("Host") != HOST:
            return self.send_error(403)
        url = urlsplit(self.path)
        route = url.path
        if route in FILES:
            return self.file(BASE / FILES[route])
        if route == "/health":
            return self.send_json({"service": "splatlab", "busy": BUSY.locked()})
        if route == "/library":
            return self.send_json(
                dict(
                    scenes=info(), free=round(shutil.disk_usage(BASE).free / 1024**3, 1)
                )
            )
        match = re.fullmatch(r"/jobs/([0-9a-f]{12})", route)
        if match:
            return self.send_json(JOBS.get(match[1], {"error": "Job not found"}))
        match = re.fullmatch(
            r"/scenes/("
            + NAME
            + r")/(scene\.ply|scene\.spz|input\.jpg|cover\.jpg|panorama\.jpg|depth\.png|scene\.json|motion\.mp4|viewer\.html)",
            route,
        )
        if match:
            return self.file(SC / match[1] / match[2], url.query == "download")
        self.send_error(404)

    def do_POST(self):
        if (
            self.headers.get("Host") != HOST
            or self.headers.get("Origin") != "http://" + HOST
            or self.headers.get("X-Studio") != "1"
        ):
            return self.send_error(403)
        try:
            url = urlsplit(self.path)
            args = {k: v[0] for k, v in parse_qs(url.query).items()}
            n = int(self.headers.get("Content-Length", 0))
            if url.path == "/build":
                mode = args.get("mode", "photo")
                if mode not in TYPES or not 30 < n <= 52 * 1024**2:
                    raise ValueError("Choose a photo of up to 52 MB.")
                if (
                    shutil.disk_usage(BASE).free
                    < (5 if mode in ("sharp", "imagine") else 2) * 1024**3
                ):
                    raise ValueError("Free more space before running this model.")
                required = {
                    "photo": "depth_anything_v2_vits.pth",
                    "panorama": "depth_anything_v2_vits.pth",
                    "sharp": "sharp-fp16.pt",
                    "imagine": "inpaint/model_index.json",
                }
                if not (BASE / "models" / required[mode]).is_file():
                    install = "photo" if mode == "panorama" else mode
                    raise ValueError(
                        "Install this mode first with ./setup.command " + install
                    )
                if not BUSY.acquire(False):
                    raise ValueError("A scene is already being built.")
                jid = secrets.token_hex(6)
                src = BASE / ("." + jid + ".source")
                try:
                    src.write_bytes(self.rfile.read(n))
                    cmd = [
                        sys.executable,
                        "-u",
                        "scene.py",
                        str(src),
                        "--mode",
                        mode,
                        "--name=" + args.get("name", "Untitled")[:75],
                        "--out",
                        str(SC / jid),
                        "--prompt=" + args.get("prompt", "")[:360],
                        "--seed",
                        str(int(args.get("seed", "42")) % 2147483647),
                    ]
                    if args.get("enhance") == "1":
                        cmd.append("--enhance")
                    JOBS[jid] = dict(step="Starting the local engine", done=False)
                    threading.Thread(
                        target=job, args=(jid, src, cmd), daemon=True
                    ).start()
                except Exception:
                    src.unlink(missing_ok=True)
                    BUSY.release()
                    raise
                return self.send_json(dict(id=jid))
            if url.path == "/quit":
                if BUSY.locked():
                    raise ValueError("Wait for the current job to finish.")
                self.send_json({"ok": True})
                threading.Thread(target=self.server.shutdown).start()
                return
            sid = args.get("id", "")
            if not re.fullmatch(NAME, sid) or not (SC / sid / "scene.json").is_file():
                raise ValueError("Unknown scene")
            path = SC / sid
            if url.path == "/reveal":
                subprocess.run(["/usr/bin/open", str(path)], check=True)
                return self.send_json({"ok": True})
            if url.path not in ["/video", "/spz", "/html"]:
                return self.send_error(404)
            if not BUSY.acquire(False):
                raise ValueError("Wait for the current job to finish.")
            try:
                if shutil.disk_usage(BASE).free < 1.5 * 1024**3:
                    raise ValueError("Low disk space")
                if url.path == "/video":
                    if not 10 < n < 200 * 1024**2:
                        raise ValueError("Movie too large")
                    tmp = path / "encoding.mp4"
                    subprocess.run(
                        [
                            "ffmpeg",
                            "-loglevel",
                            "error",
                            "-y",
                            "-f",
                            "mjpeg",
                            "-framerate",
                            "24",
                            "-i",
                            "pipe:0",
                            "-an",
                            "-c:v",
                            "libx264",
                            "-preset",
                            "veryfast",
                            "-crf",
                            "17",
                            "-pix_fmt",
                            "yuv420p",
                            "-movflags",
                            "+faststart",
                            str(tmp),
                        ],
                        input=self.rfile.read(n),
                        check=True,
                        timeout=180,
                    )
                    tmp.replace(path / "motion.mp4")
                else:
                    ext = "spz" if url.path == "/spz" else "html"
                    target = path / ("scene.spz" if ext == "spz" else "viewer.html")
                    if not target.exists():
                        cmd = [
                            str(BASE / "node_modules/.bin/splat-transform"),
                            "-q",
                            "-w",
                            "--spz-version",
                            "3",
                            str(path / "scene.ply"),
                        ]
                        if ext == "html":
                            from share import viewer

                            viewer(path)
                        else:
                            subprocess.run(
                                cmd + [str(path / "temp.spz")], check=True, timeout=150
                            )
                            (path / "temp.spz").replace(target)
                return self.send_json({"ok": True})
            finally:
                BUSY.release()
        except Exception as exc:
            return self.send_json({"error": str(exc)[:380]}, 400)


if __name__ == "__main__":
    os.umask(0o077)
    SC.mkdir(exist_ok=True)
    app = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print("http://" + HOST, flush=True)
    if "--open" in sys.argv:
        subprocess.Popen(["open", "-a", "Google Chrome", "http://" + HOST + "/"])
    app.serve_forever()
