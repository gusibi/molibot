import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  compareRunningBuild,
  composeBuildId,
  newestSourceMtimeMs,
  readSourceRevision
} from "./build-identity.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const scriptPath = path.join(repoRoot, "scripts/check-service-build.mjs");

test("composeBuildId marks dirty checkouts without losing the commit", () => {
  assert.equal(composeBuildId("deadbeef", false), "deadbeef");
  assert.equal(composeBuildId("deadbeef", true), "deadbeef-dirty");
  assert.equal(composeBuildId("", true), "unknown");
});

test("compareRunningBuild reports every stale reason and stays quiet when fresh", () => {
  const source = { gitSha: "new", dirty: false, buildId: "new" };
  const fresh = compareRunningBuild({
    health: { buildId: "new", gitSha: "new", builtAt: "2026-12-28T00:00:00.000Z", sourceStale: false },
    source,
    newestSourceMtimeMs: Date.parse("2026-12-27T00:00:00.000Z")
  });
  assert.deepEqual(fresh, { fresh: true, issues: [] });

  const stale = compareRunningBuild({
    health: { buildId: "old-dirty", gitSha: "old", builtAt: "2026-12-27T00:00:00.000Z", sourceStale: true },
    source,
    newestSourceMtimeMs: Date.parse("2026-12-28T00:00:00.000Z")
  });
  assert.equal(stale.fresh, false);
  assert.ok(stale.issues.some((issue) => issue.includes("git HEAD")));
  assert.ok(stale.issues.some((issue) => issue.includes("workspace build")));
  assert.ok(stale.issues.some((issue) => issue.includes("newer than")));
  assert.ok(stale.issues.some((issue) => issue.includes("modified after")));
  assert.equal(compareRunningBuild({ health: {}, source: { gitSha: "unknown", buildId: "unknown" }, newestSourceMtimeMs: null }).issues.some((issue) => issue.includes("does not report")), true);
  assert.equal(compareRunningBuild({ health: { buildId: "new", gitSha: "new" }, source: { gitSha: "unknown", buildId: "unknown" }, newestSourceMtimeMs: null }).fresh, true);
});

function runScript(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [scriptPath, ...args], { cwd: repoRoot, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

test("check-service-build exits 0 for a matching service, 1 for a stale one, and 2 when unreachable", async () => {
  const source = readSourceRevision(repoRoot);
  let payload = {
    status: "ok",
    buildId: source.buildId,
    gitSha: source.gitSha,
    builtAt: new Date(Date.now() + 60_000).toISOString(),
    startedAt: new Date().toISOString(),
    sourceStale: false
  };
  const server = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(payload));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const endpoint = `http://127.0.0.1:${server.address().port}`;
  try {
    const fresh = await runScript(["--endpoint", endpoint, "--json"]);
    assert.equal(fresh.code, 0, fresh.stdout + fresh.stderr);
    assert.equal(JSON.parse(fresh.stdout).fresh, true);

    payload = { ...payload, buildId: "stale-build", gitSha: "stale-sha", sourceStale: true };
    const stale = await runScript(["--endpoint", endpoint]);
    assert.equal(stale.code, 1);
    assert.match(stale.stdout, /STALE/);
    assert.match(stale.stdout, /source is newer/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
  const unreachable = await runScript(["--endpoint", "http://127.0.0.1:9", "--json"]);
  assert.equal(unreachable.code, 2);
});

test("newestSourceMtimeMs walks only the configured source trees", () => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-build-identity-"));
  try {
    mkdirSync(path.join(root, "src"), { recursive: true });
    mkdirSync(path.join(root, "docs"), { recursive: true });
    const src = path.join(root, "src", "a.ts");
    const docs = path.join(root, "docs", "unrelated.md");
    writeFileSync(src, "a");
    writeFileSync(docs, "b");
    const older = new Date(Date.now() - 10_000);
    const newer = new Date();
    utimesSync(src, older, older);
    utimesSync(docs, newer, newer);
    const newest = newestSourceMtimeMs(root);
    assert.ok(newest !== null);
    assert.ok(Math.abs(newest - older.getTime()) < 2, `expected ~${older.getTime()}, got ${newest}`);
    assert.ok(newest < newer.getTime());
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
