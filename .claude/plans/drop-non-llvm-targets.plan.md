---
name: Drop verify, diff and the spec targets that do not compile to LLVM
overview: Remove the vector verify and vector diff commands, and the TypeScript (Node), Python, Go and Java targets of vector spec. prove, nish and Rust stay and answer as they do now.
stages:
  - id: port-coverage
    title: Move coverage only Python has to nish and Rust
    goal: Every planted bug that only a Python golden catches today is also caught by a nish or Rust golden
    verification: npm run build && node tests/run.mjs spec/run/rfcbroken && node tests/run.mjs cli && npm run lint
    status: pending
    todos:
      - id: port-rfc-broken
        content: Add broken nish copies of hkdf, x25519, ed25519 and chacha20poly1305 with a golden each
        status: pending
      - id: port-property-broken
        content: Add a broken golden for the X25519 property contract
        status: pending
      - id: port-class-zone
        content: Add the Rust golden for emitting the class with a zone argument
        status: pending
  - id: verify-diff
    title: Remove vector verify and vector diff
    goal: Both commands, their code, formats and guide pages are gone, each name is answered with what happened to it, and the first example in the docs is vector prove
    verification: npm run build && npm test && npm run lint && npm run tested-exports && npm run doc-caps && node scripts/gen-reference.mjs --check && node scripts/check-links.mjs
    status: pending
    todos:
      - id: verify-move-json
        content: Move the JSON writer that spec mutate uses out of src/verify into src/core, with its tests
        status: pending
      - id: verify-delete
        content: Delete both commands, src/verify, the two public functions, and their tests, goldens, fixtures and schemas
        status: pending
      - id: verify-refusal
        content: Answer vector verify and vector diff with a message that says they were removed, with tests
        status: pending
      - id: verify-docs
        content: Rewrite the first proof on vector prove and update the README, guide, docs/AI.md and reference
        status: pending
  - id: spec-targets
    title: Remove the four targets from emit, run, exports and mutate
    goal: The four spec commands accept nish and Rust, refuse a removed language by name, and no Python, Go, Java or Node target code is left
    verification: npm run build && npm test && npm run lint && npm run tested-exports && npm run dogfood && npm run doc-caps && node scripts/gen-reference.mjs --check && node scripts/check-links.mjs
    status: pending
    todos:
      - id: targets-baseline
        content: Record nish and Rust emit output from a binary built at the stage's fork point
        status: pending
      - id: targets-refusal
        content: Add the shared refusal for a removed language and use it in the four commands, with tests
        status: pending
      - id: targets-gates
        content: Remove the dropped languages from src/spec/pr and its tests
        status: pending
      - id: targets-delete
        content: Delete the emitters, run drivers, shrink loops, fixtures, goldens and unit tests
        status: pending
      - id: targets-docs
        content: Update the help, guide pages, docs/AI.md, CodeQL languages and reference
        status: pending
  - id: names-and-overrides
    title: Remove the dropped languages from names and contracts
    goal: A contract that names a dropped language is refused by name, and the name tables hold none of the four
    verification: npm run build && node tests/run.mjs lang && node tests/run.mjs spec && node tests/run.mjs cli && node tests/run.mjs guide && npm run dogfood && npm run mutate-self && npm run lint && npm run tested-exports && node scripts/gen-reference.mjs --check
    status: pending
    todos:
      - id: names-contract-refusal
        content: Refuse an override that names a dropped language, and drop it from the schema and vocabulary
        status: pending
      - id: names-tables
        content: Delete the four name tables and their rules
        status: pending
      - id: names-spec
        content: Trim the language names spec, then rebuild its XML, contract and dogfood test
        status: pending
  - id: workspace
    title: Remove the vector skill, JUnit and the last mentions
    goal: The bundled vector skill is gone, and nothing in the repository fetches, caches, ignores or credits JUnit
    verification: npm run build && npm test && npm run lint && npm run doc-caps -- --base origin/main && node --test scripts/doc-caps.test.mjs && node scripts/check-links.mjs && bash .claude/hooks/session-start.sh
    status: pending
    todos:
      - id: workspace-skill
        content: Delete the vector skill, and let a deleted doc take its size cap with it
        status: pending
      - id: workspace-junit
        content: Delete the JUnit fetch script and every caller and mention of it, and the vector-spec skill's mention of Java
        status: pending
---

# Drop verify, diff and the spec targets that do not compile to LLVM

## Context

vector is moving to LLVM IR. The owner asked to "drop typescript and the non llvm targers", and then to "drop the targets now, and verify and diff too".

- `vector spec` emits, runs, mutates and checks exports of tests in six languages (`emitTargetLanguages` in [target.ts](src/spec/emit/target.ts)). nish and Rust compile to LLVM and stay. The plain TypeScript that Node runs, Python, Go and Java go. nish source looks like TypeScript and is not affected.
- `vector verify` proves a program written in vector's own JSON language and emits TypeScript. `vector diff` proves two such programs equal. Neither reads code that compiles to LLVM. `vector prove`, which reads nish source, stays.

**What is lost.** With them go proofs over real numbers, the equivalence proof between two versions of a function, the check that a proven formula also holds in 64-bit floats, and the loop where an agent writes a small function as JSON and gets a counterexample back. `prove` has none of these today.

**What nish needs.** nish pins a vector release and runs `spec extract`, `check`, `emit`, `run`, `stale`, `exports`, `frozen` and `mutate`, never with `--lang`, and never `verify` or `diff`. None of the contracts in its `contracts/` names another language. Those commands must answer as they do now.

**What breaks for a user of the package.** `@amritk/vector` exports one module, [src/index.ts](src/index.ts):

| export | after |
| --- | --- |
| `vectorVerifyJson(specText, programText)` | gone |
| `vectorDiffJson(oldText, newText)` | gone |
| `vectorRun(argv)` | stays; `verify`, `diff` and the four `--lang` values are refused |
| `vectorAgentsDoc()`, `VECTOR_VERSION` | stay |

`schemas/program.json` and `schemas/spec-plan.json` go too. They are in the repository, not in the package.

## Approach

Five pull requests. The first two run side by side: one adds the coverage that only Python has, the other removes `verify` and `diff`. Then the targets go in one pull request, then the names and contracts. Last, beside the names, go the files that always wait for the owner. `main` stays green after each merge.

One function in [vocab.ts](src/spec/contract/vocab.ts), `vocabRemoved(lang)`, returns the refusal for the four languages and null for anything else. Every command and the contract reader use it (`target.ts` already imports `vocab.ts`, so the other way round would be a cycle), and the wording lives in one place: `--lang python: vector no longer supports python; it was removed (vector emits: nish, rust)`. Each command names its own list where it differs. Exit status is 2 for a flag and whatever a malformed contract gives today for a contract.

## Move coverage only Python has to nish and Rust

**Owns:** `tests/fixtures/rfc-broken/**`, `tests/cli/run-rfc5869-hkdf-sha256-broken/**`, `tests/cli/run-rfc7748-x25519-broken/**`, `tests/cli/run-rfc8032-ed25519-broken/**`, `tests/cli/run-rfc8439-chacha20-poly1305-broken/**`, `tests/cli/run-rfc8439-chacha20-poly1305-carry/**`, `tests/cli/run-x25519-property-broken/**`, `tests/cli/class-emit-zone-rust/**`, `tests/spec/run/rfcbroken_test.ts`, `THIRD_PARTY_NOTICES.md`

Additive, commit type `test`. Runs beside the next stage.

These goldens have no nish or Rust counterpart: `class-emit-zone-python`, `run-rfc5869-hkdf-sha256-python-broken`, `run-rfc7748-x25519-python-broken`, `run-rfc8032-ed25519-python-broken`, `run-rfc8439-chacha20-poly1305-python-broken`, `run-rfc8439-chacha20-poly1305-python-carry` and `run-x25519-property-python-broken`. Plant the same bugs (read them in `tests/fixtures/python/broken/` and `tests/fixtures/x25519/`) in nish.

The way that works, tried on X25519: `--package nish=…` is refused, so copy the std module to `tests/fixtures/rfc-broken/broken/crypto/`, plant the bug, copy the contract with its `module` renamed from `nish/crypto/x25519` to `broken/crypto/x25519`, and run `spec run <copy> --package broken=tests/fixtures/rfc-broken/broken --nish-root .nish`. It exits 1 and names the failed rules. The ChaCha20-Poly1305 contract names its source as `../specs/rfc8439-chacha20-poly1305.xml`, so copy that XML to `tests/fixtures/rfc-broken/specs/` as well. A variant with a second bug in the same module goes in a package of its own. Where a good module is unchanged, import it rather than copy it.

`rfcbroken_test.ts` holds each copied contract to the one in `contracts/`, equal but for the module name, so a copy cannot drift. The copied modules are nish's, under MIT: add them to the vendored excerpts in `THIRD_PARTY_NOTICES.md`. Each golden must fail at least the rules its Python twin fails.

## Remove vector verify and vector diff

**Owns:** `src/index.ts`, `src/verify/**`, `src/cli/verify.ts`, `src/cli/diff.ts`, `src/core/outjson.ts`, `src/spec/pr/report.ts`, `src/spec/pr/mutaterun.ts`, `src/spec/sample/property.ts`, `src/spec/sample/smt.ts`, `tests/verify/**`, `tests/core/outjson_test.ts`, `tests/cli/register_test.ts`, `tests/cli/verify-*/**`, `tests/cli/diff-*/**`, `tests/cli/removed-*/**`, `tests/cli/help*/**`, `tests/cli/no-command/**`, `tests/package/index_test.ts`, `tests/fixtures/*.json`, `tests/fixtures/replay-div/**`, `tests/fixtures/mismatch-z3/**`, `schemas/program.json`, `schemas/spec-plan.json`, `README.md`, `docs/AI.md`, `docs/guide/**`, `docs/reference/**`, `scalar.config.json`, `scripts/gen-reference.mjs`, `scripts/undocumented.txt`

Commit `feat!`, with a `BREAKING CHANGE:` footer that lists the two commands and the two functions. Runs beside the first stage.

- Move `src/verify/emit/outjson.ts` to `src/core/outjson.ts` with its test. [report.ts](src/spec/pr/report.ts) uses it for `spec mutate --json`, whose output does not change. Anything in it that nothing uses any more goes.
- Delete the rest of `src/verify/`, both commands, `vectorVerifyJson` and `vectorDiffJson`, `tests/verify/`, the 22 `verify-*` and `diff-*` goldens, the nine JSON fixtures only they read, and the two schemas. In `gen-reference.mjs` the sentence that counts the schemas must read right for one.
- `tests/fixtures/mismatch-z3/z3` stays: `tests/prove/forged_test.ts` uses it. Helpers in `src/core/` stay as well, even one that only `verify` called, unless a check refuses it: the LLVM reader may want them. Nothing in `src/prove/` imports `src/verify/`, and nothing there changes.
- `vector verify` and `vector diff`, with or without arguments, exit 2 with `vector verify was removed; to prove nish code, use 'vector prove'` and the same for `diff`. Test both through `vectorRun` and a golden, with `verifi` as the neighbour that is still an unknown command. Neither is in `--help`.
- [first-proof.md](docs/guide/getting-started/first-proof.md) and the README's first example become `vector prove` on a function in `tests/fixtures/prove/` (`packet-number.ts` is proven; `pseudocode-claims.ts` is refuted and shows a counterexample). Show real output.
- Delete [proving.md](docs/guide/guides/proving.md), its route, and every link to it. Update the other guide pages that show either command: `index.md`, `installation.md`, `file-formats.md`, `exit-codes.md` (its z3-failure example moves to `prove`) and `proving-nish.md`.
- [docs/AI.md](docs/AI.md) loses what is only about the two commands, and its link to the `vector` skill. What also holds for `prove` is kept and says so.
- Comments in `src/spec/` that point at `verify` code are reworded.

Also update `tests/cli/no-command/stderr`, which lists the commands, and delete `tests/fixtures/replay-div/`, which only two deleted goldens read.

## Remove the four targets from emit, run, exports and mutate

Depends on both stages above. Commit `feat(spec)!`, with a `BREAKING CHANGE:` footer.

**Owns:** `src/spec/emit/**`, `src/spec/run/**`, `src/spec/pr/**`, `src/spec/contract/vocab.ts`, `src/cli/spec-emit.ts`, `src/cli/spec-run.ts`, `src/cli/spec-mutate.ts`, `src/cli/spec-exports.ts`, `tests/spec/**`, `tests/cli/**`, `tests/fixtures/**`, `docs/guide/guides/pr-gates.md`, `docs/guide/guides/testing.md`, `docs/guide/guides/writing-a-spec.md`, `docs/AI.md`, `docs/reference/**`, `scalar.config.json`, `scripts/no-panic.mjs`, `scripts/undocumented.txt`, `.github/workflows/codeql.yml`

One pull request, because the gates import the run drivers: split, one half would carry code the other deletes. Most of it is whole files deleted. The worker commits the gates, then the emitters, then the docs, so that a reviewer can read it in that order. [src/prove/](src/prove/prove.ts) imports `spec/run/run.ts` (`runNishDumpArgv`, `runNishLinkArgv`, `runRemove`) and `spec/emit/lit.ts` (`emitQuote`): those stay as they are.

The gates:

- Add `vocabRemoved` to `vocab.ts` and call it in `exports` and `mutate` before any other check of `--lang`. Java was never in these two and is refused the same way.
- [langexports.ts](src/spec/pr/langexports.ts), [langlex.ts](src/spec/pr/langlex.ts), [langscope.ts](src/spec/pr/langscope.ts), [langsites.ts](src/spec/pr/langsites.ts) and [mutatelang.ts](src/spec/pr/mutatelang.ts) keep Rust only. `gitdiffExportsTypescript`, `lexTypescript`, and the `"typescript"` branches of [scope.ts](src/spec/pr/scope.ts) and [mutate.ts](src/spec/pr/mutate.ts) go. So do the branches in [mutaterun.ts](src/spec/pr/mutaterun.ts) and [exports.ts](src/spec/pr/exports.ts).
- Delete `tests/spec/pr/typescript_test.ts`. In the other tests keep the Rust rows. A row that tests a shared rule only through a dropped language moves to Rust.

The emitters and drivers:

- Before deleting, build the binary at the fork point and save `spec emit` output for nish and Rust over every contract in this repository. Compare after. Any difference is a bug.
- Delete `src/spec/emit/{go,java,python,typescript}.ts`. Trim `emit.ts`, `target.ts`, `shrink.ts` (only `SHRINK_RS` stays), `helpers.ts`, `classes.ts`, `packages.ts` and `file.ts`. `emitTarget*` helpers that `rust.ts` uses stay.
- In [command.ts](src/spec/run/command.ts) the Python, Node, Go and Java drivers go, with `VECTOR_PYTHON`, `VECTOR_NODE`, `VECTOR_GO`, `VECTOR_JAVAC` and `VECTOR_JAVA`. `runRustc`, `runRust` and `VECTOR_RUSTC` stay.
- `emitTargetParse` calls `vocabRemoved` first. Tests through `vectorRun` or the binary: each of the four is refused with "it was removed" and exit 2 in all four commands, with `rust`, `nish`, `zig` and `cobol` as the neighbours. The messages in the `emit-lang-no-emitter` and `emit-lang-unknown` goldens list only nish and Rust. `emit-harness-bad` moves to `--lang rust`.
- Delete every golden in `tests/cli` whose `cmd` names a dropped language (157 of them), `tests/fixtures/{python,go,java,typescript}/`, and the language subfolders of the shared fixtures. `tests/fixtures/languages/` belongs to the next stage. Unit tests keep their Rust and nish rows.
- After this no `.py` file is left, and CodeQL fails on a language with no source, so drop `"python"` from `languages` in `codeql.yml` in this same PR.
- Guide: the Go, TypeScript and Java sections of `testing.md` go, and its planted-bug example moves to the nish one from the first stage. Keep the heading `Other languages` there, which `pr-gates.md` links to. The Python and TypeScript examples in `pr-gates.md` go. `docs/AI.md` and `writing-a-spec.md` lose their mentions. The comment in `scripts/no-panic.mjs` names only Rust.

Mentions of TypeScript that describe a spec's interface syntax ([front.ts](src/spec/front/front.ts)) or nish source stay.

## Remove the dropped languages from names and contracts

Depends on the targets stage. Commit `feat(spec)!`, with a `BREAKING CHANGE:` footer.

**Owns:** `src/lang/**`, `src/spec/contract/**`, `schemas/rfc-contract.json`, `specs/vector-lang-names.md`, `specs/vector-lang-names.xml`, `contracts/vector-lang-names.json`, `contracts/vector-lang-names.coverage.txt`, `tests/dogfood/vector-lang-names_test.ts`, `tests/lang/**`, `tests/fixtures/languages/**`, `tests/spec/contract/**`, `tests/spec/emit/classes_test.ts`, `tests/spec/emit/hyphen_test.ts`, `tests/spec/emit/fixtures/widths/**`, `tests/spec/pr/rename_test.ts`, `tests/cli/check-override-removed/**`, `docs/guide/guides/writing-a-spec.md`, `docs/guide/guides/testing.md`, `docs/reference/**`, `scalar.config.json`, `scripts/undocumented.txt`

- `vocabLanguages()` and the schema's `moduleOverrides` and `names` lose the four keys. `readOverrides` in [read.ts](src/spec/contract/read.ts) refuses one of them with the shared message and where it stands in the contract, before the unknown-key check. An override for a language vector never emitted (Kotlin, Zig, C and so on) is still accepted.
- Only the contract being used is refused. A pull request that deletes such an override must still pass `spec frozen`, though the contract at the fork point has it: [rename.ts](src/spec/pr/rename.ts) loads both. Add a test.
- Delete `src/lang/{go,java,python,typescript}.ts` and their branches in [names.ts](src/lang/names.ts). Other languages keep their tables and names.
- Trim `specs/vector-lang-names.md`: the Go rule goes, and vectors and properties that use a dropped language move to a kept one or go with the rule. Rebuild with `scripts/build-spec.sh`, re-extract the contract, re-emit the dogfood test. Nothing generated is edited by hand.
- The override example in `writing-a-spec.md` uses a kept language.

## Remove the vector skill, JUnit and the last mentions

Depends on the targets stage. Runs beside the names stage. Commit type `build`.

**Owns:** `.claude/skills/vector/**`, `.claude/skills/vector-spec/SKILL.md`, `.claude/hooks/session-start.sh`, `CLAUDE.md`, `scripts/doc-caps.json`, `scripts/doc-caps.mjs`, `scripts/doc-caps.test.mjs`, `scripts/fetch-junit.sh`, `package.json`, `.gitignore`, `.github/workflows/ci.yml`, `tests/run.mjs`, `THIRD_PARTY_NOTICES.md`, `docs/guide/getting-started/installation.md`

- Delete the `vector` skill and its reference. It only drives `vector verify`.
- [doc-caps.mjs](scripts/doc-caps.mjs) refuses to drop a cap even when its document is deleted. Let a cap go only when the document no longer exists and was not renamed. A document that still exists keeps its cap, and a renamed one carries it along. Test all three. `CLAUDE.md` says the same in its sentence about caps.
- JUnit: the fetch script, its npm script, the session hook's line, the CI cache and fetch steps, the test runner's setup, the notice, and the table row and install step that mention it. The comment in `ci.yml` about the runner's toolchains names only Rust.
- The `description` in `package.json` says what vector does now. The `vector-spec` skill's one mention of Java (line 115) goes.

This pull request waits for the owner's yes: it changes `CLAUDE.md`, two skills and a session hook. Nothing else waits on it.

In `installation.md`, the paragraph on what `npm test` needs drops `python3`, `go`, the JDK and JUnit, and keeps `rustc`.

## Decisions

**Approved:** by the owner in this session, 2027-01-01 ("Approved"), sent before the revised plan was shown to them. It covers the removal. No merge of a sensitive path is approved in advance.

- **When do the targets go: now, or once the LLVM reader is shown to be as good?** Now. The owner, 2027-01-01: "drop the targets now, and verify and diff too".
- **What happens to `vector verify` and `vector diff`, which need TypeScript?** Both go in this run, and neither is pointed at another language. Same answer.
- **Which run merges first?** This one. The LLVM reader (#314) and loop invariants (#316) runs build meanwhile and merge after the removal. Owner, 2027-01-01. They need the first four pull requests, not the last, which changes no code of theirs.
- **Assumed:** a contract that names a dropped language is refused by name, not ignored. Ignoring it would hide that the override no longer does anything.
- **Assumed:** languages vector knows how to name but never emitted stay in contracts and name tables.
- **Assumed:** a removed command is answered by name for now, like a removed language.
- **Not approved in advance:** the `codeql.yml` change. It drops Python from the security scan, because no Python file is left and the scan fails without one. The targets pull request waits for the owner's yes to it.
- **If a planted bug cannot be written in nish:** write it in Rust. If neither works, keep the Python golden out and list the lost coverage in the PR.
- **Releases:** the release pull request (#312) is merged before the first breaking stage or after the fourth, not between them, so no release ships half of the removal. The owner merges releases.

**Run:** merges on its own · report as a file · deadline 14h

## Acceptance

1. `vector spec emit`, `run`, `exports` and `mutate` with `--lang python`, `go`, `java` or `typescript` each exit 2 with a message that names the language and says it was removed.
2. `vector verify` and `vector diff` exit 2 with a message that says they were removed and names `vector prove`. `vector --help` lists neither, and `src/index.ts` exports neither `vectorVerifyJson` nor `vectorDiffJson`, and otherwise what it did before.
3. `vector prove` gives the same output and exit status on every fixture in `tests/fixtures/prove/` as a binary built at commit 2bde8c0.
4. `vector spec emit` for nish, over every contract in this repository's and nish's `contracts/`, and for Rust, wherever it emitted before, gives byte for byte what the binary built at 2bde8c0 gives. The dropped vectors of `vector-lang-names` are the one exception.
5. On nish's repository, `spec check`, `extract --check`, `exports`, `frozen` and `mutate`, run as its CI runs them, give the same output and exit status as the binary built at 2bde8c0.
6. A contract with a module or name override for a dropped language is refused with a message that names the language and says it was removed. One for Kotlin is accepted.
7. Each bug in the seven Python goldens listed in the first stage fails a nish or Rust golden on `main`.
8. No emitter, run driver, name table, fixture, golden, guide section, help text or script for the four languages is left. What remains of the words is about nish source, a spec's interface syntax, a contract's own source commands (`python3 -c`), or repository tooling.
9. No guide page, README section, skill or reference page describes `vector verify` or `vector diff` as something to run. The first-proof page works as written with `vector prove`.
10. JUnit is not mentioned anywhere but `CHANGELOG.md`.
11. CI is green on `main`, CodeQL included.
12. The squashed commits that remove behaviour carry `!`, and the next release pull request lists them as breaking in a minor version.

Criteria 8, 9 and 10 are complete only once the last pull request has the owner's yes.

## Out of scope

- The LLVM IR reader, loop invariants, and anything in `src/prove/`.
- Removing nish's syntax-tree reader from `prove`.
- Real numbers or equivalence proofs in `prove`.
- Renaming the package, or proposing a name.
- The open `spec:` issues. The close-out lists those this makes smaller or pointless.
- Changes to amritk/nish.

## Tests

Each refusal is tested through `vectorRun` or the binary, with its neighbours, and fails without the change. Shared rules tested only through a dropped language move to Rust or nish. Existing nish, Rust and `prove` goldens do not change, except the help, the missing-command message (`no-command`), the two language-list messages and `emit-harness-bad`.

## Verification

Every stage runs its own command above. CI on each push is the full gate. Criteria 3, 4 and 5 are checked at the end with two binaries: one built at 2bde8c0, one at the merged `main`.
