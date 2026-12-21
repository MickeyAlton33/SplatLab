"""Run SplatLab locally. Each new scan or transition gets a fresh directory."""

import argparse
import json
import os
import shutil
import subprocess
import sys
import threading
import webbrowser
from datetime import datetime
from pathlib import Path

from pipeline.color import tag
from pipeline.serve import BASE, server

PRESETS = {
    "test": dict(
        warm=480,
        fine=864,
        checks=2,
        edge=960,
        fps=6,
        limit=48,
        splats=160000,
        detail=18,
        frames=12,
        width=960,
    ),
    "draft": dict(
        warm=1200,
        fine=3600,
        checks=4,
        edge=1440,
        fps=4,
        limit=450,
        splats=1200000,
        detail=64,
        frames=48,
        width=1440,
    ),
    "hq": dict(
        warm=4200,
        fine=14400,
        checks=8,
        edge=1920,
        fps=6,
        limit=900,
        splats=2580000,
        detail=220,
        frames=84,
        width=1920,
    ),
}
BLENDER = os.environ.get("BLENDER", "/Applications/Blender.app/Contents/MacOS/Blender")


def new_folder(path, kind):
    out = path or (
        BASE / "runs" / (kind + "-" + datetime.now().strftime("%Y%m%d-%H%M%S"))
    )
    out = out.expanduser().resolve()
    if out.exists():
        raise ValueError(f"Choose a new output folder. {out} already exists.")
    out.mkdir(parents=True)
    print("Output folder:", out, flush=True)
    return out


def run(command, root):
    subprocess.run(command, cwd=root, check=True)


def native(source, dest):
    run(
        [
            "clang++",
            "-std=c++17",
            "-O3",
            "-ffast-math",
            "-mcpu=native",
            "-dynamiclib",
            BASE / source,
            "-o",
            dest,
        ],
        dest.parent,
    )


def blend(root, verify=False):
    if not shutil.which(BLENDER):
        raise FileNotFoundError(
            "Blender 5.3 or newer is required. Set BLENDER to its executable."
        )
    target = root / "Scene.blend"
    if target.exists() and not verify:
        raise ValueError("Move the existing Scene.blend before exporting again.")
    args = [BLENDER, "--background", "--factory-startup"]
    if verify:
        args.append(target)
    run(
        [
            *args,
            "--python-exit-code",
            "1",
            "--python",
            BASE / "pipeline/blender.py",
            "--",
            root,
            *(["verify"] if verify else []),
        ],
        root,
    )


def record(root, frames, width, name):
    with server(root) as s:
        threading.Thread(target=s.serve_forever, daemon=True).start()
        try:
            run(
                [
                    "node",
                    BASE / "pipeline/render.mjs",
                    str(s.server_port),
                    str(frames),
                    str(width),
                    name,
                ],
                root,
            )
        finally:
            s.shutdown()
    tag(root / (name + ".mp4"))


def finish(root, cfg, skip):
    from pipeline.tour import design

    if not (root / "Scene.ply").is_file():
        raise ValueError("Missing a trained Scene.ply")
    print("Measuring depth and detail", flush=True)
    native("native/depth.cpp", root / "depth.dylib")
    subprocess.run(
        [sys.executable, "-m", "pipeline.relief", "Scene.ply", str(cfg["detail"])],
        cwd=root,
        env=dict(os.environ, PYTHONPATH=str(BASE)),
        check=True,
    )
    design(root, cfg["frames"])
    print("Rendering tour", flush=True)
    record(root, 8 * cfg["frames"], cfg["width"], "Tour")
    run([sys.executable, BASE / "pipeline/bundle.py"], root)
    if skip:
        return
    if (root / "Scene.blend").exists():
        print("Keeping the existing Blender project.")
    elif shutil.which(BLENDER):
        blend(root)
    else:
        print(
            "Blender missing. Install Blender 5.3+ and run the blend command to add Scene.blend."
        )


def positive(n):
    n = int(n)
    if n < 1:
        raise argparse.ArgumentTypeError("Specify a positive integer.")
    return n


def rect(text):
    try:
        first, last, *xy = text.split(",")
        first, last = int(first), int(last)
        l, t, r, b = map(float, xy)
        if 0 <= first <= last and 0 <= l < r <= 1 and 0 <= t < b <= 1:
            return [first, last, l, t, r, b]
    except ValueError:
        pass
    raise argparse.ArgumentTypeError(
        "Expected FIRST,LAST,LEFT,TOP,RIGHT,BOTTOM with normalized coordinates."
    )


def main():
    os.umask(0o077)
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest="action", required=True)
    scan = sub.add_parser("scan", help="reconstruct a single video")
    scan.add_argument("clip", type=Path)
    scan.add_argument("--out", type=Path, help="a new project directory")
    scan.add_argument("--preset", choices=PRESETS, default="hq")
    scan.add_argument(
        "--edge", type=positive, help="maximum training image long edge, up to 3840"
    )
    scan.add_argument("--fps", type=positive, help="target sharp frames per second")
    scan.add_argument("--limit", type=positive, help="target total selected view limit")
    scan.add_argument(
        "--mask",
        type=rect,
        action="append",
        default=[],
        help="exclude FIRST,LAST,LEFT,TOP,RIGHT,BOTTOM from training",
    )
    post = sub.add_parser(
        "finish",
        help="regenerate detail, camera path, movie and offline file for a trained scan",
    )
    view = sub.add_parser("serve", help="open the local full quality viewer")
    view.add_argument(
        "--port", type=int, default=0, help="default uses any free local port"
    )
    export = sub.add_parser(
        "blend", help="export a Blender project from an existing scan"
    )
    export.add_argument(
        "--verify",
        action="store_true",
        help="reopen the existing file and check camera and point counts",
    )
    package = sub.add_parser("bundle", help="rebuild the offline file")
    process = sub.add_parser(
        "process",
        help="render a silent reconstruction film from actual views and points",
    )
    process.add_argument("--seconds", type=positive, default=18)
    for cmd in (post, view, export, package, process):
        cmd.add_argument("root", type=Path)
    for cmd in (scan, post):
        cmd.add_argument("--no-blender", action="store_true")
    melt = sub.add_parser("melt", help="render a transition between two scans")
    melt.add_argument("first", type=Path)
    melt.add_argument("second", type=Path)
    melt.add_argument("--shots", type=int, nargs=2, choices=range(1, 9), default=[1, 1])
    melt.add_argument("--seconds", type=positive, default=20)
    melt.add_argument("--out", type=Path)
    for cmd in (scan, post, melt, process):
        cmd.add_argument("--width", type=positive, help="movie width, multiple of 32")
    args = p.parse_args()
    width = getattr(args, "width", None)
    if width and (width % 32 or not 320 <= width <= 3840):
        p.error("--width must be 320 to 3840, divisible by 32")
    if args.action == "scan":
        from pipeline import calibrate, capture, train

        src = args.clip.expanduser().resolve(strict=True)
        if not src.is_file():
            p.error("Choose a video file.")
        cfg = dict(PRESETS[args.preset], masks=args.mask)
        for key in ("edge", "fps", "limit", "width"):
            if getattr(args, key):
                cfg[key] = getattr(args, key)
        if not 320 <= cfg["edge"] <= 3840 or cfg["limit"] < 10:
            p.error("Use an edge from 320 to 3840 and a limit of at least 10.")
        if not shutil.which(os.getenv("BRUSH_CLI", str(BASE / "engine/brush-cli"))):
            p.error("Run setup.command or set BRUSH_CLI.")
        root = new_folder(args.out, "scan")
        (root / "settings.json").write_text(json.dumps(cfg, indent=2))
        os.chdir(root)
        capture.frames(src, root, cfg)
        capture.register(root)
        calibrate.prepare(root, cfg)
        train.fit(root, cfg)
        finish(root, cfg, args.no_blender)
    elif args.action == "melt":
        from motion.transition import movie

        sources = [
            p.expanduser().resolve(strict=True) for p in (args.first, args.second)
        ]
        root = new_folder(args.out, "melt")
        native("motion/flow.cpp", root / "flow.dylib")
        os.chdir(root)
        movie(sources, args.shots, args.seconds, width or 1920)
        tag(root / "Melt.mp4")
    else:
        root = args.root.expanduser().resolve(strict=True)
        if args.action == "blend":
            blend(root, args.verify)
        elif args.action == "bundle":
            run([sys.executable, BASE / "pipeline/bundle.py"], root)
        elif args.action == "finish":
            cfg = json.loads((root / "settings.json").read_text())
            if width:
                cfg["width"] = width
            finish(root, cfg, args.no_blender)
        elif args.action == "process":
            from motion.process import samples

            samples(root)
            record(root, args.seconds * 24, width or 1920, "Process")
        elif args.action == "serve":
            if not (root / "shots.js").is_file():
                p.error("Run finish first.")
            with server(root, args.port) as s:
                url = f"http://127.0.0.1:{s.server_port}/"
                print(url, "  Press Ctrl+C to stop.", flush=True)
                webbrowser.open(url)
                s.serve_forever()
    print("Ready:", root, flush=True)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        raise SystemExit(130)
