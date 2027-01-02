/**
 * `prove/ir/nishfacts` — what Nish guarantees about a function's parameters
 * and its IR does not say: an integer's range, an enum's members, a boolean's
 * two values, an array that is only read, and how long an array can be.
 *
 * Each fact is read from a type the compiler's own checker printed. One that
 * is too narrow would prove something false, so a type that is not known here
 * is refused by name, never guessed at.
 */

import { split } from "nish/text"
import { sampleIntLess, sampleIntText, sampleParseInt } from "../../spec/sample/ints"
import { PROVE_ENUM, ProveEnum, ProveFn, ProveProgram } from "../program"
import { IrBody, IrFact, IrFactKind, IrFacts, IrFunction, IrLength, IrType, IrTypeKind } from "./types"

/** The most elements a Nish array can have: its length is an `i32`. */
export const IR_NISH_MAX_LENGTH: i64 = 2147483647

/** A Nish type that vector has facts about: a scalar, or an array of them. */
export class IrNishType {
  /** The scalar, or an array's element, as a program writes it. */
  written: string
  /** The integer type with its width and sign: `i32` for an enum, `u8` for a boolean. */
  base: string
  /** An integer, a boolean or an enum; for an array, which of them its elements are. */
  kind: IrFactKind
  /** The least value it, or an element, can have. */
  min: string
  /** The greatest value it, or an element, can have. */
  max: string
  /** The enum it is, or its elements are; null for any other type. */
  members: ProveEnum | null = null
  /** Whether it is an array. */
  array: boolean = false
  /** Whether it is an array that may only be read. */
  readonly: boolean = false

  /**
   * Makes the type of a scalar.
   *
   * @param written the type as a program writes it
   * @param base the integer type with its width and sign
   * @param kind an integer, a boolean or an enum
   * @param min the least value
   * @param max the greatest value
   */
  constructor(written: string, base: string, kind: IrFactKind, min: string, max: string) {
    this.written = written
    this.base = base
    this.kind = kind
    this.min = min
    this.max = max
  }

  /**
   * The width of the integer, or of an array's element in memory.
   *
   * @returns 8, 16, 32 or 64
   */
  width(): i32 {
    return this.base.endsWith("8") ? 8 : this.base.endsWith("16") ? 16 : this.base.endsWith("32") ? 32 : 64
  }

  /**
   * Whether a value is one the type, or an array's element, can have.
   *
   * @param value the value, in decimal
   * @returns true when it is in the range and, for an enum, a member or 0
   */
  has(value: string): boolean {
    const read = sampleParseInt(value)
    const min = sampleParseInt(this.min)
    const max = sampleParseInt(this.max)
    // Text that does not come back is out of the type, or written another way.
    if (read.isErr() || min.isErr() || max.isErr() || sampleIntText(read.value, this.base) !== value) {
      return false
    }
    if (sampleIntLess(read.value, min.value, this.base) || sampleIntLess(max.value, read.value, this.base)) {
      return false
    }
    const e = this.members
    return e === null || irNishMembers(e).indexOf(value) >= 0
  }
}

/** The values an enum can have: 0, which a new array is filled with even when no member is 0, and its members'. */
const irNishMembers = (e: ProveEnum): string[] => {
  const values: string[] = ["0"]
  for (const v of e.values) {
    if (values.indexOf(`${v}`) < 0) {
      values.push(`${v}`)
    }
  }
  return values
}

/** An integer type with every value of its width, or null when the type is no integer type. */
const irNishWhole = (type: string): IrNishType | null => {
  const names = ["i32", "i64", "u8", "u16", "u32", "u64"]
  const mins = ["-2147483648", "-9223372036854775808", "0", "0", "0", "0"]
  const maxs = ["2147483647", "9223372036854775807", "255", "65535", "4294967295", "18446744073709551615"]
  for (let i = 0; i < names.length && i < mins.length && i < maxs.length; i++) {
    if (names[i] === type) {
      return new IrNishType(type, type, IrFactKind.Int, mins[i], maxs[i])
    }
  }
  return null
}

/** `integer<Lo, Hi>`, which is an `i32`, or null when the type is not written so. */
const irNishRanged = (type: string): IrNishType | null => {
  const open = "integer<"
  if (!type.startsWith(open) || !type.endsWith(">")) {
    return null
  }
  const ends = split(type.substring(open.length, type.length - 1), ", ")
  if (ends.length !== 2) {
    return null
  }
  const whole = new IrNishType(type, "i32", IrFactKind.Int, "-2147483648", "2147483647")
  const min = ends[0]
  const max = ends[1]
  return whole.has(min) && whole.has(max) ? new IrNishType(type, "i32", IrFactKind.Int, min, max) : null
}

/** An enum, whose range is from the least to the greatest value it can have. */
const irNishEnum = (e: ProveEnum): IrNishType => {
  let min: i32 = 0
  let max: i32 = 0
  for (const v of e.values) {
    min = v < min ? v : min
    max = v > max ? v : max
  }
  const type = new IrNishType(e.name, "i32", IrFactKind.Enum, `${min}`, `${max}`)
  type.members = e
  return type
}

/** Whether a function has type parameters, one of which may have an enum's name and hide it. */
const irNishGeneric = (fn: ProveFn): boolean => {
  const node = fn.node
  return node === null || node.child(4).children.length > 0
}

/** A type that is no array, or null when vector has no facts about it. */
const irNishScalar = (program: ProveProgram, fn: ProveFn, type: string): IrNishType | null => {
  if (type === "boolean") {
    return new IrNishType(type, "u8", IrFactKind.Bool, "0", "1")
  }
  const e: ProveEnum | null = irNishGeneric(fn)
    ? null
    : program.enumOf(type.startsWith(PROVE_ENUM) ? type : `${PROVE_ENUM}${type}`)
  return e !== null ? irNishEnum(e) : (irNishWhole(type) ?? irNishRanged(type))
}

/**
 * Reads a type the checker printed for one of a function's parameters, or for
 * its result.
 *
 * @param program the program
 * @param fn the function
 * @param type the type
 * @returns the type, or null when vector has no facts about it
 */
export const irNishType = (program: ProveProgram, fn: ProveFn, type: string): IrNishType | null => {
  const only = type.startsWith("readonly ")
  const rest = only ? type.substring(9) : type
  const array = rest.endsWith("[]")
  const scalar = irNishScalar(program, fn, array ? rest.substring(0, rest.length - 2) : rest)
  if (scalar === null || (only && !array)) {
    return null
  }
  scalar.array = array
  scalar.readonly = only
  return scalar
}

/**
 * Reads the type of each of a function's parameters.
 *
 * @param program the program
 * @param fn the function
 * @returns the types, in order, or `Err` naming the first parameter whose type
 *   vector has no facts about
 */
export const irNishTypes = (program: ProveProgram, fn: ProveFn): Result<IrNishType[], string> => {
  const types: IrNishType[] = []
  if (fn.params.length !== fn.types.length) {
    return Err(`the compiler gives ${fn.name} ${fn.params.length} parameters and ${fn.types.length} types`)
  }
  for (let i = 0; i < fn.types.length && i < fn.params.length; i++) {
    const name = fn.params[i]
    const written = fn.types[i]
    const type = irNishType(program, fn, written)
    if (type === null) {
      return Err(`UNSUPPORTED parameter ${name} of ${fn.name}: vector knows no facts about ${written}`)
    }
    types.push(type)
  }
  return Ok(types)
}

/**
 * Whether one array may be passed for two parameters. Arrays of two element
 * types are never the same array, even where both are held as `i32`.
 *
 * @param a one parameter's type
 * @param b the other's
 * @returns true when both are arrays of the same element type
 */
export const irNishMayShare = (a: IrNishType, b: IrNishType): boolean => a.array && b.array && a.written === b.written

/** What a parameter of this type guarantees. */
const irNishFact = (name: string, type: IrNishType): IrFact => {
  const fact = new IrFact(name, type.array ? IrFactKind.Array : type.kind)
  fact.bits = type.width()
  fact.signed = type.base.startsWith("i")
  fact.min = type.min
  fact.max = type.max
  const e = type.members
  if (type.array) {
    fact.length = IrLength.Own
    fact.maxLength = IR_NISH_MAX_LENGTH
    fact.readonly = type.readonly
  } else if (e !== null) {
    fact.members = irNishMembers(e)
  } else if (type.kind === IrFactKind.Bool) {
    fact.bits = 1
  }
  return fact
}

/** Whether the IR has `type` the way the compiler passes a parameter of Nish type `want`. */
const irNishPassed = (type: IrType, want: IrNishType): boolean => {
  if (!want.array) {
    return type.kind === IrTypeKind.Int && type.bits === (want.kind === IrFactKind.Bool ? 1 : want.width())
  }
  return (
    type.kind === IrTypeKind.Ptr &&
    type.elems.length === 1 &&
    type.elems[0].kind === IrTypeKind.Named &&
    type.elems[0].name === "struct.nish_array"
  )
}

/**
 * What Nish guarantees about the parameters of a function, each matched to the
 * parameter of its IR at the same place with the same name and a type that fits.
 *
 * The range of an array of enums is that of its elements, with the values
 * between two members in it: `members` is only for a parameter that is an enum.
 *
 * `mayBe` is about the parameters alone. An array can also be the one a
 * module-level constant holds, which no fact here says.
 *
 * @param program the program, from the compiler's checker
 * @param fn the function in it
 * @param ir the same function in the IR
 * @param body its body, whose debug information names the parameters
 * @returns one fact for each parameter, or `Err` naming the parameter whose
 *   type is not known or that the source and the IR disagree about
 */
export const irNishFacts = (
  program: ProveProgram,
  fn: ProveFn,
  ir: IrFunction,
  body: IrBody,
): Result<IrFacts, string> => {
  if (ir.name !== fn.symbol) {
    return Err(`the IR is of @${ir.name}, and ${fn.name} compiles to @${fn.symbol}`)
  }
  const types = irNishTypes(program, fn).orReturn()
  const names = body.params
  if (ir.params.length !== types.length) {
    return Err(`${fn.name} has ${types.length} parameters in the source and ${ir.params.length} in the IR`)
  }
  if (names.length !== types.length) {
    return Err(`the IR names ${names.length} of the ${types.length} parameters of ${fn.name}`)
  }
  const facts: IrFact[] = []
  for (let i = 0; i < types.length && i < fn.params.length && i < ir.params.length && i < names.length; i++) {
    const name = fn.params[i]
    const type = types[i]
    if (names[i].length === 0) {
      return Err(`the IR does not say which parameter of ${fn.name} its parameter ${i + 1} is`)
    }
    if (names[i] !== name) {
      return Err(`parameter ${i + 1} of ${fn.name} is ${name} in the source and ${names[i]} in the IR`)
    }
    if (!irNishPassed(ir.params[i].type, type)) {
      return Err(
        `parameter ${name} of ${fn.name} is not passed in the IR as ${type.written}${type.array ? "[]" : ""} is`,
      )
    }
    const fact = irNishFact(name, type)
    for (let j = 0; j < types.length && j < fn.params.length; j++) {
      if (j !== i && irNishMayShare(type, types[j])) {
        fact.mayBe.push(fn.params[j])
      }
    }
    facts.push(fact)
  }
  return Ok(new IrFacts(facts))
}
