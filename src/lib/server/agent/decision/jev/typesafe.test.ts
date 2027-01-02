import assert from "node:assert/strict";
import test from "node:test";
import { THINKING_LEVEL_INSTRUCTIONS, THINKING_LEVEL_CRITERIA } from "../rubric.js";
import { buildAdaptiveThinkingContext } from "../adaptiveThinking.js";
import { TypeSafeJevProvider } from "./typesafe.js";

test("TypeSafe Jev uses the Pi classifier System One endpoint and validates its Choice result", async () => {
  let requestUrl = "";
  let requestInit: RequestInit | undefined;
  const provider = new TypeSafeJevProvider("https://api.typesafe.ai", "test-key", async (input, init) => {
    requestUrl = String(input);
    requestInit = init;
    return new Response(JSON.stringify({
      model: "jev-latest",
      usage: { input_tokens: 24, output_tokens: 5 },
      answers: {
        thinking_level: {
          type: "choice",
          choice: "medium",
          confidence: 0.86,
          probabilities: { low: 0.05, medium: 0.86, high: 0.09 }
        }
      }
    }), { status: 200, headers: { "content-type": "application/json" } });
  });
  const context = buildAdaptiveThinkingContext("Compare the two approaches.");
  const result = await provider.decide({ context, signal: new AbortController().signal });

  assert.equal(requestUrl, "https://api.typesafe.ai/v1/systemone");
  assert.equal(new Headers(requestInit?.headers).get("authorization"), "Bearer test-key");
  assert.deepEqual(JSON.parse(String(requestInit?.body)), {
    state: { request: context.state },
    questions: {
      thinking_level: {
        type: "choice",
        instructions: THINKING_LEVEL_INSTRUCTIONS,
        criteria: THINKING_LEVEL_CRITERIA
      }
    },
    model: "jev-latest"
  });
  assert.deepEqual(result, {
    level: "medium",
    confidence: 0.86,
    probabilities: { low: 0.05, medium: 0.86, high: 0.09 },
    provider: "typesafe",
    model: "jev-latest",
    usage: { inputTokens: 24, outputTokens: 5 }
  });
});

test("TypeSafe Jev normalizes a full System One URL and rejects unsafe Hosts before fetching", async () => {
  let calls = 0;
  let requestUrl = "";
  const provider = new TypeSafeJevProvider("https://api.typesafe.ai/v1/systemone/", "test-key", async (input) => {
    calls += 1;
    requestUrl = String(input);
    return new Response(JSON.stringify({
      model: "jev-latest",
      answers: { refund_requested: { type: "noul", noul: 0.9 } }
    }), { status: 200 });
  });
  const testResult = await provider.evaluateTestCase("noul", new AbortController().signal);
  assert.equal(testResult.provider, "typesafe");
  assert.equal(testResult.model, "jev-latest");
  assert.deepEqual(testResult.answers, { refund_requested: { type: "noul", noul: 0.9 } });
  assert.equal(requestUrl, "https://api.typesafe.ai/v1/systemone");
  assert.equal(calls, 1);
  assert.throws(
    () => new TypeSafeJevProvider("https://user:pass@example.test/?token=secret", "test-key", async () => new Response()),
    /invalid_configuration/
  );
});

test("TypeSafe errors never expose an upstream credential echo", async () => {
  const provider = new TypeSafeJevProvider("https://proxy.example.test", "saved-secret", async () => new Response(JSON.stringify({ error: "Invalid API key saved-secret" }), { status: 401 }));
  for (const run of [
    () => provider.decide({ context: buildAdaptiveThinkingContext("Translate this."), signal: new AbortController().signal }),
    () => provider.evaluateTestCase("choice", new AbortController().signal)
  ]) {
    await assert.rejects(run, (error: Error) => error.message === "Jev request failed (HTTP 401)" && !error.message.includes("saved-secret"));
  }
});

test("TypeSafe rejects coerced confidence and probability values", async () => {
  for (const invalid of [null, "", false, "0.9"]) {
    for (const field of ["confidence", "probability"]) {
      const answer = { type: "choice", choice: "low", confidence: field === "confidence" ? invalid : 0.9, probabilities: { low: field === "probability" ? invalid : 0.9 } };
      const provider = new TypeSafeJevProvider("https://proxy.example.test", "key", async () => new Response(JSON.stringify({ answers: { thinking_level: answer } }), { status: 200 }));
      await assert.rejects(() => provider.decide({ context: buildAdaptiveThinkingContext("Translate this."), signal: new AbortController().signal }), /malformed_response/);
    }
  }
});


test("Pi classifier does not retry rate limits or follow a credential redirect", async () => {
  let calls = 0;
  const provider = new TypeSafeJevProvider("https://proxy.example.test", "saved-secret", async (_input, init) => {
    calls += 1;
    assert.equal(init?.redirect, "error");
    return new Response(JSON.stringify({ error: "saved-secret" }), { status: 429 });
  });
  await assert.rejects(
    () => provider.decide({ context: buildAdaptiveThinkingContext("Translate this."), signal: new AbortController().signal }),
    (error: Error) => error.message === "Jev request failed (HTTP 429)"
  );
  assert.equal(calls, 1);
});

test("TypeSafe Jev sends JSON decision state as structured fields instead of a nested string", async () => {
  let body: any;
  const provider = new TypeSafeJevProvider("https://api.typesafe.ai", "test-key", async (_input, init) => {
    body = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({ model: "jev-latest", usage: { input_tokens: 24, output_tokens: 5 }, answers: { route_target: { type: "choice", choice: "new_A1", confidence: 0.8, probabilities: { new_A1: 0.8 } } } }), { status: 200, headers: { "content-type": "application/json" } });
  });
  const state = JSON.stringify({ request: "那算了 我不试用了", localTime: "2027-01-02T00:09:49+08:00", targets: [{ id: "A1", sessions: [{ id: "S1", current: true }] }] });
  const result = await provider.decide({
    context: { state, estimatedTokens: 12, serializedBytes: state.length, truncated: false },
    question: { id: "route_target", instructions: "Choose one.", criteria: { new_A1: "Start independent work" } },
    signal: new AbortController().signal
  });
  assert.equal(body.state.request, "那算了 我不试用了");
  assert.equal(body.state.targets[0].sessions[0].current, true);
  assert.equal(body.questions.route_target.type, "choice");
  assert.equal(result.level, "new_A1");
});
