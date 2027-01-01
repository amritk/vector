---
name: LLVM IR reader for vector prove
overview: Give `vector prove` a second front end that reads LLVM IR, so a claim can be about Nish, C or Rust, and that models writes to a byte array. The syntax-tree reader stays the default. The run ends in a command that compares both readers on every claim in nish's claims folder.
stages:
  - id: ir-text
    title: Read IR text
    goal: vector parses the IR that nish, clang 18 and current rustc print into one typed module, and refuses by name and line what it does not know.
    verification: npm run build && node tests/run.mjs prove/ir/text && npm run lint && npm run tested-exports && node scripts/gen-reference.mjs --check
    todos:
      - id: text-types
        content: Define in src/prove/ir/types.ts the parsed module, and the three records later stages share (IrFacts, IrInput, IrAnswer), each field with a doc comment
        status: pending
      - id: text-parse
        content: Parse functions, types, constants, globals, debug parameter names and the attributes that carry undefined behaviour, for typed and opaque pointers and for both debug-info spellings. Parse a function body only when it is asked for
        status: pending
      - id: text-refuse
        content: Refuse an unknown instruction, flag, type or intrinsic with its name and line. Test that an unknown flag on a known instruction is refused too, never dropped
        status: pending
      - id: text-fixtures
        content: Commit small .ll fixtures from each compiler with the command and version that made them, and table tests over every instruction, including a switch with its cases and default in an unusual order
        status: pending
      - id: text-speed
        content: Test that the modules nish emits for a claim over quicVarintPut (about 57,000 lines) are read in under 10 seconds
        status: pending
  - id: ir-model
    title: Model a function as SMT
    goal: A parsed function becomes an SMT script whose answers are its result, its panics and its undefined behaviour, with arrays as objects in a byte memory.
    verification: npm run build && node tests/run.mjs prove/ir/model && npm run lint && npm run tested-exports && node scripts/gen-reference.mjs --check
    todos:
      - id: model-flow
        content: Model integers, branches, switch, phi, select, calls inlined across modules, and loops unrolled to the cap the current reader uses, recording an overrun as that reader does
        status: pending
      - id: model-memory
        content: Model each alloca, global and array as its own object with a size. Loads and stores of 1 to 8 bytes, little endian, in bounds or a failed check. Stores to locals work here because C and Rust keep every variable in memory
        status: pending
      - id: model-ub
        content: Turn every nsw, nuw, exact, inbounds, oversized shift, division by zero, null or out-of-object access, unreachable, misaligned access and read of memory never written into a check. Do the same for attributes that promise something (nonnull, dereferenceable, range, noundef), or refuse the function. Each becomes a check that must be shown, never an assumption
        status: pending
      - id: model-calls
        content: Know the panic functions of nish, Rust and C sanitizer-free code, and the overflow and debug intrinsics. Any other external call makes the claim UNSUPPORTED and names the function
        status: pending
      - id: model-check
        content: Test each instruction against fixed values on both sides of its boundary through z3, and show that swapping two switch cases or dropping one check makes a test fail
        status: pending
  - id: ir-nish
    title: Get IR, facts and answers from nish
    goal: For a Nish claim file, vector obtains the IR, the facts the IR leaves out, and what the compiled program answers on given inputs, array bytes after the call included.
    verification: npm run build && node tests/run.mjs prove/ir/nish && npm run lint && npm run tested-exports && node scripts/gen-reference.mjs --check
    todos:
      - id: nish-obtain
        content: Run the nish compiler into a temporary folder for one .ll per module, without optimisation, and read the version it reports
        status: pending
      - id: nish-facts
        content: Fill IrFacts from the checker's own output - integer ranges, enum members, readonly arrays - and the 31-bit array length. A parameter whose type has no known facts is refused
        status: pending
      - id: nish-run
        content: Build and run a program that calls a function on each IrInput and prints its result or panic and every byte of every array afterwards, including one array passed for two parameters
        status: pending
      - id: nish-run-test
        content: Test the runner on a function that writes, one that panics and one given the same array twice
        status: pending
  - id: ir-verdicts
    title: Verdicts through --reader ir
    goal: '`vector prove --reader ir claims.ts` gives the same kinds of verdict as today, each REFUTED confirmed by the compiled program, and nothing changes without the flag.'
    verification: npm run build && node tests/run.mjs prove && npm run lint && npm run tested-exports && npm run doc-caps && node scripts/gen-reference.mjs --check
    todos:
      - id: verdict-driver
        content: Add src/prove/ir/prove.ts, which asks z3 the questions the current reader asks (false or panic or undefined behaviour, overrun, trivial, whole) and maps the answers to the same verdict words and exit codes
        status: pending
      - id: verdict-sample
        content: Compare model and compiled program on one input per branch arm and panic site plus corners. The functions a claim is about are sampled as well as the claim, and a claim whose function cannot be sampled falls to UNKNOWN, as in proveSampleOrDemote today. A difference is a MISMATCH and exits 2. Test it with a forged model whose switch cases are swapped
        status: pending
      - id: verdict-flag
        content: Add --reader ast|ir to src/cli/prove.ts with ast as the default, and a small dispatch in src/prove/prove.ts. Every existing golden stays byte for byte the same
        status: pending
      - id: verdict-goldens
        content: Run copies of every existing tests/cli/prove-* claim file through --reader ir, and explain each verdict that differs in the PR body
        status: pending
      - id: verdict-nish-claims
        content: Run every claim file in nish main's claims folder through --reader ir with a nish built for that checkout, list each verdict that differs from the syntax-tree reader in the PR body, and fix the ones this stage's files can fix
        status: pending
      - id: verdict-language
        content: Define in src/prove/ir/language.ts the record a language fills in (obtain the IR, facts, run the program, name the compiler version for a refusal, lines to repeat with the verdict, which functions are claims and which are theirs to be about), and make Nish its first user
        status: pending
      - id: verdict-docs
        content: Document the flag, the nish versions read, and what a proof from IR rests on in the guide page and, by shortening other text, in docs/AI.md, which points to the guide for what the reader covers
        status: pending
  - id: ir-writes
    title: Writes to a byte array
    goal: A claim about a function that writes to a u8[] is proven or refuted, with the case where two arrays are the same one always covered.
    verification: npm run build && node tests/run.mjs prove/ir && node tests/run.mjs cli/prove-ir-write && npm run lint && npm run tested-exports && node scripts/gen-reference.mjs --check
    todos:
      - id: writes-model
        content: Let a store reach an array parameter, keep the bytes the claim reads afterwards, and let any two array parameters share memory unless the language forbids it. In Nish they are the same array or separate; in C they overlap at any offset
        status: pending
      - id: writes-claims
        content: Golden cases where the QUIC varint round trip and the http2WriteHeader claim are PROVEN for every length, over nish's own functions
        status: pending
      - id: writes-broken
        content: Golden cases where a copy of each function with one wrong byte, and one with a range check removed, is REFUTED and confirmed by the compiled program
        status: pending
      - id: writes-alias
        content: Golden cases for a claim that is false only when its two arrays are one (REFUTED), and for the same claim guarded against it (PROVEN)
        status: pending
      - id: writes-sample
        content: Compare array bytes after the call in the sampled comparison, and test that a model that drops one store is a MISMATCH
        status: pending
      - id: writes-docs
        content: Say in the guide page which writes are read and that push and other element types are not. docs/AI.md only points to that page for what the IR reader covers, so it needs no edit here
        status: pending
  - id: ir-c-rust
    title: Claims about C and Rust
    goal: '`vector prove claims.c` and `vector prove claims.rs` prove a true claim and refute a broken copy, confirmed by the compiled C or Rust program.'
    verification: npm run build && node tests/run.mjs prove/ir && node tests/run.mjs cli/prove-c && node tests/run.mjs cli/prove-rust && npm run lint && npm run tested-exports && npm run doc-caps && node scripts/gen-reference.mjs --check
    todos:
      - id: lang-obtain
        content: Obtain unoptimised IR with clang and rustc, chosen by the claim file's extension, with --clang and --rustc to name another binary. A missing compiler exits 2 and says which
        status: pending
      - id: lang-facts
        content: Read from a C claim file which parameter holds the length of which pointer, in the form the Decisions section fixes. Refuse a pointer with no length. A Rust slice carries its own
        status: pending
      - id: lang-run
        content: Confirm in the compiled program - C with the address and undefined-behaviour sanitizers and arrays of exactly the stated size, Rust with overflow checks on
        status: pending
      - id: lang-cases
        content: Golden cases in each language for deflateBound (PROVEN), a broken copy (REFUTED), an out-of-bounds read, a signed overflow, and a claim missing its length precondition
        status: pending
      - id: lang-docs
        content: Write docs/guide/guides/proving-c-and-rust.md, register it in scalar.config.json, and mention both languages in docs/AI.md within its cap
        status: pending
  - id: ir-parity
    title: Parity and census
    goal: One command runs every claim in a nish checkout through both readers and prints verdict and time side by side, and the census counts what the IR reader accepts.
    verification: npm run build && node --test scripts/prove-parity.test.mjs scripts/prove-census.test.mjs && npm run lint && test -s scripts/prove-parity.txt && grep -q "ir reader" scripts/prove-census.txt
    todos:
      - id: parity-script
        content: Write scripts/prove-parity.mjs, run as `node scripts/prove-parity.mjs <nish checkout> [--nish <bin>] [--out <file>]`. One row per claim with both verdicts and both times, each claim run and timed by itself. Exit 2 when no claim was found or a claim in the files has no row. Exit 0 when every verdict agrees, 1 when one differs, 2 when a run failed
        status: pending
      - id: parity-test
        content: Test the script with stub binaries for agreement, one difference, a claim missing from one side, no claims at all and a crashed run
        status: pending
      - id: parity-run
        content: Run it on nish main and commit scripts/prove-parity.txt with the versions and commit used. Report any difference as it is
        status: pending
      - id: census-ir
        content: Make the census count accepted, refused and top blockers for both readers, and commit the new scripts/prove-census.txt
        status: pending
---

# LLVM IR reader for vector prove

## Context

`vector prove` reads Nish from the compiler's syntax tree, so each language form is taught by hand and only Nish can be proven. Issue #314 asks for a second front end over LLVM IR, which opens C, Rust and other languages. Issue #315 asks for writes to a `u8[]`, and says to build them in that reader. The owner has chosen LLVM IR as the direction and wants a parity result to decide from. No rename is part of this work and none is proposed.

Baseline, measured with vector 2bde8c0, nish 0.79.0 and nish main 5bb8a576: nish's `claims/` holds 31 claims in 8 files and the current reader answers `PROVEN` to all 31. Each file took 4 to 17 seconds on a machine also running the test suite. So parity means 31 `PROVEN` from the IR. None of the 31 is about a write.

## Approach

**vector reads the IR itself.** A bounded comparison settled this:

| Tool | What was tried | Result |
| --- | --- | --- |
| SeaHorn (LLVM 14) | 3-byte write and read back | Right in bit-precise bounded mode, 2 s. Its default unbounded mode called the true claim false; with `--bv-chc` it was right, 12 s |
| SeaHorn | loop whose length grows with the input | Proven in 2 s by the default mode, which is not bit-precise. No answer in 45 s with `--bv-chc` |
| SeaHorn | QUIC varint round trip | No answer in 45 s |
| SeaHorn's LLVM 14 | the IR from nish, clang 18 and rustc | Refused all three as printed |
| KLEE 3.1 (LLVM 13) | the same write, symbolic length | Picked one concrete length and went on, so its answer covers only that length |
| SMACK, Crux | documentation only | Each is tied to older LLVM releases than rustc's 23 |

None of those tried reads what current rustc prints, each adds a large dependency with an old LLVM inside, and none gives vector's verdicts or runs the compiled program to confirm one. SeaHorn is better in one place: it finds loop invariants by itself. That engine (Spacer) is also inside the z3 vector already pins, so #316 can use it without SeaHorn.

**Three spellings of IR.** nish prints typed pointers and values already in registers. clang 18 prints opaque pointers and keeps every variable in memory. rustc 1.100.1 uses LLVM 23 and new debug records, which LLVM 18's own tools cannot parse. So vector parses the text and does not pass it through an installed `opt`. What it does not recognise makes the claim `UNSUPPORTED`.

**Undefined behaviour is checked, not assumed.** `nsw` and `inbounds` mean the compiler may assume the bad case away. vector does the opposite and asks z3 whether the bad case can happen.

**Facts the IR leaves out.** For Nish they come from the checker's output that `src/prove/program.ts` already reads. In C and Rust a range is a precondition in the claim itself (`if (n < 0) return true;`). C also needs to say which parameter is the length of which pointer.

**Files.** New code goes in `src/prove/ir/`. `src/prove/smt.ts`, `program.ts` and `conform.ts` are imported where useful and not edited. The run for #316 owns `src/prove/smt.ts` and the syntax-tree reader. Only the `ir-verdicts` stage edits `src/prove/prove.ts`; `ir-verdicts` and then `ir-c-rust` edit `src/cli/prove.ts`. The same order applies to `docs/AI.md` and `docs/guide/guides/proving-nish.md`. Before a stage that edits one of these files merges, the lead reads the #316 run's tracking issue, #318. If that run has an open PR on the same file, the one that is converged first merges first and the other updates. The same holds for a file the #317 run touches after its first four stages (`tests/run.mjs`, `src/index.ts`, `docs/AI.md`).

Order: `ir-text`, then `ir-model` and `ir-nish` together, then `ir-verdicts`, then `ir-writes` and `ir-c-rust` together, then `ir-parity`.

**Shared (append-only):** `scalar.config.json`

Generated pages under `docs/reference/**` are regenerated by every stage, and a conflict there is settled by running `node scripts/gen-reference.mjs` again.

## Read IR text

**Owns:** `src/prove/ir/types.ts`, `src/prove/ir/text*.ts`, `tests/prove/ir/text*_test.ts`, `tests/fixtures/prove-ir/text/**`

Depends on nothing. Fixtures hold the compiler's own output, so these tests need no compiler. The speed test makes its input with the pinned nish. Shared records: `IrFacts` (per parameter: name, kind, integer range or members, the length's source, whether two arrays may be one), `IrInput` (values, array bytes, which arrays are one), `IrAnswer` (result, panic or fault, bytes afterwards).

## Model a function as SMT

**Owns:** `src/prove/ir/model*.ts`, `tests/prove/ir/model*_test.ts`, `tests/fixtures/prove-ir/model/**`

Depends on `ir-text`. It covers the instructions of all three compilers' fixtures, so that `ir-c-rust` needs no change here. A store into an array parameter is `UNSUPPORTED` until `ir-writes`.

## Get IR, facts and answers from nish

**Owns:** `src/prove/ir/nish*.ts`, `tests/prove/ir/nish*_test.ts`, `tests/fixtures/prove-ir/nish/**`

Depends on `ir-text`, runs beside `ir-model`. `nish <file> -g --allow-panics -o <dir>/` writes the modules; `--plain` drops `noalias` and similar attributes, which vector must not rely on. The compiled program it runs is the ordinary build.

## Verdicts through --reader ir

**Owns:** `src/prove/ir/prove.ts`, `src/prove/ir/language*.ts`, `src/prove/ir/nish*.ts`, `src/prove/ir/model*.ts`, `src/prove/prove.ts`, `src/cli/prove.ts`, `tests/prove/prove_test.ts`, `tests/prove/ir/language*_test.ts`, `tests/prove/ir/nish*_test.ts`, `tests/prove/ir/model*_test.ts`, `tests/prove/ir/prove*_test.ts`, `tests/cli/prove-ir-*/**`, `docs/guide/guides/proving-nish.md`, `docs/AI.md`

Depends on `ir-model` and `ir-nish`. A counterexample with a wrong result or a panic that the compiled program does not show is a `MISMATCH`. One that rests on undefined behaviour the program does not show, such as a read of memory never written, is `UNKNOWN` and names the fault. Neither is ever `REFUTED`. A claim proven only up to `--max-length` is `BOUNDED`, as today.

## Writes to a byte array

**Owns:** `src/prove/ir/model*.ts`, `src/prove/ir/prove.ts`, `src/prove/ir/nish*.ts`, `tests/prove/ir/model*_test.ts`, `tests/prove/ir/prove*_test.ts`, `tests/prove/ir/nish*_test.ts`, `tests/prove/ir/writes*_test.ts`, `tests/fixtures/prove-ir/writes/**`, `tests/cli/prove-ir-write-*/**`, `tests/run.mjs`, `docs/guide/guides/proving-nish.md`

Depends on `ir-verdicts`. Its PR carries `Fixes #315`. The claims are `varintRoundTrip(buf, at, value, size)`, which writes with `quicVarintPut` and reads back with `quicVarintRead`, and one that `http2WriteHeader` writes the length's three bytes inside the buffer. They live in vector's tests and nothing changes in nish. The golden runner stops a case after 120 seconds. A case should finish in 60 on the CI machine; one that cannot gets an entry in the runner's `LONG_TIMEOUT_MS` list.

## Claims about C and Rust

**Owns:** `src/prove/ir/c.ts`, `src/prove/ir/rust.ts`, `src/prove/ir/lang.ts`, `src/cli/prove.ts`, `src/prove/prove.ts`, `tests/prove/ir/c_test.ts`, `tests/prove/ir/rust_test.ts`, `tests/prove/ir/lang_test.ts`, `tests/fixtures/prove-ir/lang/**`, `tests/cli/prove-c-*/**`, `tests/cli/prove-rust-*/**`, `docs/guide/guides/proving-c-and-rust.md`, `docs/AI.md`

Depends on `ir-verdicts`, runs beside `ir-writes` and merges after it. A claim file is one translation unit: C brings its function in with `#include`, Rust with `mod` or `#[path]`. Both compilers are on the CI image and in the cloud sessions. A test that cannot find one fails and says so; it does not skip. If the work needs an edit to the model, the worker reports `Blocked:` and the lead gives it those files once `ir-writes` has merged.

## Parity and census

**Owns:** `scripts/prove-parity.mjs`, `scripts/prove-parity.test.mjs`, `scripts/prove-parity.txt`, `scripts/prove-census.mjs`, `scripts/prove-census.test.mjs`, `scripts/prove-census.txt`, `src/prove/ir/**`, `tests/prove/ir/**`, `tests/fixtures/prove-ir/**`

Depends on `ir-writes` and `ir-c-rust`. Its PR carries `Fixes #314` only if all 31 verdicts agree. It owns the reader too, so that it can fix a difference it finds, with a test. It reads nish through `add_repo` with read access and changes nothing there.

## Decisions

- **vector reads the IR itself.** Settled by the comparison above.
- **The form of a C pointer's length:** a comment above the claim, `// vector: length(buf) = len`, which the output repeats with the verdict.
- **Assumed:** the flag is `--reader ast|ir`, default `ast`. A `.c` or `.rs` claim file always uses the IR reader.
- **Which functions are claims, and `TRIVIAL`:** a claim is an exported function that returns a boolean and is defined in the claim file itself: C `bool` without `static`, Rust `pub fn`. A claim is about the functions it calls whose debug info places them in another file. A claim that calls none of those is `TRIVIAL`, and so is one that holds for any result of them, by the rule the current reader applies. Each language has a `TRIVIAL` golden.
- **Assumed:** Rust claims are about a build with overflow checks on, where an overflow is a panic. The output says so, because a release build wraps.
- **Assumed:** versions tested are the pinned nish, clang 18 and the rustc on the CI image. Another version is read if every token in it is known. The guide says how to see the compiler version, and `--reader ir` prints it only for a refusal that comes from unknown IR, so no golden depends on the version on the CI image.
- **Assumed:** two array parameters may be the same array in Nish. In C, and for two shared slices in Rust, they may overlap at any offset. In Rust they may not overlap when one is `&mut`, because the language forbids it. Until `ir-writes` has merged nothing is written, so for a claim that compares no addresses overlap only makes some bytes equal, which the model already allows.
- **Assumed:** each z3 question keeps today's 25-second limit. If the varint round trip needs more (the prototype took 30 s), `ir-writes` first splits the question by size, then raises the limit for the IR reader only, to at most 120 seconds.
- **Assumed:** loops are unrolled as today. If #316 has landed something the IR reader can call, `ir-verdicts` uses it; if not, joining them is a follow-up issue. No second version is built here.
- **If some claims do not reach the same verdict:** the parity table is committed as it is, #314 stays open with the list, and the default does not change.
- **If a compiler's IR needs something not modelled:** the claim is `UNSUPPORTED` with the reason. Models of `nish_arena_grow` and `nish_array_grow` are out of scope.
- **Which run merges first:** the removal run, #317. This run builds meanwhile and merges nothing until its `port-coverage`, `verify-diff`, `spec-targets` and `names-and-overrides` stages are merged. Its `workspace` stage does not hold this run. Recorded in that run's plan as the owner's decision, 2027-01-01.
- **Approved:** by the owner in the lead session, 2027-01-01.
- **Run:** merges on its own · report as a file · deadline 15h

No stage touches CI, release config, `package.json`, agent guidance or another file whose merge needs the owner. There is no shared numbered registry. The repo has no coverage command; `tested-exports` and the mutation rule in `CLAUDE.md` stand in for it.

## Acceptance

Commands run on merged `main` after `npm run build`. `<nish>` is a checkout of nish main.

1. `node scripts/prove-parity.mjs <nish>` lists every claim in `<nish>/claims` with both readers' verdicts and times, and exits 0 because at least one claim ran and all agree (31 `PROVEN` at the time of planning).
2. `node tests/run.mjs cli/prove-ir-write` passes, and its expected output shows the varint round trip and the `http2WriteHeader` claim `PROVEN`.
3. The same cases show a wrong-byte copy and a missing-check copy of each function `REFUTED` and confirmed by the compiled program.
4. The same cases show a claim that fails only when its two arrays are one as `REFUTED`.
5. `node tests/run.mjs cli/prove-c` and `node tests/run.mjs cli/prove-rust` pass, each showing one function `PROVEN` and a broken copy `REFUTED` and confirmed by its compiled program.
6. For each PR this run merged, `git show --diff-filter=MD --name-only <merge> -- tests/cli` names no `prove-*` case that existed at 2bde8c0, and `node tests/run.mjs cli/prove` passes. Without `--reader`, a Nish claim uses the syntax-tree reader.
7. A test with a deliberately wrong model (two `switch` cases swapped) ends in `MISMATCH` and exit 2.
8. A claim whose IR has an instruction vector does not know is `UNSUPPORTED` and names it.
9. `scripts/prove-census.txt` gives accepted and refused counts for the IR reader beside those of the syntax-tree reader.
10. The guide says how to use the reader for Nish, C and Rust, and what a proof from IR rests on.

## Out of scope

Renaming anything or making the IR reader the default. Loop invariants (#316). `push`, newly made arrays, and element types other than `u8`. Models of nish's runtime allocator. Languages other than Nish, C and Rust. Changes to nish, the `spec:` issues or the release PR.

## Tests

Each stage adds tests that fail without its change, and flips each new condition to see one fail. Instruction semantics are checked on fixed values as well as by comparing model and program, because a round trip can pass when both directions are wrong.

## Verification

```bash
npm run build
node tests/run.mjs prove
npm run lint
npm run tested-exports
npm run doc-caps
node scripts/gen-reference.mjs --check
node --test scripts/prove-parity.test.mjs scripts/prove-census.test.mjs
```

The full gate is CI's `ci-gate` job. Branch rules do not require it, so the lead checks it before every merge.
