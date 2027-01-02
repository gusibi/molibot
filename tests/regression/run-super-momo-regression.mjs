#!/usr/bin/env node
/**
 * Runs the curated SuperMomo incident regression set.
 *
 * - Validates that every test title in the manifest still exists in its file.
 * - Runs only the listed tests per file via Node's test-name pattern.
 * - Fails on missing/moved cases, test failures, skipped tests or count drift.
 *
 * Usage: node tests/regression/run-super-momo-regression.mjs
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SUPER_MOMO_REGRESSION_CASES } from "./super-momo-cases.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function fail(message) {
  console.error(`[super-momo-regression] ${message}`);
  process.exit(1);
}

function validateCases() {
  const seenIds = new Set();
  for (const entry of SUPER_MOMO_REGRESSION_CASES) {
    if (!entry.id || seenIds.has(entry.id)) fail(`duplicate or missing case id: ${entry.id}`);
    seenIds.add(entry.id);
    if (!entry.problem || !entry.file || !Array.isArray(entry.tests) || entry.tests.length === 0) {
      fail(`invalid case definition: ${entry.id}`);
    }
    const filePath = path.join(ROOT, entry.file);
    if (!existsSync(filePath)) fail(`case ${entry.id}: file not found: ${entry.file}`);
    const source = readFileSync(filePath, "utf8");
    for (const title of entry.tests) {
      const declaration = new RegExp(`\\btest\\(\\s*["'\`]${escapeRegExp(title)}["'\`]`);
      if (!declaration.test(source)) {
        fail(`case ${entry.id}: test title not found in ${entry.file}: ${title}`);
      }
    }
  }
}

validateCases();

const byFile = new Map();
for (const entry of SUPER_MOMO_REGRESSION_CASES) {
  let group = byFile.get(entry.file);
  if (!group) {
    group = { tests: new Set(), cases: [] };
    byFile.set(entry.file, group);
  }
  for (const title of entry.tests) group.tests.add(title);
  group.cases.push(entry);
}

let failed = 0;
const totalCases = SUPER_MOMO_REGRESSION_CASES.length;
const totalTests = [...byFile.values()].reduce((sum, group) => sum + group.tests.size, 0);

console.log(`[super-momo-regression] ${totalCases} cases / ${totalTests} tests across ${byFile.size} files`);

for (const [file, group] of byFile) {
  const titles = [...group.tests];
  const pattern = `^(?:${titles.map(escapeRegExp).join("|")})$`;
  const isTs = /\.(?:ts|tsx)$/.test(file);
  const args = [
    ...(isTs ? ["--import", "./scripts/register-loader.js", "--import", "tsx"] : []),
    "--test",
    "--test-reporter=tap",
    `--test-name-pattern=${pattern}`,
    file
  ];
  const run = spawnSync(process.execPath, args, {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1" }
  });
  const output = `${run.stdout ?? ""}\n${run.stderr ?? ""}`;
  const testsMatch = output.match(/^# tests (\d+)$/m);
  const passMatch = output.match(/^# pass (\d+)$/m);
  const failMatch = output.match(/^# fail (\d+)$/m);
  const skippedMatch = output.match(/^# skipped (\d+)$/m);
  const ran = Number(testsMatch?.[1] ?? -1);
  const passed = Number(passMatch?.[1] ?? -1);
  const failedCount = Number(failMatch?.[1] ?? -1);
  const skipped = Number(skippedMatch?.[1] ?? -1);
  const ok = run.status === 0
    && ran === titles.length
    && passed === titles.length
    && failedCount === 0
    && skipped === 0;
  if (!ok) {
    failed += 1;
    console.error(`\n[super-momo-regression] FAIL ${file}`);
    console.error(`[super-momo-regression] expected ${titles.length}, ran ${ran}, passed ${passed}, failed ${failedCount}, skipped ${skipped}, exit ${run.status}`);
    if (output.trim()) console.error(output.trimEnd());
    continue;
  }
  for (const entry of group.cases) {
    console.log(`  PASS ${entry.id} (${entry.tests.length})${entry.pitfall ? ` — pitfall #${entry.pitfall}` : ""}`);
  }
}

if (failed > 0) {
  console.error(`\n[super-momo-regression] RED — ${failed} file group(s) failed.`);
  process.exit(1);
}
console.log(`\n[super-momo-regression] GREEN — ${totalCases} cases / ${totalTests} tests passed.`);
