export const outCopy = (d: Uint8Array, out: Uint8Array, at: number): number => {
  out.set(d, at)
  return at + d.length
}

export const outMaybe = (d: Uint8Array, out: Uint8Array, at: number): number | null => {
  if (d.length === 0) {
    return null
  }
  out.set(d, at)
  out[at + d.length] = 0
  return at + d.length + 1
}

export const outWin = (out: Uint8Array, at: number, n: number, d: Uint8Array): number => {
  out[at] = n
  out.set(d, at + 1)
  return at + 1 + d.length
}

export const outMix = (
  o: Uint8Array | undefined,
  w: Uint32Array,
  out: Uint8Array,
  at: number,
  n: bigint,
  b: boolean,
  s: string,
  x: number,
): number => {
  const all: number[] = o === undefined ? [] : [...o]
  for (const v of w) {
    all.push(v >>> 24, v >>> 16, v >>> 8, v)
  }
  for (let i = 56n; i >= 0n; i -= 8n) {
    all.push(Number((n >> i) & 255n))
  }
  all.push(b ? 1 : 0, ...new TextEncoder().encode(s), x)
  out.set(all, at)
  return at + all.length
}

export const outSeed = (n: number): Uint8Array => Uint8Array.from({ length: n }, (_, i) => i)

export const outBig = (d: Uint8Array, out: Uint8Array, at: number): number => outCopy(d, out, at)
export const outHuge = (d: Uint8Array, out: Uint8Array, at: number): number => outCopy(d, out, at)
export const outInf = (d: Uint8Array, out: Uint8Array, at: number): number => outCopy(d, out, at)
export const outNan = (d: Uint8Array, out: Uint8Array, at: number): number => outCopy(d, out, at)
