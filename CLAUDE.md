# Project rules

vector is written in [Nish](https://github.com/amritk/nish), a static subset
of TypeScript compiled to `dist/vector`. The compiler is pinned in `.nish-version` and z3 in `scripts/fetch-z3.sh`.
Before writing Nish, read `.nish/docs/AI.md`.

| Command | What it does |
| --- | --- |
| `bash scripts/fetch-nish.sh` | install the pinned compiler into `.nish/` |
| `bash scripts/fetch-z3.sh` | install the pinned z3 into `.z3/` |
| `bash scripts/fetch-junit.sh` | fetch JUnit |
| `npm run build` | compile `src/main.ts` to `dist/vector` |
| `node tests/run.mjs <filter>` | the tests whose path contains `<filter>` |
| `npm test` | every `tests/**/*_test.ts`, then the goldens |
| `npm run lint` | biome, over Nish and Node sources |
| `npm run tested-exports` | refuse an exported function no test calls by name |
| `npm run dogfood` | refuse a `tests/dogfood/` test that differs from what vector emits now |
| `npm run mutate-self` | refuse a surviving mutant in vector's own changed code |
| `npm run doc-caps` | refuse an agent-facing doc over its byte cap in `scripts/doc-caps.json` |

## Layout

- `src/index.ts` is the package's entry (`@amritk/vector`, the `nish`
  condition in `package.json`). Its `vectorRun` declares the commands, parses
  the arguments and dispatches; it handles `--help` and `--version`; the
  rest is a command's. `src/main.ts`, the binary's entry, passes
  the arguments to `vectorRun`.
- `src/cli/<command>.ts` exports `register<Command>(cli, parent)`, which
  declares its flags and arguments and returns the object whose `run(r)`
  handles it.
- `src/core/` holds what every command shares: paths and files, JSON, hex
  and SHA-256, child processes, z3, and diagnostics.
- `tests/<area>/*_test.ts` are Nish programs built on `nish/testing`.
  `tests/cli/<case>/` is a golden case: `cmd` (`vector <args>`), `stdout`,
  an optional `stderr`, and `exit`, checked against `dist/vector`. An
  optional `repo` names a `tests/fixtures/<name>/` with `base/` and `head/`
  trees, committed into a throwaway git repository (`main` = base, `work` =
  head) that `{{repo}}` names in `cmd` and `<repo>` in the output.
- `tests/dogfood/` holds vector's tests of itself, emitted from its own specs
  (`specs/vector-*.md`) with `--package vector=src`.

## Writing Nish

- **Function names are unique across the program**: prefix a module's
  functions with its name (`jsonMember`, `z3Timeout`).
- **Return a `Result`, never throw.** A failure is `Err(message)`; pass it up
  with `.orReturn()`.
- **Keep state in a context class**, passed to the functions that need it,
  not in module-level mutable variables.
- **Run the compiler rather than guess**: `.nish/bin/nish run <file>` says
  whether it compiles and what it does.
- **Every export has a doc comment**: what it is for, `@param` for each
  parameter, and `@returns` when it returns something. The generated
  reference fails on a gap, and its undocumented list only shrinks.
- **A wrap that is meant to happen is written as one.** Use `wrappingAdd`,
  `wrappingSub` or `wrappingMul` from `nish:unsafe` there, never
  `toI64(toU64(a) op toU64(b))`; arithmetic that cannot wrap stays plain.
- Exit codes are 0 when a check passed, 1 when vector refused the input, and
  2 for bad usage, an I/O or tool failure, or a `MISMATCH`, a vector bug
  (`src/core/diag.ts`).

## Definition of done

Locally, before pushing: `npm run build`, `node tests/run.mjs <filter>` for
every area the change touches, `npm run lint`, `npm run tested-exports`, and
`npm run dogfood` when the emitter, a `specs/vector-*` spec or its module changed
(and `npm run mutate-self` for its module),
`npm run doc-caps` when an agent-facing doc changed, and
`node scripts/gen-reference.mjs --check` when an export's doc comment changed.
A doc over its cap is
shortened in place; a cap is never raised or dropped (CI refuses either).
**The full gate is CI** (`.github/workflows/ci.yml`, on each push).

**Read a check's exit status, never its piped tail**: `npm run lint | tail`
passes when lint fails. Run it bare, or check `$?` / `PIPESTATUS`.

**A new rule, refusal or flag lands with a test that fails without it.**
Drive it via `vectorRun` or the binary and assert its effect, not a flag
accepted or an option set in a unit test. Test a parser or gate
rule's neighbours too (table-driven). Delete or flip each condition you
add (`<` to `<=`): a surviving mutation needs a failing row. An op every
emitter implements runs in each language on a broken implementation and on
fixed values: round trips pass when both directions are wrong the same way.

**A gate that accepts a value on another clause's word computes it, never
assumes it.** When a rule takes one clause's printed value as what another
clause's expression denotes (a sibling vector standing in for a
sub-call), evaluate that expression with the sampler's semantics
and refuse every form it does not compute: a truncated, iterated or
toleranced value, or `unwrap` of a `null`, is not `g(args)`.

**A gate rule that reads an RFC's layout (a block, a grid, a dump) is tested
on text that goes through `rfcParse` with real `[Page N]` footers and `\f`
headers.** Tests cover a value on each side of a page break, and two
separate blocks split only by one. A pairing rule reads values as the RFC
prints them, never from the contract, and refuses each look-alike: another
case, variant, sentence or paragraph.

**Every source file a gate reads is pinned by SHA-256**, with a test that an
edit after extraction is refused. An RFC's own vector is tested on that RFC's
real text, never a stand-in.

**Generated files are regenerated, never edited by hand**:
`docs/reference/**` and its routes in `scalar.config.json`, `tests/dogfood/**`, `contracts/*.json`
(extracted from `specs/*.xml`) and `specs/*.xml` and fixture `.xml` (built from
their `.md` by `scripts/build-spec.sh`). Change the source and rerun the generator.
`CHANGELOG.md` and every version bump are release-please's: never edit
them by hand.

**A change a user sees updates its guide page and `docs/AI.md` in the same PR**:
a command, flag, exit code, install step, or message a guide page
shows.

**Moving where a fact lives moves every pointer to it in the same PR.** Grep
the docs, `.claude/`, `CLAUDE.md` and source comments for the old location.

## Releasing

Releases are cut by release-please,
through the reusable workflows in [amritk/workflows](https://github.com/amritk/workflows)
that `.github/workflows/release.yml` calls, pinned by commit:

1. Every push to `main` updates one open **release PR**. It bumps
   `package.json`, `package-lock.json`, `VECTOR_VERSION` in `src/index.ts`
   and the version test in `tests/package/index_test.ts` (each line marked
   `x-release-please-version`), the `vector --version` and `--help` output
   in `README.md` and the installation guide (between
   `x-release-please-start-version` and `x-release-please-end`), and
   `CHANGELOG.md`, from the conventional commits since the last release.
   Nothing else may hold the version: a golden writes it `{{version}}`, and
   the generated reference leaves out a marked value. A release commit that
   leaves `main` red means a copy was missed.
2. Merging the release PR tags `v<version>`, creates the GitHub release, and
   starts `release.yml` on it.
3. That run packs `@amritk/vector` (the Nish source under `src/`), attaches
   it with `SHA256SUMS` to the release, and publishes it to npm. No binary
   ships.

Config is `.github/release-please-config.json`, with the current version in
`.github/.release-please-manifest.json`; the release workflow checks both on
every pull request that touches the release. A version with a hyphen
(`1.2.0-rc.1`) is a prerelease, published under npm's `next` dist-tag.
Attestations and npm provenance exist only while the repository is public.
Dependabot proposes updates to the pin once a release is 5 days old.

CI does not run on the release PR (`GITHUB_TOKEN` opens it): close and
reopen it.

npm publishes through trusted publishing alone, with no npm token. The
trusted publisher on npmjs.com names repository `amritk/vector`, workflow file
`release.yml` and environment `npm` (limited to `v*` tags in Settings, Environments).

## Commits and PRs

Commits and PR titles are conventional, `type(scope): imperative subject`:

```
fix(cli): exit 2 when the contract cannot be read

What changed, and why this way.
```

- **type**: `feat`, `fix`, `perf`, `refactor`, `docs`, `test`, `build`,
  `ci`, `chore`, `style` or `revert`. `pr-title.yml` checks the PR title,
  which a squash merge lands. release-please reads it to pick the next
  version (`fix` a patch, `feat` a minor, `!` or a `BREAKING CHANGE`
  footer a major, which is a minor before 1.0), and
  `feat`, `fix`, `perf`, `refactor` and `revert` reach the changelog. A
  feature merged as `chore` ships without a bump.
- **scope** (optional): the area, such as `cli`, `core`, `spec` or a
  command name.
