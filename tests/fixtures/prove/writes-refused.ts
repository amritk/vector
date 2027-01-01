/** It changes a length. */
export const grows = (xs: u8[], v: u8): i32 => {
  xs.push(v)
  return xs.length
}

/** An array of something else. */
export const putWord = (v: i32): i32 => {
  const ws: i32[] = [1, 2]
  ws[0] = v
  return ws[0]
}

/** Whether two arrays nish made are one is up to nish. */
export const twoMade = (v: u8): boolean => {
  const a: u8[] = [v]
  const b: u8[] = [v]
  return a === b
}

/** One of the two may be made here. */
export const oneMade = (xs: u8[], own: boolean): boolean => {
  const a: u8[] = [1]
  const b = own ? a : xs
  return b === xs
}

/** An array made to be filled in. */
export const filled = (v: u8): u8 => {
  const xs = new Array<u8>(4)
  xs[2] = v
  return xs[2]
}

class Box {
  bytes: u8[]
  constructor(bytes: u8[]) {
    this.bytes = bytes
  }
}

/** A second way to an array, through a field. */
export const boxed = (xs: u8[], v: u8): u8 => {
  const box = new Box(xs)
  box.bytes[0] = v
  return xs[0]
}
