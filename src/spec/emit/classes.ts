/**
 * `spec/emit/classes` — what every emitter needs to test a function that takes
 * objects or returns one: which of a vector's arguments build each object,
 * which go to the function and which to the projection that reads its result
 * back, and what each language calls the classes, makes and projections.
 *
 * A language's own spelling (how it constructs, and what stands for null) is
 * its emitter's.
 */

import { textAsciiUpper } from "../../core/text"
import { langNameIn } from "../../lang/names"
import {
  ClauseKind,
  Contract,
  FnSig,
  ObjectArg,
  typesCallCount,
  typesInObject,
  typesObjectsAt,
} from "../contract/types"

/**
 * The names a contract gives something a class vector uses and what one
 * language calls it.
 */
export class ClassName {
  /** The contract's name: a class, a make or a projection, or `new C` for a constructor function. */
  contract: string
  /** The name in the language, without a method's dot. */
  name: string
  /** Whether it is a method, which the test calls on an object and never imports. */
  method: boolean

  /**
   * Pairs a contract name with a language's.
   *
   * @param contract the contract's name
   * @param name the language's
   * @param method whether it is a method
   */
  constructor(contract: string, name: string, method: boolean) {
    this.contract = contract
    this.name = name
    this.method = method
  }
}

/**
 * Whether a function takes an object the test must build or returns one it
 * must read back.
 *
 * @param f the function
 * @returns true for either
 */
export const classesIn = (f: FnSig): boolean => f.objects !== null || f.project !== null

/**
 * The arguments that build an object: its run of the vector's.
 *
 * @param o the object
 * @param args the vector's arguments, one per contract parameter
 * @returns the make's arguments
 */
export const classesMakeArgs = (o: ObjectArg, args: string[]): string[] => {
  const own: string[] = []
  for (let i: i32 = 0; i < args.length; i++) {
    if (i >= o.at && toI64(i) - toI64(o.at) < toI64(o.count)) {
      own.push(args[i])
    }
  }
  return own
}

/**
 * The real function's arguments: the vector's own, less a projection's, with
 * each object in the place of the run that built it.
 *
 * @param f the function
 * @param args the vector's arguments, one per contract parameter
 * @param object what goes before an object's name to pass it (`&mut _obj_`)
 * @returns the call's arguments
 */
export const classesCallArgs = (f: FnSig, args: string[], object: string): string[] => {
  const real: string[] = []
  const n = typesCallCount(f)
  for (let i: i32 = 0; i < args.length; i++) {
    const a = args[i]
    for (const o of typesObjectsAt(f, i)) {
      real.push(`${object}${o.name}`)
    }
    if (i < n && !typesInObject(f, i)) {
      real.push(a)
    }
  }
  for (const o of typesObjectsAt(f, args.length)) {
    real.push(`${object}${o.name}`)
  }
  return real
}

/**
 * The arguments a projection reads the result back with: the vector's last.
 *
 * @param f the function
 * @param args the vector's arguments, one per contract parameter
 * @returns the projection's arguments, without the result itself
 */
export const classesProjectArgs = (f: FnSig, args: string[]): string[] => {
  const own: string[] = []
  const n = typesCallCount(f)
  for (let i: i32 = 0; i < args.length; i++) {
    if (i >= n) {
      own.push(args[i])
    }
  }
  return own
}

/**
 * What a class vector fails with when an object's make gives null, the same
 * in every language: the contract's names, not the language's.
 *
 * @param o the object
 * @returns the detail
 */
export const classesNull = (o: ObjectArg): string =>
  `${o.make === "new" ? `new ${o.className}` : o.make} returned null for ${o.name}`

/**
 * What a language calls a make or a projection: its override when the contract
 * also declares it as a function of the same module, or else the language
 * table's form. A method's dot is dropped.
 *
 * @param c the contract
 * @param f the function whose make or projection it is
 * @param lang the language id
 * @param name the contract's name: `keyMake` or `.offsetAt`
 * @returns the language's name
 */
export const classesFnName = (c: Contract, f: FnSig, lang: string, name: string): string => {
  if (name.startsWith(".")) {
    return langNameIn(lang, name.substring(1, name.length), true, null)
  }
  const module = f.module ?? c.target.module
  for (const g of c.functions) {
    if (g.name === name && (g.module ?? c.target.module) === module) {
      return langNameIn(lang, name, true, g.names)
    }
  }
  return langNameIn(lang, name, true, null)
}

/**
 * The Go function that stands for a class's constructor.
 *
 * @param className the class
 * @returns `NewHmacKey` for `HmacKey`
 */
export const classesGoNew = (className: string): string =>
  `New${textAsciiUpper(className.substring(0, 1))}${className.substring(1, className.length)}`

/**
 * What a class vector of `f` names beside `f` itself in a language: each
 * object's make or class, and a projection's function or method. Rust also
 * names the class of every object and of the result, whose type it writes; a
 * Go constructor is a function.
 *
 * @param c the contract
 * @param f the function
 * @param lang the language id
 * @returns the names, a repeated one repeated
 */
export const classesNames = (c: Contract, f: FnSig, lang: string): ClassName[] => {
  const out: ClassName[] = []
  for (const o of f.objects ?? []) {
    const isNew = o.make === "new"
    if (isNew && lang === "go") {
      out.push(new ClassName(`new ${o.className}`, classesGoNew(o.className), false))
    } else if (isNew || lang === "rust") {
      out.push(new ClassName(o.className, o.className, false))
    }
    if (!isNew) {
      out.push(new ClassName(o.make, classesFnName(c, f, lang, o.make), false))
    }
  }
  const p = f.project
  if (p !== null) {
    if (lang === "rust") {
      out.push(new ClassName(p.className, p.className, false))
    }
    out.push(new ClassName(p.call, classesFnName(c, f, lang, p.call), p.call.startsWith(".")))
  }
  return out
}

/**
 * Adds to a module's import list the names its functions' class vectors use,
 * each once.
 *
 * @param c the contract
 * @param f a function the test calls
 * @param lang the language id
 * @param names the list, which already holds the functions' own names
 */
export const classesImport = (c: Contract, f: FnSig, lang: string, names: string[]): void => {
  for (const n of classesNames(c, f, lang)) {
    if (!n.method && names.indexOf(n.name) < 0) {
      names.push(n.name)
    }
  }
}

/**
 * Whether some clause calls a function that takes an object or returns one.
 *
 * @param c the contract
 * @returns true when the test needs what builds and checks objects
 */
export const classesUsed = (c: Contract): boolean => {
  for (const k of c.clauses) {
    for (const f of c.functions) {
      if (k.kind === ClauseKind.Vector && f.name === k.call && classesIn(f)) {
        return true
      }
    }
  }
  return false
}

/**
 * What about a contract's classes one of the languages beside Nish cannot
 * express: a make, class or projection whose name the language or the test
 * keeps for itself, one name for two different things, and an iterated vector
 * over a class.
 *
 * @param c the contract
 * @param lang the language id
 * @param language the language's name, as a message spells it (`Rust`)
 * @param scoped whether each module's names are its own, as Go's are
 * @param use why a name cannot be used (`is a keyword`), or null; true asks about a method
 * @returns one message per refusal
 */
export const classesRefusals = (
  c: Contract,
  lang: string,
  language: string,
  scoped: boolean,
  use: (name: string, method: boolean) => string | null,
): string[] => {
  const out: string[] = []
  // Each name imported so far and what it stands for, in step.
  const names: string[] = []
  const owners: string[] = []
  for (const f of c.functions) {
    const module = f.module ?? c.target.module
    names.push(`${scoped ? module : ""} ${langNameIn(lang, f.name, true, f.names)}`)
    owners.push(`${module} ${f.name}`)
  }
  const said: string[] = []
  for (const f of c.functions) {
    const module = f.module ?? c.target.module
    for (const n of classesNames(c, f, lang)) {
      const owner = `${module} ${n.contract}`
      if (said.indexOf(owner) >= 0) {
        continue
      }
      said.push(owner)
      const why = use(n.name, n.method)
      if (why !== null) {
        out.push(`${f.name}: ${n.contract}'s ${language} name ${n.name} ${why}: name it otherwise in the module`)
      }
      if (n.method) {
        continue
      }
      const key = `${scoped ? module : ""} ${n.name}`
      for (let i = 0; i < names.length && i < owners.length; i++) {
        if (names[i] === key && owners[i] !== owner) {
          out.push(`${f.name}: ${n.contract}'s ${language} name ${n.name} is also what ${owners[i]} is called`)
        }
      }
      names.push(key)
      owners.push(owner)
    }
  }
  for (const k of c.clauses) {
    if (k.kind !== ClauseKind.Vector || k.iterate === null) {
      continue
    }
    for (const f of c.functions) {
      if (f.name === k.call && classesIn(f)) {
        out.push(`${k.id}: an iterated vector cannot call ${k.call}, which takes or returns a class`)
      }
    }
  }
  return out
}
