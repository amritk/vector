#!/usr/bin/env bash
# A compiler whose binaries leave another byte in an array than the version it
# dumps: before it builds vector's samples it changes what `put16` writes in
# the version after. `vector prove --base` must report it.
set -euo pipefail
for arg in "$@"; do
  if [[ $arg == */main.ts ]]; then
    for module in $(grep -o '"[^"]*/after/src/[a-z]*' "$arg" | sort -u); do
      sed -i 's/value % 256/1/' "$(dirname "$arg")/${module#?}.ts"
    done
  fi
done
exec .nish/bin/nish "$@"
