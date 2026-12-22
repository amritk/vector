import { pseudocodeDecode } from "./pseudocode"

/** False: from the last packet number there is, the pseudocode answers one past it. */
export const staysInRange = (largest: i64, truncated: i64): boolean => {
  if (largest < 0 || largest >= 4611686018427387904 || truncated < 0 || truncated > 255) {
    return true
  }
  const pn = pseudocodeDecode(largest, truncated, 8)
  return pn >= 0 && pn < 4611686018427387904
}
