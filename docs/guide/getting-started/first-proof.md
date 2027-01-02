# Your first proof

`vector prove` takes a [Nish](https://github.com/amritk/nish) file of claims about functions that are already written. For each claim it proves that it holds for every input, shows an input on which it does not, or says why it could do neither.

## The claims

A claim is an exported function that returns `boolean` and calls the function it is about, which it imports. Its parameters are the inputs, and it holds when it returns `true` and nothing in it panics, whatever they are.

The repository has three about the packet number decoder in nish's own `std/`, [tests/fixtures/prove/packet-number.ts](https://github.com/amritk/vector/blob/main/tests/fixtures/prove/packet-number.ts). A QUIC packet carries only the last 1 to 4 bytes of its number, and the receiver works out the rest from the largest number it has seen. This is the second claim:

<!-- illustrative -->
```ts
/** Its answer is a packet number that ends in the truncated bytes. */
export const answersACandidate = (largest: i64, truncated: i64, length: i32): boolean =>
  !isInput(largest, truncated, length) ||
  isCandidate(quicPacketNumberDecode(largest, truncated, length), truncated, length)
```

`isInput` is the precondition: the claim says nothing about arguments a caller may not pass. `isInput` and `isCandidate` are helpers in the same file, which does not export them, so they are not claims themselves.

## Prove them

```sh
./dist/vector prove tests/fixtures/prove/packet-number.ts --nish .nish/bin/nish
```

vector reads the functions from their source, hands each claim to z3 and prints a verdict for it. Here every claim is proved, and it exits 0:

```text
PROVEN  refusesOnlyBadInput
PROVEN  answersACandidate
PROVEN  answersTheNearest

3 of 3 claims proven for every input
the compiled program answered as vector's model did on 122 inputs (quicPacketNumberDecode)
```

The last line is a check on vector itself: it compiled the same functions, ran them, and got the answers its model gives.

## See a refusal

[tests/fixtures/prove/pseudocode-claims.ts](https://github.com/amritk/vector/blob/main/tests/fixtures/prove/pseudocode-claims.ts) claims that the decoder RFC 9000 gives as pseudocode always answers a packet number that exists:

<!-- exit 1 -->
```sh
./dist/vector prove tests/fixtures/prove/pseudocode-claims.ts --nish .nish/bin/nish
```

It does not. vector shows an input that breaks the claim and exits 1:

```text
REFUTED  staysInRange
  staysInRange(largest = 4611686018427387903, truncated = 1): it is false

0 of 1 claim proven for every input
the compiled program answered as vector's model did on 1 input
```

`largest` there is 2^62 - 1, the last packet number there is, and the pseudocode answers two past it.

## Next

[Proving Nish functions](../guides/proving-nish.md) shows how to write a claim, what each verdict means and what vector can read. The [`vector prove` reference](../../reference/command-line/prove.md) lists its flags.
