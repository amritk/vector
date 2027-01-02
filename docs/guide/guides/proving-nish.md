# Proving Nish functions

`vector prove` proves claims about functions that are already written in
[Nish](https://github.com/amritk/nish), for every input, from their source. It
is for the small integer and byte functions where one wrong corner is a bug: a decoder
of a truncated counter, a size bound, a length check.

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
| `BOUNDED` | it holds for every `u8[]` up to the [length shown](#byte-arrays), and nothing is known of longer ones: not a proof of the claim |
| `REFUTED` | it is false or panics on the input shown, which the compiled program confirmed |
| `TRIVIAL` | it calls no imported function, so there is nothing it is about; or it holds whatever the functions it calls answer, and whether or not those that return nothing panic, so it says nothing about them: its precondition lets no input through, the types alone make it true, or it is true by itself |
| `UNSUPPORTED` | the claim or a function it calls uses a form vector has no model of, [named with its place](#what-it-can-read) |
| `UNKNOWN` | z3 did not decide it in time, or a [loop](#loops) can take more turns than vector unrolls |

Only `PROVEN` for every claim exits 0. Any other verdict exits 1, `BOUNDED`
included.

## What a proof rests on

vector reads the program from the compiler's own dumps of it, and models each
operator as nish defines it: signed overflow, division by zero, `MIN / -1` and
a value outside the `integer<Lo, Hi>` it enters panic, unsigned arithmetic wraps, a shift count is masked to the width. A
mistake in that model would prove the wrong thing. So vector also compiles
each function and claim and runs it on an input for each branch, an input for
each panic, and the corners of its parameters' ranges. When z3 cannot
settle every branch and corner in one script, as with a loop of many turns,
vector evaluates the model on those corners and a fixed spread of other inputs,
and asks z3 about each branch none of them reaches in a script of its own. A
corner or a branch still undecided leaves the claim `UNKNOWN`. An answer,
or a byte left in an array, that differs from the model's is a `MISMATCH`: a bug in vector, exit 2, and no
verdict is printed.

That run is a check at those inputs, not a proof that the compiler is right:
the claims are proved of the source nish read.

nish replaces a few loops of its own `std/`, such as the walk in `copyBytes` of
`nish/bytes`, with code from its runtime when it compiles them. A proof about
such a function is about the loop in the source. The code that runs in its
place is only checked on those inputs.

## What it can read

The integer types `i32`, `i64`, `u8`, `u16`, `u32` and `u64`, ranged integers
(`integer<Lo, Hi>`), `boolean`, [enums](#enums) and [`u8[]`](#byte-arrays), to read and to [write](#writes); `const` and `let`, assignment, `if`,
`return`, `?:`, `&&` and `||`; [`switch`](#switch); `for`, `for…of`, `while` and `do` loops, `break` and
`continue`; every integer operator; the `toI32` family; `Math.min`, `Math.max` and `Math.clz32`; the
`wrapping` functions of `nish:unsafe`; [guards](#guards) that `panic`; and calls of functions made of the
same.

A change to an array's length, an array of anything but `u8`, a string that goes anywhere but to `panic`,
objects, floats and recursion are refused by name, never approximated:

```text
UNSUPPORTED  arrays
  tests/fixtures/prove/bad.ts:10:9: total uses a local of type i32[], which vector cannot model yet
```

When a claim reaches several such forms, in its own code or in a function it
calls, each is listed:

```text
UNSUPPORTED  claimInside
  at least these 2:
    tests/fixtures/prove/blockers.ts:63:9: inside uses a local of type Box, which vector cannot model yet
    tests/fixtures/prove/blockers.ts:63:28: inside uses `Math.imul`, which vector cannot model yet
```

The first is where the proof stopped. The rest come from reading on past it,
which can miss a form that only shows once another is gone. So the list is a
lower bound: removing everything on it may still leave the claim
`UNSUPPORTED`.

[`scripts/prove-census.txt`](https://github.com/amritk/vector/blob/main/scripts/prove-census.txt)
counts how many functions of nish's own `std/` vector can read, and what stands
in the way of the others.

### Guards

`panic(message)` is a panic at that place, and a function that returns nothing
may be called for it. So a claim is `REFUTED` by an input a guard stops, and
one that is `PROVEN` says the guard lets every input of the claim through:

```text
REFUTED  halfOfAny
  halfOfAny(n = -2): a call of `panic` at tests/fixtures/prove/guards.ts:18:5, which panics
```

The message is a literal, or a parameter that was given one. vector follows it
no further than to `panic` and never reads what it says. A message that is
built, held in a local, compared or measured is `UNSUPPORTED`.

### Switch

A `switch` on an integer or an enum is entered at the first `case` that is
equal, or at `default` wherever it stands, and each clause falls into the next
until a `break`.

### Enums

An enum whose members are all integers has the values of its members, and 0:
`new Array<Kind>(1)` holds a 0 even when no member is 0, so a claim about every
`Kind` has to hold for that one too. An input that is no member is shown as it
is made:

```text
REFUTED  everyKindIsAMember
  everyKindIsAMember(k = new Array<Kind>(1)[0]): it is false
```

An enum of strings, one whose name another module of the program also
declares, and a call that takes or returns an enum its module does not export
are `UNSUPPORTED`.

### Byte arrays

A `u8[]` can be a parameter, a local or a return value. vector models
`xs.length`, `xs[i]`, `for…of`, and a literal such as `[toU8(v >> 8), toU8(v)]`.
A table at the top of a module, such as `const HEX: readonly u8[] = [48, 49]`,
is read too, unless it is exported.
A read outside the array panics, as it does in nish, so a claim that lets one
through is `REFUTED`:

```text
REFUTED  upToTheLength
  upToTheLength(xs = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], i = 11): an index outside the array at tests/fixtures/prove/bytes.ts:69:58, which panics
```

vector tries every array of up to 16 bytes, or up to `--max-length <n>` (1 to
1024). It then asks z3 whether any longer array breaks the claim. If z3 shows
that none does, the claim is `PROVEN`. If not, as for most loops over an array,
it is `BOUNDED`:

<!-- exit 1 -->
```sh
./dist/vector prove tests/fixtures/prove/long-claims.ts --nish .nish/bin/nish
```

```text
BOUNDED  countsThemAll
  proven only for arrays of length 0..16; a longer one may still break it

0 of 1 claim proven for every input
1 more proven only for arrays of length 0..16, which does not pass
the compiled program answered as vector's model did on 45 inputs (countBytes)
```

`BOUNDED` exits 1, because the claim as written says more than was shown. If
the bound is what you mean, write it in the claim. Then no longer array is
left, and the claim is `PROVEN` and exits 0:

```ts
export const shortSumIsSmall = (xs: readonly u8[]): boolean => xs.length > 16 || sumBytes(xs) <= 4080
```

`--max-length` must reach the length the claim allows, or near it: past it z3
has to decide the rest by itself. A [loop](#loops) that can take more than 256
turns within the length is `UNKNOWN`, not cut short.

### Writes

`xs[i] = v`, and `xs[i] ^= v` and its kind, change the array for every name it
has, in the function and in its callers. An index outside the array panics. A
claim reads what it needs of the old array into a local before the call. With
the index as a parameter, one claim speaks of every byte:

```ts
export const putLeavesTheRest = (xs: u8[], i: i32, v: u8, k: i32): boolean => {
  if (!has(xs, i) || !has(xs, k) || i === k) return true
  const was = xs[k]
  put(xs, i, v)
  return xs[k] === was
}
```

Two parameters of a claim may be one array, because nish lets a caller pass the
same one twice. So a claim has to hold for that too. An input that shares an
array names the parameter it shares it with:

```text
REFUTED  reverses
  reverses(dst = [0, 1], src = dst): it is false
```

If the function is not meant for that, say so in the claim with `===`, which
asks whether two arrays are the same one:

```ts
  if (dst === src || src.length > 4 || dst.length < src.length || !has(src, k)) return true
```

`===` is read only on arrays that are parameters of the claim, under any name.
What changes an array's length, such as `xs.push(v)`, and an array made with
`new Array` are `UNSUPPORTED`.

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
