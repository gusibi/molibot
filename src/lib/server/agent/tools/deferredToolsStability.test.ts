import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMomTools } from "$lib/server/agent/tools/index.js";
import { MomRuntimeStore } from "$lib/server/agent/session/store.js";
import { defaultRuntimeSettings } from "$lib/server/settings/defaults.js";
import { storagePaths } from "$lib/server/infra/db/storage.js";

function buildTools() {
  const isolationRoot = mkdtempSync(join(tmpdir(), "molibot-deferred-db-"));
  const originalSettingsDbFile = storagePaths.settingsDbFile;
  storagePaths.settingsDbFile = join(isolationRoot, "settings.sqlite");
  const workspaceDir = mkdtempSync(join(tmpdir(), "molibot-deferred-ws-"));
  const store = new MomRuntimeStore(workspaceDir);
  const baseSettings = { ...defaultRuntimeSettings, permissionMode: "auto" as const };
  const tools = createMomTools({
    channel: "web",
    executionPolicy: { mode: "auto", source: "agent", executionTarget: "host", readOnly: false },
    approvalWaitTimeoutMs: 10,
    cwd: workspaceDir,
    workspaceDir,
    chatId: "chat-deferred",
    sessionId: "session-deferred",
    timezone: "UTC",
    store,
    memory: {
      syncExternalMemories: async () => {},
      createProfileTurnSnapshot: async () => ({ fingerprint: "profile", items: [] }),
      createPromptSnapshot: async () => ({ createdAt: "", fingerprint: "", query: "", promptText: "", selected: [], longTerm: [], daily: [] })
    } as never,
    getSettings: () => baseSettings as never,
    updateSettings: (patch) => ({ ...baseSettings, ...patch }) as never,
    getSelectedMcpServerIds: () => new Set<string>(),
    setSelectedMcpServerIds: () => {},
    getLoadedMcpTools: () => [],
    refreshLoadedMcpTools: async () => ({ statuses: [], toolCount: 0 }),
    uploadFile: async () => {}
  });
  const cleanup = () => {
    storagePaths.settingsDbFile = originalSettingsDbFile;
    rmSync(workspaceDir, { recursive: true, force: true });
    rmSync(isolationRoot, { recursive: true, force: true });
  };
  return { tools, cleanup };
}

const snapshot = (tools: Array<{ name: string; parameters?: unknown }>) =>
  tools.map((tool) => ({ name: tool.name, schema: JSON.stringify(tool.parameters) }));

test("deferred tools load append-only and never move the leading built-in tool block", () => {
  const { tools, cleanup } = buildTools();
  try {
    const before = snapshot(tools);
    assert.ok(!before.some((tool) => tool.name === "webFetch"), "deferred tools start out unloaded");

    const loaded = tools.loadDeferredTools(["ttsGenerate", "webFetch"]);
    assert.deepEqual(loaded, ["webFetch", "ttsGenerate"]);

    const after = snapshot(tools);
    assert.deepEqual(after.slice(0, before.length), before, "the leading tool declarations stay byte-identical");
    assert.deepEqual(after.slice(before.length).map((tool) => tool.name), ["webFetch", "ttsGenerate"],
      "newly loaded tools appear only at the tail in deferred-tool order");
  } finally {
    cleanup();
  }
});

test("loading another deferred tool appends after already loaded tools", () => {
  const { tools, cleanup } = buildTools();
  try {
    const before = snapshot(tools);
    tools.loadDeferredTools(["webFetch"]);
    const afterFirst = snapshot(tools);
    tools.loadDeferredTools(["ttsGenerate"]);
    const afterSecond = snapshot(tools);

    assert.deepEqual(afterFirst.slice(0, before.length), before);
    assert.deepEqual(afterSecond.slice(0, afterFirst.length), afterFirst);
    assert.deepEqual(afterSecond.slice(before.length).map((tool) => tool.name), ["webFetch", "ttsGenerate"]);

    const afterReload = snapshot(tools);
    assert.deepEqual(tools.loadDeferredTools(["webFetch"]), []);
    assert.deepEqual(snapshot(tools), afterReload, "reloading an already loaded tool is a no-op");
  } finally {
    cleanup();
  }
});
