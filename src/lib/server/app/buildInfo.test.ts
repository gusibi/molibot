import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { composeBuildId, isSourceStale, serviceBuildInfo } from "./buildInfo.js";

function fixtureRoot(builtAt: Date) {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-build-info-"));
  mkdirSync(path.join(root, "build"), { recursive: true });
  mkdirSync(path.join(root, "src", "app"), { recursive: true });
  mkdirSync(path.join(root, ".git"), { recursive: true });
  const pkg = path.join(root, "package.json");
  writeFileSync(pkg, JSON.stringify({ version: "1.2.3" }));
  const pkgMtime = new Date(builtAt.getTime() - 1000);
  utimesSync(pkg, pkgMtime, pkgMtime);
  return root;
}

test("serviceBuildInfo reads build metadata and reports matching identities", () => {
  const builtAt = new Date(Date.now() - 60_000);
  const root = fixtureRoot(builtAt);
  try {
    const source = path.join(root, "src", "app", "index.ts");
    writeFileSync(source, "export {};");
    utimesSync(source, builtAt, builtAt);
    writeFileSync(
      path.join(root, "build", "build-info.json"),
      JSON.stringify({ buildId: "abc123-dirty", gitSha: "abc123", dirty: true, builtAt: builtAt.toISOString(), version: "1.2.3" })
    );
    const info = serviceBuildInfo({ root, env: {}, startedAt: "2026-12-28T00:00:00.000Z" });
    assert.equal(info.buildId, "abc123-dirty");
    assert.equal(info.gitSha, "abc123");
    assert.equal(info.dirty, true);
    assert.equal(info.builtAt, builtAt.toISOString());
    assert.equal(info.startedAt, "2026-12-28T00:00:00.000Z");
    assert.equal(info.version, "1.2.3");
    assert.equal(info.sourceStale, false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("serviceBuildInfo flags source files edited after the build timestamp", () => {
  const builtAt = new Date(Date.now() - 60_000);
  const root = fixtureRoot(builtAt);
  try {
    const source = path.join(root, "src", "app", "index.ts");
    writeFileSync(source, "export {};");
    writeFileSync(
      path.join(root, "build", "build-info.json"),
      JSON.stringify({ buildId: "abc123", gitSha: "abc123", dirty: false, builtAt: builtAt.toISOString(), version: "1.2.3" })
    );
    const editedAt = new Date(Date.now() + 5_000);
    utimesSync(source, editedAt, editedAt);
    const info = serviceBuildInfo({ root, env: {}, startedAt: "2026-12-28T00:00:00.000Z" });
    assert.equal(info.sourceStale, true);
    assert.equal(isSourceStale(root, { gitSha: "abc123", builtAt: builtAt.toISOString() }), true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("serviceBuildInfo falls back to unknown identity without build metadata or git", () => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-build-info-empty-"));
  try {
    const info = serviceBuildInfo({ root, env: {}, startedAt: "2026-12-28T00:00:00.000Z" });
    assert.equal(info.buildId, "unknown");
    assert.equal(info.gitSha, "unknown");
    assert.equal(info.sourceStale, false);
    assert.equal(info.version, "0.0.0");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("composeBuildId appends -dirty only for real revisions", () => {
  assert.equal(composeBuildId("abc123", false), "abc123");
  assert.equal(composeBuildId("abc123", true), "abc123-dirty");
  assert.equal(composeBuildId("unknown", true), "unknown");
});
