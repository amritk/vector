---
name: Prove loops with invariants
overview: vector prove summarises a loop by an invariant it guesses or the claim file states, so a claim about a loop over a whole u8[] is PROVEN for any length. Closes issue 316.
stages:
  - id: invariant-core
    title: The invariant module
    goal: A module that knows nothing of how a program was read takes one loop as SMT terms and says which invariants hold, whether the loop ends, and which stated invariant failed at which step
    verification: npm run build && node tests/run.mjs prove/invariant && npm run lint && npm run tested-exports && node scripts/gen-reference.mjs --check
    todos:
      - id: core-input
        content: Define the loop description another reader can build, with its types, entry values, one turn and exits
        status: pending
      - id: core-steps
        content: Ask the entry, kept and measure questions, split by path and by conjunct
        status: pending
      - id: core-guess
        content: Guess counter bounds, no earlier exit, exit equalities and a measure, and drop guesses until none fails
        status: pending
      - id: core-report
        content: Return the facts after the loop, or the stated invariant that failed, its step and its place
        status: pending
      - id: core-tests
        content: Unit tests from hand-written SMT loops, both issue loops and their broken copies included
        status: pending
  - id: concrete-samples
    title: Sample a function z3 cannot unroll
    goal: The run against the compiled program still covers every reachable branch when z3 cannot solve the unrolled function, so a cube root can be checked at all
    verification: npm run build && node tests/run.mjs prove/conform && node tests/run.mjs prove/forged && node tests/run.mjs cli/prove && node tests/run.mjs cli/sampling && node tests/run.mjs guide && npm run lint && npm run tested-exports && npm run doc-caps && node scripts/gen-reference.mjs --check
    todos:
      - id: samples-cap
        content: Cap the memory of the first sampling script, so z3 answers with an error and is not killed
        status: pending
      - id: samples-literal
        content: When that script fails or leaves a branch open, evaluate the model on literal inputs and note the branches they reach
        status: pending
      - id: samples-rest
        content: Ask about each branch left alone in its own script, and refuse as today when one stays undecided
        status: pending
  - id: guessed-loops
    title: Loops whose invariants are guessed
    goal: The syntax-tree reader hands its loops to the invariant module, so the claim that httpFieldValueValid accepts no CR, LF or NUL is PROVEN with no length in it
    verification: npm run build && node tests/run.mjs prove && node tests/run.mjs guide && npm run lint && npm run tested-exports && npm run doc-caps && node scripts/gen-reference.mjs --check
    todos:
      - id: guessed-head
        content: Describe a for, while, do and for-of loop to the invariant module from one turn of its body
        status: pending
      - id: guessed-after
        content: Model the state after the loop as one last turn that leaves from any state the invariant allows
        status: pending
      - id: guessed-order
        content: Try invariants where prove gives up today, after the search for a counterexample
        status: pending
      - id: guessed-goldens
        content: Goldens for the real httpFieldValueValid, a copy that lets CR through, and loops that must stay unproven
        status: pending
      - id: guessed-docs
        content: Update the proving guide, docs/AI.md and the generated reference
        status: pending
  - id: stated-loops
    title: Invariants an author states
    goal: A claim file states an invariant and a measure for a loop it names, a false one is named and never leads to PROVEN, and quicRecoveryCbrt is PROVEN from a claim file alone
    verification: npm run build && node tests/run.mjs prove && node tests/run.mjs guide && npm run lint && npm run tested-exports && npm run doc-caps && node scripts/gen-reference.mjs --check
    todos:
      - id: stated-read
        content: Read Loop-N-Invariant and Loop-N-Measure functions from the claim file as hints, and refuse one that matches nothing
        status: pending
      - id: stated-use
        content: Check stated invariants with the guessed ones, and name the one that fails and its step
        status: pending
      - id: stated-cbrt
        content: Goldens for quicRecoveryCbrt, its broken copies, and a false invariant on a true claim
        status: pending
      - id: stated-docs
        content: Document the hints in the proving guide, docs/AI.md and the generated reference
        status: pending
---

## Context

`vector prove` unrolls a loop up to 256 turns, or 32 when the array can have any length. The claim that nish's `httpFieldValueValid` accepts no CR, LF or NUL is therefore `BOUNDED`, and a cube-root claim about `quicRecoveryCbrt` is `UNKNOWN`. [Issue 316](https://github.com/amritk/vector/issues/316) asks for invariants: a statement true on entry, kept by every turn, with a measure that shrinks, so that after the loop the statement and the failed test are all that is known.

The owner wants LLVM IR to replace nish's syntax tree as what `prove` reads, once it is shown to be as good. Another run builds that reader for issues 314 and 315. So everything that does not depend on the reader goes in its own module, and lands first.

Measured while planning, with the pinned z3 4.16.0 over 64-bit bit-vectors:

- **`httpFieldValueValid`'s loop, any length:** entry, kept and use are each decided within 35 ms. A copy that lets CR through fails the use question in 20 ms.
- **`quicRecoveryCbrt` can be decided, if the questions are split.** One query for a whole turn times out at 80 s. Split by branch and by conjunct, each query takes 8 ms to 0.6 s, and the measure 0.8 s. After the loop, `cube < (lo + 1)³` times out when asked directly, but takes 11 ms once `hi = lo + 1` has been proved, which takes 0.3 s. Broken copies (`lo = mid + 1`, `<` for `<=`) are refused.
- **Sampling is what blocks it today.** Before a claim is `PROVEN`, vector runs the compiled function on sample inputs. For the cube root, z3 runs out of memory finding them, even when the claim is trivial. With the input written as a literal, evaluating the same model takes about 30 ms, 51 literal inputs reach every branch but two, and z3 refutes those two in 50 ms each when asked alone.

## Approach

- **A new module, [`src/prove/invariant.ts`](src/prove/invariant.ts), takes a loop as SMT terms and knows no syntax tree.** It guesses, checks, drops what fails and repeats until nothing more fails. Both readers can call it.
- **The syntax-tree reader goes away once the LLVM IR reader is as good,** so anything both readers could use goes in the module: guesses, questions, the facts after the loop, reading a hint's name, and the wording of a failure.
- **[`src/prove/smt.ts`](src/prove/smt.ts) keeps only the thin part:** run one turn of a loop from an unknown state, hand the result over, and continue after the loop from what comes back.
- **The search for a counterexample stays first and unchanged.** Only it can produce `REFUTED`, and only after the compiled program confirms the input. Invariants can turn `BOUNDED` or `UNKNOWN` into `PROVEN`, and nothing else.
- **An author states an invariant as an ordinary function in the claim file,** tied to the loop by its name. Nothing is written in `std/`, and a C or Rust claim can do the same.

Order: `invariant-core` and `concrete-samples` run side by side. `guessed-loops` needs both: the module from one, and the other edits the same guide page first. `stated-loops` needs `guessed-loops`, and its PR carries `Fixes #316`.

**Shared (append-only):** `scalar.config.json`, `docs/reference/modules/index.md`

## The invariant module

**Owns:** `src/prove/invariant.ts`, `tests/prove/invariant_test.ts`, `docs/reference/modules/prove/invariant.md`

Depends on nothing. It imports [`src/prove/ask.ts`](src/prove/ask.ts) and [`src/core/z3.ts`](src/core/z3.ts) and changes neither. It imports nothing from `smt.ts`, `program.ts` or `prove.ts`.

**Input.** A class describing one loop: the SMT lines that come before it; each variable the loop changes, with its source name, SMT constant, sort, signedness and entry value; the condition under which the loop is entered; the lines of one turn and, for each path through it, its condition and either the next state or how it leaves (test failed, break, return, panic); any stated invariants and measure, each with a name and a place. The lines of a turn say whether they declare fresh constants.

**The three questions.** Entry: the invariant holds when the loop is reached. Kept: from any state where the invariant and the loop test hold, every path that goes on ends in a state where it holds. The first turn of a `do` loop runs before any test, so the description says when a loop tests late, and "on entry" then means after that first turn, which the caller has run from the entry values. Measure: it is not negative, and every path that goes on makes it strictly smaller, in the signedness of its type. Ask one query per path and per conjunct, never one for the whole turn. z3's `unknown`, a timeout or an error counts as failed.

**Guesses.** For each changed number: it stays at or above, and at or below, its entry value; the same against each value the loop test compares it with. For a loop that can leave early: no element before the counter made it leave, written by re-binding the turn's lines as nested `let` under a quantified index. Make that guess only when the exit depends on the index and on values the loop does not change, and the turn declares no fresh constant; otherwise leave it out. Measures: bound minus counter, and counter minus bound. Drop each guess that fails and repeat with the rest until none fails. A stated invariant is never dropped quietly: when it fails, the answer names it, its step (`on entry`, `after a turn`) and its place.

**After the loop.** The facts are the invariants kept, with the loop's leaving condition. Also guess `v = u` and `v = u + 1` between changed variables on the path where the test failed, prove each, and return those that hold as facts: the cube root needs this.

**Output.** Either the facts kept and the measure used, or a reason: no measure found, or the stated invariant that failed and where. The answer type has no place for an input, because a state that breaks an invariant may never be reached.

Use a fixed time limit per query (5 s) and one for the whole loop (60 s), and cap the number of guesses. Put each as a named constant. Queries about one loop that take the same lines go in one script where that does not slow them.

Tests feed hand-written SMT: the byte loop and the cube root from **Context**, each broken copy, an invariant false on entry, one that a turn breaks, a measure that stays equal (`<=` for `<`), a measure that goes below zero by wrapping, a loop that never ends, and a z3 that answers `unknown`. Flip each comparison in the module and see a test fail.

## Sample a function z3 cannot unroll

**Owns:** `src/prove/conform.ts`, `tests/prove/conform_test.ts`, `docs/reference/modules/prove/conform.md`, `tests/cli/sampling-*/**`, `tests/fixtures/sampling/**`, `docs/guide/guides/proving-nish.md`, `docs/AI.md`

Depends on nothing. The change is in `proveSamples` in [`src/prove/conform.ts`](src/prove/conform.ts). Every other claim keeps the samples and the output it has now, so no existing golden changes.

1. Start the existing sampling script with `(set-option :memory_max_size 1500)`. z3 then exits 101 after about 1.3 s on the cube root, where today it can use all the machine's memory and be killed.
2. When the script fails (`proveAsk` answers `Err`: out of memory, or a timeout that ends the process), or leaves a branch undecided, evaluate the model on literal inputs: replace each input's `declare-const` by a `define-fun` with the value, and read every branch condition, the answer and `panics` with `eval`. Use the corners there are now and about 50 more values spread over each width, from a fixed sequence, so a run repeats exactly. Drop an input that breaks one of the model's own input assertions (a range, an enum's members, an array's length), and one on which the loop is unrolled to its limit.
3. Ask z3 about each branch no literal input reached, each in its own script. `unsat` means it cannot be reached; `sat` gives its sample. Undecided keeps today's refusal, word for word.

A branch is never skipped without an answer. A new golden takes a function whose first script fails (the cube root through `nish/net/quic-recovery`, with the claim `x > 0 || quicRecoveryCbrt(x) === 0`) and prints `PROVEN` with its sample count. Another has a wrong model of such a function and prints `MISMATCH`; build it as the existing `tests/fixtures/prove/lie/` cases do. Unit tests cover the cap, a branch only step 3 reaches, one that stays undecided, and a literal the input assertions forbid. In the guide, "What a proof rests on" gains one sentence on how inputs are found when z3 cannot unroll; change `docs/AI.md` only if it describes this.

## Loops whose invariants are guessed

**Owns:** `src/prove/smt.ts`, `src/prove/prove.ts`, `tests/prove/smt_test.ts`, `tests/prove/prove_test.ts`, `tests/prove/forged_test.ts`, `tests/prove/loops_test.ts`, `tests/fixtures/mismatch-z3/**`, `tests/cli/prove-*/**`, `tests/fixtures/prove/**`, `docs/guide/guides/proving-nish.md`, `docs/guide/guides/exit-codes.md`, `docs/guide/index.md`, `docs/AI.md`, `docs/reference/modules/prove/smt.md`, `docs/reference/modules/prove/prove.md`, `docs/reference/command-line/prove.md`

Depends on `invariant-core` and `concrete-samples`. The second is for the guide page both edit, and because a claim proved here is sampled too.

**Finding the loop.** In a new mode of `ProveCtx`, `proveLoop` in [`src/prove/smt.ts`](src/prove/smt.ts) does not unroll. It gives each variable the loop changes a fresh constant, runs one turn of the condition, body, `continue`s and update clause from there, and describes the result to the invariant module. A `for…of` has a hidden index that starts at 0, rises by 1 and stops at the array's length. A `do` loop's first turn is run from the entry values, as today, and the loop is described from the state after it; a `do` loop whose body is never followed by another turn needs no invariant.

**Inputs.** In this mode an array's length is limited only by its type. Do not reuse `c.long` of `proveInputs`: it asserts that some array is longer than `--max-length`, which is false for a claim with no array and would make anything `PROVEN`. Do not reuse the capped form either: it proves only 0 to 16. A test for each: a false claim with no array, and one that fails only at length 17.

**After the loop.** Run one more turn from an arbitrary state the facts allow, and assume it leaves: by the test, `break`, `return` or a panic. **Every fact and the leaving condition are asserted only under the condition that this call reaches the loop**, with fresh constants for each call. Unguarded, they would drop the inputs that never reach it, and a false claim could be `PROVEN`: in `if (n > 0) { loop }` with the invariant `n > 0`, every `n <= 0` would vanish. Test that case, and a function called twice. A panic in the body counts as it does today, so a turn that may panic from an allowed state keeps the claim from being `PROVEN`.

**Loops inside loops.** An inner loop in a summarised turn is unrolled as today when it has a fixed number of turns, and otherwise the claim is refused with a message naming it. Two loops one after the other are both summarised.

**When.** In [`src/prove/prove.ts`](src/prove/prove.ts), after the search for a counterexample, where the answer today would be `BOUNDED` or `UNKNOWN`: the any-length query did not prove it, a loop ran past 256 turns, or z3 did not decide the unrolled claim. That includes z3 running out of memory on it, which today ends the command with exit 2 (measured on the cube-root claim): cap that script's memory, high enough that no golden changes, and treat this one failure as undecided. Any other z3 failure stays exit 2.

Success passes everything a `PROVEN` passes today: the check that the claim says something about the functions it calls, with loops summarised the same way; `units` and `about` filled, so the compiled functions are sampled and a wrong model is a `MISMATCH`. Test each on a claim only invariants prove. Success is `PROVEN`, with no length and no limit on turns in the output. Failure keeps today's verdict and adds the reason from the invariant module. `sat` in this mode is not a counterexample: it goes to neither `REFUTED` nor the samples.

**Goldens and tests.** The real `httpFieldValueValid` through `nish/net/http-fields`, claim with no length, is `PROVEN`. A copy in `tests/fixtures/prove/` that lets CR through is `REFUTED` with an input the program confirms. A loop that never ends, one that needs an invariant nobody guesses, and one whose body may panic at any length are not `PROVEN`. Existing goldens that now print `PROVEN` are regenerated, each checked by hand to be true for every length; one false claim found `PROVEN` stops the stage. Keep a `BOUNDED` example in the guide, with a claim that stays so.

**Docs.** In the guide: the verdict table, "Byte arrays", "Loops" and "What a proof rests on". `docs/AI.md` is 1 byte under its cap, so shorten in place.

## Invariants an author states

**Owns:** `src/prove/smt.ts`, `src/prove/prove.ts`, `src/prove/program.ts`, `src/cli/prove.ts`, `tests/prove/smt_test.ts`, `tests/prove/prove_test.ts`, `tests/prove/program_test.ts`, `tests/prove/forged_test.ts`, `tests/prove/loops_test.ts`, `tests/prove/stated_test.ts`, `tests/fixtures/mismatch-z3/**`, `tests/cli/prove-*/**`, `tests/fixtures/prove/**`, `docs/guide/guides/proving-nish.md`, `docs/guide/guides/exit-codes.md`, `docs/AI.md`, `docs/reference/modules/prove/smt.md`, `docs/reference/modules/prove/prove.md`, `docs/reference/modules/prove/program.md`, `docs/reference/modules/cli/prove.md`, `docs/reference/command-line/prove.md`

Depends on `guessed-loops`. Its PR carries `Fixes #316`.

**The form.** A claim file may hold functions named `<function>Loop<N>Invariant` and `<function>Loop<N>Measure`, where N counts the function's loops from 1 in source order. Each parameter is matched by name to a variable visible where the loop starts. This is accepted by the pinned nish today:

```ts
const quicRecoveryCbrtLoop1Invariant = (cube: u64, lo: u64, hi: u64): boolean =>
  lo < hi && hi <= 40000 && lo * lo * lo <= cube && cube < hi * hi * hi
const quicRecoveryCbrtLoop1Measure = (lo: u64, hi: u64): u64 => hi - lo
```

**Hints, not claims.** A function with such a name is a hint when `<function>` is one the claims reach, exported or not. It is then not proved as a claim of its own, and an exported measure is not refused for its return type. An invariant returns a boolean and a measure an integer. A hint whose function no claim reaches, or that names a loop or variable that does not exist, or has the wrong type, is never ignored: it prints `UNSUPPORTED` under the hint's own name with the reason, and the command exits 1. Returning `Err` would not do, since `src/cli/prove.ts` turns each into exit 2. No claim that reaches that loop is `PROVEN` in the same run. An invariant that panics counts as false.

**Using them.** Each `&&` part is its own conjunct. They go to the invariant module with the guesses. When a claim reaches a loop with a hint, try invariants before the long any-length query, still after the search for a counterexample. A stated invariant that fails gives `UNKNOWN`, naming the function, the loop's place and the step: for example `quicRecoveryCbrtLoop1Invariant does not hold after a turn of the loop at …`. This holds even when the claim could be proved without it, because the author said something false.

**Goldens and tests.** A cube-root claim (`r³ <= x < (r + 1)³` for `0 < x < 40000³`) on the real `quicRecoveryCbrt` is `PROVEN`. Copies with `lo = mid + 1` and with `<` for `<=` are not. A true claim with a false invariant is `UNKNOWN` and names it, once false on entry and once broken by a turn. A measure that does not shrink is not `PROVEN`. Each refused hint has a row.

If the cube root cannot be made to pass within the time limits, drop its golden, say so in the PR and the guide, and land the rest: `Fixes #316` does not depend on it.

## Decisions

- **How an author states an invariant:** a function in the claim file, named for the function and the loop. It needs nothing in `std/`. For C and Rust, claims are also compiled functions ([issue 314](https://github.com/amritk/vector/issues/314)), and debug info carries the variable names. The weak point is that adding a loop earlier in a function renumbers the later ones; the hint then usually names a variable that is not there, or fails, and is never silently wrong.
- **Whether the cube root can be decided over 64-bit bit-vectors:** yes, measured above, if the questions are split and sampling is fixed.
- **Assumed:** a loop without a measure is never `PROVEN`, even when the claim holds whenever the loop ends. The issue lists the measure as a condition.
- **Assumed:** a false stated invariant makes the claim `UNKNOWN` even if the claim could be proved without it.
- **Assumed:** the output keeps its present verdict words, flags and exit codes. No flag is added.
- **The other run (314 and 315):** no tracking issue was open when this was written. Before each merge that touches `src/prove/prove.ts`, `src/cli/prove.ts` or the docs, read its ledger. If its PR on the same file is already converged, that one merges first and ours updates from `main`; otherwise ours goes first. Tell that run when `invariant-core` has merged.
- **Merge order across the three vector runs (owner's decision, relayed by the session that started this one):** nothing merges until the "vector drop non-LLVM targets" run has landed its removal on `main`, meaning every removal PR on its tracking issue is merged, or the owner says to go ahead. Building is not held. Afterwards update each branch from `main` and regenerate the reference, never resolve it by hand. That run removes `vector verify` and `vector diff`, so build on nothing in `src/verify/`. It may trim `src/spec/run/run.ts` and `src/spec/emit/lit.ts`, which `src/prove/` imports.
- **Fallback:** if `concrete-samples` is escalated, `guessed-loops` and `stated-loops` go on without it, and without the real cube-root golden, and say so.
- **Approved:** 2027-01-01 by the owner, in the lead session, with the run settings below. The review of the draft came back afterwards with nine findings, all fixed here. They make the soundness rules explicit and run `guessed-loops` after `concrete-samples`; no stage, scope or criterion changed.
- **Run:** merges on its own · report as a file · deadline 9h

## Acceptance

On merged `main`, with a fresh build:

1. `vector prove` on a claim file saying the real `httpFieldValueValid` accepts no CR, LF or NUL, with no length in the claim, prints `PROVEN` and exits 0. The output names no length limit.
2. The same claim about a copy that lets CR through prints `REFUTED` with an input containing 13 that the compiled program confirms, and exits 1.
3. A true claim whose file states a false invariant is not `PROVEN`. The output names the invariant and whether it failed on entry or after a turn, and prints no counterexample.
4. A claim that reaches a loop that never ends is not `PROVEN`.
5. A claim file that states the cube-root invariant and measure proves the cube-root claim about the real `quicRecoveryCbrt`, with nothing added to nish's `std/`; or the guide and the closing PR say why it cannot.
6. A hint that names a loop, function or variable that does not exist is refused by name, exit 1.
7. `src/prove/invariant.ts` imports neither `smt.ts` nor `program.ts`.
8. Every claim that was `PROVEN` or `REFUTED` in the goldens before the run still is.

## Out of scope

- Reading LLVM IR, and array writes: issues 314 and 315.
- Invariants for an inner loop with no fixed number of turns.
- Any change in nish. A claim file there for `httpFieldValueValid` and `quicRecoveryCbrt` is a separate change, named in the close-out.
- Renames, the open `spec:` issues, and the release PR.

## Tests

Each stage names its tests above. Rules from [`CLAUDE.md`](CLAUDE.md) hold throughout: a new refusal lands with a test that fails without it, and each condition added is flipped once to see a test fail.

## Verification

Each stage's `verification` line, then the full gate in CI. After the last merge, run the acceptance criteria against a fresh build of `main`.
