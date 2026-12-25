export const windowSum = (d: Uint8Array): number => d.reduce((s, x) => s + x, 0)

export const windowTwo = (a: Uint8Array, n: number, b: Uint8Array): number => windowSum(a) + n + windowSum(b)

export const windowRev = (d: Uint8Array): Uint8Array => d.slice().reverse()
