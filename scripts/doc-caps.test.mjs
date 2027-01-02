// node --test scripts/doc-caps.test.mjs: drives scripts/doc-caps.mjs as a
// child process over temporary repos and checks its exit status and message.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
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

/** Replace the caps file of a dir that `repo` made. */
const writeCaps = (dir, caps) =>
  writeFileSync(path.join(dir, "scripts/doc-caps.json"), JSON.stringify(caps));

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
    writeCaps(dir, headCaps);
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
    writeCaps(dir, headCaps);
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
    writeCaps(dir, { "a.md": 10 });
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

// `n` different words that start with `word`, `perLine` to a line.
const prose = (word, n = 480, perLine = 8) =>
  Array.from({ length: n }, (_, i) => `${word}${i}`)
    .map((w, i) => w + ((i + 1) % perLine === 0 ? "\n" : " "))
    .join("");

// What a move can do to every line of a doc and leave it the same doc: git,
// which compares whole lines, finds nothing in common.
const EVERY_LINE_EDITS = [
  ["a space before every line", (s) => s.replace(/^/gm, " ")],
  ["lines wrapped shorter", (s) => s.replace(/((?:\S+\s+){5})/g, "$1\n")],
  ["lines wrapped longer", () => prose("doc", 480, 15)],
  ["a word added to every line", (s) => s.replace(/$/gm, " more")],
  ["a word changed in every line", (s) => s.replace(/^\S+/gm, "changed")],
  ["every word put in bold", (s) => s.replace(/\S+/g, "**$&**")],
  ["every line turned into a quoted bullet", (s) => s.replace(/^/gm, "> - ")],
];

// [where the doc goes, whether that file was there before]
const DESTINATIONS = [
  ["a new file", false],
  ["a file the base already had", true],
];

for (const [edit, change] of EVERY_LINE_EDITS) {
  for (const [where, existed] of DESTINATIONS) {
    test(`--base: a move to ${where} with ${edit} keeps the cap`, (t) => {
      const before = { "a.md": prose("doc"), "b.md": prose("other") };
      if (existed) before["m.md"] = prose("stub");
      const dir = repo(t, before, { "a.md": 9000, "b.md": 9000 });
      const sha = commit(dir);
      rm("a.md")(dir);
      writeFileSync(path.join(dir, "m.md"), change(before["a.md"]));
      writeCaps(dir, { "b.md": 9000 });
      commit(dir);
      const r = run(dir, "--base", sha);
      assert.equal(r.status, 1, r.stderr);
      assert.ok(
        r.stderr.includes("a.md: renamed to m.md, which has no cap"),
        r.stderr,
      );
      // The cap may go with the text.
      writeCaps(dir, { "b.md": 9000, "m.md": 9000 });
      commit(dir);
      const kept = run(dir, "--base", sha);
      assert.equal(kept.status, 0, kept.stderr);
    });
  }
}

// a.md is prose("doc", 100), so it has 100 pairs of neighbouring words: each
// word with the one before it, and the first word alone.
// [name, m.md at the base or null for none, m.md after, exit status]
const ALIKE_CASES = [
  ["half of the doc", null, prose("doc", 50), 1],
  ["just under half of the doc", null, prose("doc", 49), 0],
  ["the doc and as much again", null, prose("doc", 100) + prose("new", 100), 1],
  [
    "the doc and more than as much again",
    null,
    prose("doc", 100) + prose("new", 101),
    0,
  ],
  [
    "the doc's words in another order",
    null,
    prose("doc", 100).trim().split(/\s+/).reverse().join(" "),
    0,
  ],
  [
    "one pair of the doc's words over and over",
    null,
    "doc1 doc2 ".repeat(50),
    0,
  ],
  ["unrelated text", null, prose("new", 100), 0],
  [
    "a lookalike, edited elsewhere",
    prose("doc", 80),
    `${prose("doc", 80)}\nmore\n`,
    0,
  ],
  [
    "a lookalike that took the rest of the doc",
    prose("doc", 80),
    prose("doc", 100, 7),
    1,
  ],
  ["a file longer than git shows by default", null, prose("new", 200_000), 0],
];

for (const [name, before, after, status] of ALIKE_CASES) {
  test(`--base: a deletion beside ${name} exits ${status}`, (t) => {
    const docs = { "a.md": prose("doc", 100) };
    if (before !== null) docs["m.md"] = before;
    const dir = repo(t, docs, { "a.md": 9000 });
    const sha = commit(dir);
    rm("a.md")(dir);
    writeFileSync(path.join(dir, "m.md"), after);
    writeCaps(dir, {});
    commit(dir);
    const r = run(dir, "--base", sha);
    assert.equal(r.status, status, r.stderr);
    if (status === 0) assert.equal(r.stderr, "");
    else assert.ok(r.stderr.includes("a.md: renamed to m.md"), r.stderr);
  });
}

test("--base: a doc copied out while it stays is reported once, as not deleted", (t) => {
  const dir = repo(t, { "a.md": prose("doc") }, { "a.md": 9000 });
  const sha = commit(dir);
  writeFileSync(path.join(dir, "n.md"), prose("doc"));
  writeCaps(dir, {});
  commit(dir);
  const r = run(dir, "--base", sha);
  assert.equal(r.status, 1, r.stderr);
  assert.ok(r.stderr.includes("a.md: its cap of 9000 bytes at"), r.stderr);
  assert.ok(!r.stderr.includes("renamed"), r.stderr);
});

test("--base: an empty doc deleted beside a new empty file drops its cap", (t) => {
  const dir = repo(t, { "a.md": "" }, { "a.md": 9000 });
  const sha = commit(dir);
  rm("a.md")(dir);
  writeFileSync(path.join(dir, "n.md"), "");
  writeCaps(dir, {});
  commit(dir);
  const r = run(dir, "--base", sha);
  assert.equal(r.status, 0, r.stderr);
});

test("--base: a moved doc is paired with the file most like it", (t) => {
  const dir = repo(t, { "a.md": prose("doc", 100) }, { "a.md": 9000 });
  const sha = commit(dir);
  rm("a.md")(dir);
  writeFileSync(path.join(dir, "l.md"), prose("doc", 60));
  writeFileSync(path.join(dir, "m.md"), prose("doc", 90));
  writeFileSync(path.join(dir, "n.md"), prose("doc", 70));
  writeCaps(dir, { "m.md": 9000 });
  commit(dir);
  const r = run(dir, "--base", sha);
  assert.equal(r.status, 0, r.stderr);
});

/** Add a submodule, not checked out, at `file`, pinned to a commit of 40 times `digit`. */
const addSubmodule = (dir, file, digit) => {
  mkdirSync(path.join(dir, file));
  const entry = `160000,${digit.repeat(40)},${file}`;
  git(dir, "update-index", "--add", "--cacheinfo", entry);
};

/** The path in `dir` of a file whose name holds a byte that is not UTF-8. */
const notUtf8 = (dir) =>
  Buffer.concat([Buffer.from(`${dir}/n`), Buffer.of(0xff), Buffer.from(".md")]);

// [name, the docs at the base with a cap each, other files there, the change,
// the docs whose entry the change removes, exit status, a line stderr must contain]
const LONG_DOC_CASES = [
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
      appendFileSync(path.join(dir, "s.md"), "more\n");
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
      appendFileSync(path.join(dir, "README.md"), "more\n");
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
  [
    "a deletion beside an added submodule",
    ["a.md"],
    {},
    (dir) => {
      addSubmodule(dir, "sub", "1");
      rm("a.md")(dir);
    },
    ["a.md"],
    0,
    "",
  ],
  [
    "a deletion beside a file replaced by a submodule",
    ["a.md"],
    { sub: long("a.md") },
    (dir) => {
      git(dir, "rm", "-q", "sub");
      addSubmodule(dir, "sub", "1");
      rm("a.md")(dir);
    },
    ["a.md"],
    0,
    "",
  ],
  [
    "a deletion beside an added file whose name is not UTF-8",
    ["a.md"],
    {},
    (dir) => {
      writeFileSync(notUtf8(dir), long("other"));
      rm("a.md")(dir);
    },
    ["a.md"],
    0,
    "",
  ],
  [
    "a rename to a name that is not UTF-8",
    ["a.md"],
    {},
    (dir) => {
      renameSync(path.join(dir, "a.md"), notUtf8(dir));
    },
    ["a.md"],
    1,
    "a.md: renamed to n\ufffd.md, which has no cap",
  ],
  [
    "a deletion beside two added copies, which names the first",
    ["a.md"],
    {},
    (dir) => {
      writeFileSync(path.join(dir, "c.md"), long("a.md"));
      writeFileSync(path.join(dir, "b.md"), long("a.md"));
      rm("a.md")(dir);
    },
    ["a.md"],
    1,
    "a.md: renamed to b.md, which has no cap",
  ],
  [
    "a deletion beside an added and a changed copy, which names the added",
    ["a.md"],
    { "b.md": "stub\n" },
    (dir) => {
      writeFileSync(path.join(dir, "b.md"), long("a.md"));
      writeFileSync(path.join(dir, "c.md"), long("a.md"));
      rm("a.md")(dir);
    },
    ["a.md"],
    1,
    "a.md: renamed to c.md, which has no cap",
  ],
  [
    "a deletion beside a copy the base already had",
    ["a.md"],
    { "b.md": long("a.md") },
    (dir) => {
      appendFileSync(path.join(dir, "b.md"), "more\n");
      rm("a.md")(dir);
    },
    ["a.md"],
    0,
    "",
  ],
];

for (const [name, docs, others, change, gone, status, line] of LONG_DOC_CASES) {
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
      writeCaps(dir, caps);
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
  writeCaps(dir, {});
  commit(dir);
  const r = run(dir, "--base", sha);
  assert.equal(r.status, 1, r.stderr);
  assert.ok(r.stderr.includes("a.md: renamed to e.md"), r.stderr);
  assert.ok(r.stderr.includes("b.md: renamed to f.md"), r.stderr);
});

test("--base: a git failure while reading the changes exits 2", (t) => {
  const dir = repo(t, renameFiles, baseCaps);
  const sha = commit(dir);
  mv("b.md", "c.md")(dir);
  writeCaps(dir, { "a.md": 10, "c.md": 10 });
  commit(dir);
  // Delete HEAD's tree, so the base still names a commit but no diff can be read.
  const tree = execFileSync("git", ["rev-parse", "HEAD^{tree}"], {
    cwd: dir,
    encoding: "utf8",
  }).trim();
  rmSync(path.join(dir, ".git/objects", tree.slice(0, 2), tree.slice(2)));
  const r = run(dir, "--base", sha);
  assert.equal(r.status, 2, r.stderr);
  assert.ok(r.stderr.includes("cannot read the changes"), r.stderr);
});

test("--base: a base without the caps file has no previous caps", (t) => {
  const dir = repo(t, files, baseCaps);
  rmSync(path.join(dir, "scripts/doc-caps.json"));
  const sha = commit(dir);
  writeCaps(dir, baseCaps);
  const r = run(dir, "--base", sha);
  assert.equal(r.status, 0, r.stderr);
});

test("--base: a base whose caps file is malformed exits 2", (t) => {
  const dir = repo(t, files, "{ not json");
  const sha = commit(dir);
  writeCaps(dir, baseCaps);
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
