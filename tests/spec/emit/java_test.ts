import { Suite } from "nish/testing"
import { joinPath, makeTempDir } from "../../../src/core/fs"
import { runProcess } from "../../../src/core/process"
import { checkAddSample, Sample, SampleTable } from "../../../src/spec/check"
import { contractLoadFile } from "../../../src/spec/contract/contract"
import { Contract, Literal, LitKind, NameOverride } from "../../../src/spec/contract/types"
import { EmitOptions } from "../../../src/spec/emit/emit"
import {
  emitJavaClass,
  emitJavaCommentText,
  emitJavaF64,
  emitJavaInt,
  emitJavaModule,
  emitJavaName,
  emitJavaProgram,
  emitJavaQuote,
  emitJavaRefusals,
} from "../../../src/spec/emit/java"
import { emitParsePackages, emitResolveModules } from "../../../src/spec/emit/packages"
import { EmitTarget, emitTargetExt, emitTargetFlags, emitTargetHarnesses } from "../../../src/spec/emit/target"
import { runJava, runJavac } from "../../../src/spec/run/command"
import { runTestCommand } from "../../../src/spec/run/run"

const JAVA_FORMS: string = "tests/spec/emit/fixtures/forms.json"

const javaInt = (n: string): Literal => new Literal(LitKind.Int, n)
const javaHex = (h: string): Literal => new Literal(LitKind.Hex, h)
const javaStr = (s: string): Literal => new Literal(LitKind.Str, s)

/** forms_test's hand-picked samples: a zero divisor, i64 sums that wrap, a negative le64, escapes. */
const javaSamples = (): SampleTable => {
  const t = new SampleTable()
  checkAddSample(t, new Sample("P-MOD", [javaInt("-7"), javaInt("0")], "a zero divisor"))
  checkAddSample(t, new Sample("P-MOD", [javaInt("-7"), javaInt("3")], "a negative dividend"))
  checkAddSample(t, new Sample("P-MOD", [javaInt("50"), javaInt("-5")], "the largest"))
  checkAddSample(t, new Sample("P-WRAP", [javaInt("9223372036854775807"), javaInt("1")], "wraps up"))
  checkAddSample(t, new Sample("P-WRAP", [javaInt("-9223372036854775808"), javaInt("-1")], "wraps down"))
  checkAddSample(t, new Sample("P-WRAP32", [javaInt("2147483647"), javaInt("1")], "+ wraps up"))
  checkAddSample(t, new Sample("P-WRAP32", [javaInt("-2147483648"), javaInt("1")], "- wraps down"))
  checkAddSample(t, new Sample("P-WRAP32", [javaInt("65536"), javaInt("65536")], "* wraps to 0"))
  checkAddSample(t, new Sample("P-LE64", [javaInt("-2")], "every byte set"))
  checkAddSample(t, new Sample("P-LE64", [javaInt("2147483647")], "i32's maximum"))
  checkAddSample(t, new Sample("P-ORDER", [javaInt("-2147483648")], "i32's minimum"))
  checkAddSample(t, new Sample("P-ORDER", [javaInt("-1")], "every bit set"))
  checkAddSample(t, new Sample("P-ORDER", [javaInt("305419896")], "four distinct bytes"))
  checkAddSample(t, new Sample("P-BITS", [javaHex("0f"), javaHex("f1")], "by hand"))
  checkAddSample(t, new Sample("P-BITS", [javaHex(""), javaHex("")], "empty"))
  checkAddSample(t, new Sample("P-LET", [javaStr("")], "empty"))
  checkAddSample(t, new Sample("P-LET", [javaStr('a"\\\t')], "quotes"))
  checkAddSample(t, new Sample("P-LET", [javaStr("\u0001\u007f")], "control characters"))
  checkAddSample(t, new Sample("P-UNWRAP-B", [javaHex("00")], "by hand"))
  return t
}

/** The forms contract's Java test, calling nish.Forms; "" when refused. */
const javaEmitForms = (c: Contract, harness: string, slow: boolean): string => {
  const opts = new EmitOptions("ab")
  opts.regenerate = `vector spec emit ${JAVA_FORMS} --lang java -o FormsTest.java`
  opts.slow = slow
  const packages = emitParsePackages(["nish=tests/spec/emit/fixtures"], "java").expect("parse")
  if (emitResolveModules(packages, c, "tests/spec/emit", opts, ".java").isErr()) {
    return ""
  }
  const p = emitJavaProgram(c, javaSamples(), opts, harness)
  return p.isOk() ? p.value : ""
}

/** `--lang java` and its harnesses. */
const javaTargets = (t: Suite): void => {
  t.eqStr("java's harnesses", emitTargetHarnesses("java").join(","), "standalone,junit")
  t.eqStr("java's extension", emitTargetExt("java"), ".java")
  t.eqStr("junit is a flag", emitTargetFlags(new EmitTarget("java", "junit")), " --lang java --harness junit")
}

/** What the forms contract's Java test says, form by form. */
const javaForms = (t: Suite, p: string): void => {
  t.contains("the header is a comment", p, "//   vector spec emit tests/spec/emit/fixtures/forms.json --lang java")
  t.contains("and holds the contract's sha256", p, "// vector-contract-sha256: ab\n\nfinal class FormsTest {\n")
  t.contains("% truncates, 0 on a zero divisor", p, "_rem(nish.Forms.idI32((int) v_x), 0L)")
  t.contains("i64 + wraps", p, "(nish.Forms.addI64(v_a, v_b) == (v_a + v_b))")
  t.contains("i32 + wraps at 32 bits", p, "(nish.Forms.addI32((int) v_a, (int) v_b) == _i32((v_a + v_b)))")
  t.contains("xor is 0", p, '_same(_bitwise(_got("xorB", nish.Forms.xorB(v_a, v_b)), v_b, 0), v_a)')
  t.contains("a let is a local", p, 'String v_r = _opt("nonEmpty", nish.Forms.nonEmpty(v_s));')
  t.contains("unwrap of bytes", p, '_same(_u.get(_opt("nonEmptyB", nish.Forms.nonEmptyB(v_a))), v_a)')
  t.contains("P-MOD's rows", p, "long[] table_x = {\n        -7L,\n        -7L,\n        50L,\n      };")
  t.contains("P-LET's escapes", p, '"\\001\\177",\n')
  t.contains("a null string vector", p, '_strOrNull(_opt("nonEmpty", nish.Forms.nonEmpty(""))), "null")')
  t.contains("an exact f64", p, '_t.eqF64Bits("[V-F64-EXACT]')
  t.contains("-0 from its bits", p, "Double.longBitsToDouble(0x8000000000000000L)")
  t.contains("u64's maximum is its bits", p, "nish.Forms.isMax(0xffffffffffffffffL)")
  t.contains("i64's minimum", p, "nish.Forms.addI64(-9223372036854775808L, -1L)")
  t.contains("a secret is plain bytes", p, 'nish.Forms.keep(_h("a546"), _h("e6db"))')
  t.contains("an optional input", p, 'nish.Forms.keepBase(_h("7707"))')
  t.contains("an absent one is null", p, "nish.Forms.keepBase(null)")
  t.contains("main prints the end line", p, '_say("vector-done " + (args.length > 0 ? args[0] : "-") + " " + ran);')
}

/** Every name Java cannot hold is refused before any output. */
const javaRefusals = (t: Suite): void => {
  const c = contractLoadFile(JAVA_FORMS).expect("load")
  t.eqStr("forms has no refusal", emitJavaRefusals(c).join("\n"), "")
  t.eqStr("lowerCamelCase by default", emitJavaName(c.functions[1]), "addI64")
  t.eqStr("the module's class, in its package", emitJavaModule(c, "nish/forms"), "nish.Forms")
  t.eqStr("the test's class", emitJavaClass(c), "FormsTest")
  c.functions[0].names = [new NameOverride("java", "class")]
  c.functions[1].names = [new NameOverride("java", "a-b")]
  c.functions[2].names = [new NameOverride("java", "same")]
  c.functions[3].names = [new NameOverride("java", "same")]
  c.clauses[1].id = "P-MOD"
  const why = emitJavaRefusals(c).join("\n")
  t.contains("a keyword", why, "its Java name class is a keyword or not a Java identifier: give it a java name")
  t.contains("not an identifier", why, "its Java name a-b is a keyword or not a Java identifier")
  t.contains("two functions, one name", why, "its Java name same is another function's too")
  t.contains("two clauses, one check", why, "P-MOD: its check would be clause_P_MOD")
  t.ok("so the program is refused", emitJavaProgram(c, new SampleTable(), new EmitOptions("0"), "standalone").isErr())
}

/** A module whose Java class cannot be named from the test is refused, by module. */
const javaModuleRefusals = (t: Suite): void => {
  const at = ["forms", "nish.class.Forms", "nish.2x.Forms", "app.Forms"]
  const want = [
    "its Java class forms is in no package",
    'has a segment "class" that is not a Java identifier',
    'has a segment "2x" that is not a Java identifier',
    "",
  ]
  for (let i = 0; i < at.length && i < want.length; i++) {
    const c = contractLoadFile(JAVA_FORMS).expect("load")
    c.target.modules = [new NameOverride("java", at[i])]
    const why = emitJavaRefusals(c).join("\n")
    if (want[i] === "") {
      t.eqStr(`module ${at[i]}`, why, "")
    } else {
      t.contains(`module ${at[i]}`, why, want[i])
    }
  }
}

/** The literal helpers. */
const javaLiterals = (t: Suite): void => {
  t.eqStr("an f64 from its text", emitJavaF64("0.5", null), "Double.longBitsToDouble(0x3fe0000000000000L)")
  t.eqStr("or its bits", emitJavaF64("nan", "7ff8000000000001"), "Double.longBitsToDouble(0x7ff8000000000001L)")
  t.eqStr("an int is a long", emitJavaInt("-5"), "-5L")
  t.eqStr("i64's maximum in decimal", emitJavaInt("9223372036854775807"), "9223372036854775807L")
  t.eqStr("one past it by its bits", emitJavaInt("9223372036854775808"), "0x8000000000000000L")
  t.eqStr("a quote escapes", emitJavaQuote('a"\\\n\u0001é\u{1F600}'), '"a\\"\\\\\\n\\001\\u00e9\\ud83d\\ude00"')
  // javac reads \u before it knows what a comment is, so an unbroken one would not compile.
  t.eqStr("a comment holds no \\u", emitJavaCommentText("C:\\users"), "C:\\ users")
}

/** Prints what a run that did not hold said, so the failure can be read. */
const javaShow = (stdout: string, stderr: string): void => {
  console.log(stdout)
  console.log(stderr)
}

/** Builds FormsTest.java and nish.Forms at `dir`, with the CLASSPATH's jars. */
const JAVA_BUILD: string = `javac="$1"; dir="$2"
mkdir -p "$dir/nish" "$dir/out" || exit 2
cp tests/spec/emit/fixtures/Forms.java "$dir/nish/" || exit 2
"$javac" --release 11 -encoding UTF-8 -cp "$CLASSPATH" -d "$dir/out" "$dir/nish/Forms.java" "$dir/FormsTest.java" || exit 2`

/** Whether the CLASSPATH holds JUnit's console. */
const javaHasJunit = (): boolean => {
  const at = ["sh", "-c", '"$1" org.junit.platform.console.ConsoleLauncher --version', "sh", runJava()]
  const v = runProcess(at, "", 60000)
  return v.isOk() && v.value.status === 0
}

/** The forms test built by javac against Forms.java and run: every form holds; with junit, under JUnit too. */
const javaLive = (t: Suite, c: Contract): void => {
  const jv = runProcess([runJavac(), "-version"], "", 60000)
  if (jv.isErr() || jv.value.status !== 0) {
    t.skip("every form holds in Java", "no javac (set VECTOR_JAVAC)")
    return
  }
  const junit = javaHasJunit()
  for (const harness of ["standalone", "junit"]) {
    if (harness === "junit" && !junit) {
      t.skip("every form holds, junit", "no JUnit on the CLASSPATH")
      return
    }
    const dir = makeTempDir("vector-java-").expect("temp")
    const p = javaEmitForms(c, harness, false)
    t.ok(`the ${harness} test is written`, p !== "" && writeFileSync(joinPath(dir, "FormsTest.java"), p, 0o600).isOk())
    const build = `${JAVA_BUILD}\nexec "$3" -cp "$dir/out:$CLASSPATH" FormsTest "$4"`
    const ran = runTestCommand(c, ["sh", "-c", build, "sh", runJavac(), dir, runJava()], 120000)
    t.ok(`the ${harness} test ran`, ran.isOk())
    if (ran.isOk()) {
      const r = ran.value
      t.eqStr(`every form holds, ${harness}`, r.verdict.status, "SATISFIED")
      if (r.verdict.status !== "SATISFIED") {
        javaShow(r.stdout, r.stderr)
      }
      t.ok(`every clause ran, ${harness}`, r.clauses.length === c.clauses.length)
    }
    if (harness === "junit") {
      const console = `${JAVA_BUILD}\nexec "$3" -cp "$dir/out:$CLASSPATH" org.junit.platform.console.ConsoleLauncher \\
  execute --disable-banner --details=none --select-class FormsTest --fail-if-no-tests`
      const passed = runProcess(["sh", "-c", console, "sh", runJavac(), dir, runJava()], "", 120000)
      t.ok("and every JUnit test passes", passed.isOk() && passed.value.status === 0)
      if (passed.isOk() && passed.value.status !== 0) {
        javaShow(passed.value.stdout, passed.value.stderr)
      }
    }
    t.ok(`the ${harness} temp directory is removed`, runProcess(["rm", "-rf", dir], "", 10000).isOk())
  }
}

/** The iterate loop: positional steps, a null that names its step, a slow vector skipped unless opts.slow. */
const javaIterate = (t: Suite, c: Contract, p: string): void => {
  t.contains(
    "a loop runs steps 1 to count − 1",
    p,
    'for (long it_i = 1; it_i < 3L; it_i++) {\n        byte[] it_s = _got("xorB", nish.Forms.xorB(it_a0, it_a1));\n        byte[] it_n0 = it_s;\n        byte[] it_n1 = it_a0;\n        it_a0 = it_n0;\n        it_a1 = it_n1;\n      }',
  )
  t.contains("a null mid-loop names its step", p, '"step " + it_i + " of 5: nonEmpty returned null"')
  t.contains("and a null last step", p, '"step 5 of 5: nonEmpty returned null"')
  t.contains(
    "a slow vector is skipped",
    p,
    'return _t.skip("[IT-SLOW] IT-SLOW: idI32 iterated 3 times (R-ALL)", "slow: pass --slow to run");',
  )
  const slow = javaEmitForms(c, "junit", true)
  t.contains("with --slow the slow vector runs", slow, "for (long it_i = 1; it_i < 3L; it_i++)")
  t.ok("and nothing is skipped as slow", slow !== "" && slow.indexOf("slow: pass --slow to run") < 0)
}

/**
 * Checks the Java emitter: `--lang java` and its harnesses, the text it
 * writes for every form the forms contract uses, its refusals, and the forms
 * test built by javac against tests/spec/emit/fixtures/Forms.java and run,
 * by itself and by JUnit's console.
 */
export const main = (): i32 => {
  const t = new Suite("spec/emit java")
  const c = contractLoadFile(JAVA_FORMS).expect("load the forms contract")
  javaTargets(t)
  const p = javaEmitForms(c, "junit", false)
  t.ok("the forms contract emits", p !== "")
  javaForms(t, p)
  javaIterate(t, c, p)
  t.contains(
    "JUnit's test",
    p,
    '@org.junit.jupiter.api.Test\n  void clause_P_MOD() {\n    _junit(_C0::clause_P_MOD, "[P-MOD]',
  )
  const standalone = javaEmitForms(c, "standalone", false)
  t.ok("standalone names no JUnit", standalone !== "" && standalone.indexOf("org.junit") < 0)
  javaRefusals(t)
  javaModuleRefusals(t)
  javaLiterals(t)
  javaLive(t, c)
  return t.done()
}
