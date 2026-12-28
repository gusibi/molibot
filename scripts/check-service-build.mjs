#!/usr/bin/env node
/**
 * Compares the running Molibot service against this checkout.
 *
 * Reads the service endpoint from `<DATA_DIR>/runtime/service-state.json`
 * (falling back to MOLIBOT_ENDPOINT or http://localhost:PORT), fetches
 * `/health`, and checks its buildId / gitSha / builtAt against the local
 * workspace. Exits 0 when they match, 1 when the running build is stale, and
 * 2 when the service cannot be reached.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  compareRunningBuild,
  newestSourceMtimeMs,
  readSourceRevision
} from "./runtime/build-identity.mjs";
import { resolveDataDir, runtimePaths } from "./runtime/runtime-paths.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  const options = { endpoint: "", dataDir: "", json: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--") continue;
    if (arg === "--endpoint") options.endpoint = argv[++index] || "";
    else if (arg.startsWith("--endpoint=")) options.endpoint = arg.slice("--endpoint=".length);
    else if (arg === "--data-dir") options.dataDir = argv[++index] || "";
    else if (arg.startsWith("--data-dir=")) options.dataDir = arg.slice("--data-dir=".length);
    else if (arg === "--json") options.json = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else throw new Error(`unknown argument: ${arg}`);
  }
  return options;
}

function resolveEndpoint(options) {
  if (options.endpoint) return options.endpoint.replace(/\/$/, "");
  if (process.env.MOLIBOT_ENDPOINT) return process.env.MOLIBOT_ENDPOINT.replace(/\/$/, "");
  const dataDir = options.dataDir || resolveDataDir();
  try {
    const state = JSON.parse(fs.readFileSync(runtimePaths(dataDir).statePath, "utf8"));
    if (state?.endpoint) return String(state.endpoint).replace(/\/$/, "");
  } catch {
    // No running service state yet; fall back to the default loopback port.
  }
  return `http://localhost:${process.env.PORT || 3040}`;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log("usage: node scripts/check-service-build.mjs [--endpoint URL] [--data-dir PATH] [--json]");
    return 0;
  }
  const endpoint = resolveEndpoint(options);
  const response = await fetch(`${endpoint}/health`, { signal: AbortSignal.timeout(3000) });
  if (!response.ok) throw new Error(`GET ${endpoint}/health failed: HTTP ${response.status}`);
  const health = await response.json();
  const source = readSourceRevision(root);
  const newest = newestSourceMtimeMs(root);
  const result = compareRunningBuild({ health, source, newestSourceMtimeMs: newest });
  const report = {
    endpoint,
    fresh: result.fresh,
    issues: result.issues,
    running: {
      buildId: health.buildId ?? null,
      gitSha: health.gitSha ?? null,
      startedAt: health.startedAt ?? null,
      builtAt: health.builtAt ?? null,
      sourceStale: health.sourceStale === true
    },
    workspace: {
      buildId: source.buildId,
      gitSha: source.gitSha,
      dirty: source.dirty
    }
  };
  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`service:   ${endpoint}`);
    console.log(`running:   buildId=${report.running.buildId ?? "unknown"} gitSha=${report.running.gitSha ?? "unknown"} startedAt=${report.running.startedAt ?? "unknown"}`);
    console.log(`workspace: buildId=${report.workspace.buildId} gitSha=${report.workspace.gitSha}`);
    if (result.fresh) {
      console.log("status:    up to date");
    } else {
      console.log("status:    STALE — restart the service to load the current build");
      for (const issue of result.issues) console.log(`  - ${issue}`);
    }
  }
  return result.fresh ? 0 : 1;
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error(`[check-build] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(2);
  });
