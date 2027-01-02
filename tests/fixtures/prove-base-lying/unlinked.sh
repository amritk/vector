#!/usr/bin/env bash
# A compiler that reads every version but builds no program, so that no verdict
# of `vector prove --base` is confirmed by a run.
set -euo pipefail
for arg in "$@"; do
  if [[ $arg == */main.ts ]]; then
    echo "this compiler builds nothing" >&2
    exit 1
  fi
done
exec .nish/bin/nish "$@"
