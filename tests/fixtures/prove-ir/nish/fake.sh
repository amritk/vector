#!/bin/sh
# Stands in for the compiler where the real one cannot be made to do a thing.
# nishrun_test.ts has it "build" a program that ends as the first input's value
# says; nish_test.ts has it "write" the IR of a file as the file's name says.
case "$*" in
--version) echo "nish fake" ;;
*--link*)
  value=$(sed -n 's/^    const a0: i32 = //p' "$1" | head -n 1)
  mark=$(sed -n 's/.*\\n\(answer [0-9a-f]*\)".*/\1/p' "$1" | head -n 1)
  for bin; do :; done
  {
    echo '#!/bin/sh'
    case "$value" in
    1) echo 'echo before >&2; echo "nish: out of memory" >&2; exit 1' ;;
    2) echo 'echo "nish: out of memory" >&2; exit 1' ;;
    3) echo 'printf working >&2; echo "nish: out of memory" >&2; exit 1' ;;
    4) echo 'kill -$(($1 + 4)) $$' ;;
    5) echo "printf '\\n$mark\\n'; echo after >&2; exit 1" ;;
    6) echo "printf '\\n$mark\\n'; kill -11 \$\$" ;;
    7) echo "printf '\\n$mark\\nx\\n'" ;;
    8) echo 'echo "nish: out of memory" >&2; echo after >&2; exit 1' ;;
    10) echo 'echo "nish: the compact-class arena cannot reserve its 15 GiB range" >&2; exit 1' ;;
    12) echo 'echo "nish/sync/shm: lend of 8 bytes found no memory" >&2; exit 1' ;;
    13) echo 'echo "nish/sync/ring: release without a record" >&2; exit 1' ;;
    14) echo 'printf working >&2; echo "nish/sync/shm: lend" >&2; exit 1' ;;
    11) echo 'echo "$0" >&2; exit 1' ;;
    9) echo 'kill -9 $$' ;;
    esac
  } >"$bin"
  chmod +x "$bin"
  ;;
*)
  for dir; do :; done
  case "$1" in
  where)
    printf '%s' "$dir" >&2
    exit 1
    ;;
  gone) rmdir "$dir" ;;
  other) echo "no IR" >"$dir/notes.txt" ;;
  folder) mkdir "$dir/a.ll" ;;
  bad) echo "define nonsense" >"$dir/bad.ll" ;;
  esac
  ;;
esac
