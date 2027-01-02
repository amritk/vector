// Cap the size of the docs an agent reads, in bytes.
//
//   node scripts/doc-caps.mjs             exit 1 if a file in scripts/doc-caps.json
//                                         is missing or over its cap
//   node scripts/doc-caps.mjs --base REF  also exit 1 if a cap is higher than in
//                                         REF's scripts/doc-caps.json, or an entry
//                                         REF lists was removed while its file
//                                         lives on, here or under a new name
//
// Caps only ratchet down: adding an entry or lowering a cap is fine. A REF
// entry may leave only with its file: HEAD and the disk no longer have it, and
// its text did not move. Text that moved takes its cap along, to a path that
// REF did not cap and the current caps cap no higher. A REF without the caps
// file has no previous caps, so anything passes against it.
//
// The text moved when a file added or changed since REF is at least half the
// same text, and more so than it was at REF. What is measured is the pairs of
// neighbouring words the two share, out of all those in the longer one; spaces,
// line breaks and punctuation do not count. So a doc that is more than half
// rewritten, more than doubled, or cut into pieces of under half each on its
// way to a new path reads as deleted, and its cap may go. An identical copy
// that was there before the change took no text from the doc, so it is not where
// the doc moved. A submodule has no text to compare.
//
// Exit 2 on a malformed caps file (here or at REF), a REF that names no commit,
// a git failure while reading that diff, or bad usage, which includes a REF
// that starts with "-". Paths are relative to the current directory, the repo's
// root.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";

const capsFile = "scripts/doc-caps.json";
const advice =
  "shorten it in place: simplify, never move text into another file to fit";

const fail = (code, message) => {
  console.error(`doc-caps: ${message}`);
  process.exit(code);
};

/** The caps in `text`, or exit 2 naming `where` when it is not `{ path: bytes }`. */
const parseCaps = (text, where) => {
  let caps;
  try {
    caps = JSON.parse(text);
  } catch (e) {
    fail(2, `${where} is not valid JSON: ${e.message}`);
  }
  if (caps === null || typeof caps !== "object" || Array.isArray(caps)) {
    fail(2, `${where} must be an object mapping a path to its cap in bytes`);
  }
  for (const [file, cap] of Object.entries(caps)) {
    if (!Number.isSafeInteger(cap) || cap <= 0) {
      fail(2, `${where}: the cap of ${file} must be a positive integer`);
    }
  }
  return caps;
};

const git = (...args) =>
  execFileSync("git", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    // The default of 1 MiB is less than a spec's XML, which may be read here.
    maxBuffer: Number.POSITIVE_INFINITY,
  });

/** REF's copy of the caps file, "" when REF has none; exit 2 when REF names no commit. */
const capsAt = (ref) => {
  try {
    git("rev-parse", "--verify", "--quiet", `${ref}^{commit}`);
  } catch {
    fail(2, `cannot read the base ${ref}: it names no commit`);
  }
  try {
    git("cat-file", "-e", `${ref}:${capsFile}`);
  } catch {
    return "";
  }
  try {
    return git("show", `${ref}:${capsFile}`);
  } catch {
    fail(2, `cannot read ${capsFile} at the base ${ref}`);
  }
};

/**
 * What changed between REF and HEAD: each path with its text on either side, as
 * `{ mode, blob }`, and git's status letter; exit 2 when git fails. A file is
 * read by its blob, as a path that is not UTF-8 does not survive decoding.
 */
const changesSince = (ref) => {
  let out;
  try {
    out = git(
      ...["diff", "--raw", "--no-abbrev", "-z", "--no-renames"],
      ...[ref, "HEAD", "--"],
    );
  } catch {
    fail(2, `cannot read the changes between the base ${ref} and HEAD`);
  }
  const changes = [];
  const fields = out.split("\0");
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const [oldMode, mode, oldBlob, blob, status] = fields[i]
      .slice(1)
      .split(" ");
    changes.push({
      file: fields[i + 1],
      status,
      before: { mode: oldMode, blob: oldBlob },
      after: { mode, blob },
    });
  }
  return changes;
};

/** The text of one side of a change to `file`; a submodule (mode 160000) has none. */
const textOf = (file, { mode, blob }) => {
  if (mode === "160000") return "";
  try {
    return git("cat-file", "blob", blob);
  } catch {
    fail(2, `cannot read ${file} (${blob})`);
  }
};

/** How often each pair of neighbouring words is in `text`, and how many there are. */
const wordPairs = (text) => {
  const counts = new Map();
  const words = text.match(/[\p{L}\p{N}]+/gu) ?? [];
  let previous = "";
  for (const word of words) {
    const pair = `${previous} ${word}`;
    counts.set(pair, (counts.get(pair) ?? 0) + 1);
    previous = word;
  }
  return { counts, total: words.length };
};

/** How much of the longer text's word pairs the two share, from 0 to 1. */
const alike = (a, b) => {
  let shared = 0;
  for (const [pair, n] of a.counts) {
    shared += Math.min(n, b.counts.get(pair) ?? 0);
  }
  return shared / Math.max(a.total, b.total, 1);
};

/** The path that the file `gone` deleted has its text at now, or undefined. */
const movedTo = (gone, changes) => {
  const doc = wordPairs(textOf(gone.file, gone.before));
  let best = 0;
  let to;
  // Of files equally like the doc, the first wins, an added one before a changed.
  const candidates = [
    ...changes.filter((c) => c.status === "A"),
    ...changes.filter((c) => c.status !== "A" && c.status !== "D"),
  ];
  for (const { file, status, before, after } of candidates) {
    const now = alike(doc, wordPairs(textOf(file, after)));
    if (now < 0.5 || now <= best) continue;
    // A file that was as much like the doc at REF took no text from it.
    if (status !== "A" && now <= alike(doc, wordPairs(textOf(file, before)))) {
      continue;
    }
    best = now;
    to = file;
  }
  return to;
};

const args = process.argv.slice(2);
let base = null;
if (
  args.length === 2 &&
  args[0] === "--base" &&
  args[1] !== "" &&
  !args[1].startsWith("-")
) {
  base = args[1];
} else if (args.length !== 0) {
  fail(2, "usage: node scripts/doc-caps.mjs [--base REF]");
}

let text;
try {
  text = readFileSync(capsFile, "utf8");
} catch (e) {
  fail(2, `cannot read ${capsFile}: ${e.message}`);
}
const caps = parseCaps(text, capsFile);

const problems = [];
for (const [file, cap] of Object.entries(caps)) {
  let size;
  try {
    const st = statSync(file);
    if (!st.isFile()) throw new Error("not a file");
    size = st.size;
  } catch {
    problems.push(
      `${file}: missing, but ${capsFile} caps it at ${cap} bytes; ${advice}`,
    );
    continue;
  }
  if (size > cap) {
    problems.push(`${file}: ${size} bytes, over its cap of ${cap}; ${advice}`);
  }
}

if (base !== null) {
  const baseText = capsAt(base);
  const baseCaps =
    baseText === "" ? {} : parseCaps(baseText, `${base}:${capsFile}`);
  let changes = null;
  for (const [file, was] of Object.entries(baseCaps)) {
    if (!Object.hasOwn(caps, file)) {
      changes ??= changesSince(base);
      const gone = changes.find((c) => c.file === file && c.status === "D");
      if (existsSync(file) || gone === undefined) {
        problems.push(
          `${file}: its cap of ${was} bytes at ${base} was removed, but the file was not deleted since; a cap goes only with its file, ${advice}`,
        );
        continue;
      }
      const to = movedTo(gone, changes);
      if (to === undefined) continue; // Deleted, with its cap.
      if (Object.hasOwn(baseCaps, to)) {
        problems.push(
          `${file}: renamed to ${to}, which was already capped at ${base}, so its cap of ${was} bytes was removed; caps are never dropped, ${advice}`,
        );
      } else if (!Object.hasOwn(caps, to)) {
        problems.push(
          `${file}: renamed to ${to}, which has no cap, so its cap of ${was} bytes at ${base} was removed; caps are never dropped, ${advice}`,
        );
      } else if (caps[to] > was) {
        problems.push(
          `${file}: renamed to ${to}, whose cap of ${caps[to]} bytes is higher than its ${was} at ${base}; caps only go down, ${advice}`,
        );
      }
    } else if (caps[file] > was) {
      problems.push(
        `${file}: its cap was raised from ${was} to ${caps[file]} bytes since ${base}; caps only go down, ${advice}`,
      );
    }
  }
}

for (const p of problems) console.error(`doc-caps: ${p}`);
process.exit(problems.length > 0 ? 1 : 0);
