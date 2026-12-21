"""Exercise a disposable calibration project, entirely from generated inputs."""

import argparse
import json
import subprocess
import sys
import tempfile
from pathlib import Path

BASE = Path(__file__).resolve().parents[1]


def run(script, *args):
    subprocess.run([sys.executable, BASE / script, *args], cwd=BASE, check=True)


def check(root, portrait):
    name = "portrait" if portrait else "landscape"
    path = root / name
    source = root / (name + ".mp4")
    run("tests/fixture.py", source, *(["--portrait"] if portrait else []))
    run("splatlab.py", "scan", source, "--out", path, "--preset", "test")
    s = json.loads((path / "quality.json").read_text())
    assert s["count"] > 0 and s["validation"] > 0 and len(s["metrics"]) == 2
    assert len(json.loads((path / "shots.json").read_text())) == 8
    for file in ["Scene.spz", "Scene.ply", "Tour.mp4", "Share.html", "Cover.jpg"]:
        assert (path / file).stat().st_size > 1024
    if (path / "Scene.blend").is_file():
        run("splatlab.py", "blend", path, "--verify")
    subprocess.run(["node", BASE / "tests/player.mjs", path], check=True)
    return path


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--both",
        action="store_true",
        help="include a portrait scan and the transition renderer",
    )
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="splatlab test ") as work:
        root = Path(work)
        a = check(root, False)
        run("splatlab.py", "process", a, "--width", "640", "--seconds", "3")
        assert (a / "Process.mp4").stat().st_size > 1024
        if args.both:
            b = check(root, True)
            run(
                "splatlab.py",
                "melt",
                a,
                b,
                "--width",
                "640",
                "--seconds",
                "2",
                "--out",
                root / "melt",
            )
            assert (root / "melt/Melt.mp4").stat().st_size > 1024
    print("Smoke test passed")
