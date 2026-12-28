import assert from "node:assert/strict";
import test from "node:test";
import { desktopBuildInfo, isServiceBuildStale } from "./buildInfo";

test("stale detection flags build mismatches and source freshness, not unknown identities", () => {
  const desktop = { buildId: "abc123-dirty", gitSha: "abc123" };
  assert.equal(isServiceBuildStale(desktop, null), false);
  assert.equal(isServiceBuildStale(desktop, { buildId: "abc123-dirty", gitSha: "abc123", sourceStale: false }), false);
  assert.equal(isServiceBuildStale(desktop, { buildId: "abc123-dirty", gitSha: "abc123", sourceStale: true }), true);
  assert.equal(isServiceBuildStale(desktop, { buildId: "abc123-dirty", gitSha: "older01", sourceStale: false }), true);
  assert.equal(isServiceBuildStale(desktop, { buildId: "abc123", gitSha: "abc123", sourceStale: false }), true);
  assert.equal(isServiceBuildStale({ buildId: "unknown", gitSha: "unknown" }, { buildId: "abc123", gitSha: "abc123" }), false);
  assert.equal(isServiceBuildStale(desktop, { buildId: "abc123-dirty", sourceStale: false }), false);
  assert.equal(isServiceBuildStale(desktop, { status: "ok" }), true);
  assert.equal(isServiceBuildStale({ buildId: "unknown", gitSha: "unknown" }, { status: "ok" }), false);
});

test("desktopBuildInfo resolves the injected build stamp or falls back safely", () => {
  const info = desktopBuildInfo();
  assert.equal(typeof info.buildId, "string");
  assert.equal(typeof info.gitSha, "string");
  assert.ok(info.mode === "dev" || info.mode === "build");
});
