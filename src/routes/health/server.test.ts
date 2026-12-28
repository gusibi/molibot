import assert from "node:assert/strict";
import test from "node:test";
import { GET } from "./+server.js";

test("/health reports the running build identity for restart detection", async () => {
  const response = await GET({} as never);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const payload = await response.json();
  assert.equal(payload.status, "ok");
  assert.equal(payload.service, "molibot");
  assert.equal(typeof payload.buildId, "string");
  assert.ok(payload.buildId.length > 0);
  assert.equal(typeof payload.gitSha, "string");
  assert.ok(Number.isFinite(Date.parse(payload.builtAt)));
  assert.ok(Number.isFinite(Date.parse(payload.startedAt)));
  assert.equal(typeof payload.sourceStale, "boolean");
  assert.equal(typeof payload.version, "string");
});
