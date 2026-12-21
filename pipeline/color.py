"""Write consistent Rec.709 signalling without re-encoding audio or video."""

import json
import subprocess
import sys
from pathlib import Path


def inspect(path):
    return json.loads(
        subprocess.check_output(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "stream=codec_name,nb_frames,width,height,duration,color_primaries,color_space,color_transfer,color_range",
                "-of",
                "json",
                str(path),
            ]
        )
    )["streams"]


def tag(file):
    p = Path(file)
    original = inspect(p)
    assert original[0]["codec_name"] == "h264"
    q = p.with_suffix(".colour.mp4")
    subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-nostdin",
            "-y",
            "-i",
            str(p),
            "-map",
            "0",
            "-c",
            "copy",
            "-bsf:v",
            "h264_metadata=video_full_range_flag=0:colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1",
            "-color_primaries",
            "bt709",
            "-color_trc",
            "bt709",
            "-colorspace",
            "bt709",
            "-movflags",
            "+faststart+write_colr",
            str(q),
        ],
        check=True,
    )
    after = inspect(q)
    assert all(
        after[0][q] == "bt709"
        for q in ["color_space", "color_transfer", "color_primaries"]
    )
    assert len(original) == len(after)
    for a, b in zip(original, after):
        assert all(
            a.get(k) == b.get(k) for k in ["codec_name", "nb_frames", "width", "height"]
        )
        assert abs(float(a["duration"]) - float(b["duration"])) < 0.022
    q.replace(p)
    print(
        file,
        after[0]["width"],
        after[0]["height"],
        after[0]["nb_frames"],
        "Rec.709",
        flush=True,
    )


if __name__ == "__main__":
    for f in sys.argv[1:]:
        tag(f)
