#!/usr/bin/env node
// Counts how much of nish's standard library `vector prove` can read, and what
// stands in the way of the rest. Run by hand, before and after a change that
// teaches prove a new form:
//
//   npm run build
//   node scripts/prove-census.mjs <nish checkout> [--out <file>]
//
// <nish checkout> is any folder with bin/nish and std/ in it: a release that
// was unpacked, or a checkout that was built. The counts go to
// scripts/prove-census.txt, or to --out.
//
// Each function std/ exports as a `const` gets a claim that calls it with the
// claim's own parameters, and a literal for each string, which a claim cannot
// take. Class methods are not counted. A function whose
// signature has a type prove does not model is counted by those types and goes
// no further: no claim can be written for it.
//
// The census asks what prove can read, not what it can prove, so z3 is
// replaced by a stub that answers `unsat` to everything. That makes every
// accepted claim TRIVIAL, quickly; it also means no verdict here says anything
// about nish. Nothing is compiled or run.
//
// Exits 0 when the counts were written, and 2 when they could not be: bad
// usage, no dist/vector, or no nish that answers.

import { execFile } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const USAGE =
  "usage: node scripts/prove-census.mjs <nish checkout> [--out <file>]";

/** Answers `unsat` to each question of a query, which vector names with an echo. */
const STUB_Z3 = `#!/usr/bin/env node
const { readFileSync } = require("node:fs");
const args = process.argv.slice(2);
if (args.includes("--version")) {
  console.log("Z3 version 4.16.0 - 64 bit");
} else {
  const file = args.find((a) => !a.startsWith("-"));
  for (const m of readFileSync(file ?? 0, "utf8").matchAll(/\\(echo "([^"]*)"\\)/g))
    console.log(m[1] + "\\nunsat");
}
`;

/** The parts of a list of parameters or types, split at the commas outside any bracket. */
export const splitTop = (text) => {
  const parts = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if ("<({[".includes(c)) depth++;
    else if (")}]".includes(c) || (c === ">" && text[i - 1] !== "=")) depth--;
    else if (c === "," && depth === 0) {
      parts.push(text.slice(from, i).trim());
      from = i + 1;
    }
  }
  const last = text.slice(from).trim();
  return last === "" ? parts : [...parts, last];
};

/** Every function a module's source exports as a `const`, and whether it has type parameters. */
export const exportedConsts = (source) =>
  [
    ...source.matchAll(
      /^export const (\w+)\s*(?::[^=]*)?=\s*(?:async\s*)?(<[^>]*>)?\(/gm,
    ),
  ].map((m) => ({ name: m[1], generic: m[2] !== undefined }));

/**
 * The functions std/`file` exports, from the `nish --emit-checked` dump of a
 * program that imports it: name to its parameter types and result.
 */
export const checkedFunctions = (dump, file) => {
  const module =
    dump
      .split(/^module /m)
      .find((m) => m.startsWith(`std/${file} [package nish]\n`)) ?? "";
  const found = new Map();
  for (const m of module.matchAll(
    /^function (\w+)\((.*)\): (.*?) -> @\S+ \[exported/gm,
  ))
    found.set(m[1], {
      params: splitTop(m[2]).map((p) => p.slice(p.indexOf(": ") + 2)),
      returns: m[3],
    });
  return found;
};

const MODELLED =
  /^(i32|i64|u8|u16|u32|u64|boolean|void|(readonly )?u8\[\]|integer<-?\d+, -?\d+>)$/;

/**
 * The enums of integers std/ exports, by name, with the module to import each
 * from. A name that two modules declare is left out: a signature does not say
 * which of them it means.
 */
export const integerEnums = (sources) => {
  const declared = new Map();
  const found = new Map();
  for (const [module, source] of sources)
    for (const m of source.matchAll(
      /^(export )?(enum|class|interface|type) (\w+)(?:[^{\n]*\{([^}]*)\})?/gm,
    )) {
      declared.set(m[3], (declared.get(m[3]) ?? 0) + 1);
      if (m[1] && m[2] === "enum" && !/=\s*["'`]/.test(m[4] ?? ""))
        found.set(m[3], module);
    }
  return new Map([...found].filter(([name]) => declared.get(name) === 1));
};

/** What a signature's type is counted as; null when a claim can call with it. */
export const typeReason = (type, enums = new Map()) => {
  if (MODELLED.test(type) || enums.has(type)) return null;
  const bare = type.replace(/^readonly /, "");
  if (bare === "string") return "a string";
  if (/^(f32|f64|number)$/.test(bare)) return "a float";
  if (bare.includes("=>")) return "a function";
  if (/ \| null$/.test(bare))
    return MODELLED.test(bare.replace(/ \| null$/, ""))
      ? `\`${bare}\``
      : "another `T | null`";
  if (bare.includes(" | ")) return "another union";
  if (bare.endsWith("[]")) return "an array of something other than u8";
  if (bare.startsWith("Secret<")) return "a Secret";
  return "a class, enum or other named type";
};

/**
 * What a blocker prove printed is counted as: its form, without the place it
 * is at, the function it is in, or the name of what is called.
 */
export const blockerReason = (line) => {
  const uses = / uses (.*), which vector cannot model yet$/.exec(line);
  if (uses === null) return line.replace(/^\s*(\S+:\d+:\d+: )?/, "");
  const called = /^`[^`]+`, which (takes|returns) (.*)$/.exec(uses[1]);
  if (called !== null)
    return `a call that ${called[1]} ${typeReason(called[2]) ?? called[2]}`;
  const local = /^a local of type (.*)$/.exec(uses[1]);
  if (local !== null)
    return `a local that is ${typeReason(local[1]) ?? local[1]}`;
  if (/^`\w+`$/.test(uses[1])) return "a constant or function used as a value";
  if (/^the property `(?!length`)/.test(uses[1]))
    return "a property of an object";
  return uses[1];
};

/**
 * What `vector prove` said of one claim: "accepted" when it reached a verdict,
 * "refused" with every blocker's reason, first blocker first and each once, or
 * "failed" with what it printed.
 */
export const readVerdict = (stdout, stderr, code) => {
  if (/^UNSUPPORTED /m.test(stdout) && code === 1) {
    const lines = stdout.split("\n").slice(1);
    const listed = /^ {2}at least these \d+:$/.test(lines[0]);
    const told = listed
      ? lines.slice(1).filter((l) => l.startsWith("    "))
      : lines.slice(0, 1);
    return { is: "refused", why: [...new Set(told.map(blockerReason))] };
  }
  if (code === 0 || code === 1) {
    if (/^(PROVEN|BOUNDED|REFUTED|TRIVIAL|UNKNOWN) /m.test(stdout))
      return { is: "accepted" };
  }
  const said = `${stderr}${stdout}`.trim().split("\n")[0];
  return { is: "failed", why: [said || `exit ${code}`] };
};

/** The claim that calls a function with the claim's own parameters, and a literal for each string. */
export const claimFor = (
  module,
  { name, params, returns },
  enums = new Map(),
) => {
  const taken = params.flatMap((t, i) =>
    t === "string" ? [] : [`p${i}: ${t}`],
  );
  const given = params.map((t, i) => (t === "string" ? '"text"' : `p${i}`));
  const imports = [...new Set(params)]
    .filter((t) => enums.has(t))
    .map((t) => `import { ${t} } from "nish/${enums.get(t)}"\n`);
  return `import { ${name} } from "nish/${module}"
${imports.join("")}
export const claim = (${taken.join(", ")}): boolean => {
  ${returns === "void" ? "" : "const _r = "}${name}(${given.join(", ")})
  return true
}
`;
};

/** A program that imports `name` from a module, for nish to list what the module exports. */
export const signaturesFor = (module, name) =>
  `import { ${name} } from "nish/${module}"

export const claim = (x: i32): i32 => x
`;

/**
 * Counts each reason over `lists`, one list of reasons per function: as the
 * only one, as the first, and at all. Most often the only one comes first.
 */
export const tally = (lists) => {
  const rows = new Map();
  for (const list of lists)
    for (const [i, reason] of list.entries()) {
      const row = rows.get(reason) ?? { reason, only: 0, first: 0, any: 0 };
      if (list.length === 1) row.only++;
      if (i === 0) row.first++;
      row.any++;
      rows.set(reason, row);
    }
  return [...rows.values()].sort(
    (a, b) =>
      b.only - a.only ||
      b.first - a.first ||
      b.any - a.any ||
      (a.reason < b.reason ? -1 : 1),
  );
};

const table = (rows) => [
  "    only   first     any  reason",
  ...rows.map(
    (r) =>
      `${[r.only, r.first, r.any].map((n) => String(n).padStart(8)).join("")}  ${r.reason}`,
  ),
];

/** How many functions share each whole set of reasons, for the sets at least `least` of them do. */
export const sets = (lists, least) => {
  const counts = new Map();
  for (const list of lists) {
    const key = [...list].sort().join(" + ");
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, n]) => n >= least)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
};

/** The results file. The same functions and answers always give the same text. */
export const report = (nishVersion, vectorVersion, fns) => {
  const of = (is) => fns.filter((f) => f.is === is);
  const names = (list) => list.map((f) => `${f.module}: ${f.name}`).sort();
  const accepted = of("accepted");
  const refused = of("refused");
  const typed = of("signature");
  const lost = of("failed");
  const why = new Map();
  for (const f of lost) why.set(f.why[0], [...(why.get(f.why[0]) ?? []), f]);
  return `${[
    "What `vector prove` can read of nish's std/.",
    "Written by scripts/prove-census.mjs; do not edit.",
    "",
    `nish ${nishVersion}, vector ${vectorVersion}`,
    "",
    `${String(fns.length).padStart(6)}  functions exported as a const`,
    `${String(accepted.length).padStart(6)}  accepted: prove can read the function and all it calls`,
    `${String(refused.length).padStart(6)}  refused: a type or form in its code has no model`,
    `${String(typed.length).padStart(6)}  not asked: a type in its signature has no model`,
    `${String(lost.length).padStart(6)}  not measured`,
    "",
    "In each table, `only` counts the functions where that reason is the only",
    "one found, `first` those where prove meets it first, and `any` all where it",
    "was found. prove lists at least the blockers there are, not always all, so",
    "`only` is the most that removing one reason could open. The sets below",
    "count the functions that share every reason.",
    "",
    "## Refused",
    "",
    ...table(tally(refused.map((f) => f.why))),
    "",
    "The sets of reasons that three functions or more share: a feature opens a",
    "function when it removes its whole set.",
    "",
    ...sets(
      refused.map((f) => f.why),
      3,
    ).map(([set, n]) => `${String(n).padStart(8)}  ${set}`),
    "",
    "## Not asked, by the types in the signature",
    "",
    ...table(tally(typed.map((f) => f.why))),
    "",
    "## Not measured",
    "",
    ...[...why.entries()]
      .sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1))
      .flatMap(([reason, list]) => [
        `${String(list.length).padStart(6)}  ${reason}`,
        ...[...new Set(list.map((f) => f.module))].map((m) => `          ${m}`),
      ]),
    "",
    "## Accepted",
    "",
    ...names(accepted).map((n) => `  ${n}`),
  ].join("\n")}\n`;
};

/** Every module file under `dir`, as a path from it, sorted. */
const modulesIn = (dir) =>
  readdirSync(dir, { recursive: true })
    .map((f) => String(f).replaceAll("\\", "/"))
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".d.ts"))
    .sort();

const run = (file, args, env = {}) =>
  new Promise((done) => {
    execFile(
      file,
      args,
      {
        maxBuffer: 1 << 28,
        timeout: 60000,
        env: { ...process.env, ...env },
      },
      (error, stdout, stderr) =>
        done({
          code: error === null ? 0 : (error.code ?? "stopped after 60 s"),
          stdout,
          stderr,
        }),
    );
  });

/** Runs `each` over `items`, as many at a time as there are processors. */
const inParallel = async (items, each) => {
  const left = items.entries();
  await Promise.all(
    Array.from({ length: availableParallelism() }, async () => {
      for (const [i, item] of left) await each(item, i);
    }),
  );
};

/** Runs the census over `checkout`, with the vector built in `root`. */
export const census = async (checkout, root, scratch) => {
  const nish = join(checkout, "bin/nish");
  const vector = join(root, "dist/vector");
  const std = join(checkout, "std");
  const z3 = join(scratch, "z3");
  writeFileSync(z3, STUB_Z3, { mode: 0o755 });
  const tidy = (text) =>
    text.replaceAll(`${checkout}/`, "").replaceAll(`${scratch}/`, "");

  const files = modulesIn(std);
  const byFile = new Map();
  const enums = integerEnums(
    files.map((f) => [f.slice(0, -3), readFileSync(join(std, f), "utf8")]),
  );
  await inParallel(files, async (file) => {
    const module = file.slice(0, -3);
    const consts = exportedConsts(readFileSync(join(std, file), "utf8"));
    if (consts.length === 0) return;
    // Read through an import, as a claim reads it: nish then lists every
    // function of the module, and does not hold the module to the no-panic rule.
    const entry = join(scratch, `signatures${files.indexOf(file)}.ts`);
    writeFileSync(entry, signaturesFor(module, consts[0].name));
    const dump = await run(nish, [entry, "--emit-checked"]);
    const checked = checkedFunctions(dump.stdout, file);
    byFile.set(
      file,
      consts.map(({ name, generic }) => {
        const fn = checked.get(name);
        if (dump.code !== 0)
          return {
            module,
            name,
            is: "failed",
            why: ["nish does not compile a program that imports the module"],
          };
        if (fn === undefined)
          return {
            module,
            name,
            is: "failed",
            why: [
              generic
                ? "it has type parameters, so nish has no code for it until a call gives them"
                : "nish lists no function of that name",
            ],
          };
        const types = [
          ...fn.params.filter((t) => t !== "string"),
          fn.returns,
        ].map((t) => typeReason(t, enums));
        const why = [...new Set(types.filter((t) => t !== null))];
        return why.length > 0
          ? { module, name, is: "signature", why }
          : { module, name, is: "asked", ...fn };
      }),
    );
  });

  const fns = files.flatMap((f) => byFile.get(f) ?? []);
  await inParallel(
    fns.filter((f) => f.is === "asked"),
    async (fn, i) => {
      const claim = join(scratch, `claim${i}.ts`);
      writeFileSync(claim, claimFor(fn.module, fn, enums));
      const said = await run(vector, ["prove", claim, "--nish", nish], {
        VECTOR_Z3: z3,
      });
      Object.assign(
        fn,
        readVerdict(tidy(said.stdout), tidy(said.stderr), said.code),
      );
    },
  );
  return fns;
};

/** Runs the command line `args` in `root`. Returns what the process exits with. */
export const main = async (args, root, log = console.log) => {
  const [checkout, flag, out] = args;
  if (
    checkout === undefined ||
    checkout.startsWith("-") ||
    (args.length !== 1 && (args.length !== 3 || flag !== "--out"))
  ) {
    log(USAGE);
    return 2;
  }
  const from = resolve(checkout);
  const vector = join(root, "dist/vector");
  if (!existsSync(vector)) {
    log("prove-census: dist/vector is not built: run npm run build");
    return 2;
  }
  if (!existsSync(join(from, "std"))) {
    log(`prove-census: ${checkout} has no std/`);
    return 2;
  }
  const nishSaid = await run(join(from, "bin/nish"), ["--version"]);
  const nishVersion = /^nish (\S+)/.exec(nishSaid.stdout)?.[1];
  if (nishVersion === undefined) {
    log(`prove-census: ${checkout}/bin/nish does not run`);
    return 2;
  }
  const vectorVersion = JSON.parse(
    readFileSync(join(root, "package.json"), "utf8"),
  ).version;
  const scratch = mkdtempSync(join(tmpdir(), "prove-census-"));
  try {
    const fns = await census(from, root, scratch);
    const file = out ?? join(root, "scripts/prove-census.txt");
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, report(nishVersion, vectorVersion, fns));
    const count = (is) => fns.filter((f) => f.is === is).length;
    log(
      `${count("accepted")} accepted, ${count("refused")} refused, ${count("signature")} not asked, ${count("failed")} not measured: ${file}`,
    );
    return 0;
  } finally {
    rmSync(scratch, { recursive: true });
  }
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL("..", import.meta.url));
  process.exitCode = await main(process.argv.slice(2), root);
}
