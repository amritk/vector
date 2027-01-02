import { Suite } from "nish/testing"
import { split } from "nish/text"
import { runProcess } from "../../src/core/process"
import { CompareOutcome, compareVersions } from "../../src/prove/compare"
import { comparedText } from "../../src/prove/compared"
import { prTestCommit, prTestGit, prTestRemove, prTestRepo, prTestWrite } from "../spec/pr/repo"

const NISH: string = ".nish/bin/nish"

/** The verdict of each function, then the changed declarations. */
const compareShown = (o: CompareOutcome): string => {
  const out: string[] = []
  for (const row of o.functions) {
    out.push(`${row.module}#${row.name} ${row.result.verdict}`)
  }
  for (const row of o.declarations) {
    out.push(`${row.module}#${row.name}`)
  }
  return out.join(", ")
}

/** A repository without `std/`: the library is the compiler's. */
const compareTestPlain = (t: Suite): void => {
  const dir = prTestRepo("vector-compare-test-").expect("a repository")
  prTestWrite(dir, "src/a.ts", "export const a = (n: u8): u8 => n\n").expect("a file")
  prTestWrite(dir, "src/b.ts", 'import { a } from "./a"\nexport const b = (n: u8): u8 => a(n)\n').expect("a file")
  prTestCommit(dir, "base").expect("a commit")
  prTestWrite(dir, "src/a.ts", "export const a = (n: u8): u8 => (n === 7 ? 8 : n)\n").expect("a file")
  const o = compareVersions(dir, "main", "", NISH, "", 4).expect("a result")
  t.eqStr("a change reaches its caller", compareShown(o), "src/a.ts#a DIFFERS, src/b.ts#b DIFFERS")
  t.ok("which is not the same", !o.isSame())
  const scoped = compareVersions(dir, "main", "src/b.ts", NISH, "", 4).expect("a result")
  t.eqStr("only what is asked for is listed", compareShown(scoped), "src/b.ts#b DIFFERS")
  prTestGit(dir, ["rm", "-q", "-f", "src/a.ts"]).expect("removed")
  prTestWrite(dir, "src/b.ts", "export const b = (n: u8): u8 => n\n").expect("a file")
  const gone = compareVersions(dir, "main", "src/a.ts", NISH, "", 4).expect("a result")
  t.eqStr("a file that is gone may be asked for", compareShown(gone), "src/a.ts#a REMOVED")
  const kept = compareVersions(dir, "main", "src/b.ts", NISH, "", 4).expect("a result")
  t.eqStr("a callee written out where it was called", compareShown(kept), "src/b.ts#b SAME")
  t.ok("is the same", kept.isSame())
  const none = compareVersions(dir, "main", "docs", NISH, "", 4)
  t.contains("a path with no module is refused", none.isErr() ? none.error : "", "docs holds no file that is compared")
  const part = compareVersions(dir, "main", "src/b", NISH, "", 4)
  t.contains("so is the start of a name", part.isErr() ? part.error : "", "src/b holds no file that is compared")
  t.ok("so is a compiler that is not there", compareVersions(dir, "main", "", "no-such-nish", "", 4).isErr())
  prTestWrite(dir, "src/b.ts", "export const b = (n: u8): u8 => n + 0\n").expect("a file")
  const rooted = compareVersions(dir, "main", "src/b.ts", "no-such-nish", ".nish", 4).expect("a result")
  t.eqStr("--nish-root gives another repository its compiler", compareShown(rooted), "src/b.ts#b SAME")
  prTestRemove(dir)
}

/** What one version alone declares, or is proven of a callee only so far, is not the same for its callers. */
const compareTestCallers = (t: Suite): void => {
  const dir = prTestRepo("vector-compare-test-").expect("a repository")
  const held =
    "export const held = (n: i32): u8 => toU8(n)\nexport const near = (a: u8[]): i32 => far(a) + 1\nexport const next = (a: u8[]): i32 => far(a)\nconst far = (a: u8[]): i32 => "
  prTestWrite(dir, "a.ts", `const toU8 = (n: i32): u8 => 7\n${held}a.length\n`).expect("a file")
  prTestCommit(dir, "base").expect("a commit")
  // `held` is written as it was, but its `toU8` is the compiler's now.
  prTestWrite(dir, "a.ts", `${held}(a.length > 4 ? 0 : a.length)\n`).expect("a file")
  const o = compareVersions(dir, "main", "", NISH, "", 4).expect("a result")
  t.eqStr(
    "a caller is no more the same than what it calls",
    compareShown(o),
    "a.ts#held DIFFERS, a.ts#near SAME_UP_TO_LENGTH, a.ts#next SAME_UP_TO_LENGTH, a.ts#far SAME_UP_TO_LENGTH, a.ts#toU8 REMOVED",
  )
  prTestRemove(dir)
}

/** What a panic says is passed on to those who did not change. */
const compareTestSaid = (t: Suite): void => {
  const dir = prTestRepo("vector-compare-test-").expect("a repository")
  const says = (why: string): string =>
    `const small = (n: u8): void => {\n  if (n > 9) {\n    panic("${why}")\n  }\n}\nexport const digit = (n: u8): u8 => {\n  small(n)\n  return n\n}\n`
  prTestWrite(dir, "a.ts", says("no")).expect("a file")
  prTestCommit(dir, "base").expect("a commit")
  prTestWrite(dir, "a.ts", says("never")).expect("a file")
  const o = compareVersions(dir, "main", "", NISH, "", 4).expect("a result")
  t.eqStr("another message is the same", compareShown(o), "a.ts#small SAME, a.ts#digit SAME")
  for (const row of o.functions) {
    t.ok(`and is noted for ${row.name}`, row.result.panicChanged)
  }
  prTestRemove(dir)
}

/** Types that hold one that changes: a caller sees the exported one. */
const compareTestSizes = (most: i32): string =>
  `type Size = integer<0, ${most}>\ninterface Inner { size: Size }\nexport interface Outer { size: Size }\n`

/** What is not a function, and what nish refuses. */
const compareTestKinds = (t: Suite): void => {
  const dir = prTestRepo("vector-compare-test-").expect("a repository")
  const box = 'import { y } from "./y"\nexport class Box {\n  n: u8 = 1\n  get(): u8 {\n    return y(this.n)\n  }\n}\n'
  const use = '"\nexport const f = (k: Kind): Kind => k\n'
  const holds = "export interface Shelf { box: Box }\n"
  const main = "export const main = (): i32 => 0\nexport const m = (n: u8): u8 => n"
  prTestWrite(dir, "y.ts", "export const y = (n: u8): u8 => n\n").expect("a file")
  prTestWrite(dir, "box.ts", `${box}${holds}`).expect("a file")
  prTestWrite(dir, "main.ts", `${main}\n`).expect("a file")
  prTestWrite(dir, "sizes.ts", compareTestSizes(5)).expect("a file")
  prTestWrite(dir, "torn.ts", split(box, "Box").join("Torn")).expect("a file")
  prTestWrite(dir, "was.ts", "export enum Kind { A, B }\nexport const held = (n: u8): u8 => n\n").expect("a file")
  prTestWrite(dir, "is.ts", "export enum Kind { B, A }\n").expect("a file")
  prTestWrite(dir, "use.ts", `import { Kind } from "./was${use}export const five: i32 = 5\n`).expect("a file")
  prTestCommit(dir, "base").expect("a commit")
  prTestWrite(dir, "y.ts", "export const y = (n: u8): u8 => n | 1\n").expect("a file")
  prTestWrite(dir, "main.ts", `${main} | 0\n`).expect("a file")
  prTestWrite(dir, "sizes.ts", compareTestSizes(6)).expect("a file")
  prTestWrite(dir, "torn.ts", `${split(box, "Box").join("Torn")}const z = (): u8 => "no"\n`).expect("a file")
  prTestWrite(dir, "use.ts", `import { Kind } from "./is${use}export const five = (): i32 => 5\n`).expect("a file")
  const o = compareVersions(dir, "main", "", NISH, "", 4).expect("a result")
  for (const row of o.functions) {
    if (row.name === "five") {
      t.eqStr("a constant made a function", row.result.detail, "it was a constant and is a function")
    }
  }
  // Neither `Kind` changed, nor did `held`, though only one version's `use.ts` still reaches them.
  t.eqStr(
    "each is what it is",
    compareShown(o),
    "box.ts#Box.get UNSUPPORTED, main.ts#m SAME, torn.ts#Torn.get UNSUPPORTED, torn.ts#z ADDED, use.ts#f RETYPED, use.ts#five RETYPED, y.ts#y DIFFERS, sizes.ts#Size, sizes.ts#Outer",
  )
  prTestRemove(dir)
}

/** A nish checkout: each version is read with its own `std/`. */
const compareTestStd = (t: Suite): void => {
  const dir = prTestRepo("vector-compare-test-").expect("a repository")
  const copied = runProcess(
    ["cp", "-rL", ".nish/bin", ".nish/libexec", ".nish/std", ".nish/runtime", ".nish/scripts", dir],
    "",
    60000,
  ).expect("a copy")
  t.ok("nish is copied", copied.status === 0)
  prTestWrite(dir, ".gitignore", "bin\nlibexec\n").expect("a file")
  prTestWrite(dir, "std/leaf.ts", "export const leaf = (n: u8): u8 => n\nconst inner = (n: u8): u8 => n & 15\n").expect(
    "a",
  )
  prTestWrite(dir, "std/stem.ts", 'import { leaf } from "./leaf"\nexport const stem = (n: u8): u8 => leaf(n)\n').expect(
    "a",
  )
  prTestCommit(dir, "base").expect("a commit")
  prTestWrite(dir, "std/leaf.ts", "export const leaf = (n: u8): u8 => n\nconst inner = (n: u8): u8 => n % 16\n").expect(
    "a",
  )
  const same = compareVersions(dir, "main", "", "no-such-nish", dir, 4).expect("a result")
  t.eqStr("an unexported function is compared", compareShown(same), "std/leaf.ts#inner SAME")
  t.ok("and run", same.ran > 0)
  prTestWrite(dir, "std/leaf.ts", "export const leaf = (n: u8): u8 => n | 1\n").expect("a file")
  const apart = compareVersions(dir, "main", "", "no-such-nish", dir, 4).expect("a result")
  t.eqStr(
    "a change reaches the rest of the library",
    compareShown(apart),
    "std/leaf.ts#leaf DIFFERS, std/leaf.ts#inner REMOVED, std/stem.ts#stem DIFFERS",
  )
  t.contains("its paths are the library's", comparedText(apart).join("\n"), "it reaches leaf in std/leaf.ts")
  prTestRemove(dir)
}

export const main = (): i32 => {
  const t = new Suite("prove/compare")
  compareTestPlain(t)
  compareTestCallers(t)
  compareTestSaid(t)
  compareTestKinds(t)
  compareTestStd(t)
  return t.done()
}
