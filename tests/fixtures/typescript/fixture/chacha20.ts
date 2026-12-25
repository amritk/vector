// The ChaCha20 quarter round of RFC 8439 Section 2.1, for tests/fixtures/chacha20's contract.

export const chacha20QuarterRound = (
  state: Uint32Array,
  a: number,
  b: number,
  c: number,
  d: number,
): Uint32Array | null => {
  if ([a, b, c, d].some((i) => i < 0 || i >= state.length)) {
    return null
  }
  const s = state.slice()
  for (const [x, y, z, n] of [
    [a, b, d, 16],
    [c, d, b, 12],
    [a, b, d, 8],
    [c, d, b, 7],
  ]) {
    s[x] += s[y]
    const w = s[z] ^ s[x]
    s[z] = (w << n) | (w >>> (32 - n))
  }
  return s
}
