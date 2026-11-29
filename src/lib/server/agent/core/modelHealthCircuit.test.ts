import assert from "node:assert/strict";
import test from "node:test";
import { modelHealthIdentity, ModelHealthCircuit } from "$lib/server/agent/core/modelHealthCircuit.js";
import { isFirstTokenTimeoutError, isRetryableModelError } from "$lib/server/agent/core/runnerRetryState.js";

test("isRetryableModelError rejects auth, balance, missing model, 413, and 503 auth_unavailable", () => {
  const nonRetryable = [
    '400: {"message":"unknown provider for model gemini-3.6-flash-high","code":"model_not_found"}',
    '401: {"type":"authentication_error","code":"api_key_expired","message":"This API key has expired"}',
    '402: {"message":"Insufficient Balance"}',
    '403: {"type":"permission_error","message":"This API key can\'t call models"}',
    '503: {"message":"auth_unavailable: no auth available (last upstream error: api_key_expired)"}',
    '413 <html><head><title>413 Request Entity Too Large</title></head></html>'
  ];
  for (const err of nonRetryable) {
    assert.equal(isRetryableModelError(err), false, `expected non-retryable: ${err}`);
  }

  assert.equal(isRetryableModelError("Connection error.: read ECONNRESET"), true);
  assert.equal(isRetryableModelError("502 Bad Gateway"), true);
  assert.equal(isFirstTokenTimeoutError("Model stream timed out: no response within 60s before the first token."), true);
  assert.equal(isFirstTokenTimeoutError("Connection error."), false);
});

test("ModelHealthCircuit opens immediately for permanent failures and skips broken fallback candidates", () => {
  const circuit = new ModelHealthCircuit();
  const candidates = [
    { model: { provider: "cli-proxy-api", id: "gemini-3.6-flash-high" } },
    { model: { provider: "cli-proxy-api", id: "deepseek-v4.1-flash-oc" } },
    { model: { provider: "opencode-go", id: "glm-5.3" } }
  ];

  const t0 = 1_000_000;
  assert.equal(
    circuit.recordFailure("cli-proxy-api", "gemini-3.6-flash-high", '400: {"message":"unknown provider for model gemini-3.6-flash-high"}', t0),
    "permanent"
  );

  const selected = circuit.selectCandidates(candidates, t0 + 1000);
  assert.equal(selected.skippedCount, 1);
  assert.deepEqual(
    selected.ordered.map((c) => c.model.id),
    ["deepseek-v4.1-flash-oc", "glm-5.3"]
  );

  // Recovers after cooldown window elapses
  const afterCooldown = circuit.selectCandidates(candidates, t0 + 21 * 60_000);
  assert.equal(afterCooldown.skippedCount, 0);
  assert.equal(afterCooldown.ordered.length, 3);
});

test("ModelHealthCircuit opens on repeated transient failures, ignores 413, and resets on success", () => {
  const circuit = new ModelHealthCircuit();
  const t0 = 2_000_000;

  // 413 is a payload issue, not a broken model
  assert.equal(circuit.recordFailure("cli-proxy-api", "m1", "413 Request Entity Too Large", t0), null);
  assert.equal(circuit.getState("cli-proxy-api", "m1", t0).open, false);

  // First transient failure does not open yet; second opens transient cooldown
  assert.equal(circuit.recordFailure("cli-proxy-api", "m1", "Model stream timed out: no response within 60s before the first token.", t0), null);
  assert.equal(circuit.getState("cli-proxy-api", "m1", t0).open, false);
  assert.equal(circuit.recordFailure("cli-proxy-api", "m1", "Connection error.: read ECONNRESET", t0 + 1000), "transient");
  assert.equal(circuit.getState("cli-proxy-api", "m1", t0 + 2000).open, true);

  // Success clears state
  circuit.recordSuccess("cli-proxy-api", "m1");
  assert.equal(circuit.getState("cli-proxy-api", "m1", t0 + 3000).open, false);
});

test("ModelHealthCircuit retains primary candidate when all candidates are permanently open", () => {
  const circuit = new ModelHealthCircuit();
  const candidates = [
    { model: { provider: "p", id: "primary" } },
    { model: { provider: "p", id: "backup" } }
  ];
  const t0 = 3_000_000;
  circuit.recordFailure("p", "primary", "401 api_key_expired", t0);
  circuit.recordFailure("p", "backup", "402 Insufficient Balance", t0);

  const selected = circuit.selectCandidates(candidates, t0 + 500);
  assert.deepEqual(selected.ordered.map((c) => c.model.id), ["primary"]);
  assert.equal(selected.skippedCount, 1);
});

test("credential rotation or a changed endpoint allows a candidate to be probed immediately", () => {
  const circuit = new ModelHealthCircuit();
  const model = { provider: "custom", id: "model", api: "openai-completions", baseUrl: "https://old.example.invalid" };
  const original = modelHealthIdentity(model, "old-credential");
  const backup = { model: { provider: "backup", id: "model" } };
  circuit.recordFailure(model.provider, original, "401 API key expired", 1000);
  assert.deepEqual(circuit.selectCandidates([{ model, healthIdentity: original }, backup], 2000).ordered, [backup]);
  for (const healthIdentity of [
    modelHealthIdentity(model, "new-credential"),
    modelHealthIdentity({ ...model, baseUrl: "https://new.example.invalid" }, "old-credential")
  ]) {
    const updated = { model, healthIdentity };
    assert.deepEqual(circuit.selectCandidates([updated, backup], 2000).ordered, [updated, backup]);
  }
});
