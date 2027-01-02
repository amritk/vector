// What a call reaches: a function whose body some module has, a function that
// ends the program because a check failed, or one vector cannot see into.
import { IrModelCtx, irModelRefusal } from "./modelctx"
import { irModelNoReturn } from "./modelpromise"
import { IrFunction, IrInst, IrModule, IrValueKind } from "./types"

/** What a call reaches. */
export class IrModelCallee {
  /** The module whose body it runs, or the one that declares it. */
  m: IrModule
  /** The function there. */
  fn: IrFunction
  /** How the calling module declares it: what its callers may count on. */
  declared: IrFunction
  /** Whether it is a panic, which has no body to run. */
  panics: boolean
  /** Whether that panic unwinds the functions that called it. */
  unwinds: boolean

  /**
   * Makes what a call reaches.
   *
   * @param m the module whose function it is
   * @param fn the function
   * @param declared how the calling module declares it
   * @param panics whether it is a panic
   * @param unwinds whether that panic unwinds
   */
  constructor(m: IrModule, fn: IrFunction, declared: IrFunction, panics: boolean, unwinds: boolean) {
    this.m = m
    this.fn = fn
    this.declared = declared
    this.panics = panics
    this.unwinds = unwinds
  }
}

/** Says whether a linkage lets another module's definition take this one's place. */
const irModelReplaced = (linkage: string): boolean =>
  linkage === "weak" || linkage === "linkonce" || linkage === "extern_weak"

/** Says whether a linkage hides a symbol from other modules. */
const irModelHidden = (linkage: string): boolean => linkage === "internal" || linkage === "private"

/** The path of a Rust symbol from its crate on, `4core9panicking…`, or nothing. */
const irModelRustPath = (symbol: string): string => {
  if (symbol.startsWith("_ZN")) {
    return symbol.substring(3)
  }
  if (!symbol.startsWith("_R")) {
    return ""
  }
  // A crate is `C`, the hash that tells it from its namesakes (`s…_`), and its name.
  const at = symbol.indexOf("Cs")
  const path = at > 0 ? symbol.substring(at) : ""
  const end = path.indexOf("_")
  return end > 0 ? path.substring(end + 1) : ""
}

/** Says whether a Rust symbol is a function of `core` or `std` that panics when it does not return. */
const irModelRustPanic = (symbol: string): boolean => {
  const path = irModelRustPath(symbol)
  return (
    path.startsWith("4core9panicking") ||
    path.startsWith("3std9panicking") ||
    path.startsWith("4core6option") ||
    path.startsWith("4core6result") ||
    path.startsWith("4core5slice") ||
    path.startsWith("4core3str") ||
    path.startsWith("4core4cell")
  )
}

/**
 * Says whether a symbol names a function that only ends the program after a
 * failed check, in the runtime of one of the three compilers.
 *
 * @param symbol the name, without its `@`
 * @returns whether it does, when it is also marked `noreturn`
 */
export const irModelIsPanic = (symbol: string): boolean =>
  symbol === "nish_panic" ||
  symbol.startsWith("nish_panic_") ||
  symbol === "abort" ||
  symbol === "__assert_fail" ||
  irModelRustPanic(symbol)

/**
 * Finds what a call reaches.
 *
 * @param c the evaluation
 * @param m the module the call is in
 * @param inst the call
 * @returns what it reaches, or why the call cannot be modelled
 */
export const irModelCalled = (c: IrModelCtx, m: IrModule, inst: IrInst): Result<IrModelCallee, string> => {
  const callee = inst.callee
  if (callee === null || callee.kind !== IrValueKind.Global) {
    return Err(irModelRefusal(c, "a call through a pointer"))
  }
  const name = callee.text
  const own = m.functionAt.get(name) ?? -1
  if (own < 0 || own >= m.functions.length) {
    return Err(irModelRefusal(c, `a call of @${name}, which the file does not declare`))
  }
  const declared = m.functions[own]
  if (declared.varargs) {
    return Err(irModelRefusal(c, `a call of @${name}, which takes any number of arguments`))
  }
  if (declared.defined) {
    return irModelReplaced(declared.linkage)
      ? Err(irModelRefusal(c, `a call of @${name}, whose linkage is ${declared.linkage}`))
      : Ok(new IrModelCallee(m, declared, declared, false, false))
  }
  if (irModelIsPanic(name) && (irModelNoReturn(inst.attrs) || irModelNoReturn(declared.attrs))) {
    const quiet = inst.attrs.some((a) => a.name === "nounwind") || declared.attrs.some((a) => a.name === "nounwind")
    return Ok(
      new IrModelCallee(m, declared, declared, true, name.startsWith("_") && !quiet && name !== "__assert_fail"),
    )
  }
  for (const other of c.modules) {
    const at = other.functionAt.get(name) ?? -1
    if (at >= 0 && at < other.functions.length) {
      const fn = other.functions[at]
      if (fn.defined && !irModelHidden(fn.linkage)) {
        return irModelReplaced(fn.linkage) || declared.linkage === "extern_weak"
          ? Err(
              irModelRefusal(
                c,
                `a call of @${name}, whose linkage is ${fn.linkage === "" ? "extern_weak" : fn.linkage}`,
              ),
            )
          : Ok(new IrModelCallee(other, fn, declared, false, false))
      }
    }
  }
  return Err(irModelRefusal(c, `a call of @${name}, which no file defines`))
}
