/**
 * `spec/pr/mutatelang` — how `spec mutate` builds and runs a test in each
 * language but nish, whose steps are mutaterun's own. Every language keeps
 * the same two steps: a build that writes the marker `mutant.bin` when the
 * mutant compiles, then the run that judges it. Rust and Go build the test
 * for real, and the marker is its binary. Python and TypeScript have no build,
 * so theirs parses the module alone: a mutant that does not parse, or that
 * differs only in its types (which nothing reads when it runs), is stillborn
 * rather than killed or surviving.
 */

import { split, splitLines } from "nish/text"
import { joinPath } from "../../core/fs"
import { runGo, runNode, runPython, runRustc } from "../run/command"

/** The exit code of a parse step that refuses the module, not of a tool that failed. */
export const MUTATELANG_REFUSED: i32 = 3

/**
 * The languages `spec mutate` runs in.
 *
 * @returns their ids, as `--lang` takes them
 */
export const mutatelangSupported = (): string[] => ["nish", "typescript", "python", "go", "rust"]

/**
 * Reads a `--lang` value.
 *
 * @param lang the flag's value, or null when it was not given
 * @returns the language, nish by default, or `Err` naming one that is not supported
 */
export const mutatelangParse = (lang: string | null): Result<string, string> => {
  const id = lang ?? "nish"
  const known = mutatelangSupported()
  return known.indexOf(id) >= 0 ? Ok(id) : Err(`--lang ${id} is not supported: use ${known.join(", ")}`)
}

/** What one slot's steps read and write. */
export class MutatelangSlot {
  /** The slot's directory, which holds the marker and what a build leaves. */
  dir: string
  /** The mutated module, in the slot's copy of its repository. */
  module: string
  /** The module as it is with no mutant in it. */
  original: string
  /** The test, in the same copy. */
  test: string
  /** The packages placed inside the copy, one `<name>=<dir>` a line. */
  packages: string

  /**
   * Makes a slot's paths.
   *
   * @param dir the slot's directory
   * @param module the mutated module, in the copy
   * @param original a file holding the unmutated module
   * @param test the test, in the copy
   * @param packages the packages in the copy, one `<name>=<dir>` a line
   */
  constructor(dir: string, module: string, original: string, test: string, packages: string) {
    this.dir = dir
    this.module = module
    this.original = original
    this.test = test
    this.packages = packages
  }
}

/** Parses a TypeScript module as node will load it: strips its types, then checks what is left as an ES module. */
const mutatelangNodeScript = (): string =>
  [
    'const fs = require("node:fs")',
    'const { stripTypeScriptTypes } = require("node:module")',
    'const { spawnSync } = require("node:child_process")',
    "const [file, original, js, marker] = process.argv.slice(1)",
    'if (typeof stripTypeScriptTypes !== "function") {',
    '  console.error("node " + process.version + " cannot strip types: node 22.13 or later is needed")',
    "  process.exit(4)",
    "}",
    "const refuse = (why) => { console.error(why); process.exit(3) }",
    "const strip = (text) => {",
    "  try { return stripTypeScriptTypes(text) } catch (e) {",
    '    if (/_TYPESCRIPT_SYNTAX$/.test(String(e.code))) refuse(file + ": " + e.message)',
    "    throw e",
    "  }",
    "}",
    'const text = fs.readFileSync(file, "utf8")',
    'const was = fs.readFileSync(original, "utf8")',
    "const now = strip(text)",
    "fs.writeFileSync(js, now)",
    'const check = spawnSync(process.execPath, ["--check", js], { encoding: "utf8" })',
    "if (check.status === 1 && /SyntaxError/.test(check.stderr)) refuse(check.stderr)",
    "if (check.status !== 0) { console.error(String(check.error ?? check.stderr)); process.exit(4) }",
    'const squash = (s) => s.replace(/\\s+/g, " ")',
    'if (text !== was && squash(now) === squash(strip(was))) refuse(file + ": the change is only to types")',
    'fs.writeFileSync(marker, "")',
  ].join("\n")

/** Parses a Python module, and compares it with the original's tree, both without annotations. */
const mutatelangPythonScript = (): string =>
  [
    "import ast, sys",
    "file, original, marker = sys.argv[1:4]",
    "class Bare(ast.NodeTransformer):",
    "    def visit_arg(self, n):",
    "        n.annotation = None",
    "        return n",
    "    def visit_FunctionDef(self, n):",
    "        n.returns = None",
    "        return self.generic_visit(n)",
    "    visit_AsyncFunctionDef = visit_FunctionDef",
    "    def visit_AnnAssign(self, n):",
    "        n.annotation = ast.Constant(None)",
    "        return self.generic_visit(n)",
    "def read(path):",
    "    with open(path, 'rb') as f:",
    "        return f.read()",
    "def bare(source):",
    "    return ast.dump(Bare().visit(ast.parse(source)))",
    "now, was = read(file), read(original)",
    "try:",
    "    compile(now, file, 'exec', dont_inherit=True)",
    "except (SyntaxError, ValueError) as e:",
    "    print(f'{file}: {e}', file=sys.stderr)",
    "    sys.exit(3)",
    "if now != was and bare(now) == bare(was):",
    "    print(f'{file}: the change is only to annotations', file=sys.stderr)",
    "    sys.exit(3)",
    "open(marker, 'w').close()",
  ].join("\n")

/** Lays the packages out as `spec run` does for Go, each file a package of its own, and builds the test. */
const mutatelangGoScript = (): string =>
  [
    'go="$1"; test="$2"; tmp="$3"; pkgs="$4"; marker="$5"',
    'rm -rf "$tmp" && mkdir -p "$tmp" || exit 2',
    "printf 'module vectortest\\n\\ngo 1.21\\n' > \"$tmp/go.mod\" || exit 2",
    "printf '%s\\n' \"$pkgs\" | while IFS='=' read -r name src; do",
    '  [ -n "$name" ] || continue',
    "  find \"$src\" -name '*.go' -type f | while read -r f; do",
    '    rel=${f#"$src"/}; d="$tmp/$name/${rel%.go}"; mkdir -p "$d" && cp "$f" "$d/" || exit 1',
    "  done || exit 1",
    '  printf \'module %s\\n\\ngo 1.21\\n\' "$name" > "$tmp/$name/go.mod" || exit 1',
    '  printf \'require %s v0.0.0\\nreplace %s => ./%s\\n\' "$name" "$name" "$name" >> "$tmp/go.mod" || exit 1',
    "done || exit 2",
    'cp "$test" "$tmp/main.go" || exit 2',
    'cd "$tmp" && GOTOOLCHAIN=local GOPROXY=off GOFLAGS=-mod=mod exec "$go" build -o "$marker" .',
  ].join("\n")

/**
 * The argv of a slot's build in `lang`: it exits 0 having written
 * `mutant.bin` when the module compiles.
 *
 * @param lang python, rust, go or typescript
 * @param s the slot's paths
 * @returns the argv
 */
export const mutatelangBuildArgv = (lang: string, s: MutatelangSlot): string[] => {
  const marker = joinPath(s.dir, "mutant.bin")
  if (lang === "python") {
    return [runPython(), "-I", "-B", "-c", mutatelangPythonScript(), s.module, s.original, marker]
  }
  if (lang === "rust") {
    return [
      runRustc(),
      "--edition",
      "2021",
      "--crate-name",
      "vector_test",
      "-C",
      "overflow-checks=on",
      "--error-format=short",
      "-o",
      marker,
      s.test,
    ]
  }
  if (lang === "go") {
    return ["sh", "-c", mutatelangGoScript(), "sh", runGo(), s.test, joinPath(s.dir, "go"), s.packages, marker]
  }
  return [
    runNode(),
    "--disable-warning=ExperimentalWarning",
    "-e",
    mutatelangNodeScript(),
    s.module,
    s.original,
    joinPath(s.dir, "mutant.mjs"),
    marker,
  ]
}

/**
 * The argv that runs a slot's test in `lang`, once its build has passed.
 *
 * @param lang python, rust, go or typescript
 * @param s the slot's paths
 * @returns the argv: the interpreter on the test, or the binary the build wrote
 */
export const mutatelangTestArgv = (lang: string, s: MutatelangSlot): string[] => {
  if (lang === "python") {
    // No bytecode is read back: two mutants of one size, written in the same second, would share it.
    return [runPython(), "-B", "-X", `pycache_prefix=${joinPath(s.dir, "pycache")}`, s.test]
  }
  if (lang === "typescript") {
    return [runNode(), "--disable-warning=ExperimentalWarning", s.test]
  }
  return [joinPath(s.dir, "mutant.bin")]
}

/**
 * Whether `lang`'s build step reads the module but not the test, so that
 * building shows nothing about whether the test imports the slot's copy.
 *
 * @param lang python, rust, go or typescript
 * @returns true for the languages with no build of their own
 */
export const mutatelangParsesOnly = (lang: string): boolean => lang === "python" || lang === "typescript"

/** Whether `line` starts with `<path ending ext>:<digits>:`, as a compiler locates an error. */
const mutatelangLocated = (line: string, ext: string): boolean => {
  const parts = split(line, ":")
  if (parts.length < 3 || !parts[0].endsWith(ext) || parts[1].length === 0) {
    return false
  }
  const digits = parts[1]
  for (let i = 0; i < digits.length; i++) {
    const c = digits.charCodeAt(i)
    if (c < 0x30 || c > 0x39) {
      return false
    }
  }
  return true
}

/**
 * Whether a failed build is the language refusing the module, not the tool
 * failing: the parse step's own exit code, or, from rustc and go, an
 * error located in a source file. A crash, a kill, a linker that is missing
 * or a full disk locates none.
 *
 * @param lang python, rust, go or typescript
 * @param status the build's exit status
 * @param log what it printed
 * @returns true when the mutant is stillborn
 */
export const mutatelangRefused = (lang: string, status: i32, log: string): boolean => {
  if (mutatelangParsesOnly(lang)) {
    return status === MUTATELANG_REFUSED
  }
  if (status !== 1) {
    return false
  }
  let located = false
  for (const line of splitLines(log)) {
    if (lang === "go") {
      located = located || mutatelangLocated(line, ".go")
    } else if (line.startsWith("error: linking") || line.startsWith("error: internal compiler error")) {
      return false
    } else {
      located = located || (line.indexOf(": error") > 0 && mutatelangLocated(line, ".rs"))
    }
  }
  return located
}
