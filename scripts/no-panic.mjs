// Holds vector, and every Nish test it emits for its own contracts and
// fixtures, to the compiler's default no-panic rule. Nothing is relaxed: no
// compile here passes a flag that lets a panic site through.
//
//   NISH_BIN=<nish>/bin/nish npm run no-panic   (default .nish/bin/nish)
//
// It needs dist/vector, built by `npm run build` with the pinned nish. Then:
//
//   1. builds src/main.ts with NISH_BIN and --emit-panics;
//   2. emits every contracts/*.json and tests/fixtures/**/contracts/*.json
//      (not *.survivors.json) with `vector spec emit ... --package vector=src`,
//      or, for a fixture contract that calls a function only the fixture
//      packages define, the nish one `packageOf` names;
//   3. compiles each emitted test with NISH_BIN and --emit-panics.
//
// A panic site is read from the compiler's refusal (NL2457 for a site in the
// module, NL2458 for a call that reaches one), since a refused build writes no
// --emit-panics report, and from the report when it is written: there, any
// site that is not proven, not out of memory, and not an `unchecked` access
// the report marks allowed (an `uncheckedGet` or `uncheckedSet` from
// `nish:unsafe`, written at the site, which the default rule accepts). Each
// prints as `file:line:col kind`.
//
// Skipped, with the reason, never failed: a contract spec emit refuses (exit
// 1: fixtures built to be refused), an emitted test whose `nish/<module>`
// import the std does not provide (no such module, or no such export), and
// one whose only refusals are calls to a std function that panics by its own
// contract (`STD_PANICS`), which no caller can prove away. Failed:
// vector's own build unless it is clean, a panic site, a spec emit exit other
// than 0 or 1, any other compile error (a missing vector-package module or
// export among them), or no test compiled at all. Exit 0 when nothing failed,
// 1 when something did, and 2 when it cannot run (no dist/vector, no
// compiler).
//
// A limit: a test skipped for a missing std import is not compiled, so a panic
// site in it is not seen. Only a test that compiles is held to the rule; one
// skipped for a `STD_PANICS` call had every other site refused alongside it,
// so it is skipped only when there is none.

import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** The compiler's codes for a refused panic site: in the module, and a call reaching one. */
const PANIC_SITE = "NL2457";
const PANIC_CALL = "NL2458";
/** The codes for an import nothing provides: no such std module, no such export. */
const NO_MODULE = "NL3011";
const NO_EXPORT = "NL2376";
/** What a skip needs the message to say: a `nish/<module>` the std lacks, or lacks an export of. */
const STD_MISSING =
  /^Module `nish\/[^`]+` (is not part of the standard library|has no exported )/;

/**
 * The fixture contracts that call a function vector's src does not export,
 * each with the nish fixture package that defines it (as the go, python, rust
 * and typescript fixture packages do).
 */
const FIXTURE_PACKAGES = new Map([
  [
    "tests/fixtures/iterate-emit/contracts/sha256-pair.json",
    "tests/fixtures/nish/vector",
  ],
]);

/**
 * The std functions that panic by their own contract, each with the std file
 * its `panic` is in: a call to one reaches a site the caller cannot prove away
 * (NL2458 says "nothing the caller proves can remove it"), so a test of it
 * cannot build under the default rule however it is written. nish 0.54's
 * `adler32Update` panics on a window outside its array, where `crc32`,
 * `adler32` and `adler32Range` answer -1.
 */
const STD_PANICS = new Map([["adler32Update", "std/compress/checksum.ts"]]);

/**
 * The report kinds whose `allowed: true` vector accepts, as nish's default
 * rule does: `unchecked` and `map-seed`. `misuse` (a `nish:panic` call) is
 * left out, so vector's own code stays free of one.
 */
const ALLOWED_KINDS = new Set(["unchecked", "map-seed"]);

/**
 * The std function a refusal diagnostic's call is to, when it is one of
 * `STD_PANICS` and the site it reaches is in that function's std file; null
 * otherwise.
 */
export const stdPanicCallee = (d) => {
  if (d.severity !== "error" || d.code !== PANIC_CALL) return null;
  const m =
    /^This call to `([^`]+)` may panic: it reaches the `panic` site at ([^:\s]+):/.exec(
      d.message,
    );
  if (m === null) return null;
  return STD_PANICS.get(m[1]) === m[2] ? m[1] : null;
};

/** The directory `contract`'s emitted test takes as the `vector` package: src, unless it is a fixture's. */
export const packageOf = (contract) => FIXTURE_PACKAGES.get(contract) ?? "src";

/**
 * The diagnostics in `--json` output, one JSON object per line; a line that is
 * not one (a progress line) is left out.
 */
export const parseDiagnostics = (text) => {
  const out = [];
  for (const line of text.split("\n")) {
    try {
      const d = JSON.parse(line);
      if (d !== null && typeof d === "object" && typeof d.code === "string")
        out.push(d);
    } catch {
      // not a diagnostic
    }
  }
  return out;
};

/**
 * The panic site a refusal diagnostic names, `{ file, line, column, kind }`,
 * or null when `d` is not a panic refusal. NL2457 opens with the kind in
 * backticks (`index`, `overflow`, ...); NL2458 is a call, named after its
 * callee.
 */
export const refusalSite = (d) => {
  if (d.severity !== "error") return null;
  let kind;
  if (d.code === PANIC_SITE) {
    kind = /^`([^`]+)`/.exec(d.message)?.[1] ?? "panic";
  } else if (d.code === PANIC_CALL) {
    const callee = /^This call to `([^`]+)`/.exec(d.message)?.[1];
    kind = callee === undefined ? "call" : `call ${callee}`;
  } else {
    return null;
  }
  return { file: d.file, line: d.line, column: d.column, kind };
};

/**
 * The sites an --emit-panics report (its parsed JSON) leaves unproven, other
 * than out of memory, as `{ file, line, column, kind }`. A site counts as
 * proven only when the report says `proven: true`. `allowed: true` passes two
 * kinds alone: `unchecked`, an `uncheckedGet` or `uncheckedSet` written at the
 * site, and `map-seed`, the `Map`/`Set` hash secret drawn before `main` (nish
 * 0.55.0 and later), which fails closed at startup where no caller can answer
 * it. On any other kind, `misuse` included, it relaxes nothing.
 */
export const reportSites = (report) => {
  const out = [];
  for (const f of report?.functions ?? []) {
    for (const p of f.panics ?? []) {
      if (p.kind === "oom" || p.proven === true) continue;
      if (ALLOWED_KINDS.has(p.kind) && p.allowed === true) continue;
      out.push({
        file: f.module,
        line: p.line,
        column: p.column,
        kind: p.kind,
      });
    }
  }
  return out;
};

/** `file:line:col kind`, with `file` shortened by `label`. */
export const formatSite = (s, label = (f) => f) =>
  `${label(s.file)}:${s.line}:${s.column} ${s.kind}`;

/**
 * What one compile came to: `{ outcome, sites, reason }`, where outcome is
 * "clean", "panics" (sites lists them), "skipped" (a `nish/<module>` import
 * the std does not provide) or "failed" (reason says why). `status` is the
 * compiler's exit, `diags` its parsed --json diagnostics, `report` the parsed
 * --emit-panics report, or null when it wrote none, and `reportError` why the
 * report it wrote could not be read. `label` shortens a path in a reason.
 */
export const classifyCompile = (
  { status, diags, report, reportError },
  label = (f) => f,
) => {
  if (reportError !== undefined)
    return {
      outcome: "failed",
      sites: [],
      reason: `unreadable --emit-panics report: ${reportError}`,
    };
  if (status === 0) {
    if (report === null)
      return {
        outcome: "failed",
        sites: [],
        reason: "compiled but wrote no --emit-panics report",
      };
    if (!Array.isArray(report?.functions))
      return {
        outcome: "failed",
        sites: [],
        reason: "the --emit-panics report has no functions list",
      };
    const sites = reportSites(report);
    return {
      outcome: sites.length > 0 ? "panics" : "clean",
      sites,
      reason: "",
    };
  }
  const errors = diags.filter((d) => d.severity === "error");
  const sites = [];
  const stdCalls = [];
  const missing = [];
  const other = [];
  for (const d of errors) {
    const s = refusalSite(d);
    if (stdPanicCallee(d) !== null) stdCalls.push(d);
    else if (s !== null) sites.push(s);
    else if (
      (d.code === NO_MODULE || d.code === NO_EXPORT) &&
      STD_MISSING.test(d.message)
    )
      missing.push(d);
    else other.push(d);
  }
  if (status !== 1 || other.length > 0 || errors.length === 0) {
    const first = other[0];
    return {
      outcome: "failed",
      sites,
      reason:
        first === undefined
          ? `the compiler exited ${status} with no error a panic refusal or a missing import explains`
          : `${label(first.file)}:${first.line}:${first.column}: ${first.code}: ${first.message}`,
    };
  }
  if (sites.length > 0) return { outcome: "panics", sites, reason: "" };
  if (missing.length === 0) {
    const d = stdCalls[0];
    return {
      outcome: "skipped",
      sites,
      reason: `${label(d.file)}:${d.line}:${d.column}: calls \`${stdPanicCallee(d)}\`, which panics by its std contract`,
    };
  }
  const m = missing[0];
  return {
    outcome: "skipped",
    sites,
    // NL3011 goes on to list every std module; the module is all a reader needs.
    reason: `${m.code}: ${m.message.split(" (it has:")[0]}`,
  };
};

/**
 * What one `spec emit` came to: "emitted" on exit 0, "skipped" on exit 1 (the
 * contract is refused), and "failed" on anything else; `reason` is the first
 * line of its stderr.
 */
export const classifyEmit = (status, stderr) => {
  const reason = stderr.trim().split("\n")[0] ?? "";
  if (status === 0) return { outcome: "emitted", reason: "" };
  if (status === 1) return { outcome: "skipped", reason };
  return { outcome: "failed", reason: `spec emit exited ${status}: ${reason}` };
};

/** The job's exit: 1 when anything failed or panicked, or no test compiled. */
export const exitCode = ({ failures, compiled }) =>
  failures > 0 || compiled === 0 ? 1 : 0;

/**
 * Tallies a run: `build` is what src/main.ts came to (classifyCompile), and
 * each of `tests` is `{ what, test, emit, compile }`: the contract, the
 * emitted test's label, its classifyEmit, and its classifyCompile when it was
 * emitted. vector's build is required: anything but "clean" is a failure.
 * @returns `{ failures, skipped, built, emitted, compiled, exit }`.
 */
export const summarize = (build, tests, label = (f) => f) => {
  const failures = [];
  const skipped = [];
  const record = (what, c, required) => {
    if (c.outcome === "panics") {
      failures.push(
        `${what}: ${c.sites.length} panic site(s)\n${c.sites.map((s) => `  ${formatSite(s, label)}`).join("\n")}`,
      );
    } else if (c.outcome === "failed") {
      failures.push(`${what}: ${c.reason}`);
    } else if (c.outcome === "skipped") {
      if (required) failures.push(`${what}: did not build: ${c.reason}`);
      else skipped.push(`${what}: ${c.reason}`);
    }
  };
  record("src/main.ts", build, true);
  let emitted = 0;
  let compiled = 0;
  for (const t of tests) {
    if (t.emit.outcome === "skipped") {
      skipped.push(`${t.what}: spec emit refused it: ${t.emit.reason}`);
      continue;
    }
    if (t.emit.outcome === "failed") {
      failures.push(`${t.what}: ${t.emit.reason}`);
      continue;
    }
    emitted++;
    if (t.compile.outcome === "clean" || t.compile.outcome === "panics")
      compiled++;
    record(`${t.what} -> ${t.test}`, t.compile, false);
  }
  return {
    failures,
    skipped,
    built: build.outcome === "clean" ? 1 : 0,
    emitted,
    compiled,
    exit: exitCode({ failures: failures.length, compiled }),
  };
};

/** The contracts to emit: tracked, under contracts/ or a fixture's contracts/, no survivors. */
export const contractsOf = (files) =>
  files
    .filter(
      (f) =>
        /^(contracts|tests\/fixtures\/.+\/contracts)\/[^/]+\.json$/.test(f) &&
        !f.endsWith(".survivors.json"),
    )
    .sort();

const main = () => {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const nish = path.resolve(
    root,
    process.env.NISH_BIN ?? path.join(root, ".nish/bin/nish"),
  );
  const vector = path.join(root, "dist/vector");
  if (!existsSync(vector)) {
    console.error("no-panic: no dist/vector: run npm run build");
    process.exit(2);
  }
  const ver = spawnSync(nish, ["--version"], { encoding: "utf8" });
  if (ver.status !== 0) {
    console.error(`no-panic: cannot run the compiler ${nish}`);
    process.exit(2);
  }
  console.log(`no-panic: ${ver.stdout.trim()} at ${nish}`);

  const out = mkdtempSync(path.join(tmpdir(), "no-panic-"));
  const label = (f) => {
    const abs = path.resolve(root, f);
    return abs.startsWith(out + path.sep)
      ? `<emitted>/${path.relative(out, abs)}`
      : path.relative(root, abs);
  };
  /** Compiles `file` with no relax flag; returns what it came to. */
  const compile = (file, name) => {
    const panics = path.join(out, `${name}.panics.json`);
    rmSync(panics, { force: true });
    const r = spawnSync(
      nish,
      [
        file,
        "--link",
        path.join(out, `${name}.bin`),
        "--emit-panics",
        panics,
        "--json",
      ],
      { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 },
    );
    let report = null;
    let reportError;
    if (existsSync(panics)) {
      try {
        report = JSON.parse(readFileSync(panics, "utf8"));
      } catch (e) {
        reportError = e.message;
      }
    }
    return classifyCompile(
      {
        status: r.status,
        diags: parseDiagnostics(`${r.stdout}\n${r.stderr}`),
        report,
        reportError,
      },
      label,
    );
  };

  // 1. vector itself.
  const build = compile("src/main.ts", "vector");

  // 2. and 3. every contract's emitted test.
  const ls = spawnSync("git", ["ls-files", "contracts", "tests/fixtures"], {
    cwd: root,
    encoding: "utf8",
  });
  if (ls.status !== 0) {
    console.error("no-panic: git ls-files failed");
    process.exit(2);
  }
  const tests = [];
  for (const contract of contractsOf(ls.stdout.split("\n"))) {
    const stem = contract.replace(/\.json$/, "");
    const test = path.join(out, `${stem}_test.ts`);
    mkdirSync(path.dirname(test), { recursive: true });
    const em = spawnSync(
      vector,
      [
        "spec",
        "emit",
        contract,
        "--package",
        `vector=${packageOf(contract)}`,
        "-o",
        test,
      ],
      { cwd: root, encoding: "utf8" },
    );
    const emit = classifyEmit(em.status, em.stderr ?? "");
    const c =
      emit.outcome === "emitted"
        ? compile(test, stem.replaceAll("/", "_"))
        : undefined;
    tests.push({ what: contract, test: label(test), emit, compile: c });
  }
  rmSync(out, { recursive: true, force: true });

  const { failures, skipped, built, emitted, compiled, exit } = summarize(
    build,
    tests,
    label,
  );
  for (const s of skipped) console.log(`SKIP  ${s}`);
  for (const f of failures) console.log(`FAIL  ${f}`);
  if (compiled === 0) console.log("FAIL  no emitted test compiled");
  console.log(
    `\nbuilt ${built}/1, emitted ${emitted}, compiled ${compiled}, skipped ${skipped.length}, failed ${failures.length}`,
  );
  process.exitCode = exit; // not process.exit: it cuts piped stdout short
};

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href
)
  main();
