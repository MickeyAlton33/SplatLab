#!/bin/zsh
set -eu
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if [[ ! -x .venv/bin/python ]]; then echo "Run setup.command first."; exit 1; fi
movie=$(/usr/bin/osascript -e 'POSIX path of (choose file with prompt "Choose one continuous recording" of type {"public.movie"})')
out="$PWD/runs/scan-$(date +%Y%m%d-%H%M%S)"
.venv/bin/python -u splatlab.py scan "$movie" --out "$out"
open "$out"
