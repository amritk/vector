/**
 * vector's `core/hex` for the iterate fixtures in nish: `sha256Pair`, which
 * only the fixture packages define, over src/core/hex.ts's own `sha256Hex`.
 * `vector spec run tests/fixtures/iterate-emit/contracts/sha256-pair.json`
 * checks it, as it checks the go, python, rust and typescript ports.
 */

import { sha256Hex } from "../../../../../src/core/hex"

/**
 * The SHA-256 of `a` followed by `b`, as lowercase hex: a two-argument
 * function, so an iterated vector can swap its arguments.
 *
 * @param a the text hashed first
 * @param b the text hashed after it
 * @returns the digest as lowercase hex
 */
export const sha256Pair = (a: string, b: string): string => sha256Hex(`${a}${b}`)
