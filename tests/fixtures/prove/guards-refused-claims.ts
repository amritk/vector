import {
  builtMessage,
  heldMessage,
  hidden,
  hiddenKind,
  inARefusal,
  messageIsRead,
  multiplied,
  ownPanic,
  shared,
  wide,
  word,
} from "./guards-refused"
import { Kind } from "./guards"

export const claimBuilt = (n: i32): boolean => {
  builtMessage(n)
  return true
}

export const claimHeld = (n: i32): boolean => {
  heldMessage(n)
  return true
}

export const claimRead = (n: i32): boolean => messageIsRead("n", n)

export const claimOwnPanic = (n: i32): boolean => {
  ownPanic(n)
  return true
}

export const claimHidden = (n: i32): boolean => hiddenKind(hidden(n)) > 0

export const claimWord = (n: i32): boolean => word(n) > 0

export const claimShared = (i: i32): boolean => i < 0 || i > 1 || shared(i) < 3

export const claimWide = (i: i32): boolean => i < 0 || i > 1 || wide(i) < 3

export const claimMultiplied = (n: i32): boolean => multiplied(n) !== 1

export const claimInARefusal = (k: Kind): boolean => inARefusal(k) > 0.0

export const claimMessage = (what: string): boolean => messageIsRead(what, 1)
