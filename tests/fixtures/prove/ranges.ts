/** Each place a value enters an `integer<Lo, Hi>`. */

export const low = (a: i32): integer<0, 255> => a & 255
export const tenth = (d: integer<0, 9>): i32 => d * 10 + 9
export const signed = (a: integer<-128, 127>): integer<-256, 254> => a * 2
export const clamp = (a: i32): integer<-5, 5> => (a < -5 ? -5 : a > 5 ? 5 : a)
export const local = (a: i32): i32 => {
  const r: integer<1, 6> = a
  return r - 1
}
export const grows = (a: integer<0, 10>, by: i32): i32 => {
  let r: integer<0, 10> = a
  r += by
  return r
}
export const steps = (a: integer<0, 10>): i32 => {
  let r: integer<0, 10> = a
  r++
  return r
}
/** Too narrow: 255 is an answer it cannot give. */
export const short = (a: i32): integer<0, 254> => a & 255
export const passes = (a: i32): i32 => tenth(low(a))
