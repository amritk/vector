/**
 * `spec/source/path` — where a contract's source is read from, and the
 * refusal of a file that is not spec text.
 *
 * A source is located by its `path` (relative to the contract's directory)
 * or, for an RFC given by number, by looking for rfc<n>.xml then rfc<n>.txt
 * beside the contract, in ../rfcs, in the root's rfcs/, then in the current
 * directory's rfcs/. The root is where vector is installed
 * (sourceInstallRoot); the order is the same for every command. An RFC found
 * both beside the contract and in any of those rfcs/ is refused, so a file dropped
 * beside a contract cannot stand in for the RFC a reviewer reads. Its `file` does
 * not locate it: it records which file was read (sourceLabel), and a check
 * refuses a contract whose `file` names another.
 *
 * A contract can come from anyone, so it may read only spec text: a file
 * beside it, or under specs/ or rfcs/ beside it, beside its parent, in the
 * root or in the current directory, with no hidden directory below that and no specs/ or rfcs/ that is
 * itself a symbolic link (which could lead anywhere). The file is judged after
 * every link is followed, opened, and judged again as the file the descriptor
 * holds, and its bytes come from that descriptor: a link swapped between the
 * judgement and the read cannot change what is read.
 */

import { sha256 } from "nish/crypto/sha256"
import { diagWrapError } from "../../core/diag"
import { basename, closeQuietly, dirname, joinPath } from "../../core/fs"
import { toHex } from "../../core/hex"
import { charsFirstControl } from "../contract/chars"
import { SourceDecl } from "../contract/types"

/**
 * The install root of a vector binary at `self`: the directory above the
 * binary's own (`<root>/dist/vector` gives `<root>`, `/usr/local/bin/vector`
 * gives `/usr/local`), else the current directory when the path is unknown.
 *
 * @param self the binary's real path, or null when it is unknown
 * @returns the root
 */
export const sourceRootOf = (self: string | null): string => (self === null ? "." : dirname(dirname(self)))

/**
 * Where vector is installed, whose rfcs/, specs/ and schemas/ are read from by
 * every command that reads a contract or extracts one (sourceRootOf the
 * running binary), whatever the current directory.
 *
 * @returns the root
 */
export const sourceInstallRoot = (): string => {
  const argv = process.argv
  const exe = realpathSync("/proc/self/exe")
  const self = exe.isOk() ? exe : argv.length > 0 ? realpathSync(argv[0]) : exe
  return sourceRootOf(self.isOk() ? self.value : null)
}

/**
 * Where an RFC's plain text is fetched to (sourceFetchHint).
 *
 * @param n the RFC's number
 * @returns `rfcs/rfc<n>.txt`
 */
export const sourceRfcFile = (n: i32): string => `rfcs/rfc${n}.txt`

/**
 * How to fetch an RFC's plain text into `rfcs/`.
 *
 * @param n the RFC's number
 * @returns a curl command that writes rfcs/rfc<n>.txt from rfc-editor.org
 */
export const sourceFetchHint = (n: i32): string =>
  `curl -sSfL -o rfcs/rfc${n}.txt https://www.rfc-editor.org/rfc/rfc${n}.txt`

/**
 * Why a source's name may not be read, judged from its text alone: empty, a
 * control character, a backslash, or absolute.
 *
 * @param name the `path` or `file` a source gives
 * @returns the problem, or null when the name may be resolved
 */
export const sourceNameProblem = (name: string): string | null => {
  if (name.length === 0) {
    return "an empty path"
  }
  const control = charsFirstControl(name)
  if (control !== null) {
    return `${control} in the path`
  }
  if (name.indexOf("\\") >= 0) {
    return "a backslash in the path: separate with /"
  }
  if (name.startsWith("/")) {
    return `an absolute path, ${name}: give it relative to the contract`
  }
  return null
}

/** The largest source read, in bytes: an RFC is well under a megabyte. */
const SOURCE_MAX_BYTES: i64 = 16777216

/** The directories under which a contract may read spec text. */
const sourceSpecDirs = (): string[] => ["specs", "rfcs"]

/** Whether a path exists, after following links. */
const sourceExists = (path: string): boolean => realpathSync(path).isOk()

/** Whether a path is itself a symbolic link. */
const sourceIsLink = (path: string): boolean => {
  const st = lstatOwnerModeSync(path)
  return st.isOk() && (st.value & 0o170000) === 0o120000
}

/** The real directory holding the contract; its own text when it does not resolve. */
const sourceHere = (contractPath: string): string => realpathSync(dirname(contractPath)).unwrapOr(dirname(contractPath))

/** `path` relative to directory `dir` when it is strictly below it, else null. */
const sourceBelow = (dir: string, path: string): string | null => {
  if (dir === "/") {
    return path.startsWith("/") && path.length > 1 ? path.substring(1) : null
  }
  return path.startsWith(`${dir}/`) ? path.substring(toI32(toU32(dir.length) + 1)) : null
}

/**
 * The places an RFC given only by number is looked for, nearest first: beside
 * the contract, in ../rfcs, in the root's rfcs/, then in the current
 * directory's rfcs/; at each the XML before
 * the plain text, since the XML is an RFC's definitive form.
 *
 * @param n the RFC's number
 * @param contractPath the contract's own path
 * @param root the root whose rfcs/ is searched third
 * @returns the candidate paths, in the order they are tried
 */
export const sourceRfcPlaces = (n: i32, contractPath: string, root: string): string[] => {
  const here = dirname(contractPath)
  const out: string[] = []
  for (const d of [here, joinPath(here, "../rfcs"), joinPath(root, "rfcs"), "rfcs"]) {
    out.push(joinPath(d, `rfc${n}.xml`))
    out.push(joinPath(d, `rfc${n}.txt`))
  }
  return out
}

/** Whether a reader reads `path`: it ends with one of `exts`. */
const sourceReadable = (path: string, exts: string[]): boolean => {
  for (const e of exts) {
    if (path.endsWith(e)) {
      return true
    }
  }
  return false
}

/**
 * Whether two places an RFC was found are two directories, not the one
 * directory reached twice (a contract inside rfcs/ itself).
 */
const sourceRfcShadows = (a: string, b: string): boolean => {
  const ra = realpathSync(dirname(a))
  const rb = realpathSync(dirname(b))
  return ra.isErr() || rb.isErr() || ra.value !== rb.value
}

/**
 * The file a source is read from, before it is judged: its `path` beside the
 * contract, else the first of sourceRfcPlaces that exists and that a reader
 * reads (so an rfc<n>.xml with no XML reader falls back to the .txt),
 * preferring the one its recorded `file` names exactly, then one with that
 * file's name (an rfc<n>.xml added later must not displace the file the
 * contract was checked against). An RFC both beside the contract and in any
 * rfcs/ it looks in is refused: a file added beside `contracts/x/y.json` must
 * not shadow the copy in `rfcs/` that a reviewer reads as the RFC.
 *
 * @param decl the source
 * @param contractPath the contract's own path
 * @param root the root whose rfcs/ is searched third, before the current directory's
 * @param exts the extensions a reader is registered for, with their dots
 * @returns `Ok` with the path to read, or `Err` when a name is refused
 *   (sourceNameProblem), the RFC is on disk nowhere or both beside the
 *   contract and in an rfcs/, or it names nothing
 */
export const sourceCandidate = (
  decl: SourceDecl,
  contractPath: string,
  root: string,
  exts: string[],
): Result<string, string> => {
  const file = decl.file
  if (file !== null) {
    const problem = sourceNameProblem(file)
    if (problem !== null) {
      return Err(`source ${decl.id}: file: ${problem}`)
    }
  }
  const path = decl.path
  if (path !== null) {
    const problem = sourceNameProblem(path)
    if (problem !== null) {
      return Err(`source ${decl.id}: path: ${problem}`)
    }
    return Ok(joinPath(dirname(contractPath), path))
  }
  if (decl.rfc >= 1) {
    const recorded = file !== null ? basename(file) : ""
    let first = ""
    let named = ""
    let labelled = ""
    let beside = ""
    let shadowed = ""
    const places = sourceRfcPlaces(decl.rfc, contractPath, root)
    for (let i = 0; i < places.length; i++) {
      const f = places[i]
      // The reader is chosen by the realpath (sourceReaderFor), so the filter is too.
      const resolved = realpathSync(f)
      const real: string | null = resolved.isOk() ? resolved.value : null
      if (!sourceReadable(real !== null ? real : f, exts) || !(sourceExists(f) || sourceIsLink(f))) {
        continue
      }
      // Places 0 and 1 are beside the contract; every later one is an rfcs/
      // (its ../rfcs, the root's, the current directory's), which a copy
      // beside the contract would shadow.
      if (i < 2 && beside.length === 0) {
        beside = f
      } else if (i >= 2 && beside.length > 0 && shadowed.length === 0 && sourceRfcShadows(beside, f)) {
        shadowed = f
      }
      if (file !== null) {
        const label: string | null = real !== null ? sourceLabel(real, contractPath, root) : null
        if (label !== null && label === file && labelled.length === 0) {
          labelled = f
        }
      }
      if (named.length === 0 && basename(f) === recorded) {
        named = f
      }
      if (first.length === 0) {
        first = f
      }
    }
    if (shadowed.length > 0) {
      return Err(
        `rfc${decl.rfc} is both beside the contract, ${beside}, and in an rfcs/ directory, ${shadowed}: the copy beside the contract would shadow the other, so keep one`,
      )
    }
    if (labelled.length > 0) {
      return Ok(labelled)
    }
    if (named.length > 0) {
      return Ok(named)
    }
    if (first.length > 0) {
      return Ok(first)
    }
    return Err(`rfc${decl.rfc} not found; fetch it: ${sourceFetchHint(decl.rfc)}`)
  }
  return Err(`source ${decl.id}: names no rfc or path`)
}

/**
 * The directories a contract may read spec text under: its own (real)
 * directory, and specs/ and rfcs/ of that directory's parent, of its
 * grandparent, of the root and of the current directory, leaving out any specs/ or rfcs/ that is a
 * symbolic link.
 *
 * @param contractPath the contract's own path
 * @param root the root whose specs/ and rfcs/ are allowed too
 * @returns real absolute directories
 */
export const sourceRoots = (contractPath: string, root: string): string[] => {
  const here = sourceHere(contractPath)
  const out: string[] = [here]
  for (const r of [joinPath(here, ".."), joinPath(here, "../.."), root, "."]) {
    const real = realpathSync(r)
    if (real.isErr()) {
      continue
    }
    for (const d of sourceSpecDirs()) {
      const dir = joinPath(real.value, d)
      if (!sourceIsLink(dir) && out.indexOf(dir) < 0) {
        out.push(dir)
      }
    }
  }
  return out
}

/**
 * Why a contract may not read the file at `real` (a resolved path) as a
 * source: it is under none of sourceRoots, or a directory below its root
 * starts with "." (.git, .ssh).
 *
 * @param decl the source, which names itself in the message
 * @param shown how the message names the file
 * @param real the resolved path to judge
 * @param contractPath the contract's own path
 * @param root the root whose specs/ and rfcs/ are allowed too
 * @returns the problem, or null when it is spec text
 */
export const sourcePathProblem = (
  decl: SourceDecl,
  shown: string,
  real: string,
  contractPath: string,
  root: string,
): string | null => {
  for (const r of sourceRoots(contractPath, root)) {
    const rel = sourceBelow(r, real)
    if (rel !== null && !rel.startsWith(".") && rel.indexOf("/.") < 0) {
      return null
    }
  }
  return `source ${decl.id} is ${shown}, which is not spec text: a contract may read sources only beside it or under specs/ or rfcs/, and not in a hidden directory or through a symlinked specs/ or rfcs/`
}

/**
 * How a source's `file` names the file at `real`: its path under specs/ or
 * rfcs/ of the root, of the current directory, or of the contract's directory
 * or an ancestor, the
 * shortest such (rfcs/rfc4648.txt wherever the contract sits); else, for a
 * file below the contract's directory, its path from the directory holding
 * that one (contracts/x.txt).
 *
 * @param real the resolved path of the file read
 * @param contractPath the contract's own path
 * @param root the root whose specs/ and rfcs/ name files too
 * @returns the label, or null when no `file` can name it
 */
export const sourceLabel = (real: string, contractPath: string, root: string): string | null => {
  const here = sourceHere(contractPath)
  const roots: string[] = []
  for (const r of [root, "."]) {
    const real = realpathSync(r)
    if (real.isOk() && roots.indexOf(real.value) < 0) {
      roots.push(real.value)
    }
  }
  let d = here
  while (true) {
    roots.push(d)
    const up = dirname(d)
    if (up === d || up.length === 0 || up === ".") {
      break
    }
    d = up
  }
  let best: string | null = null
  for (const r of roots) {
    const rel = sourceBelow(r, real)
    if (rel === null) {
      continue
    }
    for (const dir of sourceSpecDirs()) {
      if (rel.startsWith(`${dir}/`) && (best === null || rel.length < best.length)) {
        best = rel
      }
    }
  }
  if (best !== null) {
    return best
  }
  if (sourceBelow(here, real) !== null) {
    return sourceBelow(dirname(here), real)
  }
  return null
}

/** A source file's bytes as read, and where. */
export class SourceRead {
  /** The resolved path of the file the descriptor held. */
  real: string
  /** Its text. */
  text: string
  /** The SHA-256 of its bytes, lower-case hex. */
  sha256: string
  /**
   * Makes a read.
   *
   * @param real the resolved path
   * @param text its text
   * @param sha256 the SHA-256 of its bytes
   */
  constructor(real: string, text: string, sha256: string) {
    this.real = real
    this.text = text
    this.sha256 = sha256
  }
}

/** How many bytes sourceReadFd asks for in one read. */
const SOURCE_CHUNK: i32 = 65536

/** Reads up to `want` bytes of `fd` from `at` into the start of `chunk`. */
const sourceReadChunk = (fd: i32, chunk: u8[], want: i32, at: i64, name: string): Result<i32, string> => {
  if (want >= 0 && want <= chunk.length) {
    const got = fileReadAt(fd, chunk, 0, want, at)
    if (got.isOk()) {
      return Ok(got.value)
    }
    return Err(`cannot read ${name} (errno ${got.error})`)
  }
  return Err(`cannot read ${name}`)
}

/** Reads all of `fd`, at most SOURCE_MAX_BYTES; `name` names it in errors. */
const sourceReadFd = (fd: i32, name: string): Result<u8[], string> => {
  const sized = fileSize(fd)
  if (sized.isErr()) {
    return Err(`cannot read ${name} (errno ${sized.error})`)
  }
  const size = sized.value
  if (size > SOURCE_MAX_BYTES) {
    return Err(`${name} is ${size} bytes, more than a source may be (${SOURCE_MAX_BYTES})`)
  }
  const n = toI32(size)
  if (size < 0 || n < 0) {
    return Err(`cannot read ${name}`)
  }
  const buf: u8[] = new Array<u8>(n)
  const chunk: u8[] = new Array<u8>(SOURCE_CHUNK)
  // In u32, so the count cannot overflow; a read that ends early or past what
  // was asked stops the loop, and the length check below refuses it.
  let got: u32 = 0
  let more = true
  while (more && got < toU32(buf.length)) {
    more = false
    const rest = toU32(buf.length) - got
    const want = toI32(rest < toU32(chunk.length) ? rest : toU32(chunk.length))
    const k = sourceReadChunk(fd, chunk, want, toI64(got), name).orReturn()
    if (k > 0 && k <= want) {
      more = true
      for (let j = 0; j < k && j < chunk.length; j++) {
        const at = toI32(got)
        if (at >= 0 && at < buf.length) {
          buf[at] = chunk[j]
        }
        got = got + 1
      }
    }
  }
  if (got !== toU32(n)) {
    return Err(`${name} changed while it was being read`)
  }
  return Ok(buf)
}

/**
 * Reads a source's file if it is spec text (sourcePathProblem). The path is
 * judged once resolved, opened, and judged again as the file the descriptor
 * holds (/proc/self/fd), and the bytes are read from that descriptor, so a
 * link or directory swapped in between cannot change what is read. A FIFO, a
 * device or a directory is refused before a byte is read.
 *
 * @param decl the source
 * @param candidate the path to read (sourceCandidate)
 * @param contractPath the contract's own path
 * @param root the root whose specs/ and rfcs/ are allowed too
 * @returns `Ok` with what was read, or `Err` with why it was not
 */
export const sourceReadConfined = (
  decl: SourceDecl,
  candidate: string,
  contractPath: string,
  root: string,
): Result<SourceRead, string> => {
  const shown = decl.path ?? candidate
  const resolved = realpathSync(candidate)
  if (resolved.isErr()) {
    return Err(`source ${decl.id}: ${shown}: no such file`)
  }
  const real = resolved.value
  const before = sourcePathProblem(decl, shown, real, contractPath, root)
  if (before !== null) {
    return Err(before)
  }
  const fdr = fileOpen(real)
  if (fdr.isErr()) {
    if (fdr.error === 21) {
      return Err(`source ${decl.id}: ${shown}: a directory, not a file`)
    }
    if (fdr.error === 22) {
      return Err(`source ${decl.id}: ${shown}: not a regular file`)
    }
    return Err(`source ${decl.id}: cannot read ${shown} (errno ${fdr.error})`)
  }
  const fd = fdr.value
  const openedR = realpathSync(`/proc/self/fd/${fd}`)
  if (openedR.isErr()) {
    closeQuietly(fd)
    return Err(`source ${decl.id}: cannot tell which file ${shown} opened`)
  }
  const opened = openedR.value
  const after = sourcePathProblem(decl, shown, opened, contractPath, root)
  if (after !== null) {
    closeQuietly(fd)
    return Err(after)
  }
  const bytes = diagWrapError(sourceReadFd(fd, shown), `source ${decl.id}: `, "")
  const closed = fileClose(fd)
  if (closed.isErr()) {
    return Err(`source ${decl.id}: cannot close ${shown} (errno ${closed.error})`)
  }
  if (bytes.isErr()) {
    return Err(bytes.error)
  }
  const b = bytes.value
  return Ok(new SourceRead(opened, String.fromBytes(b, 0, b.length), toHex(sha256(b))))
}
