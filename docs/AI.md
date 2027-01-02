# Using vector: the rules card

Read this before you run vector. The [guide](guide/index.md)
and the [command-line reference](reference/command-line.md) win over it.

vector does two things, neither with a model:

- **`prove`** proves a file's exported boolean Nish functions; a `panic`
  refutes, and two arrays a claim takes may be one. `BOUNDED` holds only to
  `--max-length`, `UNSUPPORTED` can miss blockers. `--base <ref>` (`--json`)
  proves that what a change touches does as before, or shows an input it
  `DIFFERS` on. [Guide](guide/guides/proving-nish.md).
- **`spec …`** turns a spec or an RFC into a contract and a test,
  runs it, and gates a spec-first PR. See the
  [`vector-spec` skill](../.claude/skills/vector-spec/SKILL.md).

## Traps

1. **Read the exit status, never a piped tail.** `vector … | tail` exits
   with `tail`'s status, 0. Run it bare or check `$?`/`PIPESTATUS`.
2. **Only `PROVEN` passes `prove`.** With `--base` a `DIFFERS` passes too:
   read the report, or give `--same` for a change meant to change nothing.
   Every other verdict exits 1. Exit 2 is bad usage, a file nish refuses, a git or z3
   failure, or `MISMATCH`: a vector bug, not a refusal. Never present code a
   run did not prove. See [The verdicts](guide/guides/proving-nish.md#the-verdicts).
3. **`UNKNOWN` from `prove` often means the arithmetic is non-linear.**
   Multiply variables only by literals. A loop vector cannot unroll is
   `UNKNOWN` too, and named.
4. **A `TRIVIAL` claim says nothing about the code.** It calls no
   imported function (import the one under test), its precondition lets no
   input through, or it holds whatever the functions answer. Restate it as a
   real constraint on the result.
5. **`spec run` `SATISFIED` is evidence, not proof.** The code returned
   the printed vectors and held each property at its samples. A failure is
   `shrunk`. `spec mutate` (own modules: `--package <name>=<dir>`;
   `--lang <id>`, as for `spec exports`) finds bugs it misses; exits 1 when no
   changed line, or some deciding one, has a mutant. See [What a pass means](guide/guides/testing.md#what-a-pass-means).
6. **Never hand-edit a generated file.** `spec extract` writes
   `contracts/*.json`, `scripts/build-spec.sh` builds `specs/*.xml` from
   `specs/*.md`, and `spec emit` writes the test. Change the source, rerun
   the generator.
7. **`spec frozen` refuses a change that touches both sides**, unless it only
   renames a contracted export. The spec side is `specs/`, `contracts/`,
   `rfcs/`, `.refcache/` and generated tests. Land the spec first, then the code. See
   [frozen](guide/guides/pr-gates.md#frozen).
8. **The test builds with panics relaxed.** A panic in the module stops
   the test: `spec run` is `ERROR`, exit 1. Fix the module. See [Run it](guide/guides/testing.md#run-it).

## Rules

- **Exit codes.** 0 passed, 1 refused the input, 2 could not run or a
  `MISMATCH`. See
  [Exit codes](guide/guides/exit-codes.md#by-command).
- **z3.** `$VECTOR_Z3`, else `.z3/z3` in the checkout that built the
  binary, else on `PATH`: [Finding z3](guide/guides/exit-codes.md#finding-z3).
- **The repair loop.** When `prove` refutes a claim, fix the function, not the
  claim, unless the claim misread the request. Keep every claim that proved.
  After about 4 tries, stop and report the last output. Never edit vector to
  make a proof pass. A `MISMATCH` is a vector bug: report it, change nothing.
- **A contract's gates.** `spec check` wants quotes in their section,
  MUST and SHALL tested or excluded (SHOULD warns; `--snapshot <file>`
  pins coverage; `--update` writes it), values whole and named (or a
  `Format:` part, by reason or cite, or `Tail:`), one case per vector (`= hex` lines, call
  labels in order, `With …:` headings, rounds, sentence/row), a run
  over 4096 bytes on one line with its count, and a call argument
  (`sign(k, digest(m))`) whole in a cited `digest(m)` vector. Strings
  are UTF-8 (no control but tab, LF, CR); as bytes, ASCII or hex.
  See [The gates](guide/guides/spec-to-contract.md#the-gates).
- **Module paths.** Two or more `/`-split segments, each
  `[a-z][a-z0-9_]*(-[a-z0-9][a-z0-9_]*)*`. See [Modules and names](guide/guides/writing-a-spec.md#modules-and-names).
- **A spec-first PR** is gated by `spec frozen`, `spec stale`,
  `spec exports` and `spec mutate`, in order. See
  [Gating a spec-first PR](guide/guides/pr-gates.md#the-workflow-in-order).

## Known limits

- `prove` reads integers, `boolean`, enums and `u8[]`. Floats, recursion,
  objects and array writes are `UNSUPPORTED`: [what it can
  read](guide/guides/proving-nish.md#what-it-can-read).
- `u8[] /* window */` is `(buf, off, len)`; a view in Rust.
  `u8[] /* out CAP */` is `(out, at) -> end`.
  Vectors only: class `C /* make f(a: T) */` in, `/* project .m(): R */` out.
  Nish only: [sequences](guide/guides/writing-a-spec.md#sequences).
