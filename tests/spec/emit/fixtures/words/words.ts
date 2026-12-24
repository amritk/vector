export const wordsRev16 = (w: Uint16Array): Uint16Array => w.slice().reverse()

export const wordsSwap64 = (w: BigUint64Array): BigUint64Array | null =>
  w.length > 2 ? null : w.map((x) => (x << 32n) | (x >> 32n))

export const wordsCount64 = (w?: BigUint64Array): number => (w === undefined ? -1 : w.length)

export const wordsInc32 = (w: Uint32Array): Uint32Array => w.map((x) => x + 1)
