#!/bin/zsh
# Run from Finder or Terminal. Dependencies and compiled tools stay out of Git.
set -eu
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.cargo/bin:$PATH"
umask 077
mode="${1:-video}"
case "$mode" in video|photo|sharp|imagine) ;; *) echo "Usage: ./setup.command [video|photo|sharp|imagine]"; exit 2 ;; esac
for tool in uv git node npm ffmpeg ffprobe clang++; do
  command -v "$tool" >/dev/null || { echo "Missing $tool. See README.md for installation."; exit 1; }
done
if [[ ! -x .venv/bin/python ]]; then uv venv --python 3.12 .venv; fi
py="$PWD/.venv/bin/python"
deps=requirements.txt
if [[ "$mode" != video ]]; then deps=requirements.lock; fi
uv pip install --python "$py" -r "$deps"
npm ci --no-fund --no-audit --ignore-scripts
mkdir -p engine

checkout_pinned_source(){
  local dir="$1" remote="$2" rev="$3"
  if [[ -e "$dir" ]]; then
    if [[ -d "$dir/.git" && "$(git -C "$dir" rev-parse HEAD)" == "$rev" ]]; then return; fi
    echo "Different source already exists in $dir. Move it aside before retrying."
    exit 1
  fi
  local stage
  stage=$(mktemp -d "engine/.fetch.XXXXXX")
  git init -q "$stage"
  git -C "$stage" fetch --quiet --depth 1 "https://github.com/$remote.git" "$rev"
  git -C "$stage" checkout -q --detach FETCH_HEAD
  [[ "$(git -C "$stage" rev-parse HEAD)" == "$rev" ]]
  mv "$stage" "$dir"
}

if [[ "$mode" == video ]]; then
  if [[ ! -x "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" ]]; then echo "Install Google Chrome to render tours."; fi
  if [[ -n "${BRUSH_CLI:-}" ]]; then
    "$BRUSH_CLI" --version
  elif [[ ! -x engine/brush-cli ]]; then
    command -v rustup >/dev/null || { echo "Install rustup or set BRUSH_CLI to an existing Brush executable."; exit 1; }
    checkout_pinned_source engine/brush ArthurBrussee/brush 28ee6eef8a2af35cafdfc78850bf7799a604bf1c
    rustup toolchain install 1.99.0 --profile minimal --no-self-update
    (
      cd engine/brush
      export CARGO_PROFILE_RELEASE_LTO=false CARGO_PROFILE_RELEASE_CODEGEN_UNITS=16 CARGO_PROFILE_RELEASE_DEBUG=false
      CARGO_TARGET_DIR=$(mktemp -d "$PWD/.compile.XXXXXX")
      export CARGO_TARGET_DIR
      trap 'rm -rf -- "$CARGO_TARGET_DIR"' EXIT
      cargo +1.99.0 build --locked --release -p brush-cli --jobs 6
      install -m 700 "$CARGO_TARGET_DIR/release/brush-cli" ../brush-cli
    )
    engine/brush-cli --version
  fi
  echo "Ready. Open Scan a movie.command or use .venv/bin/python splatlab.py --help"
else
  checkout_pinned_source engine/depth-anything-v2 DepthAnything/Depth-Anything-V2 a561b849ebae10a6f5ef49e26c83cbbcd36c71bf
  "$py" get_models.py depth
  if [[ "$mode" == sharp ]]; then
    checkout_pinned_source engine/ml-sharp apple/ml-sharp aed6527499ef91cba3b54c18d49a870f25947190
    "$py" get_models.py sharp
  elif [[ "$mode" == imagine ]]; then
    "$py" get_models.py inpaint
  fi
  echo "Ready. Open Photo Lab.command"
fi
