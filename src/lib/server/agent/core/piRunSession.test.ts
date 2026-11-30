import { AiUsageTracker } from "$lib/server/usage/tracker.js";
import { currentPiInvocation } from "$lib/server/agent/durable/piInvocation.js";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { getCurrentTools, createAssistantMessageEventStream, type AssistantMessage, type Model } from "@earendil-works/pi-ai";
import { getPiModels, SESSION_AFFINITY_HEADER } from "$lib/server/providers/piRuntime.js";
import { PiRunSession } from "./piRunSession.js";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { PreparedAgentTool } from "$lib/server/agent/tools/preparedTool.js";
import { MomRuntimeStore } from "$lib/server/agent/session/store.js";

const model: Model<"openai-completions"> = { api: "openai-completions", id: "fixture", provider: "fixture", name: "Fixture",
  baseUrl: "http://fixture.invalid", reasoning: false, input: ["text"], contextWindow: 8192, maxTokens: 1024,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
const answer = (): AssistantMessage => ({ role: "assistant", api: model.api, provider: model.provider, model: model.id,
  content: [{ type: "text", text: "Done" }], stopReason: "stop", timestamp: Date.now(),
  usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } });

function binding(directory: string) {
  return { storagePath: join(directory, "pi.sqlite"), requestId: "inbound", admissionKey: "manual",
    models: [model], scope: { ownerId: "owner", executionId: "run", stepId: "step", planVersion: 1, authorityKey: "manual" },
    assertStorageOwnership: () => {}, assertAuthority: () => {} };
}

test("Pi receives images from reloaded session history on admission and context replacement", async () => {
  const directory = mkdtempSync(join(tmpdir(), "molibot-pi-history-image-"));
  const workspace = join(directory, "workspace");
  const image = { type: "image" as const, mimeType: "image/jpeg", data: "AA==" };
  const history: AgentMessage[] = [
    { role: "user", content: "Read image", timestamp: 1 },
    { ...answer(), timestamp: 2, stopReason: "toolUse", content: [{ type: "toolCall", id: "image", name: "read", arguments: {} }] },
    { role: "toolResult", content: [image], timestamp: 3, toolCallId: "image", toolName: "read", isError: false }
  ];
  const reload = () => new MomRuntimeStore(workspace).loadContext("chat", "session");
  const imageModel: typeof model = { ...model, input: ["text", "image"] };
  const seen: unknown[] = [];
  const store = new MomRuntimeStore(workspace);
  store.saveContext("chat", history, "session");
  const run = new PiRunSession({ initialState: { model: imageModel, systemPrompt: "Answer", tools: [], messages: reload() },
    getApiKey: () => "fixture", streamFn: (_model, context) => {
      const result = context.messages.findLast(message => message.role === "toolResult");
      seen.push(result?.content);
      const stream = createAssistantMessageEventStream();
      stream.push({ type: "done", reason: "stop", message: answer() });
      stream.end();
      return stream;
    } });
  try {
    run.startTurn();
    run.bindRun({ ...binding(directory), models: [imageModel] });
    await run.prompt("Continue");
    assert.deepEqual(seen, [[image]]);
    await run.replaceContext(reload());
    const result = run.state.messages.at(-1);
    assert.equal(result?.role, "toolResult");
    assert.deepEqual(result.content, [image]);
  } finally {
    await run.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("native streaming forwards whole-block reasoning and answer without losing or duplicating prefixes", async () => {
  const directory = mkdtempSync(join(tmpdir(), "molibot-pi-stream-prefix-"));
  const thinking = "Inspect the evidence. Check the result.";
  const message: AssistantMessage = { ...answer(), content: [{ type: "thinking", thinking }, { type: "text", text: "Done" }] };
  const run = new PiRunSession({ initialState: { model, systemPrompt: "Answer", messages: [], tools: [] },
    getApiKey: () => "fixture", streamFn: () => {
      const stream = createAssistantMessageEventStream();
      stream.push({ type: "start", partial: { ...message, content: [] } });
      stream.push({ type: "thinking_start", contentIndex: 0, partial: { ...message, content: [{ type: "thinking", thinking: "" }] } });
      stream.push({ type: "thinking_delta", contentIndex: 0, delta: thinking, partial: { ...message, content: [message.content[0]!] } });
      stream.push({ type: "thinking_end", contentIndex: 0, content: thinking, partial: { ...message, content: [message.content[0]!] } });
      stream.push({ type: "text_start", contentIndex: 1, partial: { ...message, content: [message.content[0]!, { type: "text", text: "" }] } });
      stream.push({ type: "text_delta", contentIndex: 1, delta: "Done", partial: message });
      stream.push({ type: "text_end", contentIndex: 1, content: "Done", partial: message });
      stream.push({ type: "done", reason: "stop", message });
      stream.end();
      return stream;
    } });
  const deltas = { thinking_delta: "", text_delta: "" };
  run.subscribe(event => {
    if (event.type !== "message_update") return;
    const change = event.assistantMessageEvent;
    if (change.type === "thinking_delta" || change.type === "text_delta") deltas[change.type] += change.delta;
  });
  try {
    run.startTurn(); run.bindRun(binding(directory)); await run.prompt("Inspect");
    assert.deepEqual(deltas, { thinking_delta: thinking, text_delta: "Done" });
    const persisted = run.state.messages.findLast(message => message.role === "assistant");
    assert.deepEqual(persisted?.content, message.content);
  } finally { await run.close(); rmSync(directory, { recursive: true, force: true }); }
});

test("native run adapter preserves a mixed approval batch across close and reopen", { timeout: 10000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), "molibot-pi-run-approval-"));
  const effects: string[] = [];
  let approved = false;
  let requests = 0;
  const approval: PreparedAgentTool = {
    name: "approve", label: "Approve", description: "Approve", parameters: { type: "object", properties: {} },
    prepareInvocation: async (_id, _args, _signal, _update, requestId) => {
      if (!approved) return { content: [{ type: "text", text: "Waiting" }], details: {}, isError: true, terminate: true,
        metadata: { status: "waiting_for_approval", approvalRequestId: "original-approval" } };
      assert.equal(requestId, "original-approval");
      return { cancel: () => {}, execute: async () => {
        effects.push("approve"); return { content: [{ type: "text", text: "Approved" }], details: {} };
      } };
    },
    execute: async () => { throw new Error("Prepared execution must own the effect"); }
  };
  const tools = ["read", "write"].map(name => ({ name, label: name, description: name,
    parameters: { type: "object" as const, properties: {} },
    execute: async () => { effects.push(name); return { content: [{ type: "text" as const, text: name }], details: {} }; } }));
  const options = { initialState: { model, systemPrompt: "Run", messages: [], tools: [tools[0]!, approval, tools[1]!] },
    getApiKey: () => "fixture", streamFn: () => {
      requests++;
      const message: AssistantMessage = requests === 1 ? { ...answer(), stopReason: "toolUse",
        content: ["read", "approve", "write"].map(name => ({ type: "toolCall", id: name, name, arguments: {} })) } : answer();
      const stream = createAssistantMessageEventStream();
      stream.push({ type: "done" as const, reason: message.stopReason === "toolUse" ? "toolUse" as const : "stop" as const, message });
      stream.end(); return stream;
    } };
  const first = new PiRunSession(options);
  const suspensions: unknown[] = [];
  first.subscribe(event => { if (event.type === "tool_execution_end" && event.toolName === "approve") suspensions.push(event.result); });
  try {
    first.startTurn(); first.bindRun(binding(directory)); await first.prompt("Run the batch"); await first.close();
    assert.deepEqual(effects, ["read"]);
    assert.equal(requests, 1);
    assert.equal(suspensions.length, 1);
    assert.match(JSON.stringify(suspensions[0]), /original-approval/);
    approved = true;
    const restored = new PiRunSession(options);
    try {
      restored.startTurn(); restored.bindRun(binding(directory)); await restored.prompt("Changed retry");
      assert.deepEqual(effects, ["read", "approve", "write"]);
      assert.equal(requests, 2);
      const users = restored.state.messages.filter(message => message.role === "user");
      assert.equal(users.length, 1);
      assert.equal(users[0]?.content, "Run the batch");
      assert.equal(restored.state.messages.filter(message => message.role === "toolResult").length, 3);
    } finally { await restored.close(); }
  } finally { await first.close(); rmSync(directory, { recursive: true, force: true }); }
});

test("native run projects canonical entries with stable identities and resumes without another provider request", async () => {
  const directory = mkdtempSync(join(tmpdir(), "molibot-pi-run-"));
  let requests = 0;
  const options = { initialState: { model, tools: [], messages: [], systemPrompt: "Answer" }, getApiKey: () => "fixture",
    streamFn: () => { requests++; const output = createAssistantMessageEventStream();
      output.push({ type: "done" as const, reason: "stop" as const, message: answer() }); output.end(); return output; } };
  const receipts: string[] = [];
  const run = new PiRunSession(options);
  run.subscribe(event => { if (event.type === "message_end") receipts.push(run.sourceIdFor(event.message)!); });
  try {
    run.startTurn(); run.bindRun(binding(directory)); await run.prompt("Original"); await run.close();
    assert.equal(requests, 1);
    assert.equal(receipts.length, 1);
    const restored = new PiRunSession(options);
    restored.subscribe(event => { if (event.type === "message_end") receipts.push(restored.sourceIdFor(event.message)!); });
    try { restored.startTurn(); restored.bindRun(binding(directory)); await restored.prompt("Changed attempt"); }
    finally { await restored.close(); }
    assert.equal(requests, 1);
    assert.equal(receipts[0], receipts[1]);
  } finally { await run.close(); rmSync(directory, { recursive: true, force: true }); }
});

test("Stop during initialization prevents the first provider request", async () => {
  const directory = mkdtempSync(join(tmpdir(), "molibot-pi-stop-"));
  let reached!: () => void;
  const reachedBarrier = new Promise<void>(resolve => { reached = resolve; });
  let release!: () => void;
  const barrier = new Promise<void>(resolve => { release = resolve; });
  let requests = 0;
  const run = new PiRunSession({ initialState: { model, tools: [], messages: [], systemPrompt: "Answer" },
    getApiKey: () => "fixture", streamFn: () => { requests++; throw new Error("Must not request"); } });
  try {
    run.startTurn(); run.bindRun({ ...binding(directory), recoverTools: async () => { reached(); await barrier; return []; } });
    const work = run.prompt("Original");
    const failed = assert.rejects(work, /abort/i);
    await reachedBarrier; run.abort(); release(); await failed;
    assert.equal(requests, 0);
  } finally { release(); await run.close(); rmSync(directory, { recursive: true, force: true }); }
});

test("native tool callbacks keep the original assistant when a provider reuses a call id and preserve overrides", async () => {
  const directory = mkdtempSync(join(tmpdir(), "molibot-pi-tool-origin-"));
  let requests = 0;
  const origins: number[] = [];
  const afterOrigins: number[] = [];
  const effects: number[] = [];
  const n = (args: unknown): number => {
    assert.ok(args && typeof args === "object" && "n" in args && typeof args.n === "number");
    return args.n;
  };
  const run = new PiRunSession({ initialState: { model, systemPrompt: "Run", messages: [], tools: [{
    name: "read", label: "Read", description: "Read", parameters: { type: "object", properties: { n: { type: "number" } }, required: ["n"] },
    execute: async (_id, args) => { effects.push(n(args)); return { content: [{ type: "text", text: `raw:${n(args)}` }], details: { n: n(args) } }; }
  }] }, getApiKey: () => "fixture",
    beforeToolCall: async context => { origins.push(context.assistantMessage.timestamp); return undefined; },
    afterToolCall: async context => { afterOrigins.push(context.assistantMessage.timestamp); return { content: [{ type: "text", text: `overridden:${n(context.args)}` }], details: { overridden: true } }; },
    streamFn: () => {
      requests++;
      const message: AssistantMessage = { ...answer(), timestamp: requests, stopReason: requests < 3 ? "toolUse" : "stop",
        content: requests < 3 ? [{ type: "toolCall", id: "reused-id", name: "read", arguments: { n: requests } }] : [{ type: "text", text: "Done" }] };
      const stream = createAssistantMessageEventStream();
      stream.push({ type: "done", reason: requests < 3 ? "toolUse" : "stop", message }); stream.end(); return stream;
    } });
  try {
    run.startTurn(); run.bindRun(binding(directory)); await run.prompt("Read twice");
    assert.deepEqual(origins, [1, 2]);
    assert.deepEqual(afterOrigins, [1, 2]);
    assert.deepEqual(effects, [1, 2]);
    const results = run.state.messages.filter(message => message.role === "toolResult");
    assert.deepEqual(results.map(message => message.content), [[{ type: "text", text: "overridden:1" }], [{ type: "text", text: "overridden:2" }]]);
  } finally { await run.close(); rmSync(directory, { recursive: true, force: true }); }
});

for (const action of ["finish", "stop", "unsupported", "cancel-failed", "expired"] as const) test(`native Deferred ${action} keeps the original handle, credentials and Session affinity`, { timeout: 10000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), "molibot-pi-run-deferred-"));
  const deferredModel = { ...model, provider: "native-deferred-fixture" };
  let submits = 0;
  const polled: string[] = [];
  const cancelled: string[] = [];
  const authentication: { key: boolean; session: boolean }[] = [];
  let reached!: () => void;
  const barrier = new Promise<void>(resolve => { reached = resolve; });
  const nativeModels = getPiModels();
  nativeModels.setProvider({ id: deferredModel.provider, name: "Fixture", getModels: () => [deferredModel],
    auth: { apiKey: { name: "Fixture", resolve: async () => ({ auth: { apiKey: "global-key-must-not-replace-run-key" } }) } },
    stream: () => { throw new Error("Polling must not submit again"); },
    streamSimple: () => { throw new Error("Polling must not submit again"); },
    fetchDeferred: (_model, handle, opts) => {
      polled.push(handle.id);
      authentication.push({ key: opts?.apiKey === "fixture-key", session: opts?.headers?.[SESSION_AFFINITY_HEADER] === "session-affinity" });
      reached();
      const stream = createAssistantMessageEventStream();
      const message = { ...answer(), provider: deferredModel.provider };
      if (action === "expired") { stream.push({ type: "error", reason: "error", error: { ...message, stopReason: "error", errorMessage: "Original job expired" } }); stream.end(); }
      else if (action === "finish") { stream.push({ type: "done", reason: "stop", message }); stream.end(); }
      else opts?.signal?.addEventListener("abort", () => {
        const aborted = { ...message, stopReason: "aborted" as const, content: [] };
        stream.push({ type: "error", reason: "aborted", error: aborted }); stream.end();
      }, { once: true });
      return stream;
    },
    cancelDeferred: action === "unsupported" ? undefined : async (_model, handle, opts) => {
      authentication.push({ key: opts?.apiKey === "fixture-key", session: opts?.headers?.[SESSION_AFFINITY_HEADER] === "session-affinity" });
      cancelled.push(handle.id);
      if (action === "cancel-failed") throw new Error("Remote cancellation failed");
    }
  });
  const run = new PiRunSession({ initialState: { model: deferredModel, systemPrompt: "Answer", messages: [], tools: [] },
    sessionId: "session-affinity", getApiKey: () => "fixture-key",
    streamFn: () => {
      submits++;
      const stream = createAssistantMessageEventStream();
      const message: AssistantMessage = { ...answer(), provider: deferredModel.provider, content: [], stopReason: "deferred",
        deferred: { id: "original-remote-handle", provider: deferredModel.provider, modelId: deferredModel.id, api: deferredModel.api, pollAfterMs: 1 } };
      stream.push({ type: "done", reason: "deferred", message }); stream.end(); return stream;
    } });
  try {
    const outcomes: string[] = [];
    run.startTurn(); run.bindRun({ ...binding(directory), models: [deferredModel], onDeferredCancel: async outcome => { outcomes.push(outcome); } });
    const work = run.prompt("Answer asynchronously");
    const settled = work.then(() => undefined, error => error);
    await Promise.race([barrier, settled.then(error => { throw error ?? new Error("Deferred response finished before polling"); })]);
    if (["stop", "unsupported", "cancel-failed"].includes(action)) run.abort();
    await settled;
    assert.deepEqual(authentication, ["stop", "cancel-failed"].includes(action) ? [{ key: true, session: true }, { key: true, session: true }] : [{ key: true, session: true }]);
    assert.equal(submits, 1);
    assert.deepEqual(polled, ["original-remote-handle"]);
    assert.deepEqual(cancelled, ["stop", "cancel-failed"].includes(action) ? ["original-remote-handle"] : []);
    assert.deepEqual(outcomes, action === "unsupported" ? ["unsupported"] : action === "cancel-failed" ? ["failed"] : action === "stop" ? ["requested"] : []);
    if (action === "expired") assert.match(JSON.stringify(run.state.messages), /Original job expired/);
    if (action === "finish") assert.match(JSON.stringify(run.state.messages), /Done/);
  } finally { await run.close(); nativeModels.deleteProvider(deferredModel.provider); rmSync(directory, { recursive: true, force: true }); }
});

test("native context compaction is used by the next request and survives reopen", { timeout: 10000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), "molibot-pi-compaction-"));
  const requests: string[] = [];
  const generations = new Set<string>();
  const options = { initialState: { model, systemPrompt: "Answer", messages: [], tools: [] },
    getApiKey: () => "fixture", streamFn: (_model: Model<any>, context: { messages: readonly import("@earendil-works/pi-ai").Message[] }) => {
      requests.push(JSON.stringify(context.messages));
      const stream = createAssistantMessageEventStream();
      stream.push({ type: "done" as const, reason: "stop" as const, message: answer() }); stream.end(); return stream;
    } };
  const run = new PiRunSession(options);
  try {
    run.startTurn(); run.bindRun({ ...binding(directory), beforeGeneration: id => { generations.add(id); } });
    await run.prompt("old oversized context");
    await run.replaceContext([{ role: "user", content: "[context summary] short", timestamp: 1 }]);
    await run.continue();
    assert.match(requests[1]!, /context summary/);
    assert.doesNotMatch(requests[1]!, /old oversized context/);
    assert.equal(generations.size, 2);
    await run.close();
    const restored = new PiRunSession(options);
    try {
      restored.startTurn(); restored.bindRun(binding(directory)); await restored.prompt("retry input");
      assert.equal(requests.length, 2);
      assert.doesNotMatch(JSON.stringify(restored.state.messages), /old oversized context/);
      assert.match(JSON.stringify(restored.state.messages), /context summary/);
    } finally { await restored.close(); }
  } finally { await run.close(); rmSync(directory, { recursive: true, force: true }); }
});

test("native parent owns and restores the same child conversation across approval suspension", { timeout: 10000 }, async () => {
  const { currentPiInvocation } = await import("$lib/server/agent/durable/piInvocation.js");
  const directory = mkdtempSync(join(tmpdir(), "molibot-pi-owned-child-"));
  let approved = false;
  let reads = 0;
  let writes = 0;
  let rootRequests = 0;
  let childRequests = 0;
  const childIds: string[] = [];
  const childTools = [{ name: "read", label: "Read", description: "Read", replay: "safe" as const,
    parameters: { type: "object" as const, properties: {} }, execute: async () => {
      reads++; return { content: [{ type: "text" as const, text: "Read" }], details: {} };
    } }, { name: "write", label: "Write", description: "Write", parameters: { type: "object" as const, properties: {} },
    prepareInvocation: async (_id: string, _args: unknown, _signal?: AbortSignal, _update?: unknown, requestId?: string) => {
      if (!approved) return { content: [{ type: "text" as const, text: "Waiting" }], details: {}, isError: true, terminate: true,
        metadata: { status: "waiting_for_approval", approvalRequestId: "child-approval" } };
      assert.equal(requestId, "child-approval");
      return { cancel: () => {}, execute: async () => {
        writes++; return { content: [{ type: "text" as const, text: "Written" }], details: {} };
      } };
    }, execute: async () => { throw new Error("Preparation owns the child effect"); }
  }];
  const delegate = { name: "subagent", label: "Delegate", description: "Delegate", replay: "safe" as const,
    parameters: { type: "object" as const, properties: {} }, execute: async () => {
      const native = currentPiInvocation();
      assert.ok(native);
      const child = await native.child({ key: "worker:1", model, instructions: "CHILD", tools: ["read", "write"], readOnlyShell: false });
      childIds.push(child.sessionId);
      try { await child.prompt("Child task"); return { content: [{ type: "text" as const, text: "Child completed" }], details: {} }; }
      finally { await child.dispose(); }
    } };
  const options = { initialState: { model, systemPrompt: "ROOT", messages: [], tools: [delegate] }, getApiKey: () => "fixture",
    streamFn: (_model: Model<any>, context: import("@earendil-works/pi-ai").TranscriptContext) => {
      const child = JSON.stringify(context).includes("CHILD");
      const round = child ? ++childRequests : ++rootRequests;
      const message: AssistantMessage = round === 1 ? { ...answer(), stopReason: "toolUse", content: child
        ? ["read", "write"].map(name => ({ type: "toolCall", id: name, name, arguments: {} }))
        : [{ type: "toolCall", id: "delegate", name: "subagent", arguments: {} }] } : answer();
      const stream = createAssistantMessageEventStream(); stream.push({ type: "done" as const, reason: message.stopReason === "toolUse" ? "toolUse" as const : "stop" as const, message }); stream.end(); return stream;
    } };
  const bound = { ...binding(directory), childTools: () => childTools };
  const run = new PiRunSession(options);
  try {
    run.startTurn(); run.bindRun(bound); await run.prompt("Delegate work"); await run.close();
    assert.equal(reads, 1, JSON.stringify(run.state.messages)); assert.equal(writes, 0); assert.equal(rootRequests, 1); assert.equal(childRequests, 1);
    approved = true;
    const restored = new PiRunSession(options);
    try {
      restored.startTurn(); restored.bindRun(bound); await restored.prompt("Retry");
      assert.equal(reads, 1); assert.equal(writes, 1);
      assert.equal(rootRequests, 2); assert.equal(childRequests, 2);
      assert.equal(new Set(childIds).size, 1);
    } finally { await restored.close(); }
  } finally { await run.close(); rmSync(directory, { recursive: true, force: true }); }
});

test("child failure budget preserves its executed receipt and blocks the next request", { timeout: 10000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), "molibot-pi-child-budget-"));
  let effects = 0, childRequests = 0, rootRequests = 0;
  let childMessages: any[] = [];
  let childStop: string | undefined;
  const traces: Array<{ stage: string; data: Record<string, unknown> }> = [];
  const childTool = { name: "write", label: "Write", description: "Write", parameters: { type: "object" as const, properties: {} },
    execute: async () => { effects++; return { content: [{ type: "text" as const, text: "Partial write failed" }], details: {}, isError: true }; } };
  const delegate = { name: "subagent", label: "Delegate", description: "Delegate", replay: "safe" as const,
    parameters: { type: "object" as const, properties: {} }, execute: async () => {
      const native = currentPiInvocation()!;
      const child = await native.child({ key: "budget-worker", model, instructions: "CHILD_BUDGET", tools: ["write"], readOnlyShell: false });
      try { await child.prompt("Write"); childStop = child.state.runtimeStop?.reason; return { content: [{ type: "text" as const, text: childStop ?? "Child settled" }], details: {}, isError: Boolean(childStop) }; }
      finally { childMessages = [...child.state.messages]; await child.dispose(); }
    } };
  const options = { initialState: { model, systemPrompt: "ROOT", messages: [], tools: [delegate] },
    streamFn: (_model: Model<any>, context: import("@earendil-works/pi-ai").TranscriptContext) => {
      const child = JSON.stringify(context).includes("CHILD_BUDGET");
      const round = child ? ++childRequests : ++rootRequests;
      const message: AssistantMessage = round === 1 ? { ...answer(), stopReason: "toolUse", content: [{ type: "toolCall", id: "call", name: child ? "write" : "subagent", arguments: {} }] } : answer();
      const stream = createAssistantMessageEventStream(); stream.push({ type: "done", reason: message.stopReason === "toolUse" ? "toolUse" : "stop", message }); stream.end(); return stream;
    } };
  const bound = { ...binding(directory), childTools: () => [childTool], childBudgetLimits: { maxToolCalls: 5, maxToolFailures: 1, maxModelAttempts: 5 },
    onChildTrace: (stage: string, data: Record<string, unknown>) => traces.push({ stage, data }) };
  const run = new PiRunSession(options);
  try {
    run.startTurn(); run.bindRun(bound); await run.prompt("Delegate");
    assert.match(childStop!, /tool failures/);
    assert.equal(rootRequests, 2, "parent must generate a final answer after the child stops");
    assert.equal(run.state.messages.at(-1)?.role, "assistant");
    await run.close();
    assert.equal(effects, 1); assert.equal(childRequests, 1, JSON.stringify({ childMessages, traces }));
    assert.equal(childMessages.filter(message => message.role === "toolResult").length, 1);
    assert.equal(childMessages.find(message => message.role === "toolResult").isError, true);
    const before = traces.find(trace => trace.stage === "tool.call.before")!;
    const after = traces.find(trace => trace.stage === "tool.call.error")!;
    assert.equal(before.data.toolCallId, after.data.toolCallId);
    assert.match(String(before.data.toolCallId), /^pi:child:/);
    const restored = new PiRunSession(options);
    try { restored.startTurn(); restored.bindRun(bound); await restored.prompt("Retry"); assert.equal(effects, 1); assert.equal(childRequests, 1); }
    finally { await restored.close(); }
  } finally { await run.close(); rmSync(directory, { recursive: true, force: true }); }
});

test("parallel native children sharing a provider call id retain separate preparations", { timeout: 10000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), "molibot-pi-child-parallel-"));
  const effects: string[] = [];
  const rounds = new Map<string, number>();
  const childTools = [{ name: "write", label: "Write", description: "Write", parameters: { type: "object" as const, properties: { value: { type: "string" } } },
    prepareInvocation: async (_id: string, args: any) => ({ cancel: () => {}, execute: async () => {
      effects.push(args.value); return { content: [{ type: "text" as const, text: args.value }], details: {} };
    } }), execute: async () => { throw new Error("Prepared execution required"); } }];
  const delegate = { name: "subagent", label: "Delegate", description: "Delegate", replay: "safe" as const,
    parameters: { type: "object" as const, properties: {} }, execute: async () => {
      const native = currentPiInvocation()!;
      await Promise.all(["A", "B"].map(async key => {
        const child = await native.child({ key, model, instructions: `CHILD_${key}`, tools: ["write"], readOnlyShell: false });
        try { await child.prompt("Write"); } finally { await child.dispose(); }
      }));
      return { content: [{ type: "text" as const, text: "Both completed" }], details: {} };
    } };
  const run = new PiRunSession({ initialState: { model, systemPrompt: "ROOT", messages: [], tools: [delegate] },
    streamFn: (_model, context) => {
      const text = JSON.stringify(context); const key = text.includes("CHILD_A") ? "A" : text.includes("CHILD_B") ? "B" : "ROOT";
      const round = (rounds.get(key) ?? 0) + 1; rounds.set(key, round);
      const message: AssistantMessage = round === 1 ? { ...answer(), stopReason: "toolUse", content: [{ type: "toolCall", id: "shared-id", name: key === "ROOT" ? "subagent" : "write", arguments: { value: key } }] } : answer();
      const stream = createAssistantMessageEventStream(); stream.push({ type: "done", reason: message.stopReason === "toolUse" ? "toolUse" : "stop", message }); stream.end(); return stream;
    } });
  try { run.startTurn(); run.bindRun({ ...binding(directory), childTools: () => childTools }); await run.prompt("Delegate"); assert.deepEqual(effects.sort(), ["A", "B"]); }
  finally { await run.close(); rmSync(directory, { recursive: true, force: true }); }
});

test("read-only child shell authority blocks writes at the native tool boundary", { timeout: 10000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), "molibot-pi-child-readonly-"));
  let effects = 0, childRequests = 0, rootRequests = 0;
  let receipt = "";
  const bash = { name: "bash", label: "Bash", description: "Bash", parameters: { type: "object" as const, properties: { command: { type: "string" } } },
    execute: async () => { effects++; return { content: [{ type: "text" as const, text: "Executed" }], details: {} }; } };
  const delegate = { name: "subagent", label: "Delegate", description: "Delegate", replay: "safe" as const, parameters: { type: "object" as const, properties: {} },
    execute: async () => {
      const child = await currentPiInvocation()!.child({ key: "reader", model, instructions: "READONLY_CHILD", tools: ["bash"], readOnlyShell: true });
      try { await child.prompt("Inspect"); receipt = JSON.stringify(child.state.messages); return { content: [{ type: "text" as const, text: "Inspected" }], details: {} }; }
      finally { await child.dispose(); }
    } };
  const run = new PiRunSession({ initialState: { model, systemPrompt: "ROOT", messages: [], tools: [delegate] }, streamFn: (_model, context) => {
    const child = JSON.stringify(context).includes("READONLY_CHILD"); const round = child ? ++childRequests : ++rootRequests;
    const message: AssistantMessage = round === 1 ? { ...answer(), stopReason: "toolUse", content: [{ type: "toolCall", id: "call", name: child ? "bash" : "subagent", arguments: child ? { command: "touch changed.txt" } : {} }] } : answer();
    const stream = createAssistantMessageEventStream(); stream.push({ type: "done", reason: message.stopReason === "toolUse" ? "toolUse" : "stop", message }); stream.end(); return stream;
  } });
  try { run.startTurn(); run.bindRun({ ...binding(directory), childTools: () => [bash] }); await run.prompt("Inspect"); assert.equal(effects, 0); assert.match(receipt, /read-only inspection/); }
  finally { await run.close(); rmSync(directory, { recursive: true, force: true }); }
});

test("child model fallback continues the same owned conversation with its admitted catalog", { timeout: 10000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), "molibot-pi-child-fallback-"));
  const fallback = { ...model, id: "fallback" };
  const children: string[] = [], requested: string[] = [];
  const origins: Array<"parent" | "child" | undefined> = [];
  let rootRequests = 0;
  const delegate = { name: "subagent", label: "Delegate", description: "Delegate", replay: "safe" as const, parameters: { type: "object" as const, properties: {} },
    execute: async () => {
      for (const selected of [model, fallback]) {
        const child = await currentPiInvocation()!.child({ key: "fallback-child", model: selected, allowedModels: [model, fallback], instructions: "FALLBACK_CHILD", tools: [], readOnlyShell: true });
        children.push(child.sessionId);
        try { await child.prompt("Answer"); } finally { await child.dispose(); }
      }
      return { content: [{ type: "text" as const, text: "Fallback completed" }], details: {} };
    } };
  const run = new PiRunSession({ initialState: { model, systemPrompt: "ROOT", messages: [], tools: [delegate] }, streamFn: (selected, context, _options, origin) => {
    origins.push(origin);
    const child = JSON.stringify(context).includes("FALLBACK_CHILD");
    let message: AssistantMessage;
    if (child) { requested.push(selected.id); message = selected.id === model.id ? { ...answer(), stopReason: "error", errorMessage: "Temporary provider failure" } : { ...answer(), model: selected.id }; }
    else message = ++rootRequests === 1 ? { ...answer(), stopReason: "toolUse", content: [{ type: "toolCall", id: "call", name: "subagent", arguments: {} }] } : answer();
    const stream = createAssistantMessageEventStream();
    if (message.stopReason === "error") stream.push({ type: "error", reason: "error", error: message });
    else stream.push({ type: "done", reason: message.stopReason === "toolUse" ? "toolUse" : "stop", message });
    stream.end(); return stream;
  } });
  try {
    run.startTurn(); run.bindRun({ ...binding(directory), retryPolicy: "app", childTools: () => [] }); await run.prompt("Delegate");
    assert.deepEqual(requested, [model.id, fallback.id]); assert.equal(new Set(children).size, 1);
    assert.deepEqual(origins, ["parent", "child", "child", "parent"]);
  }
  finally { await run.close(); rmSync(directory, { recursive: true, force: true }); }
});

test("child compaction uses its native ledger and parent generation budget", { timeout: 10000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), "molibot-pi-child-compaction-"));
  const childModel = { ...model, id: "compact-child", contextWindow: 1200 };
  let rootRequests = 0, childRequests = 0, summaries = 0;
  let totalTokens = 0, childModels = 0;
  const paid: string[] = [];
  const usageDir = join(directory, "usage");
  let tracker = new AiUsageTracker({ usageDir });
  const usageReceipt = (receipt: Parameters<NonNullable<import("$lib/server/agent/durable/piConversation.js").PiConversationOptions["onChildUsage"]>>[0]) => tracker.record({ requestId: receipt.id, channel: "web", botId: "fixture", sessionId: "child-test", provider: receipt.provider, model: receipt.model, api: receipt.api, inputTokens: receipt.usage.input, outputTokens: receipt.usage.output, cacheReadTokens: receipt.usage.cacheRead, cacheWriteTokens: receipt.usage.cacheWrite, totalTokens: receipt.usage.totalTokens });
  const read = { name: "read", label: "Read", description: "Read", parameters: { type: "object" as const, properties: {} }, execute: async () => ({ content: [{ type: "text" as const, text: "Read completed" }], details: {} }) };
  const delegate = { name: "subagent", label: "Delegate", description: "Delegate", replay: "safe" as const, parameters: { type: "object" as const, properties: {} }, execute: async () => {
    const child = await currentPiInvocation()!.child({ key: "compact-worker", model: childModel, instructions: "CHILD_COMPACT", tools: ["read"], readOnlyShell: true });
    try { await child.prompt("Original task ".repeat(10)); totalTokens = child.state.usage!.totalTokens; childModels = child.state.budget!.modelTurns; return { content: [{ type: "text" as const, text: "Child complete" }], details: {} }; }
    finally { await child.dispose(); }
  } };
  const run = new PiRunSession({ initialState: { model, systemPrompt: "ROOT", messages: [], tools: [delegate] }, streamFn: (selected, context) => {
    const text = JSON.stringify(context);
    const summary = text.includes("context summarization assistant");
    const child = selected.id === childModel.id;
    let message: AssistantMessage;
    if (summary) { summaries++; message = { ...answer(), model: selected.id, content: [{ type: "text", text: "Stored task summary" }] }; }
    else if (child) {
      childRequests++;
      if (childRequests === 1) message = { ...answer(), model: selected.id, stopReason: "toolUse", content: [{ type: "toolCall", id: "read", name: "read", arguments: {} }], usage: { ...answer().usage, input: 5000, totalTokens: 5001 } };
      else { assert.ok(text.includes("Stored task summary")); assert.ok(!text.includes("Original task ".repeat(5))); message = { ...answer(), model: selected.id }; }
    } else message = ++rootRequests === 1 ? { ...answer(), stopReason: "toolUse", content: [{ type: "toolCall", id: "delegate", name: "subagent", arguments: {} }] } : answer();
    const stream = createAssistantMessageEventStream(); stream.push({ type: "done", reason: message.stopReason === "toolUse" ? "toolUse" : "stop", message }); stream.end(); return stream;
  } });
  try {
    run.startTurn(); run.bindRun({ ...binding(directory), childTools: () => [read], childCompaction: { enabled: true, reserveTokens: 200, keepRecentTokens: 1 },
      onChildUsage: usageReceipt, childBudgetLimits: { maxToolCalls: 5, maxToolFailures: 5, maxModelAttempts: 5 }, beforeGeneration: id => { if (id.includes(":child:")) paid.push(id); } });
    await run.prompt("Delegate");
    assert.equal(summaries, 1, JSON.stringify(run.state.messages)); assert.equal(childRequests, 2);
    assert.equal(totalTokens, 5005); assert.equal(childModels, 3); assert.equal(paid.length, 3); assert.equal(new Set(paid).size, 3);
    assert.equal(tracker.getSessionUsage("child-test").totalTokens, 5005);
    assert.ok(tracker.list().every(record => record.model === childModel.id));
    const receipts = tracker.list().length;
    await run.close(); tracker = new AiUsageTracker({ usageDir });
    run.startTurn(); run.bindRun({ ...binding(directory), childTools: () => [read], onChildUsage: usageReceipt });
    await run.prompt("Delegate");
    assert.equal(tracker.getSessionUsage("child-test").totalTokens, 5005);
    assert.equal(tracker.list().length, receipts);
    assert.equal(summaries, 1); assert.equal(childRequests, 2);
  } finally { await run.close(); rmSync(directory, { recursive: true, force: true }); }
});

test("native model failures allow six retries, survive reopen, and count each failed generation once", { timeout: 20000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), "molibot-pi-model-retries-"));
  const limits = { maxToolCalls: 100, maxToolFailures: 6, maxModelAttempts: 6 };
  const { RunBudget } = await import("./runtimeBudget.js");
  const { RunBudgetStore } = await import("./runBudgetStore.js");
  const budgetPath = join(directory, "budget.sqlite");
  let budget = new RunBudget(limits, new RunBudgetStore(budgetPath, "run", limits));
  let requests = 0;
  let run: PiRunSession | undefined;
  const errors: string[] = [];
  const open = () => {
    run = new PiRunSession({ initialState: { model, tools: [], messages: [] }, getApiKey: () => "fixture",
      streamFn: () => { requests++; throw new Error("Temporary provider failure"); } });
    run.startTurn(); run.bindRun({ ...binding(directory),
      beforeGeneration: () => { if (budget.getExceededKind() === "modelFailures") throw new Error(budget.getExceededReason()); },
      onGenerationError: id => { errors.push(id); budget.tryRecordModelFailure(id); } });
  };
  try {
    open();
    await run!.prompt("Retry this request");
    assert.equal(requests, 1);
    assert.equal(budget.snapshot().modelFailures, 1);
    budget.tryRecordModelFailure(errors[0]);
    assert.equal(budget.snapshot().modelFailures, 1, "duplicate failure receipt must not spend another retry");
    await run!.close(); budget.close();
    budget = new RunBudget(limits, new RunBudgetStore(budgetPath, "run", limits));
    open(); await run!.prompt("Retry this request");
    for (let retry = 0; retry < 6; retry++) await run!.continue();
    assert.equal(requests, 7, "one initial request plus six failed retries");
    assert.equal(budget.getExceededKind(), "modelFailures");
    await assert.rejects(() => run!.continue(), /Run budget exceeded/);
    assert.equal(requests, 7, "exhausted budget must prevent another provider request");
  } finally { await run?.close(); budget.close(); rmSync(directory, { recursive: true, force: true }); }
});

test("native child bash completes through the same ToolRuntime as its parent delegation", { timeout: 10000 }, async () => {
  const { ToolRegistry, ToolRuntime } = await import("$lib/server/agent/tools/toolRuntime.js");
  const { bindToolRuntime } = await import("$lib/server/agent/tools/preparedTool.js");
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const directory = mkdtempSync(join(tmpdir(), "molibot-child-shell-lock-"));
  const registry = new ToolRegistry();
  const runtime = new ToolRuntime(registry, { executionTimeoutMs: 500 });
  const effects: string[] = [];
  let shellOutput = "", roots = 0, children = 0;
  const buildContext = (signal: AbortSignal | undefined, id: string): import("$lib/server/agent/tools/toolTypes.js").ToolExecutionContext => ({
    runId: "isolated", sessionId: "isolated", workspaceId: "", actorId: "fixture", cwd: directory, toolCallId: id, signal,
    fs: { readText: async () => "", writeText: async () => {} }, shell: { run: async () => ({ exitCode: 0, stdout: "", stderr: "" }) },
    network: { fetch: async () => ({}) }, emit: () => {},
    onSideEffectPreflight: async effect => { effects.push(`intent:${effect.toolId}`); },
    onSideEffectReceipt: async effect => { effects.push(`receipt:${effect.toolId}`); }
  });
  registry.register({ id: "bash", name: "bash", description: "Shell", inputSchema: {}, risk: "low", source: "builtin", handler: async () => {
    const result = await promisify(execFile)("/bin/sh", ["-c", "pwd && ls -la"], { cwd: directory });
    shellOutput = result.stdout;
    return { ok: true, content: [{ type: "text", text: result.stdout }] };
  } });
  registry.register({ id: "subagent", name: "subagent", description: "Delegate", inputSchema: {}, risk: "low", source: "builtin", handler: async () => {
    const child = await currentPiInvocation()!.child({ key: "worker", model, instructions: "LOCK_CHILD", tools: ["bash"], readOnlyShell: false });
    try { await child.prompt("Inspect workspace"); return { ok: true, content: [{ type: "text", text: "Child finished" }] }; }
    finally { await child.dispose(); }
  } });
  const bind = (name: string) => bindToolRuntime({ name, label: name, description: name, parameters: { type: "object", properties: {} } }, runtime, buildContext);
  const run = new PiRunSession({ initialState: { model, systemPrompt: "ROOT", messages: [], tools: [bind("subagent")] },
    streamFn: (_model, context) => {
      const child = JSON.stringify(context).includes("LOCK_CHILD");
      const round = child ? ++children : ++roots;
      const message: AssistantMessage = round === 1 ? { ...answer(), stopReason: "toolUse", content: [{ type: "toolCall", id: "call", name: child ? "bash" : "subagent", arguments: {} }] } : answer();
      const stream = createAssistantMessageEventStream(); stream.push({ type: "done", reason: message.stopReason === "toolUse" ? "toolUse" : "stop", message }); stream.end(); return stream;
    } });
  try {
    run.startTurn(); run.bindRun({ ...binding(directory), childTools: () => [bind("bash")] });
    await run.prompt("Delegate inspection");
    assert.match(shellOutput, /molibot-child-shell-lock-/);
    assert.equal(roots, 2); assert.equal(children, 2);
    assert.deepEqual(effects, ["intent:bash", "receipt:bash"]);
  } finally { await run.close(); rmSync(directory, { recursive: true, force: true }); }
});


test("native child normal work exceeds twelve rounds without spending model retries", { timeout: 10000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), "molibot-child-long-work-"));
  let childRequests = 0, roots = 0, effects = 0;
  let childBudget: import("./runtimeBudget.js").RunBudgetSnapshot | undefined;
  const read = { name: "read", label: "Read", description: "Read", parameters: { type: "object" as const, properties: {} },
    execute: async () => { effects++; return { content: [{ type: "text" as const, text: "Progress" }], details: {} }; } };
  const delegate = { name: "subagent", label: "Delegate", description: "Delegate", parameters: { type: "object" as const, properties: {} },
    execute: async () => {
      const child = await currentPiInvocation()!.child({ key: "long", model, instructions: "LONG_CHILD", tools: ["read"], readOnlyShell: false });
      try { await child.prompt("Work"); childBudget = child.state.budget; assert.equal(child.state.runtimeStop, undefined);
        return { content: [{ type: "text" as const, text: "Child completed" }], details: {} }; }
      finally { await child.dispose(); }
    } };
  const run = new PiRunSession({ initialState: { model, systemPrompt: "ROOT", tools: [delegate], messages: [] }, streamFn: (_m, context) => {
    const child = JSON.stringify(context).includes("LONG_CHILD");
    const round = child ? ++childRequests : ++roots;
    const message: AssistantMessage = (child ? round <= 14 : round === 1)
      ? { ...answer(), stopReason: "toolUse", content: [{ type: "toolCall", id: `call-${round}`, name: child ? "read" : "subagent", arguments: {} }] } : answer();
    const stream = createAssistantMessageEventStream(); stream.push({ type: "done", reason: message.stopReason === "toolUse" ? "toolUse" : "stop", message }); stream.end(); return stream;
  } });
  try {
    run.startTurn(); run.bindRun({ ...binding(directory), childTools: () => [read], childBudgetLimits: { maxToolCalls: 100, maxToolFailures: 6, maxModelAttempts: 12 } });
    await run.prompt("Delegate"); assert.equal(childRequests, 15); assert.equal(effects, 14); assert.equal(childBudget?.modelFailures, 0); assert.equal(roots, 2);
  } finally { await run.close(); rmSync(directory, { recursive: true, force: true }); }
});

test("native child allows twelve failed model retries then returns control to its parent", { timeout: 10000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), "molibot-child-failed-retries-"));
  let childRequests = 0, roots = 0, stopped: string | undefined;
  const delegate = { name: "subagent", label: "Delegate", description: "Delegate", parameters: { type: "object" as const, properties: {} },
    execute: async () => {
      const child = await currentPiInvocation()!.child({ key: "failing", model, instructions: "FAILED_CHILD", tools: [], readOnlyShell: false });
      try { await child.prompt("Work"); stopped = child.state.runtimeStop?.reason;
        return { content: [{ type: "text" as const, text: stopped ?? "No stop reason" }], details: {}, isError: true }; }
      finally { await child.dispose(); }
    } };
  const run = new PiRunSession({ initialState: { model, systemPrompt: "ROOT", tools: [delegate], messages: [] }, streamFn: (_m, context) => {
    if (JSON.stringify(context).includes("FAILED_CHILD")) { childRequests++; throw new Error("Temporary provider failure"); }
    roots++;
    const message: AssistantMessage = roots === 1 ? { ...answer(), stopReason: "toolUse", content: [{ type: "toolCall", id: "delegate", name: "subagent", arguments: {} }] }
      : { ...answer(), content: [{ type: "text", text: "Not completed: child model exhausted retries; no files written." }] };
    const stream = createAssistantMessageEventStream(); stream.push({ type: "done", reason: message.stopReason === "toolUse" ? "toolUse" : "stop", message }); stream.end(); return stream;
  } });
  try {
    run.startTurn(); run.bindRun({ ...binding(directory), childTools: () => [], childBudgetLimits: { maxToolCalls: 100, maxToolFailures: 6, maxModelAttempts: 12 } });
    await run.prompt("Delegate"); assert.equal(childRequests, 13); assert.match(stopped!, /model failures/); assert.equal(roots, 2);
    assert.match(JSON.stringify(run.state.messages.at(-1)), /Not completed/);
  } finally { await run.close(); rmSync(directory, { recursive: true, force: true }); }
});

test("child retries failed generations from committed context without repeating a completed write", { timeout: 10000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), "molibot-child-retry-write-"));
  let roots = 0, children = 0, writes = 0;
  let failures = 0;
  const write = { name: "write", label: "Write", description: "Write", parameters: { type: "object" as const, properties: {} },
    execute: async () => { writes++; return { content: [{ type: "text" as const, text: "source.md written" }], details: {} }; } };
  const delegate = { name: "subagent", label: "Delegate", description: "Delegate", parameters: { type: "object" as const, properties: {} },
    execute: async () => {
      const child = await currentPiInvocation()!.child({ key: "repair", model, instructions: "RETRY_WRITE_CHILD", tools: ["write"], readOnlyShell: false });
      try { await child.prompt("Write and verify"); failures = child.state.budget!.modelFailures;
        assert.equal(child.state.runtimeStop, undefined);
        return { content: [{ type: "text" as const, text: "Verified" }], details: {} }; }
      finally { await child.dispose(); }
    } };
  const run = new PiRunSession({ initialState: { model, systemPrompt: "ROOT", tools: [delegate], messages: [] }, streamFn: (_m, context) => {
    const child = JSON.stringify(context).includes("RETRY_WRITE_CHILD");
    const round = child ? ++children : ++roots;
    if (child && (round === 2 || round === 3)) { assert.match(JSON.stringify(context), /source.md written/); throw new Error("Temporary model failure"); }
    const message: AssistantMessage = round === 1 ? { ...answer(), stopReason: "toolUse", content: [{ type: "toolCall", id: "call", name: child ? "write" : "subagent", arguments: {} }] } : answer();
    const stream = createAssistantMessageEventStream(); stream.push({ type: "done", reason: message.stopReason === "toolUse" ? "toolUse" : "stop", message }); stream.end(); return stream;
  } });
  try {
    run.startTurn(); run.bindRun({ ...binding(directory), childTools: () => [write], childBudgetLimits: { maxToolCalls: 100, maxToolFailures: 6, maxModelAttempts: 12 } });
    await run.prompt("Delegate"); assert.equal(children, 4); assert.equal(failures, 2); assert.equal(writes, 1); assert.equal(roots, 2);
  } finally { await run.close(); rmSync(directory, { recursive: true, force: true }); }
});

test("child tool budget blocks remaining effects in the same model batch and returns to parent", { timeout: 10000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), "molibot-child-batch-budget-"));
  let roots = 0, children = 0, writes = 0, reason: string | undefined;
  const write = { name: "write", label: "Write", description: "Write", parameters: { type: "object" as const, properties: {} },
    execute: async () => { writes++; return { content: [{ type: "text" as const, text: "Written" }], details: {} }; } };
  const delegate = { name: "subagent", label: "Delegate", description: "Delegate", parameters: { type: "object" as const, properties: {} },
    execute: async () => {
      const child = await currentPiInvocation()!.child({ key: "batch", model, instructions: "BATCH_BUDGET_CHILD", tools: ["write"], readOnlyShell: false });
      try { await child.prompt("Write"); reason = child.state.runtimeStop?.reason;
        return { content: [{ type: "text" as const, text: reason ?? "No stop reason" }], details: {}, isError: Boolean(reason) }; }
      finally { await child.dispose(); }
    } };
  const run = new PiRunSession({ initialState: { model, systemPrompt: "ROOT", tools: [delegate], messages: [] }, streamFn: (_m, context) => {
    const child = JSON.stringify(context).includes("BATCH_BUDGET_CHILD");
    const round = child ? ++children : ++roots;
    const message: AssistantMessage = round === 1 ? { ...answer(), stopReason: "toolUse", content: child
      ? ["one", "two"].map(id => ({ type: "toolCall" as const, id, name: "write", arguments: {} }))
      : [{ type: "toolCall", id: "delegate", name: "subagent", arguments: {} }] } : answer();
    const stream = createAssistantMessageEventStream(); stream.push({ type: "done", reason: message.stopReason === "toolUse" ? "toolUse" : "stop", message }); stream.end(); return stream;
  } });
  try {
    run.startTurn(); run.bindRun({ ...binding(directory), childTools: () => [write], childBudgetLimits: { maxToolCalls: 1, maxToolFailures: 6, maxModelAttempts: 12 } });
    await run.prompt("Delegate"); assert.equal(writes, 1); assert.match(reason!, /tool calls/); assert.equal(roots, 2);
  } finally { await run.close(); rmSync(directory, { recursive: true, force: true }); }
});

test("the attempt window survives a projection rebase that prepends conversation history", () => {
  // 2026-10-18: candidate 1 checkpointed a short post-refresh array, its prompt
  // reloaded the projection with imported history back in front, and the stale
  // index window swept up seven old replies — one read as this attempt's answer,
  // model failover stopped at candidate 2 of 21. The window must anchor on the
  // checkpoint tail instead of a captured index.
  const run = new PiRunSession({ initialState: { model, systemPrompt: "S", tools: [], messages: [] }, streamFn: () => {
    const stream = createAssistantMessageEventStream(); stream.end(); return stream;
  } });
  const staleReply = { ...answer(), content: [{ type: "text" as const, text: "几点，供参考：旧回复" }], timestamp: 1000 };
  const boundaryUser = { role: "user" as const, content: [{ type: "text" as const, text: "再说一个" }], timestamp: 2000 };
  const firstFailure = { ...answer(), content: [], timestamp: 3000, stopReason: "error" as const, errorMessage: "401" };
  const secondFailure = { ...answer(), content: [], timestamp: 4000, stopReason: "error" as const, errorMessage: "402" };
  // Candidate 1's checkpoint: the rebased array left behind by candidate 0.
  const checkpoint: AgentMessage[] = [boundaryUser, firstFailure];
  // The prompt reloaded the projection: history back in front, one new failure appended.
  run.state.messages = [staleReply, { ...staleReply }, boundaryUser, firstFailure, secondFailure];
  const attemptWindow = run.messagesAddedSince(checkpoint);
  assert.deepEqual(attemptWindow, [secondFailure]);
});

test("the attempt window returns checkpoint-appended messages in the ordinary append-only case", () => {
  const run = new PiRunSession({ initialState: { model, systemPrompt: "S", tools: [], messages: [] }, streamFn: () => {
    const stream = createAssistantMessageEventStream(); stream.end(); return stream;
  } });
  const historyA = { role: "user" as const, content: [{ type: "text" as const, text: "history" }], timestamp: 1 };
  const checkpoint: AgentMessage[] = [historyA];
  const newUser = { role: "user" as const, content: [{ type: "text" as const, text: "new question" }], timestamp: 2 };
  const newAnswer = { ...answer(), content: [{ type: "text" as const, text: "Done" }], timestamp: 3 };
  run.state.messages = [historyA, newUser, newAnswer];
  assert.deepEqual(run.messagesAddedSince(checkpoint), [newUser, newAnswer]);
});

test("the attempt window anchors through refreshed message clones", () => {
  // refresh() rebuilds every message object; identity must survive via structure.
  const run = new PiRunSession({ initialState: { model, systemPrompt: "S", tools: [], messages: [] }, streamFn: () => {
    const stream = createAssistantMessageEventStream(); stream.end(); return stream;
  } });
  const checkpointTail = { ...answer(), content: [{ type: "text" as const, text: "partial" }], timestamp: 5000, stopReason: "error" as const, errorMessage: "boom" };
  const checkpoint: AgentMessage[] = [{ role: "user" as const, content: [{ type: "text" as const, text: "q" }], timestamp: 4 }, checkpointTail];
  const clonedTail = { ...checkpointTail, content: [{ type: "text" as const, text: "partial" }] };
  const next = { ...answer(), content: [{ type: "text" as const, text: "fresh" }], timestamp: 6000 };
  run.state.messages = [clonedTail, next];
  assert.deepEqual(run.messagesAddedSince(checkpoint), [next]);
});

test("opening an existing run recovers its answer while excluding imported conversation history", async () => {
  const directory = mkdtempSync(join(tmpdir(), "molibot-pi-history-boundary-"));
  const historical = { ...answer(), content: [{ type: "text" as const, text: "OLD CONVERSATION ANSWER" }] };
  let requests = 0;
  const options = { initialState: { model, tools: [], messages: [historical], systemPrompt: "Answer" }, getApiKey: () => "fixture",
    streamFn: () => { requests++; const stream = createAssistantMessageEventStream();
      stream.push({ type: "done" as const, reason: "stop" as const, message: answer() }); stream.end(); return stream; } };
  const first = new PiRunSession(options);
  let restored: PiRunSession | undefined;
  try {
    first.startTurn(); first.bindRun(binding(directory));
    assert.equal(first.isRecovering, false);
    await first.prompt("Current question");
    assert.equal(first.isRecovering, false, "creating run storage does not turn an active run into recovery");
    await first.close();
    restored = new PiRunSession(options);
    restored.startTurn(); restored.bindRun(binding(directory));
    assert.equal(restored.isRecovering, true);
    await restored.prompt("Current question");
    assert.equal(restored.isRecovering, false, "recovery admission is consumed once the native run opens");
    assert.equal(requests, 1, "a completed run is recovered without a new provider call");
    assert.match(JSON.stringify(restored.state.messages), /OLD CONVERSATION ANSWER/);
    const recovered = restored.messagesAddedSince([]);
    assert.doesNotMatch(JSON.stringify(recovered), /OLD CONVERSATION ANSWER/);
    assert.match(JSON.stringify(recovered), /Done/);
  } finally { await first.close(); await restored?.close(); rmSync(directory, { recursive: true, force: true }); }
});

for (const denied of [false, true]) test(`official nested calls ${denied ? "deny before effects" : "reuse results and preserve callbacks"} through the production adapter`, { timeout: 10000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), "molibot-pi-official-nested-"));
  let requests = 0;
  let effects = 0;
  const origins: Array<{ name: string; timestamp: number }> = [];
  const live: Array<{ id: string; name: string; isError: boolean }> = [];
  const run = new PiRunSession({ initialState: { model, systemPrompt: "Run", messages: [], tools: [
    { name: "parent", label: "Parent", description: "Parent", parameters: { type: "object", properties: {} }, execute: async () => {
      const { api, context } = currentPiInvocation()!;
      const first = await api.executeTool("leaf", {}, context, { key: "read" });
      const second = await api.executeTool("leaf", {}, context, { key: "read" });
      assert.deepEqual(second, first);
      assert.equal(first.isError, denied);
      if (!denied) {
        assert.equal(first.structuredOutput, "overridden leaf");
        const { decodePiToolDetails } = await import("../durable/piToolResult.js");
        assert.deepEqual(decodePiToolDetails(first.details).details, { receipt: "leaf" });
      }
      return { content: [{ type: "text", text: denied ? "Denied safely" : "Nested completed" }], details: {} };
    } },
    { name: "leaf", label: "Leaf", description: "Leaf", parameters: { type: "object", properties: {} }, execute: async () => {
      effects++; return { content: [{ type: "text", text: "raw leaf" }], details: {} };
    } }
  ] }, getApiKey: () => "fixture",
    beforeToolCall: async context => {
      origins.push({ name: context.toolCall.name, timestamp: context.assistantMessage.timestamp });
      return denied && context.toolCall.name === "leaf" ? { block: true, reason: "Fixture denied" } : undefined;
    },
    afterToolCall: async context => context.toolCall.name === "leaf"
      ? { content: [{ type: "text", text: "overridden leaf" }], details: { receipt: "leaf" } } : undefined,
    streamFn: () => {
      const first = ++requests === 1;
      const message: AssistantMessage = { ...answer(), timestamp: 42, stopReason: first ? "toolUse" : "stop",
        content: first ? [{ type: "toolCall", id: "parent-call", name: "parent", arguments: {} }] : [{ type: "text", text: "Done" }] };
      const stream = createAssistantMessageEventStream();
      stream.push({ type: "done", reason: first ? "toolUse" : "stop", message }); stream.end(); return stream;
    } });
  run.subscribe(event => { if (event.type === "tool_execution_end") live.push({ id: event.toolCallId, name: event.toolName, isError: event.isError }); });
  try {
    run.startTurn(); run.bindRun(binding(directory)); await run.prompt("Use a nested tool");
    assert.equal(effects, denied ? 0 : 1);
    assert.deepEqual(origins, [{ name: "parent", timestamp: 42 }, { name: "leaf", timestamp: 42 }]);
    assert.equal(requests, 2);
    assert.equal(run.state.messages.filter(message => message.role === "toolResult").length, 1);
    assert.equal(live.filter(event => event.id === "parent-call/read" && event.name === "leaf" && event.isError === denied).length, 1);
  } finally { await run.close(); rmSync(directory, { recursive: true, force: true }); }
});

test("native model streams remain hidden and deliver events after tool refresh", { timeout: 10000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), "molibot-pi-model-stream-"));
  const { createOwnedModelStream } = await import("../models/ownedModelOperations.js");
  const events: unknown[] = [];
  const owned = createOwnedModelStream(async (_input, emit) => {
    emit({ type: "delta", text: "hello" }); return { message: answer() };
  }, { wrap: tool => tool, invoke: (tool, id, args, signal) => currentPiInvocation()!.nested(tool, id, args, signal) });
  let requests = 0;
  let calls = 0;
  const parent = { name: "parent", label: "Parent", description: "Parent", parameters: { type: "object" as const, properties: {} }, execute: async () => {
    calls++;
    const value = await owned.stream({ model: { provider: model.provider, id: model.id }, context: { messages: [] }, options: undefined, simple: true }, event => events.push(event), new AbortController().signal);
    assert.equal(value.message.stopReason, "stop");
    return { content: [{ type: "text" as const, text: "Stream completed" }], details: {} };
  } };
  const run = new PiRunSession({ initialState: { model, systemPrompt: "Run", messages: [], tools: [parent] }, getApiKey: () => "fixture",
    beforeToolCall: async () => { await run.updateTools([parent]); return undefined; },
    streamFn: (_model, context) => {
      assert.ok(!getCurrentTools(context.messages).map(tool => tool.name).includes("modelsStream"));
      const first = ++requests === 1;
      const message: AssistantMessage = { ...answer(), stopReason: first ? "toolUse" : "stop",
        content: first ? [{ type: "toolCall", id: "stream-parent", name: "parent", arguments: {} }] : [{ type: "text", text: "Done" }] };
      const stream = createAssistantMessageEventStream(); stream.push({ type: "done", reason: first ? "toolUse" : "stop", message }); stream.end(); return stream;
    } });
  try {
    run.startTurn(); run.bindRun({ ...binding(directory), nativeTools: () => [owned.tool] }); await run.prompt("Stream");
    assert.equal(calls, 1); assert.deepEqual(events, [{ type: "delta", text: "hello" }]);
    assert.equal(requests, 2);
    assert.match(JSON.stringify(run.state.messages), /Stream completed/);
  } finally { await run.close(); rmSync(directory, { recursive: true, force: true }); }
});

test("a nested timeout waits for the native tool handler to settle", { timeout: 10000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), "molibot-pi-nested-timeout-"));
  const cancelled = new AbortController();
  let settled = false;
  let requests = 0;
  const leaf = { name: "slow", label: "Slow", description: "Slow", parameters: { type: "object" as const, properties: {} },
    execute: async (_id: string, _args: unknown, signal?: AbortSignal) => {
      cancelled.abort(new Error("fixture timeout"));
      await new Promise<void>(resolve => {
        if (signal?.aborted) resolve();
        else signal?.addEventListener("abort", () => resolve(), { once: true });
      });
      await new Promise(resolve => setImmediate(resolve));
      settled = true;
      return { content: [{ type: "text" as const, text: "Stopped" }], details: {} };
    } };
  const parent = { ...leaf, name: "parent", execute: async () => {
    await assert.rejects(currentPiInvocation()!.nested(leaf, "slow-host", {}, cancelled.signal), /fixture timeout/);
    assert.equal(settled, true, "the parent must not release its effect slot while the handler is still running");
    return { content: [{ type: "text" as const, text: "Timeout settled" }], details: {} };
  } };
  const run = new PiRunSession({ initialState: { model, systemPrompt: "Run", messages: [], tools: [parent, leaf] }, getApiKey: () => "fixture",
    streamFn: () => {
      const first = ++requests === 1;
      const message: AssistantMessage = { ...answer(), stopReason: first ? "toolUse" : "stop",
        content: first ? [{ type: "toolCall", id: "timeout-parent", name: "parent", arguments: {} }] : [{ type: "text", text: "Done" }] };
      const stream = createAssistantMessageEventStream(); stream.push({ type: "done", reason: first ? "toolUse" : "stop", message }); stream.end(); return stream;
    } });
  try {
    run.startTurn(); run.bindRun(binding(directory)); await run.prompt("Timeout");
    assert.equal(settled, true); assert.equal(requests, 2);
    assert.match(JSON.stringify(run.state.messages), /Timeout settled/);
  } finally { await run.close(); rmSync(directory, { recursive: true, force: true }); }
});
