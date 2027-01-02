/**
 * `prove/trees` — the two versions `vector prove --base` compares, each as a
 * directory of its own that nish can read: the work tree as it is now, and
 * the same tree with every changed file as the fork point has it. Only `.ts`
 * files are in them. Of a nish checkout the versions are two installs, each
 * with its own `std/`.
 */

import { trim } from "nish/text"
import { diagErrorText } from "../core/diag"
import { basename, joinPath, makeTempDir, mkdirAll, readTextOrNull, realpathOrNull } from "../core/fs"
import { runProcess } from "../core/process"
import { gitdiffChangedPaths, gitdiffForkPoint, gitdiffShow, gitdiffTop, gitdiffTreePaths } from "../spec/pr/gitdiff"
import { RunScratch, runDisposeScratch, runMakeScratch, runRemove, runWriteInside } from "../spec/run/run"

const TREES_COPY_MS: i32 = 120000

/** One version: where its files are and the compiler that reads them. */
export class TreesSide {
  /** `before` or `after`. */
  name: string
  /** The directory its paths are in. */
  dir: string
  /** The compiler. */
  nish: string

  /**
   * Makes a side.
   *
   * @param name `before` or `after`
   * @param dir the directory its paths are in
   * @param nish the compiler
   */
  constructor(name: string, dir: string, nish: string) {
    this.name = name
    this.dir = dir
    this.nish = nish
  }
}

/** Both versions, and what differs between them. */
export class TreesPair {
  /** The repository's top directory. */
  top: string
  /** The commit compared with. */
  commit: string
  /** Whether the repository is the nish checkout itself, so that its `std/` is what is compared. */
  isStd: boolean = false
  /** The version at the fork point. */
  before: TreesSide
  /** The version in the work tree. */
  after: TreesSide
  /** The changed files that are compared, from the repository's top. */
  changed: string[]
  /** The changed `.ts` files that are not: tests, declaration files and files outside a nish checkout's `std/`. */
  skipped: string[]
  /** The changed files that are symlinks, or lie behind one, which neither version has. */
  linked: string[]
  /** The installs to remove. */
  scratches: RunScratch[]
  /** The directories to remove. */
  dirs: string[]

  /**
   * Makes a pair with nothing on disk yet.
   *
   * @param top the repository's top directory
   * @param commit the commit compared with
   */
  constructor(top: string, commit: string) {
    this.top = top
    this.commit = commit
    this.before = new TreesSide("before", "", "")
    this.after = new TreesSide("after", "", "")
    this.changed = []
    this.skipped = []
    this.linked = []
    this.scratches = []
    this.dirs = []
  }
}

/**
 * Whether `vector prove --base` compares a file: a `.ts` module that is not a
 * test, a declaration file, or under `node_modules` or a dot directory.
 *
 * @param path the path from the repository's top
 * @param isStd whether the repository is a nish checkout, of which only `std/` is compared
 * @returns whether its functions are compared
 */
export const treesIsCompared = (path: string, isStd: boolean): boolean => {
  const at = `/${path}`
  const isTest = path.endsWith("_test.ts") || path.endsWith(".test.ts") || path.endsWith(".d.ts")
  const isHidden = at.indexOf("/.") >= 0 || at.indexOf("/node_modules/") >= 0
  return path.endsWith(".ts") && !isTest && !isHidden && (!isStd || path.startsWith("std/"))
}

/** Runs one step of making a side: `Err` starting with `what` when it fails. */
const treesRun = (argv: string[], what: string): Result<boolean, string> => {
  const r = runProcess(argv, "", TREES_COPY_MS).orReturn()
  if (r.status !== 0 || r.timedOut) {
    return Err(`${what}: ${r.timedOut ? `it ran past ${TREES_COPY_MS} ms` : trim(r.stderr)}`)
  }
  return Ok(true)
}

/**
 * Removes every symlink of a side. One could lead out of it, to a file both
 * sides would then read; a module that imports through one is refused by nish.
 */
const treesDropLinks = (dir: string): Result<boolean, string> =>
  treesRun(["find", dir, "-type", "l", "-delete"], `cannot remove the links in ${dir}`)

/** Copies the `.ts` files listed in `list` from the repository to `dir`. */
const treesCopy = (top: string, list: string, dir: string): Result<boolean, string> =>
  treesRun(
    [
      "sh",
      "-c",
      'tar -C "$1" --null -T "$2" -cf "$3.tar" && tar -C "$3" -xf "$3.tar" && rm -f "$3.tar"',
      "sh",
      top,
      list,
      dir,
    ],
    `cannot copy ${top}`,
  )

/** Makes the two sides of a repository that is not a nish checkout. */
const treesFill = (pair: TreesPair, nish: string, paths: string[], texts: string[]): Result<boolean, string> => {
  const made = makeTempDir("vector-base-").orReturn()
  pair.dirs.push(made)
  const root = realpathOrNull(made) ?? made
  const names: string[] = []
  for (const p of gitdiffTreePaths(pair.top).orReturn()) {
    if (p.endsWith(".ts")) {
      names.push(`./${p}${String.fromCharCode(0)}`)
    }
  }
  const list = "files"
  runWriteInside(root, [list], [names.join("")], "the copy", "the list").orReturn()
  for (const side of [pair.before, pair.after]) {
    side.dir = joinPath(root, side.name)
    side.nish = nish
    mkdirAll(side.dir, 0o700).orReturn()
    if (names.length > 0) {
      treesCopy(pair.top, joinPath(root, list), side.dir).orReturn()
    }
    treesDropLinks(side.dir).orReturn()
  }
  return runWriteInside(pair.before.dir, paths, texts, "the version before", "a changed file")
}

/** Makes the two installs of a nish checkout. */
const treesFillStd = (pair: TreesPair, root: string, paths: string[], texts: string[]): Result<boolean, string> => {
  const none: string[] = []
  const before = runMakeScratch(root, paths, texts).orReturn()
  pair.scratches.push(before)
  const after = runMakeScratch(root, none, none).orReturn()
  pair.scratches.push(after)
  pair.before.dir = realpathOrNull(before.dir) ?? before.dir
  pair.before.nish = before.nish
  pair.after.dir = realpathOrNull(after.dir) ?? after.dir
  pair.after.nish = after.nish
  treesDropLinks(joinPath(pair.before.dir, "std")).orReturn()
  return treesDropLinks(joinPath(pair.after.dir, "std"))
}

/** Whether a path of the work tree goes through a symlink, which neither side has. */
const treesIsLinked = (top: string, path: string): boolean => {
  const at = joinPath(top, path)
  return (realpathOrNull(at) ?? at) !== at
}

/** Fills both sides: the changed files as the fork point has them go into the one before. */
const treesFillPair = (pair: TreesPair, nish: string, nishRoot: string): Result<boolean, string> => {
  const paths: string[] = []
  const texts: string[] = []
  const added: string[] = []
  const changed = gitdiffChangedPaths(pair.top, pair.commit).orReturn()
  for (const path of changed) {
    const isCompared = treesIsCompared(path, pair.isStd)
    if (isCompared && treesIsLinked(pair.top, path)) {
      pair.linked.push(path)
    } else if (isCompared) {
      pair.changed.push(path)
    } else if (path.endsWith(".ts")) {
      pair.skipped.push(path)
    }
    // One that is not compared may still be imported, so it goes back as well.
    if (pair.isStd ? !path.startsWith("std/") : !path.endsWith(".ts")) {
      continue
    }
    const text = gitdiffShow(pair.top, pair.commit, path).orReturn()
    if (text === null) {
      added.push(path)
    } else {
      paths.push(path)
      texts.push(text)
    }
  }
  if (!pair.isStd) {
    for (const path of pair.changed) {
      if (path.startsWith("std/") && lstatOwnerModeSync(joinPath(pair.top, "std/collections.ts")).isOk()) {
        return Err(`${path} is nish's own library: compare a nish checkout with --nish-root ${pair.top}`)
      }
    }
  }
  const filled = pair.isStd ? treesFillStd(pair, nishRoot, paths, texts) : treesFill(pair, nish, paths, texts)
  filled.orReturn()
  for (const path of added) {
    const at = joinPath(pair.before.dir, path)
    if (lstatOwnerModeSync(at).isOk()) {
      const gone = unlinkSync(at)
      if (gone.isErr()) {
        return Err(`cannot remove ${at} (errno ${gone.error})`)
      }
    }
  }
  return Ok(true)
}

/**
 * Removes what `treesMake` wrote.
 *
 * @param pair the two versions
 * @returns what could not be removed, or null
 */
export const treesDispose = (pair: TreesPair): string | null => {
  let left: string | null = null
  for (const s of pair.scratches) {
    left = diagErrorText(runDisposeScratch(s)) ?? left
  }
  for (const dir of pair.dirs) {
    left = diagErrorText(runRemove(dir)) ?? left
  }
  return left
}

/**
 * Makes both versions of the repository that holds `at`.
 *
 * @param at a directory in the repository
 * @param base the ref to compare with
 * @param nish the compiler, when `nishRoot` is not the repository
 * @param nishRoot the nish checkout named by `--nish-root`, or ""
 * @returns the two versions, or `Err` when one could not be made (nothing is left behind)
 */
export const treesMake = (at: string, base: string, nish: string, nishRoot: string): Result<TreesPair, string> => {
  const found = gitdiffTop(at).orReturn()
  const top = realpathOrNull(found) ?? found
  const pair = new TreesPair(top, gitdiffForkPoint(top, base).orReturn())
  pair.isStd = nishRoot.length > 0 && (realpathOrNull(nishRoot) ?? "") === top
  const unfilled = diagErrorText(treesFillPair(pair, nish, nishRoot))
  if (unfilled !== null) {
    const left = treesDispose(pair)
    return Err(left === null ? unfilled : `${unfilled}; ${left}`)
  }
  return Ok(pair)
}

/** Whether `text` holds one of `marks`. */
const treesNames = (text: string, marks: string[]): boolean => {
  for (const mark of marks) {
    if (text.indexOf(mark) >= 0) {
      return true
    }
  }
  return false
}

/** What a module's text holds when it uses `path` of a nish checkout: its specifier, or a built-in form nish loads it for. */
const treesStdMarks = (path: string): string[] => {
  const marks: string[] = [`nish/${path.substring(4, path.length - 3)}`]
  if (path === "std/array.ts") {
    marks.push(".slice")
  } else if (path === "std/sort.ts") {
    marks.push(".sort")
  } else if (path === "std/collections.ts") {
    marks.push("Map")
    marks.push("Set")
  }
  return marks
}

/** What a module's text holds when it may import `path`: its file name, however the directory is written. */
const treesMarks = (path: string, isStd: boolean): string[] => {
  const file = basename(path)
  const name = file.substring(0, file.length - 3)
  const marks: string[] = [`/${name}"`, `/${name}'`, `/${name}.ts`]
  if (isStd) {
    for (const m of treesStdMarks(path)) {
      marks.push(m)
    }
  }
  return marks
}

/**
 * The files of one side that may use a changed one: the changed files
 * themselves and, however many steps away, every file whose text names one of
 * those. It reads text, so it may take in a file that does not.
 *
 * @param pair the two versions
 * @param side the side to read
 * @param paths the repository's compared files
 * @returns the paths of `paths` the side has and that may use a changed file, in order
 */
export const treesUsers = (pair: TreesPair, side: TreesSide, paths: string[]): string[] => {
  const texts: string[] = []
  const taken: boolean[] = []
  let queue: string[] = []
  for (const p of paths) {
    texts.push(readTextOrNull(joinPath(side.dir, p)) ?? "")
    taken.push(false)
  }
  for (const p of pair.changed) {
    queue.push(p)
  }
  for (const p of pair.skipped) {
    queue.push(p)
  }
  while (queue.length > 0) {
    const next: string[] = []
    for (const used of queue) {
      const marks = treesMarks(used, pair.isStd)
      for (let i = 0; i < paths.length && i < texts.length && i < taken.length; i++) {
        if (!taken[i] && (paths[i] === used || treesNames(texts[i], marks))) {
          taken[i] = true
          next.push(paths[i])
        }
      }
    }
    queue = next
  }
  const out: string[] = []
  for (let i = 0; i < paths.length && i < taken.length; i++) {
    const path = paths[i]
    if (taken[i] && lstatOwnerModeSync(joinPath(side.dir, path)).isOk()) {
      out.push(path)
    }
  }
  return out
}

/**
 * Every compared file of either side: those the repository has now, and those
 * it had.
 *
 * @param pair the two versions
 * @returns their paths from the repository's top, without repeats
 */
export const treesPaths = (pair: TreesPair): Result<string[], string> => {
  const seen = new Set<string>()
  const out: string[] = []
  for (const list of [gitdiffTreePaths(pair.top).orReturn(), pair.changed]) {
    for (const p of list) {
      if (!seen.has(p) && treesIsCompared(p, pair.isStd)) {
        seen.add(p)
        out.push(p)
      }
    }
  }
  return Ok(out)
}
