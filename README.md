# SplatLab

Turn a continuous phone video into a walkable Gaussian scene on an Apple Silicon Mac. The same command exports a Blender project, a silent camera tour and a self-contained HTML file. A separate photo tool adds parallax to single images and panoramas.

This repository contains the tools and a procedural test generator. Supply your own footage. Processing happens on your Mac.

## First scan

Install the Xcode Command Line Tools, Homebrew, Google Chrome and [Blender 5.3 or newer](https://www.blender.org/download/releases/5-3/). Blender is optional if you only want the viewer and movie. Chrome needs hardware acceleration and WebGL 2.

From a checkout, install the remaining tools and run setup.

```sh
brew install uv node ffmpeg rustup
export PATH="$(brew --prefix rustup)/bin:$PATH"
./setup.command
```

Setup creates a Python 3.12 environment, installs the pinned JavaScript dependencies and builds [Brush](https://github.com/ArthurBrussee/brush/tree/28ee6eef8a2af35cafdfc78850bf7799a604bf1c) with Rust 1.99.0. The first build takes several minutes and needs disk space for temporary files. If you have already built that revision, set `BRUSH_CLI` to its absolute executable path for setup and scans. For a nonstandard Blender installation, set `BLENDER` to the full path of the Blender executable.

**Double-click `Scan a movie.command`** and select one continuous video. It runs the high-quality preset and opens the result folder in Finder. For a faster first pass, use Terminal.

```sh
source .venv/bin/activate
python splatlab.py scan /path/to/video.mp4 --preset draft --out runs/first
python splatlab.py serve runs/first
```

Choose a new folder for each scan. With no `--out` argument, the command creates a timestamped directory under `runs/`. Keep the project folder if you want to render again. A full run can occupy tens of gigabytes because it retains rectified photos, intermediate checkpoints and evaluation renders.

## Capture for detail

- Move the camera sideways as well as forward. Show the same surfaces from several angles. Slowly circle an object or walk a loop through a space.
- Use one lens, avoid cuts and zoom changes, and keep exposure steady. Hold the camera upright and level. Both portrait and landscape videos work.
- Spend time on wide passes, then approach fine details while keeping some of the wider scene visible. Return to the starting position to help close the camera path.
- Keep people and moving objects out of a static scan. Mirrors, reflections, blank walls and motion blur are difficult. A high-resolution recording still needs parallax and overlap.
- Prefer a short draft before an expensive run. The software estimates relative scale. It cannot recover reliable measurements or the backs of surfaces the camera never saw.

## Quality settings

| Preset | Long edge | Target views per second | View budget | Warm-up + refinement | Splat budget | Detail cameras | Movie |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `test` | 960 | 6 | 48 | 480 + 864 | 160,000 | 18 | 960 × 540, 4 s |
| `draft` | 1440 | 4 | 450 | 1,200 + 3,600 | 1,200,000 | 64 | 1440 × 810, 16 s |
| `hq` (default) | 1920 | 6 | 900 | 4,200 + 14,400 | 2,580,000 | 220 | 1920 × 1080, 28 s |

`--edge` controls the maximum training image dimension. `--width` controls the 16∶9 movie output in multiples of 32. Both support up to 3840 pixels. Training keeps the source resolution when it is smaller than the requested edge. Raising the movie width increases render resolution. Newly visible detail depends on the source and the learned scene. Large settings can exhaust unified memory. Try fewer frames or a lower edge if that happens.

```sh
python splatlab.py scan /path/to/video.mp4 --edge 2560 --width 2560 --fps 5 --limit 700 --out runs/full
```

For intermittent obstructions use `--mask FIRST,LAST,LEFT,TOP,RIGHT,BOTTOM`. Frame numbers refer to the zero-based source sequence, inclusive. Rectangle coordinates are fractions of the oriented, rectified frame. For example, `--mask 0,40,0,0.85,0.1,1` ignores the bottom-left corner on the first 41 frames during training and detail recovery. Repeat for additional rectangles. Leave some frames unobstructed for validation. **Masks do not redact private content.** The original frames remain in the project.

## Outputs

| File | Purpose |
| --- | --- |
| `Scene.ply` | Full Gaussian field, Z up, with second-order spherical harmonics |
| `Scene.spz` | Compressed scene for compatible players |
| `Scene.blend` | Native Gaussian point cloud and eight animated cameras at 24 fps, when Blender is installed |
| `Tour.mp4` and `Cover.jpg` | Silent H.264 movie and still from the enhanced renderer |
| `Share.html` | Self-contained player with the tour, compressed splats and up to 48 depth-tested photo views |
| `quality.json` | Point count, train and validation sizes, per-checkpoint scores and selected step |
| `shots.json` | Eight camera paths sampled from the reconstruction |

Open `Share.html` directly in desktop Chrome. It works without a server or internet connection. **Anyone with the file can extract its images, scene and movie.** Review the entire scene before sharing it. Sending only the MP4 limits the recipient to the chosen views.

The full player uses more detail cameras than the portable file on large scans. Run `python splatlab.py serve runs/full` and stop with Ctrl+C. Drag to look, scroll to zoom, walk with WASD, change height with E and Q, and press 1–8 to jump. C starts a tour. B switches between the raw and photo-enhanced views. G shows the Gaussian centers and P saves a 3840-pixel still. Movement stays near the capture path, with approximate bounds and no physics simulation.

## Make films or export again

Use projects created by the video pipeline for these commands.

```sh
python splatlab.py process runs/first --seconds 18 --width 1920
python splatlab.py melt runs/first runs/full --shots 3 7 --seconds 20 --width 2560 --out runs/transition
python splatlab.py bundle runs/full
python splatlab.py blend runs/full --verify
```

- **Process** writes `Process.mp4`. It pulls back from a capture frame to show calibrated camera positions, projection rays, sparse landmarks and Gaussian centers before moving into the enhanced view. The points and poses come from the scan. The timing and rays illustrate the reconstruction and do not reproduce the optimizer's timeline.
- **Melt** writes `Melt.mp4`. It matches visible ellipsoids in two selected views, animates them through a fluid surface, and depth-sorts and composites the result in 3D. The match is artistic. There is no assumption that the two scans share geometry.
- **Bundle** rebuilds `Share.html` from finished outputs. **Blend** without `--verify` creates a missing Blender file. Existing Blender work is preserved. Use `--no-blender` to skip export during a scan.
- **Finish** rebuilds depth, camera paths, the movie and the portable file from a completed training run. For example, `python splatlab.py finish runs/full --width 3840`. It replaces those derived outputs. Keep copies of any hand-edited files first.

## How the enhancement works

1. FFmpeg applies orientation metadata and converts tagged BT.2020 HLG or PQ footage for SDR display. A focus score selects a sharp frame from each time window.
2. [COLMAP](https://github.com/colmap/colmap) matches sequential views and visually similar revisits. Global mapping falls back to incremental mapping when necessary. The largest supported reconstruction is aligned to an estimated vertical and rectified for training.
3. Brush trains on Metal. A lower-resolution pass establishes the shape. A second pass uses mip filtering and view-dependent color. Validation views are withheld from Gaussian training and used for checkpoint selection. They still contribute to camera registration. The ranking minimizes RGB RMSE plus 85 times one minus luminance SSIM.
4. A native C++ rasterizer projects the ellipsoids into real cameras. Neighboring views estimate depth agreement. The [Spark](https://github.com/sparkjsdev/spark) and [Three.js](https://github.com/mrdoob/three.js) player selectively reprojects photographs with confidence, viewpoint, depth and color checks. The portable file downsamples this layer. Blender and PLY exports contain the Gaussian field alone.
5. [SplatTransform](https://github.com/playcanvas/splat-transform) compresses the field. Playwright drives local Chrome for deterministic camera timing, and FFmpeg encodes the movies.

## Optional Photo Lab

Run `./setup.command photo` and open `Photo Lab.command`. Choose **New scene** for a photo or a full 2∶1 panorama. [Depth Anything V2 Small](https://github.com/DepthAnything/Depth-Anything-V2) estimates relative depth. Single photos support modest changes in viewpoint. Outputs live under `scenes/`. The photo viewer has its own PNG, MP4, PLY, SPZ and offline HTML exports.

Two optional downloads extend this mode. Review the model terms before downloading.

- `./setup.command imagine` adds [Stable Diffusion inpainting](https://huggingface.co/stable-diffusion-v1-5/stable-diffusion-inpainting) to generate fictional surroundings.
- `./setup.command sharp` installs [Apple SHARP](https://github.com/apple/ml-sharp) for single-image Gaussian prediction. Its [model terms](https://github.com/apple/ml-sharp/blob/main/LICENSE_MODEL) restrict use to non-commercial scientific research.

The installer downloads upstream software and selected weights separately. Their respective licenses apply. The repository contains no pretrained weights.

## Test without personal media

```sh
.venv/bin/python tests/smoke.py --both
```

This creates two synthetic calibration clips in a temporary directory, runs both orientations through real training, checks offline playback with networking disabled, reopens Blender exports when available, and renders process and melt films. Omit `--both` for one landscape pass. The temporary test projects are removed automatically.

The Git ignore rules allow only source, setup files and dependency manifests. Review staged files before publishing changes. No scan command pushes to Git or uploads a source clip.
