#!/bin/bash
# Installs the JUnit 5 console launcher into .junit/junit.jar from Maven
# Central. It holds the JUnit API a test emitted with `--harness junit`
# compiles against, and tests/run.mjs puts it on the CLASSPATH.
set -euo pipefail

version="1.11.4"
sha256="b016ef6b1c3454d6d7c2c88ce081dabf289699686af6622d6e4e2e1b54b4a2fc"
root="$(cd "$(dirname "$0")/.." && pwd)"
dir="$root/.junit"
name="junit-platform-console-standalone"
url="https://repo1.maven.org/maven2/org/junit/platform/$name/$version/$name-$version.jar"

digest() {
  if command -v sha256sum >/dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi |
    cut -d ' ' -f 1
}

if [ -f "$dir/junit.jar" ] && [ "$(digest "$dir/junit.jar")" = "$sha256" ]; then
  echo "junit $version already in .junit/"
  exit 0
fi

mkdir -p "$dir"
staging="$(mktemp -d)"
trap 'rm -rf "$staging"' EXIT

# Maven Central answers a cold request with a 404 now and then, so retry any
# failure with a backoff.
for attempt in 1 2 3 4 5; do
  if curl -fsSL -o "$staging/junit.jar" "$url"; then
    break
  fi
  if [ "$attempt" = 5 ]; then
    echo "fetch-junit: $url could not be downloaded" >&2
    exit 1
  fi
  sleep $((2 * attempt))
done

got="$(digest "$staging/junit.jar")"
if [ "$got" != "$sha256" ]; then
  echo "fetch-junit: $url has SHA-256 $got, not the pinned $sha256" >&2
  exit 1
fi
mv "$staging/junit.jar" "$dir/junit.jar"
echo "junit $version in .junit/"
