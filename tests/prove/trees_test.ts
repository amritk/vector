import { Suite } from "nish/testing"
import { joinPath, readTextOrNull } from "../../src/core/fs"
import { runProcess } from "../../src/core/process"
import { TreesPair, treesDispose, treesIsCompared, treesMake, treesPaths, treesUsers } from "../../src/prove/trees"
import { prTestCommit, prTestGit, prTestRemove, prTestRepo, prTestWrite } from "../spec/pr/repo"

const treesTestCompared = (t: Suite): void => {
  const rows: string[] = ["a.ts", "std/a.ts", "a_test.ts", "a.test.ts", "a.d.ts", "a.js", ".nish/a.ts", "x/.y/a.ts"]
  const plain: boolean[] = [true, true, false, false, false, false, false, false]
  const std: boolean[] = [false, true, false, false, false, false, false, false]
  for (let i = 0; i < rows.length; i++) {
    t.eqBool(`${rows[i]} is compared`, treesIsCompared(rows[i], false), plain[i])
    t.eqBool(`${rows[i]} is compared in a nish checkout`, treesIsCompared(rows[i], true), std[i])
  }
  t.ok("nothing under node_modules is", !treesIsCompared("node_modules/x/a.ts", false))
  t.ok("nor deeper down", !treesIsCompared("std/node_modules/a.ts", true))
}

/** A repository whose work tree differs from `main` in every way a file can. */
const treesTestRepo = (): string => {
  const dir = prTestRepo("vector-trees-test-").expect("a repository")
  const names: string[] = ["a.ts", "gone.ts", "user.ts", "far.ts", "other.ts", "a_test.ts", "late.ts", "note.md"]
  const texts: string[] = [
    "// a, before\n",
    "// gone\n",
    'import { a } from "./a"\n',
    'import { u } from "./user"\n',
    "// other\n",
    "// test, before\n",
    "// late, before\n",
    "before\n",
  ]
  for (let i = 0; i < names.length; i++) {
    prTestWrite(dir, `src/${names[i]}`, texts[i]).expect("a file")
  }
  prTestCommit(dir, "base").expect("a commit")
  prTestGit(dir, ["checkout", "-q", "-b", "work"]).expect("a branch")
  prTestWrite(dir, "src/a.ts", "// a, after\n").expect("a file")
  prTestWrite(dir, "src/a_test.ts", "// test, after\n").expect("a file")
  prTestWrite(dir, "src/note.md", "after\n").expect("a file")
  prTestWrite(dir, "src/new.ts", "// new\n").expect("a file")
  prTestGit(dir, ["rm", "-q", "src/gone.ts"]).expect("removed")
  prTestCommit(dir, "work").expect("a commit")
  // Not committed, and not even known to git.
  prTestWrite(dir, "src/late.ts", "// late, after\n").expect("a file")
  prTestWrite(dir, "src/fresh.ts", 'import { n } from "./gone.ts"\n').expect("a file")
  runProcess(["ln", "-s", "other.ts", joinPath(dir, "src/link.ts")], "", 10000).expect("a link")
  return dir
}

const treesText = (dir: string, path: string): string => readTextOrNull(joinPath(dir, path)) ?? "none"

const treesTestPair = (t: Suite, pair: TreesPair): void => {
  const paths: string[] = [
    "a.ts",
    "gone.ts",
    "new.ts",
    "late.ts",
    "fresh.ts",
    "a_test.ts",
    "other.ts",
    "link.ts",
    "note.md",
  ]
  const before: string[] = [
    "// a, before\n",
    "// gone\n",
    "none",
    "// late, before\n",
    "none",
    "// test, before\n",
    "// other\n",
    "none",
    "none",
  ]
  const after: string[] = [
    "// a, after\n",
    "none",
    "// new\n",
    "// late, after\n",
    'import { n } from "./gone.ts"\n',
    "// test, after\n",
    "// other\n",
    "none",
    "none",
  ]
  for (let i = 0; i < paths.length; i++) {
    t.eqStr(`${paths[i]} before`, treesText(pair.before.dir, `src/${paths[i]}`), before[i])
    t.eqStr(`${paths[i]} after`, treesText(pair.after.dir, `src/${paths[i]}`), after[i])
  }
  t.eqStr("the changed files", pair.changed.join(" "), "src/a.ts src/fresh.ts src/gone.ts src/late.ts src/new.ts")
  t.eqStr("the tests that changed", pair.skipped.join(" "), "src/a_test.ts")
  t.eqStr("the links", pair.linked.join(" "), "src/link.ts")
  const all = treesPaths(pair).expect("the paths")
  all.sort((a: string, b: string): i32 => toI32(a.charCodeAt(4)) - toI32(b.charCodeAt(4)))
  t.eqStr("no file twice", `${all.length}`, "9")
  t.ok("one that is gone is among them", all.indexOf("src/gone.ts") >= 0)
  t.ok("a test is not", all.indexOf("src/a_test.ts") < 0)
  const users: string[] = [
    "src/a.ts",
    "src/far.ts",
    "src/fresh.ts",
    "src/gone.ts",
    "src/late.ts",
    "src/new.ts",
    "src/other.ts",
    "src/user.ts",
  ]
  t.eqStr(
    "who may use them before",
    treesUsers(pair, pair.before, users).join(" "),
    "src/a.ts src/far.ts src/gone.ts src/late.ts src/user.ts",
  )
  t.eqStr(
    "and after",
    treesUsers(pair, pair.after, users).join(" "),
    "src/a.ts src/far.ts src/fresh.ts src/late.ts src/new.ts src/user.ts",
  )
}

/** Which modules of a nish checkout may use one that changed, by what nish loads it for. */
const treesTestStd = (t: Suite): void => {
  const dir = prTestRepo("vector-trees-test-").expect("a repository")
  const names: string[] = ["slices", "sorts", "maps", "sets", "imports", "none"]
  const texts: string[] = ["xs.slice(1)", "xs.sort(f)", "new Map()", "new Set()", 'import { f } from "nish/bytes"', "1"]
  const paths: string[] = []
  for (let i = 0; i < names.length; i++) {
    prTestWrite(dir, `std/${names[i]}.ts`, texts[i]).expect("a file")
    paths.push(`std/${names[i]}.ts`)
  }
  const changed: string[] = ["std/array.ts", "std/sort.ts", "std/collections.ts", "std/bytes.ts", "std/url.ts"]
  const users: string[] = ["std/slices.ts", "std/sorts.ts", "std/maps.ts std/sets.ts", "std/imports.ts", ""]
  for (let i = 0; i < changed.length; i++) {
    const pair = new TreesPair(dir, "")
    pair.isStd = true
    pair.before.dir = dir
    pair.changed.push(changed[i])
    t.eqStr(`what may use ${changed[i]}`, treesUsers(pair, pair.before, paths).join(" "), users[i])
    pair.isStd = false
    t.eqStr(
      `outside a nish checkout, ${changed[i]}`,
      treesUsers(pair, pair.before, paths).join(" "),
      i === 3 ? users[i] : "",
    )
  }
  const skips = new TreesPair(dir, "")
  skips.before.dir = dir
  skips.skipped.push("std/helpers_test.ts")
  prTestWrite(dir, "std/uses.ts", 'import { f } from "./helpers_test"').expect("a file")
  const uses: string[] = ["std/none.ts", "std/uses.ts"]
  t.eqStr("a test's change reaches who imports it", treesUsers(skips, skips.before, uses).join(" "), "std/uses.ts")
  prTestWrite(dir, "std/collections.ts", "// before\n").expect("a file")
  prTestCommit(dir, "base").expect("a commit")
  prTestWrite(dir, "std/maps.ts", "2").expect("a file")
  const made = treesMake(dir, "main", "nish", "")
  const said = made.isErr() ? made.error : ""
  t.contains(
    "nish's own library needs --nish-root",
    said,
    "std/maps.ts is nish's own library: compare a nish checkout with --nish-root ",
  )
  prTestRemove(dir)
}

export const main = (): i32 => {
  const t = new Suite("prove/trees")
  treesTestCompared(t)
  const dir = treesTestRepo()
  const pair = treesMake(`${dir}/src`, "main", "nish", "").expect("both versions")
  treesTestPair(t, pair)
  const kept = `${pair.before.dir}/src/a.ts`
  t.ok("both are removed", treesDispose(pair) === null)
  t.ok("with their files", readTextOrNull(kept) === null)
  t.ok("a ref that is not there is refused", treesMake(dir, "no-such-ref", "nish", "").isErr())
  prTestRemove(dir)
  treesTestStd(t)
  return t.done()
}
