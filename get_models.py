"""Fetch specific snapshots. No inference ever needs network access."""

import hashlib
import json
import shutil
import subprocess
import sys
from pathlib import Path

BASE = Path(__file__).resolve().parent
MD = BASE / "models"
MD.mkdir(exist_ok=True)
SD = MD / "inpaint"
SHARP = MD / "sharp_2572gikvuh.pt"
SMALL = MD / "sharp-fp16.pt"


def sha(f):
    with f.open("rb") as s:
        return hashlib.file_digest(s, "sha256").hexdigest()


def fetch(url, path, size, digest=None):
    if (
        path.exists()
        and path.stat().st_size == size
        and (not digest or sha(path) == digest)
    ):
        return
    path.parent.mkdir(exist_ok=True, parents=True)
    part = path.with_suffix(path.suffix + ".download")
    if shutil.disk_usage(MD).free < size + 3 * 1024**3:
        raise SystemExit("Low disk space. Free some space before downloading weights.")
    print("Fetching", path.relative_to(BASE), flush=True)
    subprocess.run(["curl", "-fsSL", "--retry", "3", url, "-o", str(part)], check=True)
    if part.stat().st_size != size or (digest and sha(part) != digest):
        raise ValueError(f"Verification failed for {path.name}")
    part.replace(path)


def inpaint():
    metadata = json.loads((BASE / "engine/sd-metadata.json").read_text())
    for file in sorted(metadata["siblings"], key=lambda q: q["size"]):
        name = file["rfilename"]
        if (
            name.endswith(("fp16.safetensors", ".json", ".txt", ".md"))
            and name != "config.json"
        ):
            url = f"https://huggingface.co/{metadata['id']}/resolve/{metadata['sha']}/{name}"
            fetch(url, SD / name, file["size"], file.get("lfs", {}).get("sha256"))


def depth():
    fetch(
        "https://huggingface.co/depth-anything/Depth-Anything-V2-Small/resolve/main/depth_anything_v2_vits.pth",
        MD / "depth_anything_v2_vits.pth",
        99218434,
        "715fade13be8f229f8a70cc02066f656f2423a59effd0579197bbf57860e1378",
    )


def sharp():
    import torch

    if SMALL.exists():
        return
    fetch(
        "https://ml-site.cdn-apple.com/models/sharp/sharp_2572gikvuh.pt",
        SHARP,
        2809738232,
        "94211a75198c47f61fca7d739ba08a215418d8d398d48fddf023baccc24f073d",
    )
    # Store weights at lower precision only. Inference loads them into an fp32 network.
    state = torch.load(SHARP, map_location="cpu", weights_only=True)
    for name, t in state.items():
        if (
            t.dtype == torch.float32
            and t.numel() >= 4096
            and t.abs().max().item() < 65504
        ):
            state[name] = t.half()
    tmp = SMALL.with_suffix(".tmp")
    torch.save(state, tmp)
    del state
    check = torch.load(tmp, weights_only=True, map_location="cpu")
    print(len(check), "tensors read back")
    tmp.replace(SMALL)
    # The only file removed is the redundant original fetched by this installer.
    SHARP.unlink()


if __name__ == "__main__":
    for part in sys.argv[1:] or ["depth", "sharp", "inpaint"]:
        {"depth": depth, "sharp": sharp, "inpaint": inpaint}[part]()
