/**
 * What the source language guarantees about a call, as the arguments of the
 * function's IR.
 *
 * These facts are the only thing the model takes on trust. What the IR itself
 * promises about a parameter is checked against them like any other promise.
 */

import {
  IrModelBits,
  IrModelCell,
  IrModelCtx,
  IrModelPlace,
  IrModelRole,
  IrModelVal,
  irModelAssert,
  irModelDeclare,
  irModelNot,
  irModelOr,
  irModelRefusal,
} from "./modelctx"
import { IR_MODEL_MAX_BYTES, irModelResolve } from "./modellayout"
import { irModelAnyBytes, irModelBase, irModelMake } from "./modelmemory"
import { irModelBin, irModelCmp, irModelConst, irModelExtend, irModelIte, irModelNumber } from "./modelterm"
import { irModelInt, irModelPoint, irModelPtr, irModelVoid } from "./modelvalue"
import { IrFact, IrFactKind, IrFacts, IrFunction, IrLength, IrModule, IrType, IrTypeKind } from "./types"

/** One parameter of the source function, as the terms a question is asked about. */
export class IrModelInput {
  /** What the source language guarantees about it, its name included. */
  fact: IrFact
  /** The width of `value` in bits; 0 for an array. */
  bits: i32
  /** An integer's or a boolean's value, a bit vector; empty for an array. */
  value: string
  /** An array's bytes, from 64 bit offsets to bytes; empty for anything else. */
  bytes: string
  /** An array's length in elements, 64 bits; empty for anything else. */
  length: string

  /**
   * Makes an input with no terms.
   *
   * @param fact what is known of it
   */
  constructor(fact: IrFact) {
    this.fact = fact
    this.bits = 0
    this.value = ""
    this.bytes = ""
    this.length = ""
  }
}

/** The parameters of the source function, and the values its IR is called with. */
export class IrModelEntry {
  /** One for each parameter of the source function, in order. */
  inputs: IrModelInput[]
  /** One for each parameter of the IR function, in order. */
  values: IrModelVal[]

  /**
   * Makes an entry.
   *
   * @param inputs the source parameters
   * @param values the IR arguments
   */
  constructor(inputs: IrModelInput[], values: IrModelVal[]) {
    this.inputs = inputs
    this.values = values
  }
}

// What `fact` says about the integer `term`.
const irModelBounded = (c: IrModelCtx, fact: IrFact, bits: i32, term: string): void => {
  const at = new IrModelBits(bits, term, false, 0, "")
  if (fact.kind === IrFactKind.Bool) {
    irModelAssert(c, irModelCmp(c, "bvule", at, irModelConst(bits, 1)))
    return
  }
  if (fact.kind === IrFactKind.Enum) {
    let any = "false"
    for (const member of fact.members) {
      any = irModelOr(c, any, irModelCmp(c, "=", at, irModelNumber(bits, member)))
    }
    irModelAssert(c, any)
    return
  }
  const le = fact.signed ? "bvsle" : "bvule"
  irModelAssert(c, irModelCmp(c, le, irModelNumber(bits, fact.min), at))
  irModelAssert(c, irModelCmp(c, le, at, irModelNumber(bits, fact.max)))
}

const irModelInputScalar = (c: IrModelCtx, input: IrModelInput, type: IrType): Result<IrModelVal, string> => {
  const fact = input.fact
  const fits = fact.kind === IrFactKind.Bool ? type.bits === 1 || type.bits === 8 : type.bits === fact.bits
  if (type.kind !== IrTypeKind.Int || !fits) {
    return Err(irModelRefusal(c, `the parameter ${fact.name}, whose type in the IR is not the one in the source`))
  }
  const term = irModelDeclare(c, `(_ BitVec ${type.bits})`)
  irModelBounded(c, fact, type.bits, term)
  input.bits = type.bits
  input.value = term
  return Ok(irModelInt(new IrModelBits(type.bits, term, false, 0, ""), "false"))
}

// Whether every value an element of `fact` can hold is one it may hold.
const irModelFull = (fact: IrFact): boolean => {
  if (fact.bits === 8) {
    return fact.signed ? fact.min === "-128" && fact.max === "127" : fact.min === "0" && fact.max === "255"
  }
  if (fact.bits === 16) {
    return fact.signed ? fact.min === "-32768" && fact.max === "32767" : fact.min === "0" && fact.max === "65535"
  }
  if (fact.bits === 32) {
    return fact.signed
      ? fact.min === "-2147483648" && fact.max === "2147483647"
      : fact.min === "0" && fact.max === "4294967295"
  }
  return fact.signed
    ? fact.min === "-9223372036854775808" && fact.max === "9223372036854775807"
    : fact.min === "0" && fact.max === "18446744073709551615"
}

// The elements of the array `input`, `length` of them, as an object.
const irModelElements = (c: IrModelCtx, input: IrModelInput, length: IrModelBits): Result<i32, string> => {
  const fact = input.fact
  const bits = fact.bits
  if (bits !== 8 && bits !== 16 && bits !== 32 && bits !== 64) {
    return Err(irModelRefusal(c, `the parameter ${fact.name}, an array of ${bits} bit elements`))
  }
  const each: u64 = bits === 8 ? 1 : bits === 16 ? 2 : bits === 32 ? 4 : 8
  if (fact.maxLength < 0 || toU64(fact.maxLength) > IR_MODEL_MAX_BYTES / each) {
    return Err(irModelRefusal(c, `the parameter ${fact.name}, an array of up to ${fact.maxLength} elements`))
  }
  input.length = length.term
  input.bytes = irModelAnyBytes(c)
  const size = irModelBin(c, "bvmul", length, irModelConst(64, each))
  const id = irModelMake(c, fact.name, IrModelRole.Param, size, each, input.bytes)
  if (id >= 0 && id < c.objects.length && !irModelFull(fact)) {
    const object = c.objects[id]
    object.elemBits = bits
    object.min = irModelNumber(bits, fact.min).term
    object.max = irModelNumber(bits, fact.max).term
    object.signed = fact.signed
  }
  return Ok(id)
}

// A length of 64 bits that is at most what `fact` allows.
const irModelLength = (c: IrModelCtx, fact: IrFact): IrModelBits => {
  const length = new IrModelBits(64, irModelDeclare(c, "(_ BitVec 64)"), false, 0, "")
  irModelAssert(c, irModelCmp(c, "bvule", length, irModelConst(64, toU64(fact.maxLength))))
  return length
}

// A pointer to the start of `id`, which may be null when `length` is 0.
const irModelStart = (c: IrModelCtx, id: i32, length: IrModelBits): IrModelVal => {
  const none = irModelDeclare(c, "Bool")
  irModelAssert(c, irModelOr(c, irModelNot(c, none), irModelCmp(c, "=", length, irModelConst(64, 0))))
  const zero = irModelConst(64, 0)
  return irModelPtr(
    [new IrModelPlace(irModelNot(c, none), id, zero, -1), new IrModelPlace(none, -1, zero, -1)],
    "false",
  )
}

const irModelWhole = (id: i32): IrModelVal => irModelPoint(id, irModelConst(64, 0), -1)

// Whether `type` points to what a Nish array is: its length, a word and its elements.
const irModelIsHeader = (c: IrModelCtx, m: IrModule, type: IrType): boolean => {
  if (type.kind !== IrTypeKind.Ptr || type.elems.length !== 1 || type.elems[0].kind !== IrTypeKind.Named) {
    return false
  }
  const body = irModelResolve(c, m, type.elems[0])
  if (body.isErr()) {
    return false
  }
  const parts = body.value.elems
  if (body.value.packed || parts.length !== 3) {
    return false
  }
  const words = parts[0].kind === IrTypeKind.Int && parts[1].kind === IrTypeKind.Int
  return words && parts[0].bits === 64 && parts[1].bits === 64 && parts[2].kind === IrTypeKind.Ptr
}

// A Nish array: a header of 24 bytes that points to the elements.
const irModelHeader = (c: IrModelCtx, input: IrModelInput): Result<IrModelVal, string> => {
  const fact = input.fact
  const length = irModelLength(c, fact)
  const data = irModelElements(c, input, length).orReturn()
  const name = `the header of ${fact.name}`
  const id = irModelMake(c, name, IrModelRole.Param, irModelConst(64, 24), 8, irModelAnyBytes(c))
  if (id >= 0 && id < c.objects.length) {
    const held = c.objects[id].fixed
    if (held !== null) {
      held.cells.push(new IrModelCell(0, 8, irModelInt(length, "false")))
      held.cells.push(new IrModelCell(16, 8, irModelStart(c, data, length)))
    }
  }
  return Ok(irModelWhole(id))
}

// The number of elements a C array has, when `other` says how many.
const irModelInputCounted = (c: IrModelCtx, fact: IrFact, other: IrModelInput): IrModelBits => {
  const given = new IrModelBits(other.bits, other.value, false, 0, "")
  const wide = irModelExtend(c, given, 64, other.fact.signed)
  const zero = irModelConst(64, 0)
  const length = other.fact.signed ? irModelIte(c, irModelCmp(c, "bvslt", wide, zero), zero, wide) : wide
  irModelAssert(c, irModelCmp(c, "bvule", length, irModelConst(64, toU64(fact.maxLength))))
  return length
}

// The IR arguments for the array `input`, which are the parameters `at` of `fn`.
const irModelArray = (
  c: IrModelCtx,
  m: IrModule,
  fn: IrFunction,
  input: IrModelInput,
  at: i32[],
  others: IrModelInput[],
): Result<IrModelVal[], string> => {
  const fact = input.fact
  const types: IrType[] = []
  for (const i of at) {
    if (i >= 0 && i < fn.params.length) {
      types.push(fn.params[i].type)
    }
  }
  const pointer = types.length > 0 && types[0].kind === IrTypeKind.Ptr
  if (fact.length === IrLength.Own && types.length === 1 && irModelIsHeader(c, m, types[0])) {
    return Ok([irModelHeader(c, input).orReturn()])
  }
  if (fact.length === IrLength.Own && pointer && types.length === 2) {
    if (types[1].kind === IrTypeKind.Int && types[1].bits === 64) {
      const length = irModelLength(c, fact)
      const id = irModelElements(c, input, length).orReturn()
      // A slice points somewhere even when it is empty.
      irModelAssert(c, irModelNot(c, irModelCmp(c, "=", irModelBase(c, id), irModelConst(64, 0))))
      return Ok([irModelWhole(id), irModelInt(length, "false")])
    }
  }
  if (fact.length === IrLength.Param && pointer && types.length === 1) {
    for (const other of others) {
      if (other.fact.name === fact.lengthParam && other.value !== "" && other.fact.kind === IrFactKind.Int) {
        const length = irModelInputCounted(c, fact, other)
        const id = irModelElements(c, input, length).orReturn()
        return Ok([irModelStart(c, id, length)])
      }
    }
    return Err(irModelRefusal(c, `the parameter ${fact.name}, whose length no integer parameter gives`))
  }
  return Err(irModelRefusal(c, `the parameter ${fact.name}, which is not laid out as an array`))
}

/**
 * Makes the arguments of a call that keeps to what the source language
 * guarantees, and nothing more.
 *
 * @param c the evaluation, which must have no parameters yet
 * @param m the module of the function
 * @param fn the function
 * @param names the source parameter each IR parameter belongs to, or empty
 * @param facts what is guaranteed
 * @returns the arguments, or why they cannot be modelled
 */
export const irModelInputs = (
  c: IrModelCtx,
  m: IrModule,
  fn: IrFunction,
  names: string[],
  facts: IrFacts,
): Result<IrModelEntry, string> => {
  const values: IrModelVal[] = []
  for (let i = 0; i < fn.params.length; i++) {
    const name = i < names.length ? names[i] : ""
    if (name === "" || !facts.params.some((f: IrFact): boolean => f.name === name)) {
      return Err(irModelRefusal(c, `parameter ${i + 1} of the IR function, which no parameter in the source names`))
    }
    values.push(irModelVoid())
  }
  const inputs = facts.params.map((f: IrFact): IrModelInput => new IrModelInput(f))
  // An array's length may be a parameter after it.
  for (const arrays of [false, true]) {
    for (const input of inputs) {
      const fact = input.fact
      if ((fact.kind === IrFactKind.Array) !== arrays) {
        continue
      }
      const at: i32[] = []
      for (let i = 0; i < fn.params.length; i++) {
        if (i < names.length && names[i] === fact.name) {
          at.push(i)
        }
      }
      if (at.length === 0) {
        return Err(irModelRefusal(c, `the parameter ${fact.name}, which the IR function does not have`))
      }
      const made: IrModelVal[] = []
      if (arrays) {
        for (const v of irModelArray(c, m, fn, input, at, inputs).orReturn()) {
          made.push(v)
        }
      } else if (at.length === 1 && at[0] >= 0 && at[0] < fn.params.length) {
        made.push(irModelInputScalar(c, input, fn.params[at[0]].type).orReturn())
      }
      if (made.length !== at.length) {
        return Err(irModelRefusal(c, `the parameter ${fact.name}, which is ${at.length} parameters of the IR function`))
      }
      for (let k = 0; k < at.length; k++) {
        const slot = at[k]
        if (k < made.length && slot >= 0 && slot < values.length) {
          values[slot] = made[k]
        }
      }
    }
  }
  return Ok(new IrModelEntry(inputs, values))
}
