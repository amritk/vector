# Proving Nish functions

`vector prove` proves claims about functions that are already written in
[Nish](https://github.com/amritk/nish), for every input, from their source. It
is for the small integer functions where one wrong corner is a bug: a decoder
of a truncated counter, a size bound, a length check. [`vector
verify`](proving.md) is the other way round: it proves a program written for
vector, then emits the code.

## Write the claims

A claim is an exported Nish function that returns `boolean`, in a file that
imports the functions it is about. Its parameters are the inputs. It holds
when it returns `true` and nothing in it panics, whatever they are:

```sh
cat tests/fixtures/prove/half-claims.ts
```

```text
import { half } from "./bad"

export const halfIsSmaller = (a: i32): boolean => a < 0 || half(a) <= a
```

- **A precondition is an `||` or an early `return true`.** The claim above
  says nothing about a negative `a`.
- **"No other answer is better" takes one more parameter.** It stands for
  every other answer, as `other` does in the packet-number claims below.
- **A helper is not exported.** An exported function that does not return
  `boolean` is `UNSUPPORTED`.

The file is ordinary Nish: nish checks its types, and the functions it calls
are the shipped ones, not a copy.

## Prove them

These three claims say what RFC 9000's packet number decoding promises, about
the `quicPacketNumberDecode` in nish's own `std/`. The file is
[`packet-number.ts`](https://github.com/amritk/vector/blob/main/tests/fixtures/prove/packet-number.ts):

```sh
./dist/vector prove tests/fixtures/prove/packet-number.ts --nish .nish/bin/nish
```

```text
PROVEN  refusesOnlyBadInput
PROVEN  answersACandidate
PROVEN  answersTheNearest

3 of 3 claims proven for every input
the compiled program answered as vector's model did on 125 inputs (quicPacketNumberDecode)
```

`--nish` names the compiler (default: `nish` on `PATH`). `--nish-root <dir>`
takes a nish checkout instead, so the claims are about its working tree's
`std/`.

The RFC's own pseudocode does not keep one of those promises. From the last
packet number there is, it answers one that does not exist:

<!-- exit 1 -->
```sh
./dist/vector prove tests/fixtures/prove/pseudocode-claims.ts --nish .nish/bin/nish
```

```text
REFUTED  staysInRange
  staysInRange(largest = 4611686018427387903, truncated = 1): it is false

0 of 1 claim proven for every input
the compiled program answered as vector's model did on 1 input
```

## The verdicts

| Verdict | Means |
| --- | --- |
| `PROVEN` | the claim holds for every input |
| `REFUTED` | it is false or panics on the input shown, which the compiled program confirmed |
| `TRIVIAL` | it holds whatever the functions it calls answer, so it says nothing about them: its precondition lets no input through, or it is true by itself |
| `UNSUPPORTED` | the claim or a function it calls uses a form vector has no model of, named with its place |
| `UNKNOWN` | z3 did not decide it in time |

Only `PROVEN` for every claim exits 0. Any other verdict exits 1.

## What a proof rests on

vector reads the program from the compiler's own dumps of it, and models each
operator as nish defines it: signed overflow, division by zero and `MIN / -1`
panic, unsigned arithmetic wraps, a shift count is masked to the width. A
mistake in that model would prove the wrong thing. So vector also compiles
each function and claim and runs it on an input for each branch, an input for
each panic, and the corners of its parameters' ranges. An answer that differs
from the model's is a `MISMATCH`: a bug in vector, exit 2, and no verdict is
printed.

That run is a check at those inputs, not a proof that the compiler is right:
the claims are proved of the source nish read.

## What it can read

The integer types `i32`, `i64`, `u8`, `u16`, `u32` and `u64`, and `boolean`;
`const` and `let`, assignment, `if`, `return`, `?:`, `&&` and `||`; every
integer operator; the `toI32` family; `Math.min` and `Math.max`; the
`wrapping` functions of `nish:unsafe`; and calls of functions made of the
same.

Loops, arrays, strings, objects, floats, ranged integers and recursion are
refused by name, never approximated:

```text
UNSUPPORTED  loops
  tests/fixtures/prove/bad.ts:11:3: total uses a loop, which vector cannot model yet
```

A function with more than 200 branches and panics is `UNKNOWN`, because vector
does not run it on them all. [Exit codes](exit-codes.md#by-command) lists the
statuses.
