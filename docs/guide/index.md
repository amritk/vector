# vector

vector is a deterministic judge for code a model writes. It proves small numeric functions correct with the Z3 solver, and it holds implementations to contracts extracted from specs and RFCs. It never calls a model itself: Claude Code, through the bundled skills, does the writing, and vector checks it.

<scalar-grid cols="2">

<scalar-card title="Getting started" icon="phosphor/regular/rocket-launch">

[Install](getting-started/installation.md) the pinned Nish compiler and z3, build `dist/vector`, and run your first proof.

</scalar-card>

<scalar-card title="Guides" icon="phosphor/regular/compass">

[Prove claims about Nish code](guides/proving-nish.md), [turn a spec into a contract](guides/spec-to-contract.md), [test an implementation](guides/testing.md) against it, and [gate a spec-first PR](guides/pr-gates.md).

</scalar-card>

<scalar-card title="Specs and formats" icon="phosphor/regular/file-text">

[Write a spec](guides/writing-a-spec.md) a model can follow, read [exit codes and tool failures](guides/exit-codes.md), and find every [file format](guides/file-formats.md) vector reads.

</scalar-card>

<scalar-card title="Reference" icon="phosphor/regular/book-open">

[Every command and flag](../reference/index.md), the JSON files vector reads and writes, and the modules it is built from, generated from the source.

</scalar-card>

</scalar-grid>

## What it checks

- **`vector prove`** proves claims about functions written in Nish, from their source: for every input, or, where a loop over a byte array has no bound of its own, for arrays up to a length it states. A claim it refutes comes with an input that breaks it. With `--base <ref>` it proves, without a claim, that the functions a change touches still do what they did, or shows an input on which they do not.
- **`vector spec`** turns a spec into a contract and a Nish test, and gates a change on it: a frozen contract, a stale test, an uncovered export or a mutant the test misses is refused.

A command that checks something exits 0 when the check passed, 1 when vector refused the input, and 2 for bad usage, an I/O or tool failure, or a `MISMATCH` (a bug in vector); [Exit codes and tool failures](guides/exit-codes.md) lists them by command.
