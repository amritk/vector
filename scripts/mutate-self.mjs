#!/usr/bin/env node
// Mutation-tests vector's own modules: for each of vector's own contracts (a
// contracts/*.json whose target.module is vector/<path>), runs
//
//   vector spec mutate <contract> --package vector=src --nish-root .nish --base <ref>
//
// which plants small bugs in the lines the change adds to src/<path>.ts and
// runs the contract's test against each. A mutant the test passes is behaviour
// the spec does not pin down: tighten the spec, or allow the line there with a
// reason (allowSurvivors) when the mutant behaves the same.
//
//   node scripts/mutate-self.mjs [--base <ref>]    (default origin/main)
//
// mutate refuses a change with nothing to mutate ("no mutants: ..."), since it
// is asked about one module. Most changes here touch no such module, so that
// alone passes, as "skipped". So does a change to the module that stays outside
// the code the contract's functions reach: mutate names it, and no test of the
// spec could notice a bug there. This exits 1 when mutate refuses anything
// else, and 2 when it cannot run (no dist/vector, no contract of vector's own,
// a tool failure).

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** The contracts under `root` whose module is vector's own, sorted. */
export const ownContracts = (root) => {
  const dir = join(root, "contracts");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => `contracts/${f}`)
    .filter((f) =>
      JSON.parse(
        readFileSync(join(root, f), "utf8"),
      ).target?.module?.startsWith("vector/"),
    );
};

/**
 * What one `spec mutate --format json` run says: "ok", "skipped" (nothing to
 * mutate, for the reason in its report), "refused", or "broken" when it did
 * not finish or print a report.
 */
export const classify = (status, stdout) => {
  if (status !== 0 && status !== 1) return { verdict: "broken" };
  let report;
  try {
    report = JSON.parse(stdout);
  } catch {
    return { verdict: "broken" };
  }
  if (!Array.isArray(report?.problems) || report.ok !== (status === 0))
    return { verdict: "broken" };
  if (status === 0) return { verdict: "ok", report };
  const skipped =
    report.problems.length > 0 &&
    report.problems.every((p) => p.startsWith("no mutants: "));
  return { verdict: skipped ? "skipped" : "refused", report };
};

/** Runs the check in `root`, and returns its exit code. */
export const main = (args, root, log = console.log) => {
  let base = "origin/main";
  if (args.length > 0) {
    if (args.length !== 2 || args[0] !== "--base" || args[1] === "") {
      log("usage: node scripts/mutate-self.mjs [--base <ref>]");
      return 2;
    }
    base = args[1];
  }
  const vector = join(root, "dist/vector");
  if (!existsSync(vector)) {
    log("no dist/vector: run npm run build");
    return 2;
  }
  const contracts = ownContracts(root);
  if (contracts.length === 0) {
    log("no contracts/*.json for a vector/ module");
    return 2;
  }
  let code = 0;
  for (const contract of contracts) {
    const run = spawnSync(
      vector,
      [
        ...["spec", "mutate", contract, "--package", "vector=src"],
        ...["--nish-root", ".nish", "--base", base],
        ...["--jobs", String(availableParallelism()), "--format", "json"],
      ],
      { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 },
    );
    const { verdict, report } = classify(run.status, run.stdout);
    log(`${verdict.padEnd(9)} ${contract}`);
    if (verdict === "broken") {
      log(run.error?.message ?? `${run.stdout}${run.stderr}`);
      code = 2;
      continue;
    }
    for (const i of report.items) log(`  ${i}`);
    for (const n of report.notes) log(`  note: ${n}`);
    for (const p of report.problems)
      log(verdict === "skipped" ? `  ${p}` : `  FAIL  ${p}`);
    if (verdict === "refused") code = Math.max(code, 1);
  }
  return code;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL("..", import.meta.url));
  process.exitCode = main(process.argv.slice(2), root);
}
