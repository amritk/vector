// Tests for scripts/prove-census.mjs: what it asks, how it groups an answer,
// and what it exits with. The checkout is a scratch one whose nish and vector
// are stubs. Run with `node --test scripts/prove-census.test.mjs`.

import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  blockerReason,
  checkedFunctions,
  claimFor,
  exportedConsts,
  integerEnums,
  main,
  readVerdict,
  sets,
  splitTop,
  tally,
  typeReason,
} from "./prove-census.mjs";

const uses = (what) =>
  `a.ts:1:2: f uses ${what}, which vector cannot model yet`;

/**
 * Runs main over a scratch checkout. `modules` maps a path under std/ to its
 * source, what the stub nish dumps for it, and what that exits with. `says`
 * maps a function to what the stub vector prints of it, and exits with.
 */
const inTree = async (modules, says, over = {}) => {
  const root = mkdtempSync(join(tmpdir(), "prove-census-test-"));
  const put = (path, text, mode = 0o644) => {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), text, { mode });
  };
  try {
    put("package.json", '{ "version": "1.2.3" }');
    if (over.std !== false)
      mkdirSync(join(root, "nish/std"), { recursive: true });
    for (const [path, m] of Object.entries(modules)) {
      put(`nish/std/${path}`, m.source);
      put(`nish/std/${path}.dump`, m.dump ?? "");
      put(`nish/std/${path}.exit`, String(m.exit ?? 0));
    }
    for (const [name, s] of Object.entries(says)) {
      put(`says/${name}.out`, s.out);
      put(`says/${name}.exit`, String(s.exit));
    }
    if (over.nish !== false)
      put(
        "nish/bin/nish",
        '#!/bin/sh\n[ "$1" = --version ] && echo "nish 9.8.7" && exit 0\nat=$(dirname "$0")/../std/$(sed -n \'s/^import .* from "nish\\/\\(.*\\)"$/\\1/p\' "$1").ts\ncat "$at.dump"\nexit $(cat "$at.exit")\n',
        0o755,
      );
    if (over.vector !== false)
      put(
        "dist/vector",
        `#!/bin/sh
name=$(sed -n 's/^import { \\(.*\\) } from.*/\\1/p' "$2")
cp "$2" "${root}/says/$name.claim"
"$VECTOR_Z3" --version > "${root}/says/$name.z3"
cat "${root}/says/$name.out"
exit $(cat "${root}/says/$name.exit")
`,
        0o755,
      );
    const lines = [];
    const args = over.args ?? [join(root, "nish")];
    const code = await main(args, root, (l) => lines.push(l));
    const read = (path) =>
      existsSync(join(root, path))
        ? readFileSync(join(root, path), "utf8")
        : "";
    return {
      code,
      out: lines.join("\n"),
      file: read("scripts/prove-census.txt"),
      claim: read("says/reads.claim"),
      z3: read("says/reads.z3"),
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

test("splits parameters at the commas outside a bracket", () => {
  assert.deepEqual(splitTop(""), []);
  assert.deepEqual(splitTop("a: i32"), ["a: i32"]);
  assert.deepEqual(
    splitTop("a: integer<0, 7>, f: (x: i32, y: u8) => i32, b: Map<u8, i32>[]"),
    ["a: integer<0, 7>", "f: (x: i32, y: u8) => i32", "b: Map<u8, i32>[]"],
  );
});

test("finds each function a module exports as a const", () => {
  const source = `export const one = (a: i32): i32 => a
export const two = <T>(a: T): T => a
export const typed: Fn = (a) => a
export const LIMIT: i32 = 4
export const TABLE = [1]
const hidden = (): i32 => 1
export function old(): i32 { return 1 }
  export const nested = (): i32 => 1
`;
  assert.deepEqual(exportedConsts(source), [
    { name: "one", generic: false },
    { name: "two", generic: true },
    { name: "typed", generic: false },
  ]);
});

test("reads the module's exported functions, and no other's", () => {
  const dump = `module claim.ts (entry)
function claim(x: i32): i32 -> @claim [exported]
module std/sub/a.ts [package nish]
function no(): i32 -> @no [exported]
module std/a.ts
function mine(): i32 -> @mine [exported]
module std/a.ts [package nish]
function f(a: integer<0, 7>, b: readonly u8[]): u8[] | null -> @f [exported]
function g(): void -> @g
  facts: effect=none
module std/b.ts [package nish]
function h(): i32 -> @h [exported]
`;
  assert.deepEqual(
    [...checkedFunctions(dump, "a.ts")],
    [
      [
        "f",
        { params: ["integer<0, 7>", "readonly u8[]"], returns: "u8[] | null" },
      ],
    ],
  );
  assert.equal(checkedFunctions("", "a.ts").size, 0);
});

test("groups a type, and passes each one prove models", () => {
  for (const type of [
    "i32",
    "u64",
    "boolean",
    "u8[]",
    "readonly u8[]",
    "integer<-8, 7>",
    "void",
  ])
    assert.equal(typeReason(type), null, type);
  assert.equal(typeReason("Kind", new Map([["Kind", "a"]])), null);
  for (const [type, reason] of [
    ["string", "a string"],
    ["f64", "a float"],
    ["(a: i32) => i32", "a function"],
    ["readonly u8[] | null", "`u8[] | null`"],
    ["Point | null", "another `T | null`"],
    ["i32 | string", "another union"],
    ["readonly i32[]", "an array of something other than u8"],
    ["u8[][]", "an array of something other than u8"],
    ["Secret<u8[]>", "a Secret"],
    ["Point", "a class, enum or other named type"],
    ["i32x4", "a class, enum or other named type"],
  ])
    assert.equal(typeReason(type), reason, type);
});

test("groups a blocker by its form, not by its place or name", () => {
  for (const [what, reason] of [
    ["a switch", "a switch"],
    ["`Math.clz32`", "`Math.clz32`"],
    ["`g`, which takes string", "a call that takes a string"],
    [
      "`g`, which returns Point",
      "a call that returns a class, enum or other named type",
    ],
    [
      "a local of type i32[]",
      "a local that is an array of something other than u8",
    ],
    ["`TABLE`", "a constant or function used as a value"],
    ["the property `x`", "a property of an object"],
    ["the property `length`", "the property `length`"],
  ])
    assert.equal(blockerReason(`    ${uses(what)}`), reason, what);
  assert.equal(blockerReason("  a.ts:1:2: something else"), "something else");
});

test("reads a verdict", () => {
  const refused = (text) =>
    readVerdict(`UNSUPPORTED  claim\n${text}\n\n0 of 1\n`, "", 1);
  for (const verdict of ["PROVEN", "TRIVIAL", "BOUNDED", "REFUTED", "UNKNOWN"])
    assert.deepEqual(
      readVerdict(`${verdict}  claim\n`, "", verdict === "PROVEN" ? 0 : 1),
      { is: "accepted" },
    );
  assert.deepEqual(refused(`  ${uses("a switch")}`), {
    is: "refused",
    why: ["a switch"],
  });
  assert.deepEqual(
    refused(
      `  at least these 3:\n    ${uses("a switch")}\n    ${uses("recursion")}\n    ${uses("a switch")}`,
    ),
    { is: "refused", why: ["a switch", "recursion"] },
  );
  // Neither a tool failure nor silence is an answer about the function.
  assert.deepEqual(readVerdict("", "error: no z3\nmore\n", 2), {
    is: "failed",
    why: ["error: no z3"],
  });
  assert.equal(readVerdict("TRIVIAL  claim\n", "", 2).is, "failed");
  assert.equal(readVerdict("UNSUPPORTED  claim\n", "", 2).is, "failed");
  assert.deepEqual(readVerdict("", "", 0), { is: "failed", why: ["exit 0"] });
});

test("finds the enums of integers a claim can import", () => {
  const enums = integerEnums([
    [
      "a/b",
      `export enum Kind {
  Cold,
  Warm = 4,
}
export enum Word { A = "a" }
enum Hidden { A }
export enum Twice { A }
export enum Other { A }
export type Name = string
`,
    ],
    ["c", "enum Twice { B }\nclass Other {\n}\nexport class Point {}\n"],
  ]);
  assert.deepEqual([...enums], [["Kind", "a/b"]]);
});

test("the claim passes its own parameters on", () => {
  const text = claimFor("a/b", {
    name: "f",
    params: ["i32", "readonly u8[]"],
    returns: "i32",
  });
  assert.match(text, /^import \{ f \} from "nish\/a\/b"$/m);
  assert.match(text, /claim = \(p0: i32, p1: readonly u8\[\]\): boolean/);
  assert.match(text, / = f\(p0, p1\)$/m);
});

test("the claim gives a string, imports an enum and calls a void function", () => {
  const text = claimFor(
    "a/b",
    { name: "f", params: ["string", "Kind", "Kind"], returns: "void" },
    new Map([["Kind", "c"]]),
  );
  assert.equal(
    text,
    `import { f } from "nish/a/b"
import { Kind } from "nish/c"

export const claim = (p1: Kind, p2: Kind): boolean => {
  f("text", p1, p2)
  return true
}
`,
  );
});

test("counts a reason as the only one, the first, and at all", () => {
  assert.deepEqual(tally([["a"], ["b", "a"], ["b", "c"], ["a"]]), [
    { reason: "a", only: 2, first: 2, any: 3 },
    { reason: "b", only: 0, first: 2, any: 2 },
    { reason: "c", only: 0, first: 0, any: 1 },
  ]);
  assert.deepEqual(sets([["a", "b"], ["b", "a"], ["a"], ["c"], ["c"]], 2), [
    ["a + b", 2],
    ["c", 2],
  ]);
});

const MODULES = {
  "a.ts": {
    source: `export const reads = (xs: readonly u8[], i: i32): u8 => xs[i]
export const writes = (xs: u8[]): i32 => 1
export const says = (s: f64): string => ""
export const any = <T>(a: T): T => a
export const gone = (): i32 => 1
export const breaks = (): i32 => 1
`,
    dump: `module signatures.ts (entry)
module std/a.ts [package nish]
function reads(xs: readonly u8[], i: i32): u8 -> @reads [exported]
function writes(xs: u8[]): i32 -> @writes [exported]
function says(s: f64): string -> @says [exported]
function breaks(): i32 -> @breaks [exported]
`,
  },
  "sub/b.ts": { source: "export const lost = (): i32 => 1\n", exit: 1 },
  "none.ts": { source: "const x: i32 = 1\n", exit: 1 },
  "c.d.ts": { source: "export const skipped = (): i32 => 1\n" },
};
const SAYS = {
  reads: { out: "TRIVIAL  claim\n", exit: 1 },
  writes: {
    out: `UNSUPPORTED  claim\n  ${uses("a write to an array")}\n`,
    exit: 1,
  },
  breaks: { out: "error: z3 failed\n", exit: 2 },
};

test("writes every function's count, the unmeasured ones included", async () => {
  const r = await inTree(MODULES, SAYS);
  assert.equal(r.code, 0);
  assert.match(r.out, /^1 accepted, 1 refused, 1 not asked, 4 not measured: /);
  assert.match(r.file, /^nish 9\.8\.7, vector 1\.2\.3$/m);
  assert.match(r.file, /^ {5}7 {2}functions exported as a const$/m);
  assert.match(r.file, /^ {7}1 {7}1 {7}1 {2}a write to an array$/m);
  assert.match(r.file, /^ {7}0 {7}1 {7}1 {2}a float$/m);
  assert.match(r.file, /^ {7}0 {7}0 {7}1 {2}a string$/m);
  assert.match(r.file, /^ {5}1 {2}error: z3 failed$/m);
  assert.match(
    r.file,
    /^ {5}1 {2}nish does not compile a program that imports the module\n {10}sub\/b$/m,
  );
  assert.match(r.file, /^ {5}1 {2}it has type parameters/m);
  assert.match(r.file, /^ {5}1 {2}nish lists no function of that name$/m);
  assert.match(r.file, /## Accepted\n\n {2}a: reads\n$/);
  assert.match(r.claim, /reads\(p0, p1\)/);
  assert.match(r.z3, /^Z3 version /);
  // The same checkout gives the same file, whatever finishes first.
  assert.equal((await inTree(MODULES, SAYS)).file, r.file);
});

test("exits 2 and writes nothing when it cannot measure", async () => {
  for (const [over, said] of [
    [{ args: [] }, /^usage: /],
    [{ args: ["--out", "x"] }, /^usage: /],
    [{ args: ["nish", "--out"] }, /^usage: /],
    [{ args: ["nish", "--to", "x"] }, /^usage: /],
    [{ vector: false }, /dist\/vector is not built/],
    [{ nish: false }, /bin\/nish does not run/],
    [{ std: false }, /has no std\//],
  ]) {
    const r = await inTree({}, {}, over);
    assert.equal(r.code, 2, r.out);
    assert.match(r.out, said);
    assert.equal(r.file, "");
  }
});
