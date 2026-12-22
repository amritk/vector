// Tests for scripts/mutate-self.mjs: which contracts it runs, and what each
// answer of `spec mutate` makes it exit with. The tree is a scratch one whose
// dist/vector is a stub. Run with `node --test scripts/mutate-self.test.mjs`.

import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { main, ownContracts } from "./mutate-self.mjs";

const NONE =
  "no mutants: the change adds no line of src/a.ts that can be mutated";
const OUTSIDE =
  "no mutants: no line the change adds to src/a.ts lies in code the contract's functions reach";
const SURVIVOR = "survivor src/a.ts:3 (3:1:int): `x` passes the test";

/** What `spec mutate --format json` prints for `problems`. */
const report = (problems, over = {}) =>
  JSON.stringify({
    ok: problems.length === 0,
    items: ["killed src/a.ts:1:1 int: y"],
    notes: ["a note"],
    problems,
    ...over,
  });

/**
 * Runs main in a scratch tree. `answers` maps a contract's name to its module
 * and what the stub vector prints and exits with for it.
 */
const inTree = (answers, args = [], { stub = true } = {}) => {
  const root = mkdtempSync(join(tmpdir(), "mutate-self-"));
  try {
    mkdirSync(join(root, "contracts"));
    mkdirSync(join(root, "dist"));
    for (const [name, a] of Object.entries(answers)) {
      const target = a.module === undefined ? {} : { module: a.module };
      writeFileSync(
        join(root, `contracts/${name}.json`),
        JSON.stringify({ target }),
      );
      writeFileSync(join(root, `dist/${name}.out`), a.out ?? "");
    }
    const cases = Object.entries(answers).map(
      ([n, a]) =>
        `contracts/${n}.json) cat dist/${n}.out; exit ${a.exit ?? 0};;`,
    );
    if (stub)
      writeFileSync(
        join(root, "dist/vector"),
        `#!/bin/sh\necho "$@" >> args\ncase "$3" in\n${cases.join("\n")}\nesac\nexit 9\n`,
        { mode: 0o755 },
      );
    const lines = [];
    const code = main(args, root, (l) => lines.push(l));
    const log = join(root, "args");
    const ran = existsSync(log) ? readFileSync(log, "utf8") : "";
    return { code, out: lines.join("\n"), ran, own: ownContracts(root) };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

const own = (out, exit) => ({ module: "vector/a", out, exit });

test("each answer of spec mutate exits as it should", () => {
  const rows = [
    ["every mutant killed", report([]), 0, 0, "ok "],
    ["nothing to mutate", report([NONE]), 1, 0, "skipped"],
    ["only untested code changed", report([OUTSIDE]), 1, 0, "skipped"],
    ["a survivor", report([SURVIVOR]), 1, 1, "refused"],
    ["a survivor beside it", report([NONE, SURVIVOR]), 1, 1, "refused"],
    // One letter from "no mutants:", and a real refusal.
    [
      "an unmutated decision",
      report(["no mutant: line 4 decides something"]),
      1,
      1,
      "refused",
    ],
    [
      "the words inside another problem",
      report([`x: ${NONE}`]),
      1,
      1,
      "refused",
    ],
    ["a refusal with no reason", report([], { ok: false }), 1, 1, "refused"],
    ["a tool failure", "", 2, 2, "broken"],
    ["a tool failure after a report", report([]), 2, 2, "broken"],
    ["a crash after a refusal", report([SURVIVOR]), 3, 2, "broken"],
    ["no report", "", 0, 2, "broken"],
    ["not a report", "null", 0, 2, "broken"],
    ["a report its exit code denies", report([SURVIVOR]), 0, 2, "broken"],
  ];
  for (const [name, out, exit, want, verdict] of rows) {
    const r = inTree({ a: own(out, exit) });
    assert.equal(r.code, want, name);
    assert.ok(r.out.startsWith(verdict), `${name}: ${r.out}`);
  }
});

test("a survivor and the mutants run are printed", () => {
  const r = inTree({ a: own(report([SURVIVOR]), 1) });
  assert.match(r.out, /FAIL {2}survivor src\/a\.ts:3/);
  assert.match(r.out, /killed src\/a\.ts:1:1/);
  assert.match(r.out, /note: a note/);
});

test("a skipped module says why, and is no failure", () => {
  const r = inTree({ a: own(report([OUTSIDE]), 1) });
  assert.ok(r.out.includes(`\n  ${OUTSIDE}`), r.out);
  assert.match(r.out, /note: a note/);
  assert.doesNotMatch(r.out, /FAIL/);
});

test("every contract runs, and the worst answer is the exit code", () => {
  const ok = own(report([]), 0);
  const refused = own(report([SURVIVOR]), 1);
  const broken = own("", 2);
  const rows = [
    [{ a: refused, b: ok }, 1],
    [{ a: ok, b: refused }, 1],
    [{ a: broken, b: refused }, 2],
    [{ a: refused, b: broken }, 2],
  ];
  for (const [answers, want] of rows) {
    const r = inTree(answers);
    assert.equal(r.code, want);
    assert.match(r.out, /contracts\/a\.json/);
    assert.match(r.out, /contracts\/b\.json/);
  }
});

test("only a contract of a vector/ module is vector's own", () => {
  const ok = own(report([]), 0);
  const r = inTree({
    a: ok,
    b: { ...ok, module: "nish/vector/a" },
    c: { ...ok, module: "vectors/a" },
    d: { ...ok, module: undefined },
  });
  assert.deepEqual(r.own, ["contracts/a.json"]);
  assert.equal(r.code, 0);
});

test("it exits 2 when it cannot check anything", () => {
  const ok = own(report([]), 0);
  const nish = { ...ok, module: "nish/hex" };
  assert.equal(inTree({ a: nish }).code, 2);
  assert.equal(inTree({}).code, 2);
  assert.match(inTree({ a: ok }, [], { stub: false }).out, /npm run build/);
  assert.equal(inTree({ a: ok }, [], { stub: false }).code, 2);
  for (const args of [["--base"], ["--base", ""], ["main"], ["--max", "1"]])
    assert.equal(inTree({ a: ok }, args).code, 2, args.join(" "));
});

test("it mutates vector's own source against the base it is given", () => {
  const ok = own(report([]), 0);
  const cmd = (base) =>
    `spec mutate contracts/a.json --package vector=src --nish-root .nish --base ${base} --jobs ${availableParallelism()} --format json\n`;
  assert.equal(inTree({ a: ok }).ran, cmd("origin/main"));
  assert.equal(inTree({ a: ok }, ["--base", "abc"]).ran, cmd("abc"));
});
