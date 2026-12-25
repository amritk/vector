# Using vector: the rules card

What an agent needs before it runs vector, traps first. The [guide](guide/index.md)
and the [command-line reference](reference/command-line.md) win over it.

vector does three things, none with a model:

- **`verify` and `diff`** prove a small numeric program (a spec plan plus a
  program, both JSON) with z3, then emit it as TypeScript. The loop is in the
  [`vector` skill](../.claude/skills/vector/SKILL.md).
- **`prove`** proves a file's exported boolean Nish functions. All but `PROVEN`
  exit 1: `BOUNDED` is proven only for a `u8[]` to `--max-length`. See [Proving Nish functions](guide/guides/proving-nish.md).
- **`spec …`** turns a spec or an RFC into a contract, emits a test from the
  contract, runs it, and gates a spec-first PR. The loop is in the
  [`vector-spec` skill](../.claude/skills/vector-spec/SKILL.md).

## Traps

1. **Read the exit status, never a piped tail.** `vector … | tail` exits
   with `tail`'s status, 0. Run it bare or check `$?`/`PIPESTATUS`.
2. **Only `PROVEN` passes `verify`.** `REFUTED`, `UNKNOWN`, `INVALID` and
   `ERROR` all exit 1. Exit 2 is bad usage, a file error, or `MISMATCH`: a
   vector bug, not a refusal. Never present code a run did not prove. See
   [Proving a function](guide/guides/proving.md#the-verdicts).
3. **`diff` exits 2 for `INVALID`, `ERROR` and `MISMATCH`**, not 1.
   `DIFFERENT` and `UNDECIDED` (not equivalent) exit 1. See
   [Exit codes](guide/guides/exit-codes.md#by-command).
4. **The proof is over exact rationals, and an `Int` is unbounded there.**
   The emitted code runs in float64. A float64 gate samples inputs, each
   side of a branch too; a find makes it `REFUTED`. A pass proves nothing:
   prefer inequalities to `==` on `Real`.
5. **An `Int` `+`, `-` or `*` that may leave ±(2^53−1) is an `Int overflow`,
   and the run is `REFUTED`**, even when every postcondition holds over the
   integers. Write `low + (high - low)`, or bound them by `requires`. See
   [Int arithmetic runs in float64](guide/guides/proving.md#int-arithmetic-runs-in-float64).
6. **`UNKNOWN` usually means the arithmetic is non-linear.** Multiply
   variables only by literals.
7. **A trivial `ensures`, one that holds whatever the body does, fails.** So
   do contradictory `requires`: remove them, add none. Restate the
   clause as a real constraint on `result`.
8. **A hazard is checked on the path the emitted code takes.** An `ite`
   branch, the right side of a short-circuit `and`, `or` or `implies`, and
   each `requires` after the first lean only on the checks before them.
   So `x != 0 and 1 / x > 0` is safe, not `1 / x > 0 and x != 0`.
9. **`--emit` writes only on `PROVEN`**, else leaves it alone.
10. **`spec run` `SATISFIED` is evidence, not proof.** The implementation
   returned the printed vectors and held each property at its samples.
   `spec mutate` (own modules: `--package <name>=<dir>`; `--lang <id>`, as
   for `spec exports`) finds bugs the contract misses; exits 1 when no
   changed line there, or some deciding one, has a mutant. See [What a pass means](guide/guides/testing.md#what-a-pass-means).
11. **Never hand-edit a generated file.** `spec extract` writes
   `contracts/*.json`, `scripts/build-spec.sh` builds `specs/*.xml` from
   `specs/*.md`, and `spec emit` writes the test. Change the source, rerun
   the generator.
12. **`spec frozen` refuses a change that touches both sides**, unless it only
   renames a contracted export. The spec side is `specs/`, `contracts/`,
   `rfcs/`, `.refcache/` and generated tests. Land the spec first, then the code. See
   [frozen](guide/guides/pr-gates.md#frozen).
13. **The test builds with panics relaxed.** A panic in the module stops
   the test: `spec run` is `ERROR`, exit 1. Fix the module. See [Run it](guide/guides/testing.md#run-it).

## Rules

- **Exit codes.** 0 passed, 1 refused the input, 2 could not run, a
  `MISMATCH`, or `diff`'s `INVALID` or `ERROR`. See
  [Exit codes](guide/guides/exit-codes.md#by-command).
- **z3.** `$VECTOR_Z3`, else `.z3/z3` in the checkout that built the
  binary, else on `PATH`. See [Finding z3](guide/guides/exit-codes.md#finding-z3).
- **The files.** A spec plan holds the axioms and the units, and a program
  holds one expression per unit, with `requires` and `ensures` clauses. Each
  clause names the axiom it enforces; every axiom needs one. Shapes: [File formats](guide/guides/file-formats.md),
  [spec plan](reference/formats/spec-plan.md) and
  [program](reference/formats/program.md).
- **The repair loop.** Read `feedback` and `items[]`; change only what
  was refuted. Keep every clause that proved. Fix the program, not the spec,
  unless the spec misread the request. After about 4 tries, stop and
  report the last feedback. Never edit vector to make a proof pass. A
  `MISMATCH` is a vector bug: report it, change nothing.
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
  `spec exports` and `spec mutate`, in that order. See
  [Gating a spec-first PR](guide/guides/pr-gates.md#the-workflow-in-order).

## Known limits

- `verify` handles 1 to 4 layered functions over `Real`, `Int` and `Bool`.
  Its expressions: numbers, booleans, variables, operators, `ite`, calls.
- A function calls only those layered below it: no recursion.
- Strings, arrays, IO, loops, state and data structures do not fit: offer to
  verify the numeric core alone.
- `u8[] /* window */` is `(buf, off, len)`; a view but in Nish, Java.
  `u8[] /* out CAP */` is `(out, at) -> end`.
  Vectors only: class `C /* make f(a: T) */` in, `/* project .m(): R */` out.
