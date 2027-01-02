import { Suite } from "nish/testing"
import { split } from "nish/text"
import { joinPath, makeTempDir } from "../../src/core/fs"
import { EquivResult, EquivSide, equivCompare } from "../../src/prove/equiv"
import { ProveFn, ProveProgram } from "../../src/prove/program"
import { proveLoad } from "../../src/prove/prove"
import { prTestRemove, prTestWrite } from "../spec/pr/repo"

const NISH: string = ".nish/bin/nish"

const equivFn = (program: ProveProgram, name: string): ProveFn => {
  for (const m of program.modules) {
    for (const fn of m.fns) {
      if (fn.name === name) {
        return fn
      }
    }
  }
  panic(`no function ${name}`)
}

/** Each function in both versions, and what comparing them says. */
const equivRows = (): string[][] => [
  ["same", "(n: i32): i32 => n * 2", "(n: i32): i32 => 2 * n", "SAME"],
  // They overflow on the same inputs, but one says it was a sum and the other a product.
  ["sum", "(n: i32): i32 => n + n", "(n: i32): i32 => 2 * n", "SAME, another message"],
  ["apart", "(n: u8): u8 => (n < 9 ? 1 : 2)", "(n: u8): u8 => (n <= 9 ? 1 : 2)", "DIFFERS apart(9) 2 1"],
  // The panic is the answer: neither is the same as a value, and two are the same wherever they are.
  [
    "panicBefore",
    '(n: boolean): i32 => {\n  if (n) {\n    panic("no")\n  }\n  return 1\n}',
    "(n: boolean): i32 => 1",
    "DIFFERS panicBefore(true) a panic, a call of `panic` at a.ts:6:5 1",
  ],
  [
    "panicAfter",
    "(n: boolean): void => {}",
    '(n: boolean): void => {\n  if (n) {\n    panic("no")\n  }\n}',
    "DIFFERS panicAfter(true) returned a panic, a call of `panic` at a.ts:7:5",
  ],
  [
    "panicSaid",
    '(n: boolean): void => {\n  if (n) {\n    panic("no")\n  }\n}',
    '(n: boolean): void => {\n  if (n) {\n    panic("never")\n  }\n}',
    "SAME, another message",
  ],
  [
    "panicMoved",
    '(n: boolean): void => {\n  if (n) {\n    panic("no")\n  }\n}',
    '(n: boolean): void => {\n  if (!n) {\n    return\n  }\n  panic("no")\n}',
    "SAME",
  ],
  // What is handed over as a message is said only when something panics.
  [
    "must",
    "(ok: boolean, why: string): void => {\n  if (!ok) {\n    panic(why)\n  }\n}",
    "(ok: boolean, why: string): void => {\n  if (!ok) {\n    panic(why)\n  }\n}",
    "UNSUPPORTED",
  ],
  [
    "unsaid",
    '(n: i32): void => {\n  must(n <= 2147483647, "no")\n}',
    '(n: i32): void => {\n  must(n <= 2147483647, "never")\n}',
    "SAME",
  ],
  [
    "handed",
    '(n: i32): void => {\n  must(n === 0, "no")\n}',
    '(n: i32): void => {\n  must(n === 0, "never")\n}',
    "SAME, another message",
  ],
  // More bytes than an array is given: all of them are shown.
  [
    "table",
    "(n: boolean): u8[] => [1]",
    "(n: boolean): u8[] => [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]",
    "DIFFERS table(false) [1] [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]",
  ],
  ["long", "(a: u8[]): i32 => a.length", "(a: u8[]): i32 => (a.length > 16 ? 0 : a.length)", "SAME_UP_TO_LENGTH"],
  // An array is an array wherever it stands.
  [
    "longFirst",
    "(a: u8[], n: i32): i32 => a.length",
    "(a: u8[], n: i32): i32 => (a.length > 16 ? n : a.length)",
    "SAME_UP_TO_LENGTH",
  ],
  ["whole", "(a: u8[]): i32 => a.length", "(a: u8[]): i32 => (a.length < 0 ? 0 : a.length)", "SAME"],
  [
    "reach",
    "(a: u8[], n: i32): u8 => (n >= 0 && n < a.length ? a[n] : 0)",
    "(a: u8[], n: i32): u8 => (n < a.length && n >= 0 ? a[n] : 0)",
    "SAME",
  ],
  ["same2", "(a: u8[], b: u8[]): u8[] => a", "(a: u8[], b: u8[]): u8[] => b", "DIFFERS"],
  [
    "swaps",
    "(a: u8[], b: u8[]): u8[] => a",
    "(a: u8[], b: u8[]): u8[] => {\n  if (a.length === 0 && b.length === 0) {\n    return b\n  }\n  return a\n}",
    "UNSUPPORTED both return the same bytes, but may return two different arrays, which vector cannot compare yet",
  ],
  // The bytes are the same as far as they both go, so only the lengths tell.
  ["longer", "(a: u8[], b: u8[]): u8[] => a", "(a: u8[], b: u8[]): u8[] => (a.length === 0 ? b : a)", "DIFFERS"],
  // Of 17 bytes that are the same it returns the other array: no array of up to 16 shows that.
  [
    "swapsLong",
    "(a: u8[], b: u8[]): u8[] => a",
    "(a: u8[], b: u8[]): u8[] => {\n  if (a.length !== 17 || b.length !== 17) {\n    return a\n  }\n  for (let i = 0; i < 17; i++) {\n    if (a[i] !== b[i]) {\n      return a\n    }\n  }\n  return b\n}",
    "SAME_UP_TO_LENGTH",
  ],
  [
    "spins",
    "(n: i32): i32 => {\n  let k = 0\n  for (let i = 0; i < n; i++) {\n    k = i\n  }\n  return k\n}",
    "(n: i32): i32 => {\n  let k = 0\n  for (let i = 0; i < n; i++) {\n    k = 0 + i\n  }\n  return k\n}",
    "UNKNOWN",
  ],
  // Both answer alike as far as the loop is unrolled: what comes after is not known, so it is no difference.
  [
    "spinsLong",
    "(n: i32): i32 => {\n  let k = 0\n  for (let i = 0; i < n; i++) {\n    k = i\n  }\n  return k\n}",
    "(n: i32): i32 => (n > 0 ? n - 1 : 0)",
    "UNKNOWN",
  ],
  // Up to 16 bytes the loop ends in the turns unrolled. Of 300 it does not, and only there they part.
  [
    "scans",
    '(a: u8[]): void => {\n  let i = 0\n  while (true) {\n    if (i >= a.length) {\n      if (i >= 300) {\n        panic("long")\n      }\n      return\n    }\n    i = i + 1\n  }\n}',
    "(a: u8[]): void => {}",
    "SAME_UP_TO_LENGTH",
  ],
  // What is left in an array is compared, not only what is returned.
  [
    "leaves",
    "(a: u8[], n: u8): void => {\n  if (a.length > 0) {\n    a[0] = n & 7\n  }\n}",
    "(a: u8[], n: u8): void => {\n  if (a.length > 0) {\n    a[0] = n % 8\n  }\n}",
    "SAME",
  ],
  [
    "leavesOther",
    "(a: u8[]): void => {\n  if (a.length > 1) {\n    a[1] = 7\n  }\n}",
    "(a: u8[]): void => {\n  if (a.length > 2) {\n    a[1] = 7\n  }\n}",
    "DIFFERS leavesOther([0, 0]) returned with a = [0, 7] returned with a = [0, 0]",
  ],
  // Only the second array is written, and only the answers' arrays are alike.
  [
    "leavesSecond",
    "(a: u8[], b: u8[]): i32 => {\n  if (a.length === 0 && b.length === 1) {\n    b[0] = 1\n  }\n  return 3\n}",
    "(a: u8[], b: u8[]): i32 => 3",
    "DIFFERS leavesSecond([], [0]) 3 with a = [], b = [1] 3 with a = [], b = [0]",
  ],
  // Neither writes, so neither array is shown.
  [
    "leavesNone",
    "(a: u8[], b: u8[]): boolean => a.length === 1 && b.length === 0",
    "(a: u8[], b: u8[]): boolean => false",
    "DIFFERS leavesNone([0], []) true false",
  ],
  // What is left when both panic is seen by no one, and when one does they part already.
  [
    "leavesPanic",
    '(a: u8[], n: u8): void => {\n  if (a.length > 0) {\n    a[0] = n\n    panic("no")\n  }\n}',
    '(a: u8[], n: u8): void => {\n  if (a.length > 0) {\n    panic("no")\n  }\n}',
    "SAME",
  ],
  // They part only when both are given one array: then the second write is read back.
  [
    "shares",
    "(a: u8[], b: u8[]): u8 => {\n  if (a.length === 1 && b.length === 1) {\n    a[0] = 1\n    b[0] = 2\n    return a[0]\n  }\n  return 0\n}",
    "(a: u8[], b: u8[]): u8 => {\n  if (a.length === 1 && b.length === 1) {\n    a[0] = 1\n    b[0] = 2\n    return 1\n  }\n  return 0\n}",
    "DIFFERS shares([0], a) 2 with a = [2], b = [2] 1 with a = [2], b = [2]",
  ],
  // The version before writes nothing, so only the one after makes it matter that they may be one.
  [
    "sharesAfter",
    "(a: u8[], b: u8[]): u8 => (a.length === 1 && b.length === 1 ? a[0] : 0)",
    "(a: u8[], b: u8[]): u8 => {\n  if (a.length === 1 && b.length === 1) {\n    const other = b[0]\n    b[0] = 9\n    const now = a[0]\n    b[0] = other\n    return now\n  }\n  return 0\n}",
    "DIFFERS",
  ],
  [
    "sharesBefore",
    "(a: u8[], b: u8[]): boolean => a === b",
    "(a: u8[], b: u8[]): boolean => false",
    "DIFFERS sharesBefore([0], a) true false",
  ],
  [
    "sharesSame",
    "(a: u8[], b: u8[]): void => {\n  if (a.length === 2 && b.length === 2) {\n    a[0] = b[1]\n    a[1] = b[0]\n  }\n}",
    "(a: u8[], b: u8[]): void => {\n  if (a.length === 2 && b.length === 2) {\n    a[0] = b[1]\n    a[1] = a === b ? a[0] : b[0]\n  }\n}",
    "SAME",
  ],
  [
    "leavesLong",
    "(a: u8[]): void => {\n  if (a.length > 0) {\n    a[0] = 1\n  }\n}",
    "(a: u8[]): void => {\n  if (a.length > 0 && a.length !== 17) {\n    a[0] = 1\n  }\n}",
    "SAME_UP_TO_LENGTH",
  ],
  // The array given back is one both were given, and it is written first.
  [
    "fills",
    "(a: u8[]): u8[] => {\n  if (a.length > 0) {\n    a[0] = 1\n  }\n  return a\n}",
    "(a: u8[]): u8[] => {\n  if (a.length !== 0) {\n    a[0] = 1\n  }\n  return a\n}",
    "SAME",
  ],
  ["makes", "(n: u8): u8[] => [n, 1]", "(n: u8): u8[] => [n, 1]", "UNSUPPORTED"],
  ["grows", "(a: u8[]): void => {\n  a.push(1)\n}", "(a: u8[]): void => {\n  a.push(2)\n}", "UNSUPPORTED"],
  ["half", "(n: f64): i32 => 1", "(n: f64): i32 => 2", "UNSUPPORTED"],
  ["newer", "(n: i32): i32 => n", "(n: i32): i32 => String.fromCharCode(n).length", "UNSUPPORTED"],
]

const equivText = (at: i32): string => {
  const out: string[] = []
  for (const row of equivRows()) {
    out.push(`export const ${row[0]} = ${at === 1 ? row[1] : row[2]}\n`)
  }
  return out.join("")
}

const equivShown = (r: EquivResult, name: string, full: boolean): string => {
  if (r.verdict === "DIFFERS") {
    return full ? `DIFFERS ${name}(${r.input.join(", ")}) ${r.before} ${r.after}` : r.verdict
  }
  return `${r.verdict}${r.panicChanged ? ", another message" : ""}${full ? ` ${r.detail}` : ""}`
}

export const main = (): i32 => {
  const t = new Suite("prove/equiv")
  const dir = makeTempDir("vector-equiv-test-").expect("a temp directory")
  prTestWrite(dir, "before/a.ts", equivText(1)).expect("a module")
  prTestWrite(dir, "after/a.ts", equivText(2)).expect("a module")
  const before = proveLoad(NISH, joinPath(dir, "before/a.ts")).expect("the version before")
  const after = proveLoad(NISH, joinPath(dir, "after/a.ts")).expect("the version after")
  for (const row of equivRows()) {
    const b = new EquivSide("before", before, equivFn(before, row[0]))
    const a = new EquivSide("after", after, equivFn(after, row[0]))
    b.dir = joinPath(dir, "before")
    a.dir = joinPath(dir, "after")
    const r = equivCompare(b, a).expect("a result")
    const want = row[3]
    t.eqStr(row[0], equivShown(r, row[0], want.indexOf(" ") > 0 && !want.endsWith("message")), want)
    const isAsked = r.verdict.startsWith("SAME") || r.verdict === "DIFFERS"
    t.eqBool(`${row[0]} is run on inputs`, b.samples.length > 0 && a.samples.length > 0, isAsked)
    if (row[0] === "half") {
      t.eqStr(
        "a blocker of both is said once",
        r.blockers.join("; "),
        "both: half takes f64, which vector cannot model yet",
      )
    } else if (row[0] === "newer") {
      t.eqStr(
        "one of the version after names it",
        r.blockers.join("; "),
        "after: a.ts:123:39: newer uses a call of the method `fromCharCode`, which vector cannot model yet",
      )
    } else if (row[0] === "spins") {
      t.contains("a loop is named with its version", r.detail, "before: the loop at a.ts:")
    } else if (row[0] === "long") {
      t.contains("a bound is said", r.detail, "arrays of length 0..16")
    }
  }
  // Other parameters; another number type; another answer alone.
  for (const pair of ["same panicBefore", "same apart", "panicBefore panicAfter"]) {
    const names = split(pair, " ")
    const b = new EquivSide("before", before, equivFn(before, names[0]))
    const a = new EquivSide("after", after, equivFn(after, names[1]))
    t.ok(`other types are no question: ${pair}`, equivCompare(b, a).isErr())
  }
  prTestRemove(dir)
  return t.done()
}
