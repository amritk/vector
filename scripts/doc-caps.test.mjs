// node --test scripts/doc-caps.test.mjs: drives scripts/doc-caps.mjs as a
// child process over temporary repos and checks its exit status and message.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "doc-caps.mjs",
);
const advice =
  "shorten it in place: simplify, never move text into another file to fit";

/**
 * A temp dir holding `files` ({ path: content }), removed when test `t` ends;
 * `caps` is written as the caps file, verbatim when a string.
 */
const repo = (t, files, caps) => {
  const dir = mkdtempSync(path.join(tmpdir(), "doc-caps-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const all = {
    ...files,
    "scripts/doc-caps.json":
      typeof caps === "string" ? caps : JSON.stringify(caps),
  };
  for (const [f, content] of Object.entries(all)) {
    mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    writeFileSync(path.join(dir, f), content);
  }
  return dir;
};

const git = (dir, ...args) =>
  execFileSync(
    "git",
    [
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@t",
      "-c",
      "commit.gpgsign=false",
      ...args,
    ],
    {
      cwd: dir,
      stdio: "ignore",
    },
  );

/** Commit the dir as it stands and return the commit's SHA. */
const commit = (dir) => {
  git(dir, "init", "-q");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "base");
  return execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: dir,
    encoding: "utf8",
  }).trim();
};

const run = (dir, ...args) =>
  spawnSync(process.execPath, [script, ...args], {
    cwd: dir,
    encoding: "utf8",
  });

const x = (n) => "x".repeat(n);

// [name, files, caps, exit status, the lines stderr must contain]
const CASES = [
  ["under its cap", { "a.md": x(9) }, { "a.md": 10 }, 0, []],
  ["exactly at its cap", { "a.md": x(10) }, { "a.md": 10 }, 0, []],
  [
    "bytes, not characters",
    { "a.md": "é".repeat(6) },
    { "a.md": 10 },
    1,
    ["a.md: 12 bytes, over its cap of 10"],
  ],
  [
    "over its cap",
    { "a.md": x(11), "b.md": x(1) },
    { "a.md": 10, "b.md": 10 },
    1,
    [`a.md: 11 bytes, over its cap of 10; ${advice}`],
  ],
  [
    "a nested file over its cap",
    { "d/e/SKILL.md": x(300) },
    { "d/e/SKILL.md": 256 },
    1,
    ["d/e/SKILL.md: 300 bytes, over its cap of 256"],
  ],
  [
    "a missing file",
    {},
    { "gone.md": 10 },
    1,
    [
      `gone.md: missing, but scripts/doc-caps.json caps it at 10 bytes; ${advice}`,
    ],
  ],
  [
    "a directory, not a file",
    { "d/a.md": "" },
    { d: 10 },
    1,
    ["d: missing, but scripts/doc-caps.json caps it at 10 bytes"],
  ],
  ["malformed JSON", {}, "{ not json", 2, ["is not valid JSON"]],
  ["an array, not an object", {}, "[]", 2, ["must be an object"]],
  [
    "a cap that is not a positive integer",
    { "a.md": "" },
    { "a.md": "10" },
    2,
    ["the cap of a.md must be a positive integer"],
  ],
  ["a zero cap", { "a.md": "" }, { "a.md": 0 }, 2, ["positive integer"]],
];

for (const [name, files, caps, status, lines] of CASES) {
  test(name, (t) => {
    const dir = repo(t, files, caps);
    const r = run(dir);
    assert.equal(r.status, status, r.stderr);
    for (const l of lines) assert.ok(r.stderr.includes(l), r.stderr);
    if (status === 0) assert.equal(r.stderr, "");
  });
}

const files = { "a.md": x(5), "b.md": x(5), "c.md": x(5) };
const baseCaps = { "a.md": 10, "b.md": 10 };

// [name, the head's caps, exit status, the lines stderr must contain]
const BASE_CASES = [
  ["the same caps", baseCaps, 0, []],
  ["a lowered cap", { "a.md": 8, "b.md": 10 }, 0, []],
  ["an added entry", { ...baseCaps, "c.md": 10 }, 0, []],
  [
    "a raised cap",
    { "a.md": 11, "b.md": 10 },
    1,
    ["a.md: its cap was raised from 10 to 11 bytes since", advice],
  ],
  [
    "a removed entry",
    { "a.md": 10 },
    1,
    ["b.md: its cap of 10 bytes at", "was removed", advice],
  ],
  [
    "an entry removed and another added",
    { "a.md": 10, "c.md": 10 },
    1,
    ["b.md: its cap of 10 bytes at"],
  ],
];

for (const [name, headCaps, status, lines] of BASE_CASES) {
  test(`--base: ${name}`, (t) => {
    const dir = repo(t, files, baseCaps);
    const sha = commit(dir);
    writeFileSync(
      path.join(dir, "scripts/doc-caps.json"),
      JSON.stringify(headCaps),
    );
    const r = run(dir, "--base", sha);
    assert.equal(r.status, status, r.stderr);
    for (const l of lines) assert.ok(r.stderr.includes(l), r.stderr);
    if (status === 0) assert.equal(r.stderr, "");
  });
}

const renameFiles = { "a.md": x(5), "b.md": "y\ny\ny\ny\n" };
const mv = (from, to) => (dir) => git(dir, "mv", from, to);
const mvOver = (from, to) => (dir) => git(dir, "mv", "-f", from, to);
const rm = (file) => (dir) => git(dir, "rm", "-q", file);

// [name, base caps, the change committed on top, the head's caps, exit status,
// the lines stderr must contain, and any it must not]
const MOVE_CASES = [
  [
    "a rename that keeps its cap",
    baseCaps,
    mv("b.md", "c.md"),
    { "a.md": 10, "c.md": 10 },
    0,
    [],
  ],
  [
    "a rename that lowers its cap",
    baseCaps,
    mv("b.md", "c.md"),
    { "a.md": 10, "c.md": 9 },
    0,
    [],
  ],
  [
    "a rename into a new directory",
    baseCaps,
    (dir) => {
      mkdirSync(path.join(dir, "d"));
      git(dir, "mv", "b.md", "d/b.md");
    },
    { "a.md": 10, "d/b.md": 10 },
    0,
    [],
  ],
  [
    "two renames",
    baseCaps,
    (dir) => {
      mv("a.md", "e.md")(dir);
      mv("b.md", "f.md")(dir);
    },
    { "e.md": 10, "f.md": 10 },
    0,
    [],
  ],
  [
    "a rename after a modified file",
    baseCaps,
    (dir) => {
      writeFileSync(path.join(dir, "a.md"), x(6));
      mv("b.md", "c.md")(dir);
    },
    { "a.md": 10, "c.md": 10 },
    0,
    [],
  ],
  [
    "a rename whose content also changed",
    baseCaps,
    (dir) => {
      mv("b.md", "c.md")(dir);
      writeFileSync(path.join(dir, "c.md"), "y\ny\ny\nz\n");
      git(dir, "add", "c.md");
    },
    { "a.md": 10, "c.md": 10 },
    0,
    [],
  ],
  [
    "a rename that raises its cap",
    baseCaps,
    mv("b.md", "c.md"),
    { "a.md": 10, "c.md": 11 },
    1,
    ["b.md: renamed to c.md, whose cap of 11 bytes is higher than its 10 at"],
  ],
  [
    "a rename whose new path has no cap",
    baseCaps,
    mv("b.md", "c.md"),
    { "a.md": 10 },
    1,
    ["b.md: renamed to c.md, which has no cap", "was removed", advice],
  ],
  [
    "a rename to a path the base already capped",
    { ...baseCaps, "c.md": 10 },
    mv("b.md", "c.md"),
    { "a.md": 10, "c.md": 10 },
    1,
    ["b.md: renamed to c.md, which was already capped at", "was removed"],
  ],
  ["a file deleted outright", baseCaps, rm("b.md"), { "a.md": 10 }, 0, []],
  [
    "a deletion beside a rename that keeps its cap",
    baseCaps,
    (dir) => {
      rm("a.md")(dir);
      mv("b.md", "c.md")(dir);
    },
    { "c.md": 10 },
    0,
    [],
  ],
  [
    "a deletion beside an entry removed while its file stays",
    baseCaps,
    rm("a.md"),
    {},
    1,
    ["b.md: its cap of 10 bytes at"],
    ["a.md:"],
  ],
  [
    "a modified file whose entry was removed",
    baseCaps,
    (dir) => writeFileSync(path.join(dir, "b.md"), "y\n"),
    { "a.md": 10 },
    1,
    ["b.md: its cap of 10 bytes at"],
  ],
  [
    "an entry removed while its file stays",
    baseCaps,
    () => {},
    { "a.md": 10 },
    1,
    ["b.md: its cap of 10 bytes at", "was removed"],
  ],
  [
    "a rename beside an entry removed without one",
    baseCaps,
    mv("b.md", "c.md"),
    { "c.md": 10 },
    1,
    ["a.md: its cap of 10 bytes at"],
  ],
];

for (const [
  name,
  before,
  change,
  headCaps,
  status,
  lines,
  absent = [],
] of MOVE_CASES) {
  test(`--base: ${name}`, (t) => {
    const dir = repo(t, renameFiles, before);
    const sha = commit(dir);
    change(dir);
    writeFileSync(
      path.join(dir, "scripts/doc-caps.json"),
      JSON.stringify(headCaps),
    );
    commit(dir);
    const r = run(dir, "--base", sha);
    assert.equal(r.status, status, r.stderr);
    for (const l of lines) assert.ok(r.stderr.includes(l), r.stderr);
    if (status === 0) assert.equal(r.stderr, "");
    else assert.ok(!r.stderr.includes("c.md:"), r.stderr);
    for (const l of absent) assert.ok(!r.stderr.includes(l), r.stderr);
  });
}

// [name, the change committed with the removal of b.md's entry, whether b.md is
// then written back to disk or taken off it, uncommitted]
const UNCOMMITTED_CASES = [
  ["deleted in git but still on disk", rm("b.md"), true],
  ["deleted on disk but not in git", () => {}, false],
  [
    "modified in git and deleted only on disk",
    (dir) => writeFileSync(path.join(dir, "b.md"), "y\n"),
    false,
  ],
];

for (const [name, change, onDisk] of UNCOMMITTED_CASES) {
  test(`--base: a file ${name} keeps its cap`, (t) => {
    const dir = repo(t, renameFiles, baseCaps);
    const sha = commit(dir);
    change(dir);
    writeFileSync(
      path.join(dir, "scripts/doc-caps.json"),
      JSON.stringify({ "a.md": 10 }),
    );
    commit(dir);
    if (onDisk) writeFileSync(path.join(dir, "b.md"), "y\n");
    else rmSync(path.join(dir, "b.md"));
    const r = run(dir, "--base", sha);
    assert.equal(r.status, 1, r.stderr);
    assert.ok(r.stderr.includes("b.md: its cap of 10 bytes at"), r.stderr);
  });
}

// Over the 400 bytes below which git never splits a rewrite into two halves.
const long = (word) => `${word} ${word} ${word}\n`.repeat(60);

// [name, the docs at the base with a cap each, other files there, the change,
// the docs whose entry the change removes, exit status, a line stderr must contain]
const PARSE_CASES = [
  [
    "a rename onto a file the base already had",
    ["a.md"],
    { "s.md": "stub\n" },
    mvOver("a.md", "s.md"),
    ["a.md"],
    1,
    "a.md: renamed to s.md, which has no cap",
  ],
  [
    "a rename onto a capped file the base already had",
    ["a.md", "b.md"],
    {},
    mvOver("a.md", "b.md"),
    ["a.md"],
    1,
    "a.md: renamed to b.md, which was already capped at",
  ],
  [
    "a rename onto a longer version of itself",
    ["a.md"],
    { "s.md": `${long("a.md")}more\n` },
    mvOver("a.md", "s.md"),
    ["a.md"],
    1,
    "a.md: renamed to s.md, which has no cap",
  ],
  [
    "a rename onto a shorter version of itself",
    ["a.md"],
    { "s.md": long("a.md").slice(0, -80) },
    mvOver("a.md", "s.md"),
    ["a.md"],
    1,
    "a.md: renamed to s.md, which has no cap",
  ],
  [
    "a deletion beside an edit to a file that shares some of its text",
    ["a.md"],
    { "s.md": long("a.md").slice(0, 400) + long("s.md") },
    (dir) => {
      const shared = long("a.md").slice(0, 400);
      writeFileSync(path.join(dir, "s.md"), `${shared}${long("s.md")}more\n`);
      rm("a.md")(dir);
    },
    ["a.md"],
    0,
    "",
  ],
  [
    "two docs that swapped places",
    ["a.md", "b.md"],
    {},
    (dir) => {
      mv("a.md", "t.md")(dir);
      mv("b.md", "a.md")(dir);
      mv("t.md", "b.md")(dir);
    },
    ["a.md"],
    1,
    "a.md: its cap of 9000 bytes at",
  ],
  [
    "a deletion after a doc copied out and rewritten",
    ["a.md", "z.md"],
    {},
    (dir) => {
      writeFileSync(path.join(dir, "n.md"), long("a.md"));
      writeFileSync(path.join(dir, "a.md"), long("new"));
      rm("z.md")(dir);
    },
    ["z.md"],
    0,
    "",
  ],
  [
    "a deletion right after a modified path that starts with R",
    ["S.md"],
    { "README.md": long("readme") },
    (dir) => {
      writeFileSync(path.join(dir, "README.md"), `${long("readme")}more\n`);
      rm("S.md")(dir);
    },
    ["S.md"],
    0,
    "",
  ],
  [
    "a doc replaced by a dangling link",
    ["a.md"],
    {},
    (dir) => {
      rmSync(path.join(dir, "a.md"));
      symlinkSync("nowhere", path.join(dir, "a.md"));
    },
    ["a.md"],
    1,
    "a.md: its cap of 9000 bytes at",
  ],
];

for (const [name, docs, others, change, gone, status, line] of PARSE_CASES) {
  // With and without the setting that turns off git's own rename detection.
  for (const renames of ["true", "false"]) {
    test(`--base: ${name} (diff.renames=${renames})`, (t) => {
      const files = Object.fromEntries(docs.map((d) => [d, long(d)]));
      const caps = Object.fromEntries(docs.map((d) => [d, 9000]));
      const dir = repo(t, { ...files, ...others }, caps);
      const sha = commit(dir);
      git(dir, "config", "diff.renames", renames);
      change(dir);
      for (const d of gone) delete caps[d];
      writeFileSync(
        path.join(dir, "scripts/doc-caps.json"),
        JSON.stringify(caps),
      );
      commit(dir);
      const r = run(dir, "--base", sha);
      assert.equal(r.status, status, r.stderr);
      if (status === 0) assert.equal(r.stderr, "");
      else assert.ok(r.stderr.includes(line), r.stderr);
    });
  }
}

test("--base: an edited rename past git's rename limit is still a rename", (t) => {
  const dir = repo(
    t,
    { "a.md": "x\nx\nx\nx\n", "b.md": "y\ny\ny\ny\n" },
    baseCaps,
  );
  const sha = commit(dir);
  git(dir, "config", "diff.renameLimit", "1");
  mv("a.md", "e.md")(dir);
  mv("b.md", "f.md")(dir);
  writeFileSync(path.join(dir, "e.md"), "x\nx\nx\nz\n");
  writeFileSync(path.join(dir, "f.md"), "y\ny\ny\nz\n");
  writeFileSync(path.join(dir, "scripts/doc-caps.json"), "{}");
  commit(dir);
  const r = run(dir, "--base", sha);
  assert.equal(r.status, 1, r.stderr);
  assert.ok(r.stderr.includes("a.md: renamed to e.md"), r.stderr);
  assert.ok(r.stderr.includes("b.md: renamed to f.md"), r.stderr);
});

test("--base: a git failure while reading renames exits 2", (t) => {
  const dir = repo(t, renameFiles, baseCaps);
  const sha = commit(dir);
  mv("b.md", "c.md")(dir);
  writeFileSync(
    path.join(dir, "scripts/doc-caps.json"),
    JSON.stringify({ "a.md": 10, "c.md": 10 }),
  );
  commit(dir);
  // Delete HEAD's tree, so the base still names a commit but no diff can be read.
  const tree = execFileSync("git", ["rev-parse", "HEAD^{tree}"], {
    cwd: dir,
    encoding: "utf8",
  }).trim();
  rmSync(path.join(dir, ".git/objects", tree.slice(0, 2), tree.slice(2)));
  const r = run(dir, "--base", sha);
  assert.equal(r.status, 2, r.stderr);
  assert.ok(r.stderr.includes("cannot read the renames"), r.stderr);
});

test("--base: a base without the caps file has no previous caps", (t) => {
  const dir = repo(t, files, baseCaps);
  rmSync(path.join(dir, "scripts/doc-caps.json"));
  const sha = commit(dir);
  writeFileSync(
    path.join(dir, "scripts/doc-caps.json"),
    JSON.stringify(baseCaps),
  );
  const r = run(dir, "--base", sha);
  assert.equal(r.status, 0, r.stderr);
});

test("--base: a base whose caps file is malformed exits 2", (t) => {
  const dir = repo(t, files, "{ not json");
  const sha = commit(dir);
  writeFileSync(
    path.join(dir, "scripts/doc-caps.json"),
    JSON.stringify(baseCaps),
  );
  const r = run(dir, "--base", sha);
  assert.equal(r.status, 2, r.stderr);
  assert.ok(r.stderr.includes(`${sha}:scripts/doc-caps.json`), r.stderr);
});

test("--base: a base that names no commit exits 2", (t) => {
  const dir = repo(t, files, baseCaps);
  commit(dir);
  const r = run(dir, "--base", "0000000000000000000000000000000000000000");
  assert.equal(r.status, 2, r.stderr);
  assert.ok(r.stderr.includes("cannot read the base"), r.stderr);
});

test("--base: outside a git repo the base is unreadable, exit 2", (t) => {
  const dir = repo(t, files, baseCaps);
  const r = run(dir, "--base", "HEAD");
  assert.equal(r.status, 2, r.stderr);
});

// [name, arguments]
const USAGE_CASES = [
  ["--base without a ref", ["--base"]],
  ["an unknown flag", ["--frobnicate"]],
  ["a ref that starts with -", ["--base", "--output=x"]],
];

for (const [name, args] of USAGE_CASES) {
  test(`bad usage: ${name} exits 2`, (t) => {
    const dir = repo(t, files, baseCaps);
    const r = run(dir, ...args);
    assert.equal(r.status, 2, r.stderr);
    assert.ok(r.stderr.includes("usage:"), r.stderr);
  });
}

test("a missing caps file exits 2", (t) => {
  const dir = repo(t, {}, {});
  rmSync(path.join(dir, "scripts/doc-caps.json"));
  const r = run(dir);
  assert.equal(r.status, 2, r.stderr);
});
