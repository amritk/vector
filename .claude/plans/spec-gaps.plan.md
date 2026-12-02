---
name: Close the gaps that keep specs out of vector
overview: Nine gaps found while regenerating nish's spec contracts with vector 0.7.0 keep vectors, warnings and whole modules out. This plan closes them in six code stages, ordered so that no two concurrent stages edit the same source file, plus one guidance stage for the vector-spec skill.
stages:
  - id: prose-pairing
    title: Table rows, repeated labels and byte arrays pair with prose
    goal: The fidelity gate pairs a number printed in a table row with the row's other values, pairs a printed string with one of several labelled values in its own round, and counts byte-array arguments in a prose sentence (gaps 1, 8, 9)
    verification: npm run build && node tests/run.mjs gates/fidelity && node tests/run.mjs gates/cases && node tests/run.mjs xml && node tests/run.mjs cli/check- && npm run lint && npm run tested-exports
    todos:
      - id: table-row-sentence
        content: Treat one table row's cells as one sentence for prose pairing in xmlBlock (src/spec/xml/text.ts) and gateProseParagraphs (fidelity.ts), with the row edge a hard sentence end — see Table rows
        status: pending
      - id: repeated-label-round
        content: Pair a printed string with one of several labelled values when its lines fall inside that value's round in gateOneTestCase (fidelity.ts), and keep refusing every look-alike — see Repeated labels
        status: pending
      - id: byte-array-prose
        content: Reproduce the SCRAM warnings for 4096 and 0 from RFC 7677 and make gateProseCount count a byte-array argument as a token — see Byte arrays in prose
        status: pending
      - id: prose-docs
        content: Update writing-a-spec.md and docs/AI.md for all three rules, staying under the docs/AI.md cap — see Docs
        status: pending
  - id: call-labels
    title: Call labels in Markdown cells
    goal: A Markdown spec can label a vector the way RFC 7914 section 11 prints it, PBKDF2-HMAC-SHA-256 (P="passwd", S="salt", c=1, dkLen=64), and extracts to the same contract the JSON form holds (gap 2)
    verification: npm run build && node tests/run.mjs contract/literals && node tests/run.mjs extract/profile && node tests/run.mjs cli/label- && node tests/run.mjs cli/extract-labels && npm run lint && npm run tested-exports
    todos:
      - id: label-grammar
        content: Extend the label grammar in src/spec/contract/literals.ts (literalsLabelled and the parenthesised group) to take name=value pairs with quoted strings — see Call label grammar
        status: pending
      - id: label-profile
        content: Carry the call label through src/spec/profile/profile.ts so a Markdown cell and the JSON form extract to byte-identical contracts — see Call label grammar
        status: pending
      - id: label-goldens
        content: Add tests/cli/label-* goldens for RFC 7914 section 11 (extract, then check, plus an args-out-of-order refusal) — see Call label grammar
        status: pending
  - id: class-args
    title: Functions that take or return a class
    goal: A contract can describe a function whose parameter is a class built from plain values, or whose result is a class read back through a projection, and the Nish emitter tests it (gap 3)
    verification: npm run build && node tests/run.mjs emit/ && node tests/run.mjs contract/shape && node tests/run.mjs gates/signatures && node tests/run.mjs front && node tests/run.mjs cli/class- && node tests/run.mjs cli/emit- && npm run lint && npm run tested-exports && npm run dogfood && node scripts/gen-reference.mjs --check
    todos:
      - id: class-model
        content: Add the object form to the contract model, schema, reader, writer and shape checks (src/spec/contract/*, schemas/rfc-contract.json) — see Class design
        status: pending
      - id: class-front
        content: Read class-typed parameters and returns from a Nish module in front.ts and gates/signatures.ts, replacing the "is not a ts-interface type" refusal for classes — see Class design
        status: pending
      - id: class-emit
        content: Emit the Nish wrapper that builds the object and projects the result (emit/emit.ts), and refuse the form in the other four languages through emit/target.ts — see Class design
        status: pending
      - id: class-goldens
        content: Add tests/cli/class-* goldens for an HmacKey-like factory parameter and a TzifZone-like projected return, each run on a correct and a broken implementation — see Class design
        status: pending
  - id: byte-literals
    title: Long repeats and non-ASCII strings
    goal: A repeated run may expand past 65536 bytes (SHA test 3, one million "a") without inlining it into the emitted test, and a string may hold any Unicode text, tested as its UTF-8 bytes (gaps 5, 6)
    verification: npm run build && node tests/run.mjs contract/ && node tests/run.mjs emit/ && node tests/run.mjs sample && node tests/run.mjs cli/bytes- && npm run lint && npm run tested-exports && npm run dogfood
    todos:
      - id: repeat-cap
        content: Raise LITERALS_MAX_REPEAT (literals.ts), expand repeats without per-byte work in sample/eval.ts and fidelity gateLitHex — see Long repeats
        status: pending
      - id: repeat-emit
        content: Emit a repeat helper call instead of inlined hex above a size threshold in every emitter (emit/lit.ts, emit.ts, typescript.ts, python.ts, rust.ts, go.ts, helpers.ts) — see Long repeats
        status: pending
      - id: utf8-strings
        content: Accept non-ASCII text in str (chars.ts charsIsStringText and its callers, schema pattern) as UTF-8 bytes, and quote it so every emitter passes the same bytes — see UTF-8 strings
        status: pending
      - id: bytes-goldens
        content: Add tests/cli/bytes-* goldens for RFC 6234 SHA test 3 and a non-ASCII string vector, run in each language on a correct and a broken implementation — see Long repeats
        status: pending
  - id: format-cite
    title: A format constant cited to its source
    goal: The Format paragraph's constant (the 04 before a P-256 public key) may cite the section that defines it, and the gate checks that section prints it (gap 7)
    verification: npm run build && node tests/run.mjs byte_parts && node tests/run.mjs format && npm run lint && npm run tested-exports && node scripts/gen-reference.mjs --check
    todos:
      - id: format-cite-model
        content: Add the cited form of Format to profile.ts, the contract model, schema, reader, writer and shape — see Format cite
        status: pending
      - id: format-cite-gate
        content: Check the cited section prints the constant in the cite or fidelity gate, pinned by SHA-256 like every source the gate reads — see Format cite
        status: pending
      - id: format-cite-goldens
        content: Add goldens for P-256 with 04 cited to RFC 5480 section 2.2, a wrong constant and an edited source — see Format cite
        status: pending
  - id: computed-args
    title: Arguments computed by another function
    goal: An argument may be written as a call such as sha256("sample"), accepted only when a sibling cited vector gives that call's value, and emitted as the call (gap 4)
    verification: npm run build && node tests/run.mjs contract/ && node tests/run.mjs gates/derive && node tests/run.mjs extract/profile && node tests/run.mjs emit/ && node tests/run.mjs cli/computed- && node tests/run.mjs result-cite && npm run lint && npm run tested-exports && npm run dogfood && node scripts/gen-reference.mjs --check
    todos:
      - id: call-literal
        content: Add a call literal (function name plus literal args) to the contract model, schema, literals.ts and profile.ts — see Computed arguments
        status: pending
      - id: call-unify
        content: Accept a call literal only when gates/derive.ts unifies it with a sibling cited vector, and refuse truncated, iterated, toleranced or null siblings — see Computed arguments
        status: pending
      - id: call-emit
        content: Emit the call in every emitter and refuse it in the sampler — see Computed arguments
        status: pending
      - id: computed-goldens
        content: Add tests/cli/computed-* goldens (sha256("sample") as an ECDSA argument, no sibling, a truncated sibling) — see Computed arguments
        status: pending
  - id: skill-docs
    title: The vector-spec skill learns the new forms
    goal: .claude/skills/vector-spec/SKILL.md describes every form the six stages added, within its byte cap
    verification: npm run doc-caps && npm run lint
    todos:
      - id: skill-update
        content: Rewrite the affected parts of .claude/skills/vector-spec/SKILL.md, shortening elsewhere to stay under 24320 bytes — see Skill docs
        status: pending
---

# Close the gaps that keep specs out of vector

## Context

nish regenerated its spec contracts with vector 0.7.0 and hit nine gaps. They leave warnings standing (TZif 79, ChaCha20 8, SCRAM 2), force spec authors to repeat table values in prose (as PBKDF2 had to), and keep whole modules out: every module whose API takes or returns a class (`std/temporal.ts`, `std/crypto/jwt.ts`, `std/net/qpack`, `std/net/dns-message`, the RFC 7396 merge patch in `std/json-typed`, the HPACK Huffman coder, plus `TzifZone`, `HmacKey`, `HkdfScratch`, `P256SignScratch`, `RsaSignScratch` and `RsaPublicKey`).

Base: `main` at `5d39e12`. The base `npm test` passes: 462 cases, 0 failed, about 5 minutes. No known environment failures. Only `spec-xml-drift` (kramdown-rfc and xml2rfc) runs in CI alone.

## Approach

**Order.** The stages share source files heavily (`fidelity.ts`, `literals.ts`, `profile.ts`, the contract model and the emitters). So they run in waves, and no two concurrent stages own the same source file:

| wave | stages | waits for |
|---|---|---|
| 1 | `prose-pairing`, `call-labels`, `class-args` | nothing |
| 2 | `byte-literals` | all of wave 1 (`literals.ts`, `shape.ts`, `front.ts`, the emitters, `fidelity.ts`) |
| 3 | `format-cite` | `byte-literals` (`shape.ts`, the schema) |
| 4 | `computed-args` | `format-cite` (it touches nearly every module) |
| 5 | `skill-docs` | all six |

**Shared docs.** `docs/guide/guides/writing-a-spec.md` and `docs/AI.md` are the one deliberate exception to disjoint ownership. CLAUDE.md requires each PR to update its own guide section, so every stage owns its own section of those two files. A stage that merges later merges `main` and resolves any prose conflict. `docs/AI.md` is 29 bytes under its 6400-byte cap, so a stage that adds a line there shortens another line by the same amount. A cap is never raised. Generated files (`docs/reference/**`, the routes in `scalar.config.json`, `tests/dogfood/**`, `contracts/*.json`, `specs/*.xml`, fixture `.xml`) are regenerated, never hand-merged.

**Coverage.** The repo has no coverage command. As in the previous run (#217), the gate is `npm run tested-exports`, plus the CLAUDE.md mutation rule (flip each added condition, and a surviving mutation needs a failing row), plus the full `npm test` in CI.

**Tests.** Each new rule or form lands with a test that fails without it, driven through `vectorRun` or the binary. Each test is table-driven over the rule's neighbours, and layout rules go through `rfcParse` with real page footers.

## Table rows

Owns (`prose-pairing`, all three sections):
- `src/spec/gates/fidelity.ts`
- `src/spec/xml/text.ts`
- `tests/spec/gates/fidelity*_test.ts`
- `tests/spec/gates/cases_test.ts`
- `tests/spec/gates/prose*_test.ts` (new)
- `tests/spec/xml/**`
- `tests/spec/extract/xml_*_test.ts`
- `tests/cli/check-*/**`
- `tests/fixtures/prose/**`
- `tests/fixtures/scram/**` (new)
- its own sections of `docs/guide/guides/writing-a-spec.md` and `docs/AI.md`

Gap 1. Today `xmlBlock` makes each table cell its own line, so a count printed only in a table never shares a sentence with the vector's other values, and the gate warns "the integer N is printed in §X, but never in one sentence with …". Treat one row as one sentence for prose pairing, on the fidelity side: `xmlBlock`'s output for extract stays as it is, because the profile tests pin it. The row edge is a hard end: a value in the next row, or in another table, does not pair.

Test rows:
- same row (pairs)
- adjacent row (warns)
- another table (warns)
- a row split by a page break (`rfcParse` with `[Page N]` and `\f`)
- two tables split only by a page break (warns)
- the RFC 6070 / RFC 7914 PBKDF2 layout without its prose sentences (pairs)

## Repeated labels

Gap 8. `gateOneTestCase` refuses "nothing pairs a printed string with one of several labelled values" whenever a labelled value repeats across rows (`b.of > 1`). Pair the string with the occurrence whose round (the run of lines between one label and the next of the same name) holds the string's printed lines. Every look-alike is still refused: a string outside every round, a string spanning two rounds, another case, and another paragraph. Read the values as the RFC prints them, never from the contract.

## Byte arrays in prose

Gap 9. Reproduce first. Build a fixture from RFC 7677 section 3 (SCRAM-SHA-256; fetch the text from rfc-editor.org and pin it by SHA-256) whose arguments include byte arrays. Confirm the warnings on 4096 and 0. Then make `gateProseCount` and `gateProseShown` count a byte-array argument, by its quoted text or its hex as printed, as a token of the sentence. If 0 turns out to be a different cause, fix that too or report why it stands.

Test rows: byte array present in the sentence (pairs), absent (warns), and present in the neighbouring sentence (warns).

## Docs

Each stage updates the sections of `writing-a-spec.md` and `docs/AI.md` that describe its rule. `prose-pairing` covers "Numbers in prose" (around L763-792) and the table note (around L169).

## Call label grammar

Owns (`call-labels`):
- `src/spec/contract/literals.ts`
- `src/spec/profile/profile.ts`
- `tests/spec/contract/literals_test.ts`
- `tests/spec/extract/profile_*_test.ts`
- `tests/spec/profile/**`
- `tests/fixtures/labels/**`
- `tests/fixtures/rfc7914/**` (new)
- `tests/cli/label-*/**` (new)
- `tests/cli/extract-labels*/**`
- its own sections of `writing-a-spec.md` and `docs/AI.md`

Gap 2. The parenthesised group in a label may not hold `=` or `"` today. Accept `Name (k=v, k="s", …)`, where values are integers or quoted printable strings. Only the label text is taken: the args are still written as their own cells, and the existing fidelity check compares their order against the label. Extract keeps the label verbatim, so the Markdown spec and the JSON form produce byte-identical contracts.

Neighbour rows that stay refused:
- an unbalanced quote
- `=` outside the group
- a nested group
- an empty key
- a duplicate key

Goldens: RFC 7914 section 11 extract and check, and the args out of order (refused, exit 1).

## Class design

Owns (`class-args`):
- `src/spec/contract/{types,read,write,shape,vocab,typing}.ts`
- `schemas/rfc-contract.json`
- `src/spec/gates/signatures.ts`
- `src/spec/front/front.ts`
- `src/spec/emit/emit.ts`
- `src/spec/emit/target.ts`
- `src/spec/sample/**`
- `tests/spec/emit/**`
- `tests/spec/contract/{shape,roundtrip}_test.ts`
- `tests/spec/gates/signatures*_test.ts`
- `tests/spec/extract/front_test.ts`
- `tests/spec/extract/front_cases_test.ts`
- `tests/spec/front/**`
- `tests/cli/emit-*/**`
- `tests/cli/class-*/**` (new)
- `tests/fixtures/class-*/**` (new)
- `docs/guide/guides/spec-to-contract.md`
- its own sections of `writing-a-spec.md` and `docs/AI.md`

Gap 3, scoped to what a contract can state with plain values:

- **Class parameter.** The parameter gets `form: "object"` with `make`: a factory function or constructor of the module (`jwtHmacKey(alg, secret)`, `rsaParsePublicKey(der)`, `new HmacKey(key)`), and the plain args that build it. The contract still holds only literals. The emitted wrapper builds the object, then calls the function. A factory that returns `T | null` and gives `null` fails the test, never passes it.
- **Class result.** The function's result is read back through `project`, a named method or function that returns a plain type (`zone.offsetAt(t)`, `key.toDer()`). The vector's expected value is the projection's.
- **Scratch parameters** (`HkdfScratch`, `P256SignScratch`, `RsaSignScratch`) are the object form with a zero-argument `make`.
- **Out of scope:** stateful sequences that call several methods on one object in order (HPACK decoder state, `TemporalSpan` arithmetic chains). They need a step list and go in a later plan.
- **Nish only.** Python, Go, Rust and TypeScript refuse the form through `emit/target.ts`, with the message the window form uses ("… which is not emitted for Python yet; emit the Nish test") and the same exit code. The sampler refuses property clauses over an object parameter.

Goldens: an HmacKey-like factory parameter and a TzifZone-like projected return. Each runs on a correct implementation (pass) and a broken one (fail). Refusals: a `make` that is not exported, a `make` whose return type is not the class, a `project` returning a class, and each other language.

## Long repeats

Owns (`byte-literals`):
- `src/spec/contract/{literals,chars,shape}.ts`
- `schemas/rfc-contract.json`
- `src/spec/front/front.ts`
- `src/spec/sample/**`
- `src/spec/emit/**`
- `src/spec/gates/fidelity.ts`
- `tests/spec/contract/**`
- `tests/spec/emit/**`
- `tests/spec/sample/**`
- `tests/cli/bytes-*/**` (new)
- `tests/fixtures/bytes-*/**` (new)
- its own sections of `writing-a-spec.md` and `docs/AI.md`

Gap 5. Raise `LITERALS_MAX_REPEAT` to 16 MiB (16,777,216 bytes). The cap stays, so the gate cannot be made to allocate without bound.

- `sample/eval.ts` and `gateLitHex` expand a repeat in one step, not byte by byte.
- Above 4096 expanded bytes, each emitter writes a call to a repeat helper (`repeat("61", 1000000)`) instead of the hex. The helper sits beside the existing hex helpers in every language, and the emitted file stays small.
- RFC 6234 prints the count. The repeat count is checked against the RFC text like any other printed integer.

Golden: RFC 6234 SHA test 3 (SHA-256 of one million "a"), emitted and run in each language, on a correct SHA-256 (pass) and on one that drops the last block (fail).

## UTF-8 strings

Gap 6.
- `str` may hold any Unicode scalar value, raw or as an escape. Control characters are allowed only as escapes. An unpaired surrogate is refused.
- A string is its UTF-8 bytes: `strLen` counts bytes, and each emitter quotes the string so the function under test receives the same bytes in every language. The schema pattern is widened to match.

Test rows:
- a 2-byte character (pass)
- a 3-byte character (pass)
- a 4-byte character (pass)
- a raw control character (refused)
- an unpaired surrogate (refused)
- each language on a correct and a broken (Latin-1) implementation

## Format cite

Owns (`format-cite`):
- `src/spec/profile/profile.ts`
- `src/spec/contract/{types,read,write,shape}.ts`
- `schemas/rfc-contract.json`
- `src/spec/gates/{fidelity,cite}.ts`
- `src/spec/report/**`
- `tests/spec/contract/byte_parts_test.ts`
- `tests/spec/extract/profile_byte_parts_test.ts`
- `tests/spec/gates/report_byte_parts_test.ts`
- `tests/spec/gates/cite*_test.ts` (new)
- `tests/fixtures/byte-parts/**`
- `tests/cli/*format*/**`
- its own sections of `writing-a-spec.md` and `docs/AI.md`

Gap 7, residual part. vector 0.7.0 already joins a printed value with a constant: the `Format: <id> <path> is <hex>, <reason>` paragraph (#244), whose own example is the 04 in front of a P-256 key. What is missing is the "from another source" half: the constant rests on a free-text reason. Let `Format:` cite instead, as in `Format: P256-PUB expect.concat[0] is 04, {{Section 2.2 of RFC5480}}`. The gate then finds the hex in the cited section, as the RFC prints it, and pins that source by SHA-256.

Test rows:
- the section prints it (pass)
- the section does not (refused)
- the source is edited after extraction (refused)
- a bare reason (still accepted, as today)

## Computed arguments

Owns (`computed-args`):
- `src/spec/contract/**`
- `schemas/**`
- `src/spec/profile/**`
- `src/spec/gates/{derive,fidelity,typing}.ts`
- `src/spec/sample/**`
- `src/spec/emit/**`
- `src/spec/report/**`
- `tests/spec/**`
- `tests/cli/computed-*/**` (new)
- `tests/cli/*result-cite*/**`
- `tests/fixtures/computed-*/**` (new)
- its own sections of `writing-a-spec.md` and `docs/AI.md`

Gap 4. A new call literal holds a function name and literal args, as in `sha256("sample")`. Per CLAUDE.md, a gate that accepts a value on another clause's word computes it. So the call is accepted only when `gates/derive.ts` unifies it with a sibling cited vector that has the same function and the same literal args, called once, whole, not truncated, not iterated, without a tolerance, and not `null`. Every other form is refused.

- Emitters write the call itself, so the test also exercises the inner function.
- The sampler refuses the call literal in property clauses.

Goldens:
- RFC 6979 A.2.5 (or the ECDSA vector the nish spec needs), using `sha256("sample")` with a sibling SHA-256 vector (pass)
- no sibling (refused)
- a truncated sibling (refused)
- a sibling with different args (refused)

## Skill docs

Owns (`skill-docs`): `.claude/skills/vector-spec/SKILL.md`.

`.claude/skills/**` is a sensitive path, so this stage is built and reviewed, then left for a human to merge (`sensitive paths: awaiting human merge`). The file is 3 bytes under its 24320-byte cap, so every addition is paid for by shortening.

## Out of scope

- Stateful multi-call sequences on one object (HPACK decoder state, `TemporalSpan` chains).
- Emitting the class form in languages other than Nish.
- TZif's 79 and ChaCha20's 8 warnings, unless the table-row rule clears them on its own. The acceptance pass reports which it cleared.

## Verification

Each stage's `verification` command passes on its branch. CI (`ci.yml`, `spec.yml`, `docs.yml`, `pr-title.yml`) is green on every PR. The acceptance criteria in the tracking issue hold on `main` after the last merge.
