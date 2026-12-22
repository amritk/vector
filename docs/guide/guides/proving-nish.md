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
- **A slow reference can be a loop.** A claim may compute the answer the
  obvious way and compare.
- **A ranged parameter needs no guard.** An input of type `integer<0, 9>` is
  0 to 9.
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
the compiled program answered as vector's model did on 122 inputs (quicPacketNumberDecode)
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

A claim can be about several functions at once. This one ties nish's sender to
its receiver: whatever length `quicPacketNumberLength` picks, by its loop over
1 to 4 bytes, `quicPacketNumberDecode` recovers the packet number, for every
packet and every receiver. The file is
[`round-trip.ts`](https://github.com/amritk/vector/blob/main/tests/fixtures/prove/round-trip.ts):

```sh
./dist/vector prove tests/fixtures/prove/round-trip.ts --nish .nish/bin/nish
```

```text
PROVEN  receiverRecovers

1 of 1 claim proven for every input
the compiled program answered as vector's model did on 93 inputs (quicPacketNumberLength, quicPacketNumberDecode)
```

## The verdicts

| Verdict | Means |
| --- | --- |
| `PROVEN` | the claim holds for every input |
| `REFUTED` | it is false or panics on the input shown, which the compiled program confirmed |
| `TRIVIAL` | it holds whatever the functions it calls answer, so it says nothing about them: its precondition lets no input through, the types alone make it true, or it is true by itself |
| `UNSUPPORTED` | the claim or a function it calls uses a form vector has no model of, named with its place |
| `UNKNOWN` | z3 did not decide it in time, or a [loop](#loops) can take more turns than vector unrolls |

Only `PROVEN` for every claim exits 0. Any other verdict exits 1.

## What a proof rests on

vector reads the program from the compiler's own dumps of it, and models each
operator as nish defines it: signed overflow, division by zero, `MIN / -1` and
a value outside the `integer<Lo, Hi>` it enters panic, unsigned arithmetic wraps, a shift count is masked to the width. A
mistake in that model would prove the wrong thing. So vector also compiles
each function and claim and runs it on an input for each branch, an input for
each panic, and the corners of its parameters' ranges. An answer that differs
from the model's is a `MISMATCH`: a bug in vector, exit 2, and no verdict is
printed.

That run is a check at those inputs, not a proof that the compiler is right:
the claims are proved of the source nish read.

## What it can read

The integer types `i32`, `i64`, `u8`, `u16`, `u32` and `u64`, ranged integers
(`integer<Lo, Hi>`), and `boolean`; `const` and `let`, assignment, `if`,
`return`, `?:`, `&&` and `||`; `for`, `while` and `do` loops, `break` and
`continue`; every integer operator; the `toI32` family; `Math.min` and `Math.max`; the
`wrapping` functions of `nish:unsafe`; and calls of functions made of the
same.

Arrays, `for…of`, strings, objects, floats and recursion are
refused by name, never approximated:

```text
UNSUPPORTED  arrays
  tests/fixtures/prove/bad.ts:10:9: total uses a local of type i32[], which vector cannot model yet
```

### Loops

vector unrolls a loop up to 256 turns, then has z3 show that no input needs
another. So a loop whose bound is fixed, or follows from the type or the
claim's precondition, is proven for every input. One that can go on is
`UNKNOWN`, with the loop named:

```text
UNKNOWN  triangleIsMore
  the loop at tests/fixtures/prove/loops.ts:80:3 can take more than 256 turns, the most vector unrolls
```

Bound the input in the claim, such as `n > 100 || …`, to prove it that far.
A counterexample within the turns unrolled is still `REFUTED`.

### Branches

A function with more than 200 branches and panics is `UNKNOWN`, because vector
does not run it on them all. [Exit codes](exit-codes.md#by-command) lists the
statuses.
