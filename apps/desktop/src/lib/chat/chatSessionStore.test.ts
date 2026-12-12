import assert from "node:assert/strict";
import test from "node:test";

const globals = globalThis as any;
globals.$state = Object.assign((value: unknown) => value, { raw: (value: unknown) => value });
globals.$derived = Object.assign((value: unknown) => value, { by: (read: () => unknown) => read() });
const { ChatSessionStore } = await import("./chatSessionStore.svelte");

test("reconnect adopts orphaned runs for recovery instead of aborting them", async () => {
  const originalFetch = globalThis.fetch;
  const stops: any[] = [];
  let available = false;
  globalThis.fetch = async (input, init) => {
    if (!available) throw new Error("isolated service unavailable");
    if (String(input).endsWith("/session-runs")) return new Response(JSON.stringify({ ok: true, runs: [
      { profileId: "default", sessionId: "background-session", runId: "background-attempt" },
      { profileId: "default", sessionId: "orphan-session", runId: "orphan-turn" },
      { profileId: "default", sessionId: "missing-identity" }
    ] }));
    stops.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify({ ok: true }));
  };
  try {
    const store = new ChatSessionStore();
    store.init({ endpoint: () => "http://isolated.invalid", modelReady: () => true,
      labels: () => ({} as any), loadTranscript: async () => [] });
    // The recovery loop polls with timers; stub the controller's entry point so
    // the store contract (who gets adopted, and that nothing is aborted) is what
    // this test asserts.
    const recovered: string[] = [];
    (store.registry as any).getOrCreate = (_profileId: string, sessionId: string) => ({
      controller: { sending: false, recoverRunningTurn: async () => { recovered.push(sessionId); } }
    });
    assert.equal(await store.reconnect(), 0);
    assert.deepEqual(stops, []);
    available = true;
    assert.equal(await store.reconnect(), 2);
    assert.deepEqual(recovered, ["background-session", "orphan-session"], "runs with identity are adopted");
    assert.deepEqual(stops, [], "reconnect must not abort the runs it adopts");
  } finally { globalThis.fetch = originalFetch; }
});

test("recovering an in-flight session keeps its persisted history visible while polling", async () => {
  const originalFetch = globalThis.fetch;
  let releasePoll!: () => void;
  const pollGate = new Promise<void>((resolve) => { releasePoll = resolve; });
  let pollCalls = 0;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith("/session-runs")) {
      pollCalls += 1;
      if (pollCalls === 1) {
        return new Response(JSON.stringify({
          ok: true,
          runs: [{ profileId: "default", sessionId: "s-recover", runId: "run-1" }]
        }));
      }
      await pollGate;
      return new Response(JSON.stringify({ ok: true, runs: [] }));
    }
    const body = JSON.parse(String(init?.body ?? "{}"));
    if (body.action === "list_pending") {
      return new Response(JSON.stringify({ ok: true, approvals: [] }));
    }
    return new Response(JSON.stringify({ ok: true }));
  };
  try {
    const store = new ChatSessionStore();
    const history = [
      { id: "m-1", conversationId: "s-recover", role: "user" as const, content: "first turn", createdAt: "2026-11-08T05:25:00Z" },
      { id: "m-2", conversationId: "s-recover", role: "assistant" as const, content: "first reply", createdAt: "2026-11-08T05:28:00Z" }
    ];
    store.init({
      endpoint: () => "http://isolated.invalid",
      modelReady: () => true,
      labels: () => ({
        working: "Working", uploading: "Uploading", recognizingImage: "Recognizing",
        stopped: "Stopped", idle: "Idle", resuming: "已处理，正在继续…"
      }),
      loadTranscript: async () => history
    });

    assert.equal(await store.reconnect(), 1);
    await store.selectSession("default", "s-recover");
    assert.equal(store.registry.active?.controller.sending, true);
    assert.equal(store.registry.active?.controller.activity, "Working");
    assert.deepEqual(
      store.registry.active?.messages.map((m) => m.content),
      ["first turn", "first reply"],
      "persisted history must remain visible while recoverRunningTurn is polling"
    );

    releasePoll();
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("first send retains its draft settings while another Agent becomes active", async () => {
  const originalFetch = globalThis.fetch;
  let release!: (response: Response) => void;
  globalThis.fetch = async () => new Promise<Response>(resolve => { release = resolve; });
  try {
    const store = new ChatSessionStore();
    const snapshots: unknown[] = [];
    const sent: unknown[] = [];
    store.init({ endpoint: () => "http://isolated.invalid", modelReady: () => true,
      labels: () => ({} as any), loadTranscript: async () => [],
      onDraftSessionCreated: (_profile, _id, draft) => { snapshots.push(draft); } });
    store.newConversationDraft("personal", "researcher");
    store.draftStore.update("__new_conversation__:agent:researcher", { modelKey: "research-model", thinkingLevel: "high" });
    (store.registry as any).getOrCreate = () => ({ controller: { send: async (input: unknown) => { sent.push(input); } } });
    const pending = store.send("Research", []);
    store.newConversationDraft("personal", "writer");
    store.draftStore.update("__new_conversation__:agent:writer", { text: "Writer draft", modelKey: "writer-model" });
    release(new Response(JSON.stringify({ ok: true, session: { id: "research-session" }, reused: false })));
    await pending;
    assert.equal(store.draftProfileId, "personal");
    assert.equal(store.draftAgentId, "writer");
    assert.equal(store.draftMode, true);
    assert.equal(store.registry.active, undefined);
    assert.equal((snapshots[0] as { modelKey: string }).modelKey, "research-model");
    assert.equal(store.draftStore.get("__new_conversation__:agent:writer").text, "Writer draft");
    assert.deepEqual(sent, [{ message: "Research", files: [] }]);
  } finally { globalThis.fetch = originalFetch; }
});

test("first send does not consume a new draft after returning to the same Agent", async () => {
  const originalFetch = globalThis.fetch;
  let release!: (response: Response) => void;
  globalThis.fetch = async () => new Promise<Response>(resolve => { release = resolve; });
  try {
    const store = new ChatSessionStore();
    const snapshots: unknown[] = [];
    const sent: unknown[] = [];
    store.init({ endpoint: () => "http://isolated.invalid", modelReady: () => true,
      labels: () => ({} as any), loadTranscript: async () => [],
      onDraftSessionCreated: (_profile, _id, draft) => { snapshots.push(draft); } });
    store.newConversationDraft("personal", "researcher");
    store.draftStore.update("__new_conversation__:agent:researcher", { modelKey: "research-model", thinkingLevel: "high" });
    (store.registry as any).getOrCreate = () => ({ controller: { send: async (input: unknown) => { sent.push(input); } } });
    const pending = store.send("Research", []);
    store.newConversationDraft("personal", "writer");
    store.draftStore.update("__new_conversation__:agent:writer", { text: "Writer draft", modelKey: "writer-model" });
    store.newConversationDraft("personal", "researcher");
    store.draftStore.update("__new_conversation__:agent:researcher", { text: "New research draft", modelKey: "new-model" });
    release(new Response(JSON.stringify({ ok: true, session: { id: "research-session" }, reused: false })));
    await pending;
    assert.equal(store.draftAgentId, "researcher");
    assert.equal(store.draftStore.get("__new_conversation__:agent:researcher").text, "New research draft");
    assert.equal(store.draftMode, true);
    assert.equal(store.registry.active, undefined);
    assert.equal((snapshots[0] as { modelKey: string }).modelKey, "research-model");
    assert.equal(store.draftStore.get("__new_conversation__:agent:writer").text, "Writer draft");
    assert.deepEqual(sent, [{ message: "Research", files: [] }]);
  } finally { globalThis.fetch = originalFetch; }
});

test("an Agent draft sends the explicit Agent id instead of a pseudo profile", async () => {
  const originalFetch = globalThis.fetch;
  const bodies: unknown[] = [];
  let release!: (response: Response) => void;
  globalThis.fetch = async (input, init) => {
    if (!String(input).endsWith("/api/sessions")) throw new Error(`unexpected ${input}`);
    bodies.push(JSON.parse(String(init?.body)));
    return new Promise<Response>(resolve => { release = resolve; });
  };
  try {
    const store = new ChatSessionStore();
    const created: unknown[] = [];
    store.init({ endpoint: () => "http://isolated.invalid", modelReady: () => true,
      labels: () => ({} as any), loadTranscript: async () => [],
      onSessionCreated: (profileId, sessionId, agentId) => { created.push([profileId, sessionId, agentId]); } });
    store.newConversationDraft("personal", "researcher");
    (store.registry as any).getOrCreate = () => ({ controller: { send: async () => {} } });
    const pending = store.send("hello", []);
    release(new Response(JSON.stringify({ ok: true, session: { id: "s-1", agentId: "researcher" }, reused: false })));
    await pending;
    assert.deepEqual(bodies, [{ profileId: "personal", agentId: "researcher" }]);
    assert.deepEqual(created, [["personal", "s-1", "researcher"]]);
    assert.equal(store.draftAgentId, "researcher");
  } finally { globalThis.fetch = originalFetch; }
});

test("first send from Agent Home with plan mode activates the created session even if reactive metadata sync touches the draft", async () => {
  const originalFetch = globalThis.fetch;
  let releaseCreate!: (response: Response) => void;
  globalThis.fetch = async () => new Promise<Response>(resolve => { releaseCreate = resolve; });
  try {
    const store = new ChatSessionStore();
    const activated: string[] = [];
    const sent: unknown[] = [];
    store.init({
      endpoint: () => "http://isolated.invalid",
      modelReady: () => true,
      labels: () => ({} as any),
      loadTranscript: async () => [],
      onDraftSessionCreated: async (_profile, _id, draft) => {
        assert.equal(draft.permissionMode, "plan");
        // Simulate ChatView's reactive `$:` block syncing draft metadata while
        // createDesktopSession / saveDesktopSessionPermission are awaiting.
        store.draftStore.update("__new_conversation__:agent:default", {
          text: "",
          files: [],
          thinkingLevel: "high",
          thinkingTouched: false,
          permissionMode: "plan"
        });
      }
    });
    store.newConversationDraft("personal", "default");
    store.draftStore.update("__new_conversation__:agent:default", {
      text: "帮我制定一个 3 步执行计划",
      thinkingLevel: "medium",
      permissionMode: "plan"
    });
    (store.registry as any).getOrCreate = (profileId: string, sessionId: string) => ({
      profileId,
      sessionId,
      controller: { send: async (input: unknown) => { sent.push(input); } }
    });
    let activeEntry: { profileId: string; sessionId: string } | undefined;
    (store.registry as any).setActive = (profileId: string, sessionId: string) => {
      activeEntry = { profileId, sessionId };
    };
    Object.defineProperty(store.registry, "active", { get: () => activeEntry, configurable: true });

    const pending = store.send("帮我制定一个 3 步执行计划", [], (key) => activated.push(key));
    releaseCreate(new Response(JSON.stringify({ ok: true, session: { id: "s-plan-1", agentId: "default" }, reused: false })));
    await pending;

    assert.equal(store.draftMode, false);
    assert.equal(activeEntry?.sessionId, "s-plan-1");
    assert.deepEqual(activated, ["personal:s-plan-1"]);
    assert.deepEqual(sent, [{ message: "帮我制定一个 3 步执行计划", files: [] }]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
