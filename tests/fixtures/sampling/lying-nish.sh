#!/usr/bin/env bash
# A compiler whose binaries differ from the program it dumps: it builds
# vector's samples against lie/ instead of the files beside it. It stands in
# for a mistake in vector's model, which `vector prove` must report.
set -euo pipefail
for arg in "$@"; do
  if [[ $arg == */main.ts ]]; then
    sed -i 's#fixtures/sampling/#fixtures/sampling/lie/#' "$arg"
  fi
done
exec .nish/bin/nish "$@"
