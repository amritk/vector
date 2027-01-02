// What calls itself through others is the same when none of it changed and all it uses outside is the same.
const low = (n: u32): u32 => n & 255

const less = (n: u32): u32 => n & 127

/** With `pong`, rests on `low` alone. */
export const ping = (n: u32): boolean => {
  if (n === 0) {
    return true
  }
  return pong(low(n - 1))
}

export const pong = (n: u32): boolean => {
  if (n === 0) {
    return false
  }
  return ping(n - 1)
}

/** With `tock`, rests on `less`, which is not the same. */
export const tick = (n: u32): boolean => {
  if (n === 0) {
    return true
  }
  return tock(n - 1)
}

export const tock = (n: u32): boolean => {
  if (n === 0) {
    return false
  }
  return tick(less(n - 1))
}

/** A class, which vector cannot model, that did not change and rests on `low`. */
class Tray {
  held: u32

  constructor(n: u32) {
    this.held = low(n)
  }

  twice(): u32 {
    return this.held * 2
  }
}

export const trayOf = (n: u32): u32 => new Tray(n).twice()
