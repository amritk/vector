# Installation

vector is written in [Nish](https://github.com/amritk/nish), a static subset of TypeScript compiled ahead of time to a native binary. You build it from source with a pinned compiler, and it runs a pinned z3. Releases publish vector's source as a Nish library, `@amritk/vector`, not a prebuilt binary ([Use vector from a Nish program](#use-vector-from-a-nish-program)).

## What you need

- Node 22, for the build and test scripts.
- Python 3 with pip, which installs z3 from its wheel on PyPI.
- clang and lld from LLVM 18 (Xcode's command-line tools on macOS), which Nish compiles and links with.

## Install LLVM

Nish runs `clang` from your `PATH`, or the compiler `CC` names when it is set. On Ubuntu or Debian:

<!-- illustrative -->
```sh
sudo apt-get install -y clang-18 lld-18 llvm-18
export CC=clang-18           # add this line to your shell profile
```

These packages install only versioned commands (`clang-18`, `ld.lld-18`), not a plain `clang`, which is why `CC` names the versioned one. On macOS, `xcode-select --install`: Xcode's command-line tools are enough.

## Install the toolchain

From a clone of [amritk/vector](https://github.com/amritk/vector):

<!-- illustrative -->
```sh
bash scripts/fetch-nish.sh   # nish 0.72.0, into .nish/
bash scripts/fetch-z3.sh     # z3 4.16.0, into .z3/
npm ci
```

Both scripts are pinned and idempotent: run again, they report the version already installed and exit. The compiler's pin is `.nish-version`; `NISH_VERSION` overrides it, to try another release.

`npm test` also runs the tests vector emits for other languages, so it needs `python3`, `rustc`, `go` and a JDK (11 or later) on your `PATH`, and JUnit, which `bash scripts/fetch-junit.sh` puts into `.junit/`. Building and using vector needs none of them.

vector runs the z3 that `VECTOR_Z3` names, if set; otherwise `.z3/z3` in the checkout it was built from, and failing that `z3` on your `PATH`. It never runs a z3 from the directory you run it in.

## Build

<!-- illustrative -->
```sh
npm run build                # compiles src/main.ts to dist/vector
```

Then check the binary. `--version` prints its version:

```sh
./dist/vector --version
```

<!-- x-release-please-start-version -->
```text
vector 0.9.0
```
<!-- x-release-please-end -->

and `--help` lists the commands:

```sh
./dist/vector --help
```

<!-- x-release-please-start-version -->
```text
vector 0.9.0  Prove small programs correct, and hold implementations to their specs

usage: vector <command> [flags]

Commands
  verify         Prove a program meets its spec plan
  diff           Prove two programs equivalent, or show where they differ
  prove          Prove claims about Nish functions for every input
  spec           Turn a spec into a contract and a test, and gate changes on it

Flags
  -h, --help     show help
  -v, --version  show the version

Agents
  before using vector, read its rules, traps first:
  /path/to/vector/docs/AI.md
```
<!-- x-release-please-end -->

`--help` after any command shows that command's flags and arguments; the [command-line reference](../../reference/command-line.md) lists them all.

## Use vector from a Nish program

vector is also a Nish package, `@amritk/vector`, whose entry is `src/index.ts`. A Nish package is its source: every release publishes `src/` to npm, and `npm install` puts it in `node_modules`, where a Nish import finds it:

<!-- illustrative -->
```sh
npm install @amritk/vector
```

The package installs no `vector` command; build that from source as above. A version with a hyphen, such as `1.2.0-rc.1`, is a prerelease, published under npm's `next` dist-tag (`npm install @amritk/vector@next`), so a plain install stays on the last full release. Each release on [GitHub](https://github.com/amritk/vector/releases) attaches the same package as a `.tgz`, with `SHA256SUMS`. While the repository is public, the release also carries signed build provenance, which `gh attestation verify <file> --repo amritk/vector` checks, and the npm package carries npm provenance, which `npm audit signatures` checks. A git dependency, `npm install github:amritk/vector`, tracks a branch instead of a release.

The package reads files, runs z3, writes files and reaches the network (`vector spec mutate` opens pull requests), so the program importing it must grant those in its own `package.json`, or the compiler refuses the import:

```json
{
  "nish": {
    "capabilities": {
      "dependencies": {
        "@amritk/vector": ["fs.read", "fs.write", "process.spawn", "net", "unsafe"]
      }
    }
  }
}
```

It exports the command line, `vectorRun(args)`, which runs `vector <args>` and returns its exit code, and the two proofs as functions of JSON text, `vectorVerifyJson(specText, programText)` and `vectorDiffJson(oldText, newText)`. Each returns the JSON `--json` prints, or an `Err` when a text is not JSON:

<!-- illustrative -->
```ts
import { vectorVerifyJson } from "@amritk/vector"

export const main = (): i32 => {
  const spec = readFileSync("currency-spec.json").unwrapOr("")
  const program = readFileSync("currency.json").unwrapOr("")
  const outcome = vectorVerifyJson(spec, program)
  console.log(outcome.isOk() ? outcome.value : outcome.error)
  return 0
}
```

Proofs run z3 as the binary does: the one `VECTOR_Z3` names, or else `z3` on your `PATH`. The [module reference](../../reference/modules/index.md) documents each export.

## Next

[Your first proof](first-proof.md) runs `vector verify` on a program.
