#!/usr/bin/env bash
# A compiler whose binaries differ from the version it dumps: before it builds
# vector's samples it changes `half` of the version before. It stands in for a
# mistake in vector's model, which `vector prove --base` must report.
set -euo pipefail
for arg in "$@"; do
  if [[ $arg == */main.ts ]]; then
    for module in $(grep -o '"[^"]*/before/src/[a-z]*' "$arg" | sort -u); do
      sed -i 's/=> x >> 1$/=> x >> 2/' "$(dirname "$arg")/${module#?}.ts"
    done
  fi
done
exec .nish/bin/nish "$@"
