import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "nish:fs"
import { Suite } from "nish/testing"
import { replaceAll } from "nish/text"
import { joinPath, makeTempDir } from "../../../src/core/fs"
import { runProcess } from "../../../src/core/process"
import { SampleTable } from "../../../src/spec/check"
import { contractParse } from "../../../src/spec/contract/read"
import { Contract } from "../../../src/spec/contract/types"
import { EmitOptions } from "../../../src/spec/emit/emit"
import { emitGoProgram } from "../../../src/spec/emit/go"
import { emitJavaProgram } from "../../../src/spec/emit/java"
import { emitParsePackages, emitResolveModules } from "../../../src/spec/emit/packages"
import { emitPyProgram } from "../../../src/spec/emit/python"
import { emitRsProgram } from "../../../src/spec/emit/rust"
import { EmitTarget, emitTargetExt } from "../../../src/spec/emit/target"
import { emitTsProgram } from "../../../src/spec/emit/typescript"
import {
  RunRequest,
  runFormat,
  runGo,
  runJava,
  runJavac,
  runNode,
  runPython,
  runRustc,
  runWith,
} from "../../../src/spec/run/command"
import { RunOutcome } from "../../../src/spec/run/run"

// One function shape (word arrays, windows, out buffers, classes) held in
// every language: the emitted test runs against a right implementation, then
// against each broken one, and must fail with the text the row gives.

/** One wrong implementation: an edit to the right one, and what the test must say of it. */
export class ShapeBug {
  /** What is wrong, in a few words. */
  title: string
  /** The text of the right implementation the bug replaces. */
  from: string
  /** What replaces it. */
  to: string
  /** Each failed clause as `id: detail`, one per line. */
  want: string

  constructor(title: string, from: string, to: string, want: string) {
    this.title = title
    this.from = from
    this.to = to
    this.want = want
  }
}

/** The languages a shape is held in, Nish aside. */
export const shapeLangs = (): string[] => ["python", "rust", "go", "typescript", "java"]

/** The harness a language's own test runner reads. */
export const shapeHarness = (lang: string): string =>
  lang === "python"
    ? "pytest"
    : lang === "rust"
      ? "cargo"
      : lang === "go"
        ? "gotest"
        : lang === "java"
          ? "junit"
          : "node"

/** The program each language's toolchain is. */
const shapeTool = (lang: string): string =>
  lang === "python"
    ? runPython()
    : lang === "rust"
      ? runRustc()
      : lang === "go"
        ? runGo()
        : lang === "java"
          ? runJavac()
          : runNode()

/** The file a shape's module is in, under `fixture/` there and `fixtures/<name>/` here: Java names it for its class. */
const shapeFile = (lang: string, name: string): string => {
  const first = name.charCodeAt(0)
  const upper = lang === "java" && name.length > 0 && first >= 97 && first <= 122
  return `${upper ? `${String.fromCharCode(first - 32)}${name.substring(1)}` : name}${emitTargetExt(lang)}`
}

/** Writes the shape's module into `fixture/`, each `from` in it now `to`: one file, or in Java one for each class. */
const shapeWrite = (lang: string, name: string, dir: string, from: string, to: string): boolean => {
  const at = `tests/spec/emit/fixtures/${name}`
  const files = lang === "java" ? readdirSync(at).expect("the module's files") : [shapeFile(lang, name)]
  let changed = false
  for (const file of files) {
    if (file.endsWith(emitTargetExt(lang))) {
      const right = readFileSync(joinPath(at, file)).expect("the module")
      const text = from === "" ? right : replaceAll(right, from, to)
      changed = changed || text !== right
      writeFileSync(joinPath(dir, `fixture/${file}`), text, 0o600).expect("write")
    }
  }
  return changed
}

/** The emitted test's text in `lang` over the samples in `table`, written to run from `dir`, where the package `fixture` is. */
export const shapeEmit = (
  c: Contract,
  table: SampleTable,
  lang: string,
  harness: string,
  dir: string,
): Result<string, string> => {
  const opts = new EmitOptions("0000000000000000000000000000000000000000000000000000000000000000")
  const packages = emitParsePackages([`fixture=${dir}/fixture`], lang).orReturn()
  emitResolveModules(packages, c, dir, opts, emitTargetExt(lang)).orReturn()
  const p =
    lang === "python"
      ? emitPyProgram(c, table, opts, harness)
      : lang === "rust"
        ? emitRsProgram(c, table, opts, harness)
        : lang === "go"
          ? emitGoProgram(c, table, opts, harness)
          : lang === "java"
            ? emitJavaProgram(c, table, opts, harness)
            : emitTsProgram(c, table, opts, harness)
  return p.isErr() ? Err(p.error.join("\n")) : Ok(p.value)
}

/** The run's verdict, then each failed clause as `id: detail`; the whole report when it is an error. */
const shapeVerdict = (c: Contract, lang: string, dir: string, file: string): string => {
  const req = new RunRequest("")
  req.packages = [`fixture=${dir}/fixture`]
  const ran = runWith(req, new EmitTarget(lang, "standalone"), c, file)
  if (ran.isErr()) {
    return ran.error
  }
  if (ran.value.verdict.status === "ERROR") {
    return `${runFormat(ran.value, "text")}\n${ran.value.stderr}`
  }
  let out = ran.value.verdict.status
  for (const k of ran.value.clauses) {
    if (k.outcome === RunOutcome.Fail) {
      out = `${out}\n${k.id}: ${k.detail}`
    }
  }
  return out
}

/** The language's own runner over the harnessed test in `dir`: pytest, `rustc --test`, `go test`, `node --test` or JUnit's console launcher, from the CLASSPATH. */
const shapeNative = (lang: string, dir: string, file: string): string => {
  let argv = [runPython(), "-B", "-m", "pytest", "-q", "-p", "no:cacheprovider", file]
  if (lang === "rust") {
    const build = '"$1" --edition 2021 --test -o "$3" "$2" && exec "$3"'
    argv = ["sh", "-c", build, "sh", runRustc(), file, joinPath(dir, "native")]
  } else if (lang === "go") {
    const build = [
      'go="$1"; dir="$2"; f="$3"; mkdir -p "$dir/native" && cd "$dir/native" && cp "$f" main_test.go',
      'for m in ../fixture/*.go; do n=$(basename "$m" .go); mkdir -p "fixture/$n" && cp "$m" "fixture/$n/"; done',
      "printf 'module fixture\\n\\ngo 1.21\\n' > fixture/go.mod",
      "printf 'module vectortest\\n\\ngo 1.21\\n\\nrequire fixture v0.0.0\\nreplace fixture => ./fixture\\n' > go.mod",
      'GOTOOLCHAIN=local GOPROXY=off GOFLAGS=-mod=mod "$go" test -count=1 .',
    ].join("\n")
    argv = ["sh", "-c", build, "sh", runGo(), dir, file]
  } else if (lang === "java") {
    const build = [
      'out="$3/native"; rm -rf "$out"; mkdir "$out"',
      '"$1" --release 11 -Xlint:all -Werror -encoding UTF-8 -sourcepath "$3" -cp "$CLASSPATH" -d "$out" "$4" || exit 1',
      '"$2" org.junit.platform.console.ConsoleLauncher execute -cp "$out" --scan-classpath="$out" --fail-if-no-tests',
    ].join("\n")
    argv = ["sh", "-c", build, "sh", runJavac(), runJava(), dir, file]
  } else if (lang === "typescript") {
    argv = [runNode(), "--disable-warning=ExperimentalWarning", "--test", file]
  }
  const ran = runProcess(argv, "", 240000)
  if (ran.isErr()) {
    return ran.error
  }
  return ran.value.status === 0 ? "passes" : `fails\n${ran.value.stdout}\n${ran.value.stderr}`
}

/** Whether `lang`'s toolchain is here; a missing one is skipped by name. */
const shapeHas = (t: Suite, lang: string): boolean => {
  const v = runProcess([shapeTool(lang), lang === "go" ? "version" : "--version"], "", 10000)
  if (v.isErr() || v.value.status !== 0) {
    t.skip(`the shape runs in ${lang}`, `no ${shapeTool(lang)}`)
    return false
  }
  return true
}

/** Whether pytest or JUnit is here: without pytest that harness only runs by itself, and without JUnit it does not compile. */
const shapeHasNative = (lang: string): boolean => {
  if (lang === "java") {
    const j = runProcess([runJava(), "org.junit.platform.console.ConsoleLauncher", "engines"], "", 20000)
    return j.isOk() && j.value.status === 0
  }
  if (lang !== "python") {
    return true
  }
  const v = runProcess([runPython(), "-m", "pytest", "--version"], "", 20000)
  return v.isOk() && v.value.status === 0
}

/**
 * Runs a shape's contract in `lang` against `fixtures/<name>/<name>.<ext>`:
 * the right module satisfies it, by itself and under the language's own
 * runner, and each bug fails exactly as its row says. `table` holds the samples
 * of the contract's properties, which would otherwise be skipped.
 */
export const shapeLive = (t: Suite, name: string, lang: string, table: SampleTable, bugs: ShapeBug[]): void => {
  if (!shapeHas(t, lang)) {
    return
  }
  const from = `tests/spec/emit/fixtures/${name}/${name}`
  const c = contractParse(readFileSync(`${from}.json`).expect("the contract"), name).expect("parse")
  const ext = emitTargetExt(lang)
  const dir = makeTempDir("vector-shape-").expect("temp")
  mkdirSync(joinPath(dir, "fixture")).expect("mkdir")
  shapeWrite(lang, name, dir, "", "")
  const program = shapeEmit(c, table, lang, "standalone", dir)
  t.eqStr(`${lang}: the test is emitted`, program.isErr() ? program.error : "", "")
  if (program.isErr()) {
    return
  }
  const file = joinPath(dir, `check_test${ext}`)
  writeFileSync(file, program.value, 0o600).expect("write")
  t.eqStr(`${lang}: the right module`, shapeVerdict(c, lang, dir, file), "SATISFIED")
  for (const b of bugs) {
    t.ok(`${lang}: ${b.title} is a change`, shapeWrite(lang, name, dir, b.from, b.to))
    t.eqStr(`${lang}: ${b.title}`, shapeVerdict(c, lang, dir, file), `VIOLATED\n${b.want}`)
  }
  shapeWrite(lang, name, dir, "", "")
  const harnessed = joinPath(dir, `native_test${ext}`)
  writeFileSync(harnessed, shapeEmit(c, table, lang, shapeHarness(lang), dir).expect("emit"), 0o600).expect("write")
  const native = shapeHasNative(lang)
  if (native || lang !== "java") {
    t.eqStr(`${lang}: the harnessed test by itself`, shapeVerdict(c, lang, dir, harnessed), "SATISFIED")
  }
  if (native) {
    t.eqStr(`${lang}: under ${shapeHarness(lang)}`, shapeNative(lang, dir, harnessed), "passes")
    shapeWrite(lang, name, dir, bugs[0].from, bugs[0].to)
    t.ok(
      `${lang}: ${bugs[0].title} under ${shapeHarness(lang)}`,
      shapeNative(lang, dir, harnessed).startsWith("fails\n"),
    )
  } else {
    t.skip(`${lang}: under ${shapeHarness(lang)}`, lang === "java" ? "no JUnit on the CLASSPATH" : "no pytest")
  }
  runProcess(["rm", "-rf", dir], "", 10000).expect("rm")
}

/** Runs another contract, `c`, in `lang` against the right `fixtures/<name>/<name>.<ext>`: its report must be `want`. */
export const shapeRight = (
  t: Suite,
  name: string,
  lang: string,
  c: Contract,
  table: SampleTable,
  want: string,
): void => {
  if (!shapeHas(t, lang)) {
    return
  }
  const ext = emitTargetExt(lang)
  const dir = makeTempDir("vector-shape-").expect("temp")
  mkdirSync(joinPath(dir, "fixture")).expect("mkdir")
  shapeWrite(lang, name, dir, "", "")
  const program = shapeEmit(c, table, lang, "standalone", dir)
  if (program.isErr()) {
    t.eqStr(`${lang}: the test is emitted`, program.error, "")
    return
  }
  const file = joinPath(dir, `check_test${ext}`)
  writeFileSync(file, program.value, 0o600).expect("write")
  t.eqStr(`${lang}: the right module over ${c.contract}`, shapeVerdict(c, lang, dir, file), want)
  runProcess(["rm", "-rf", dir], "", 10000).expect("rm")
}
