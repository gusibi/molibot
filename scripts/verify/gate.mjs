#!/usr/bin/env node
/**
 * Zero-baseline-failure gate.
 *
 * Every step is required: there is no skip list, no allowlist, and no
 * "continue on error". A red test stays red here until it is fixed, because a
 * failure that is tolerated stops being a signal.
 *
 * Usage: pnpm gate
 */
import { spawn } from "node:child_process";
import { SMOKE_SUITES } from "./selection.mjs";

const PACKAGE_MANAGER = process.platform === "win32" ? "corepack.cmd" : "corepack";

const steps = [
  {
    id: "root-typecheck",
    description: "Root svelte-kit sync + tsc",
    command: PACKAGE_MANAGER,
    args: ["pnpm", "run", "check"]
  },
  {
    id: "desktop-typecheck",
    description: "Desktop svelte-check",
    command: PACKAGE_MANAGER,
    args: ["pnpm", "run", "desktop:check"]
  },
  {
    id: "smoke",
    description: "Smoke suites (startup, message sends, desktop API)",
    command: process.execPath,
    args: ["--import", "./scripts/register-loader.js", "--import", "tsx", "--test", ...SMOKE_SUITES]
  },
  {
    id: "super-momo-regression",
    description: "SuperMomo incident regression set",
    command: process.execPath,
    args: ["tests/regression/run-super-momo-regression.mjs"]
  },
  {
    id: "super-momo-route-cases",
    description: "SuperMomo routing conversation case table",
    command: process.execPath,
    args: ["--import", "./scripts/register-loader.js", "--import", "tsx", "--test", "src/lib/server/superMomo/routeCases.test.ts"]
  },
  {
    id: "build-identity",
    description: "Build identity scripts, /health route, Desktop stale check",
    command: PACKAGE_MANAGER,
    args: ["pnpm", "run", "test:build-identity"]
  },
  {
    id: "service-bootstrap",
    description: "Service bootstrap and runtime guard suites",
    command: PACKAGE_MANAGER,
    args: ["pnpm", "run", "test:service-bootstrap"]
  },
  {
    id: "desktop-unit",
    description: "Desktop JS/TS unit tests and guard suites",
    command: PACKAGE_MANAGER,
    args: ["pnpm", "--dir", "apps/desktop", "run", "test:unit"]
  }
];

function runStep(step) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const child = spawn(step.command, step.args, { stdio: "inherit", env: process.env });
    child.on("error", (error) => {
      console.error(`[gate] ${step.id}: failed to start: ${error.message}`);
      resolve({ id: step.id, ok: false, ms: Date.now() - startedAt });
    });
    child.on("close", (code, signal) => {
      const ms = Date.now() - startedAt;
      if (code === 0) {
        console.log(`[gate] PASS ${step.id} (${(ms / 1000).toFixed(1)}s) — ${step.description}`);
      } else {
        console.error(`[gate] FAIL ${step.id} (${(ms / 1000).toFixed(1)}s) — ${step.description}${signal ? ` [${signal}]` : ` [exit ${code}]`}`);
      }
      resolve({ id: step.id, ok: code === 0, ms });
    });
  });
}

const results = [];
for (const step of steps) {
  console.log(`\n[gate] ▶ ${step.id} — ${step.description}`);
  results.push(await runStep(step));
}

const failed = results.filter((result) => !result.ok);
console.log("\n[gate] Summary:");
for (const result of results) {
  console.log(`  ${result.ok ? "PASS" : "FAIL"}  ${result.id} (${(result.ms / 1000).toFixed(1)}s)`);
}
if (failed.length > 0) {
  console.error(`\n[gate] RED — ${failed.length} step(s) failed: ${failed.map((result) => result.id).join(", ")}`);
  process.exit(1);
}
console.log(`\n[gate] GREEN — ${results.length} steps passed.`);
