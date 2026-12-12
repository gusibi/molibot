import assert from 'node:assert/strict';
import test from 'node:test';

(globalThis as any).$state = <T>(value: T): T => value;
(globalThis as any).$derived = <T>(value: T): T => value;

const summary = (connectionState: string, lastError = "") => ({
  items: [
    {
      id: "srv",
      name: "Srv",
      enabled: true,
      transport: "http",
      command: "",
      argCount: 0,
      envKeyCount: 0,
      envKeys: [],
      cwdConfigured: false,
      url: "https://mcp.test",
      headerCount: 0,
      headerKeys: [],
      toolNamePrefix: "",
      timeoutMs: 8000,
      connectionState,
      toolCount: connectionState === "connected" ? 1 : 0,
      lastError,
      lastAttemptAt: "",
      connectedAt: "",
      managed: false,
      authMode: "headers",
      authState: "not_applicable",
      authError: ""
    }
  ],
  counts: { total: 1, enabled: 1, stdio: 0, http: 1 }
});

test('reconnect feedback replaces the previous result and never reports a failed reconnect as success', async () => {
  const { mcpStore, reconnectMcp } = await import('./mcp.svelte');
  const { session } = await import('./session.svelte');
  const original = globalThis.fetch;
  session.endpoint = "http://mcp.test";
  let fail = false;
  globalThis.fetch = (async (_input, init) => {
    const method = init?.method ?? "GET";
    if (method === "POST" && !fail) {
      return new Response(JSON.stringify({ ok: true, summary: summary("connected") }), { status: 200 });
    }
    if (method === "POST") {
      return new Response(JSON.stringify({ ok: false, error: "MCP request timed out after 8000ms" }), { status: 400 });
    }
    // The failure path refreshes the list so the row carries the server's own detail.
    return new Response(JSON.stringify({ ok: true, summary: summary("error", "MCP request timed out after 8000ms") }), { status: 200 });
  }) as typeof fetch;
  try {
    await reconnectMcp("srv");
    assert.equal(mcpStore.actionMessageKey, "mcpReconnectFinished");
    assert.equal(mcpStore.actionFailed, false);
    assert.equal(session.error, "");

    fail = true;
    await reconnectMcp("srv");
    assert.equal(mcpStore.actionMessageKey, "mcpReconnectFailed");
    assert.equal(mcpStore.actionFailed, true);
    // The failure belongs to the section's feedback line, not the page-wide banner.
    assert.equal(session.error, "");
    assert.equal(mcpStore.mcp?.items[0]?.connectionState, "error");
    assert.match(mcpStore.mcp?.items[0]?.lastError ?? "", /timed out/);
  } finally {
    globalThis.fetch = original;
    session.endpoint = null;
  }
});
