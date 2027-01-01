import { quicRecoveryCbrt } from "nish/net/quic-recovery"

/** False only if the root of nothing is something: the bisection is past z3, this path is not. */
export const noneOfNothing = (x: i64): boolean => x > 0 || quicRecoveryCbrt(x) === 0
