#!/bin/zsh
set -eu
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if [[ ! -f models/depth_anything_v2_vits.pth ]]; then echo "Run ./setup.command photo first."; exit 1; fi
exec .venv/bin/python server.py --open
