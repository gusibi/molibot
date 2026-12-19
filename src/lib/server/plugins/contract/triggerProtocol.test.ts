import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { storagePaths } from "$lib/server/infra/db/storage.js";
import { defaultRuntimeSettings } from "$lib/server/settings/defaults.js";
import { invokePluginSettingsAction } from "./actionHost.js";
import { PluginContractCatalog } from "./catalog.js";
import { getPluginConfigStore, resetPluginConfigStoreForTests } from "./configStore.js";
import { createPluginHostBridge } from "./hostBridge.js";
import { readMolibotPluginManifest } from "./manifest.js";
import type { PluginCapability } from "./types.js";
import { ensureAllOwnerPluginTriggerEvents, ensureOwnerPluginTriggerEvent } from "$lib/server/agent/taskScheduler.js";
import { appendPluginTriggerRun, readPluginTriggerRuns, resolvePluginTriggerTimeoutMs, summarizeTriggerActionResult } from "./triggerRuns.js";

function withTempPluginEnv(fn: (dirs: { root: string; packagesDir: string; eventsDir: string }) => Promise<void> | void) {
  return async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "molibot-trigger-proto-"));
    const packagesDir = path.join(root, "plugins", "packages");
    const configDir = path.join(root, "plugins", "config");
    const dataDir = path.join(root, "plugins", "data");
    const cacheDir = path.join(root, "plugins", "cache");
    const eventsDir = path.join(root, "events");
    for (const dir of [packagesDir, configDir, dataDir, cacheDir, eventsDir]) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const originals = { ...storagePaths };
    storagePaths.pluginsPackagesDir = packagesDir;
    storagePaths.pluginsConfigDir = configDir;
    storagePaths.pluginsDataDir = dataDir;
    storagePaths.pluginsCacheDir = cacheDir;
    resetPluginConfigStoreForTests();
    try {
      await fn({ root, packagesDir, eventsDir });
    } finally {
      Object.assign(storagePaths, originals);
      resetPluginConfigStoreForTests();
      fs.rmSync(root, { recursive: true, force: true });
    }
  };
}

function writePlugin(packagesDir: string, id: string, pluginManifest: Record<string, unknown>, runtimeSource?: string): string {
  const dir = path.join(packagesDir, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify({
      name: `@test/${id}`,
      version: "0.1.0",
      type: "module",
      molibot: { plugin: pluginManifest }
    }, null, 2),
    "utf8"
  );
  if (runtimeSource !== undefined) {
    fs.writeFileSync(path.join(dir, "runtime.mjs"), runtimeSource, "utf8");
  }
  return dir;
}

test("manifest validates category enum and poll trigger contract, and catalog defaults missing category to general", withTempPluginEnv(({ packagesDir }) => {
  const validDir = writePlugin(packagesDir, "sample-trigger", {
    manifestVersion: 1,
    id: "sample-trigger",
    name: "Sample Trigger",
    version: "0.1.0",
    category: "trigger",
    engines: { molibot: ">=2.0.0" },
    config: { schemaVersion: 1 },
    runtime: { entry: "runtime.mjs", actions: ["poll"] },
    capabilities: ["catalog:read", "mcp:invoke", "kanban:submit"],
    trigger: {
      mode: "poll",
      action: "poll",
      intervalConfigKey: "pollIntervalMinutes",
      defaultIntervalMinutes: 15,
      minIntervalMinutes: 5,
      maxIntervalMinutes: 120,
      timeoutMs: 30000
    }
  }, "export async function poll() { return { ok: true }; }\n");

  const valid = readMolibotPluginManifest(validDir, "sample-trigger");
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.value.manifest.category, "trigger");
    assert.equal(valid.value.manifest.trigger?.action, "poll");
    assert.equal(valid.value.manifest.trigger?.defaultIntervalMinutes, 15);
  }

  const badCatDir = writePlugin(packagesDir, "bad-cat", {
    manifestVersion: 1,
    id: "bad-cat",
    name: "Bad Cat",
    version: "0.1.0",
    category: "random-stuff",
    engines: { molibot: ">=2.0.0" },
    config: { schemaVersion: 1 }
  });
  assert.equal(readMolibotPluginManifest(badCatDir, "bad-cat").ok, false);

  const missingActionDir = writePlugin(packagesDir, "bad-trigger", {
    manifestVersion: 1,
    id: "bad-trigger",
    name: "Bad Trigger",
    version: "0.1.0",
    engines: { molibot: ">=2.0.0" },
    config: { schemaVersion: 1 },
    runtime: { entry: "runtime.mjs", actions: ["other"] },
    trigger: { mode: "poll", action: "poll", defaultIntervalMinutes: 10 }
  }, "export async function other() {}\n");
  assert.equal(readMolibotPluginManifest(missingActionDir, "bad-trigger").ok, false);

  const noCatDir = writePlugin(packagesDir, "no-cat", {
    manifestVersion: 1,
    id: "no-cat",
    name: "No Cat",
    version: "0.1.0",
    engines: { molibot: ">=2.0.0" },
    config: { schemaVersion: 1 }
  });
  assert.equal(readMolibotPluginManifest(noCatDir, "no-cat").ok, true);

  const catalog = new PluginContractCatalog().listPlugins(structuredClone(defaultRuntimeSettings));
  const byId = new Map(catalog.map((item) => [item.id, item]));
  assert.equal(byId.get("sample-trigger")?.category, "trigger");
  assert.equal(byId.get("sample-trigger")?.trigger?.defaultIntervalMinutes, 15);
  assert.equal(byId.get("no-cat")?.category, "general");
}));

test("worker IPC hostBridge enforces capabilities and scopes kanban externalId", withTempPluginEnv(async ({ packagesDir }) => {
  writePlugin(packagesDir, "bridge-test", {
    manifestVersion: 1,
    id: "bridge-test",
    name: "Bridge Test",
    version: "0.1.0",
    category: "trigger",
    engines: { molibot: ">=2.0.0" },
    config: { schemaVersion: 1 },
    runtime: { entry: "runtime.mjs", actions: ["check", "tryDenied"] },
    capabilities: ["catalog:read", "mcp:invoke"]
  }, `
    export async function check(_input, ctx) {
      const projects = await ctx.host.listProjects();
      const servers = await ctx.host.mcp.listServers();
      const res = await ctx.host.mcp.call("grabby", "list_likes", { limit: 1 });
      return { projects, servers, res };
    }
    export async function tryDenied(_input, ctx) {
      await ctx.host.kanban.hasExternalId("item-1");
      return { ok: true };
    }
  `);

  const settings = structuredClone(defaultRuntimeSettings);
  settings.plugins.entries = { ...(settings.plugins.entries ?? {}), "bridge-test": { enabled: true } };
  settings.mcpServers = [{
    id: "grabby",
    name: "Grabby",
    enabled: true,
    transport: "stdio",
    stdio: { command: "echo", args: [], env: {}, cwd: "" },
    http: { url: "", headers: {} },
    toolNamePrefix: "grabby"
  }];

  const makeBridge = ({ pluginId, capabilities }: { pluginId: string; capabilities: ReadonlySet<PluginCapability> }) =>
    createPluginHostBridge({
      pluginId,
      capabilities,
      settings,
      sessions: {} as any,
      listProjects: () => [{ id: "onlinestool", name: "onlinestool 内容管理" }],
      hasProject: (id) => id === "onlinestool",
      loadMcpTools: async () => [{
        name: "mcp__grabby__list_likes",
        label: "list_likes",
        description: "List liked tweets",
        parameters: {} as any,
        execute: async (_id, args) => ({
          content: [{ type: "text", text: JSON.stringify([{ id: "100", args }]) }],
          details: {}
        })
      }]
    });

  const okRes = await invokePluginSettingsAction({
    pluginId: "bridge-test",
    action: "check",
    settings,
    hostBridge: makeBridge
  });
  assert.equal(okRes.ok, true);
  assert.deepEqual((okRes.result as any).projects, [{ id: "onlinestool", name: "onlinestool 内容管理" }]);
  assert.deepEqual((okRes.result as any).servers, [{ id: "grabby", name: "Grabby", transport: "stdio" }]);

  const deniedRes = await invokePluginSettingsAction({
    pluginId: "bridge-test",
    action: "tryDenied",
    settings,
    hostBridge: makeBridge
  });
  assert.equal(deniedRes.ok, false);
  assert.match(deniedRes.error ?? "", /kanban:submit/);
}));

test("ensureOwnerPluginTriggerEvent writes, updates interval, and disables on disable/uninstall", withTempPluginEnv(async ({ packagesDir, eventsDir }) => {
  writePlugin(packagesDir, "linear-trigger", {
    manifestVersion: 1,
    id: "linear-trigger",
    name: "Linear Trigger",
    version: "0.1.0",
    category: "trigger",
    engines: { molibot: ">=2.0.0" },
    config: { schemaVersion: 1 },
    runtime: { entry: "runtime.mjs", actions: ["poll"] },
    trigger: {
      mode: "poll",
      action: "poll",
      intervalConfigKey: "pollIntervalMinutes",
      defaultIntervalMinutes: 30,
      minIntervalMinutes: 5,
      maxIntervalMinutes: 60
    }
  }, "export async function poll() {}\n");

  const settings = structuredClone(defaultRuntimeSettings);
  settings.plugins.entries = { ...(settings.plugins.entries ?? {}), "linear-trigger": { enabled: true } };
  await getPluginConfigStore().writeConfig("linear-trigger", 1, { pollIntervalMinutes: 15 });

  const filePath = ensureOwnerPluginTriggerEvent(eventsDir, "linear-trigger", settings);
  assert.ok(filePath);
  const eventJson = JSON.parse(fs.readFileSync(filePath, "utf8"));
  assert.equal(eventJson.enabled, true);
  assert.equal(eventJson.schedule, "*/15 * * * *");
  assert.equal(eventJson.internal.kind, "plugin-trigger");
  assert.deepEqual(eventJson.internal.pluginTrigger, { pluginId: "linear-trigger", action: "poll" });

  // Disable plugin -> managed event disabled
  settings.plugins.entries["linear-trigger"] = { enabled: false };
  ensureOwnerPluginTriggerEvent(eventsDir, "linear-trigger", settings);
  const disabledJson = JSON.parse(fs.readFileSync(filePath, "utf8"));
  assert.equal(disabledJson.enabled, false);

  // Re-enable, then remove package dir -> ensureAll disables orphaned event
  settings.plugins.entries["linear-trigger"] = { enabled: true };
  ensureAllOwnerPluginTriggerEvents(eventsDir, settings);
  assert.equal(JSON.parse(fs.readFileSync(filePath, "utf8")).enabled, true);

  fs.rmSync(path.join(packagesDir, "linear-trigger"), { recursive: true, force: true });
  ensureAllOwnerPluginTriggerEvents(eventsDir, settings);
  assert.equal(JSON.parse(fs.readFileSync(filePath, "utf8")).enabled, false);
}));

test("built-in twitter-likes plugin defaults to X Article only, reads article_text/links, batches into 1 task, and deduplicates via seen-ids", withTempPluginEnv(async ({ root, packagesDir }) => {
  const srcDir = path.resolve(process.cwd(), "package", "twitter-likes");
  fs.cpSync(srcDir, path.join(packagesDir, "twitter-likes"), { recursive: true });

  const validated = readMolibotPluginManifest(path.join(packagesDir, "twitter-likes"), "twitter-likes");
  assert.equal(validated.ok, true);
  if (validated.ok) {
    assert.equal(validated.value.manifest.category, "trigger");
    assert.equal(validated.value.manifest.trigger?.action, "poll");
  }

  const pluginDataDir = path.join(root, "plugins", "data", "twitter-likes");
  fs.mkdirSync(pluginDataDir, { recursive: true });
  fs.writeFileSync(path.join(pluginDataDir, "seen-ids.json"), JSON.stringify({ ids: ["already-done"] }), "utf8");

  const settings = structuredClone(defaultRuntimeSettings);
  settings.plugins.entries = { ...(settings.plugins.entries ?? {}), "twitter-likes": { enabled: true } };
  await getPluginConfigStore().writeConfig("twitter-likes", 1, {
    serverId: "grabby",
    toolName: "twitter_likes",
    projectId: "onlinestool",
    agentId: "main",
    autoStart: false,
    humanAcceptance: true
  });

  const submitted: any[] = [];
  const hostBridge = {
    async handleCall(method: string, params: any) {
      if (method === "mcp.call") {
        return {
          content: [{
            type: "text",
            text: JSON.stringify({
              tweets: [
                { id: "short-1", text: "good morning!", url: "https://x.com/u/status/1" },
                { id: "magnet-1", text: "Save it.\nmagnet:?xt=urn:btih:aaa\nmagnet:?xt=urn:btih:bbb\n".repeat(15), url: "https://x.com/u/status/2" },
                { id: "long-tweet", text: "A".repeat(800), url: "https://x.com/u/status/3" },
                { id: "xart-1", is_article: true, article_title: "Deep Dive on Agents", article_url: "https://x.com/i/article/1001", text: "teaser only", article_text: "Real X Article full body from Grabby" },
                { id: "xart-2", title: "Second X Article", url: "https://x.com/u/status/4", links: ["https://x.com/i/article/1002"], article_text: "Second article body" },
                { id: "already-done", is_article: true, article_title: "Old Article", article_url: "https://x.com/i/article/999", article_text: "Old body" }
              ]
            })
          }]
        };
      }
      if (method === "kanban.submit") {
        submitted.push(params);
        return { created: true, executionId: `exec-${submitted.length}` };
      }
      throw new Error(`Unexpected method: ${method}`);
    }
  };

  const preview = await invokePluginSettingsAction({
    pluginId: "twitter-likes",
    action: "testFetch",
    settings,
    hostBridge
  });
  assert.equal(preview.ok, true);
  assert.equal((preview.result as any).scanned, 6);
  assert.equal((preview.result as any).matched, 3);
  assert.equal((preview.result as any).newCount, 2);
  assert.equal((preview.result as any).existingCount, 1);
  assert.equal((preview.result as any).willCreateTasks, 1);
  assert.equal(submitted.length, 0);

  const pollRes = await invokePluginSettingsAction({
    pluginId: "twitter-likes",
    action: "poll",
    settings,
    hostBridge
  });
  assert.equal(pollRes.ok, true);
  assert.equal((pollRes.result as any).created, 1);
  assert.equal((pollRes.result as any).newItems, 2);
  assert.equal((pollRes.result as any).skippedExisting, 1);
  assert.equal(submitted.length, 1);
  assert.equal(submitted[0].projectId, "onlinestool");
  assert.match(submitted[0].externalId, /^batch:/);
  assert.equal(submitted[0].sourceUrl, "https://x.com/i/article/1001");
  assert.equal(submitted[0].autoStart, false);
  assert.equal(submitted[0].humanAcceptance, true);
  assert.match(submitted[0].goal, /Real X Article full body from Grabby/);
  assert.match(submitted[0].goal, /Second article body/);
  assert.match(submitted[0].goal, /统一执行一次 git commit 与 push/);

  // Second poll with same items creates 0 tasks thanks to seen-ids.json.
  const pollAgain = await invokePluginSettingsAction({
    pluginId: "twitter-likes",
    action: "poll",
    settings,
    hostBridge
  });
  assert.equal(pollAgain.ok, true);
  assert.equal((pollAgain.result as any).created, 0);
  assert.equal((pollAgain.result as any).skippedExisting, 3);
  assert.equal(submitted.length, 1);
}));

test("twitter-likes preserves custom promptTemplate and auto mode rejects magnet dumps and truncated teasers", withTempPluginEnv(async ({ packagesDir }) => {
  const srcDir = path.resolve(process.cwd(), "package", "twitter-likes");
  fs.cpSync(srcDir, path.join(packagesDir, "twitter-likes"), { recursive: true });
  const settings = structuredClone(defaultRuntimeSettings);
  settings.plugins.entries = { ...(settings.plugins.entries ?? {}), "twitter-likes": { enabled: true } };
  await getPluginConfigStore().writeConfig("twitter-likes", 1, {
    serverId: "grabby",
    toolName: "twitter_likes",
    articleFilterMode: "auto",
    minContentLength: 300,
    projectId: "onlinestool",
    promptTemplate: "保存为 Markdown 并 push 发布。"
  });

  const submitted: any[] = [];
  const res = await invokePluginSettingsAction({
    pluginId: "twitter-likes",
    action: "poll",
    settings,
    hostBridge: {
      async handleCall(method, params: any) {
        if (method === "mcp.call") {
          return {
            content: [{
              type: "text",
              text: JSON.stringify([
                { id: "magnet", text: "Save it.\nmagnet:?xt=urn:btih:1\nmagnet:?xt=urn:btih:2\n" + "x".repeat(500), url: "https://x.com/u/status/10" },
                { id: "trunc", text: "Breaking insight into vulnerability https://t.co/abc123", url: "https://x.com/u/status/11" },
                { id: "42", title: "My Article", type: "article", url: "https://example.com/42", content: "Hello body" }
              ])
            }]
          };
        }
        if (method === "kanban.submit") {
          submitted.push(params);
          return { created: true, executionId: "e-42" };
        }
        throw new Error(method);
      }
    }
  });
  assert.equal(res.ok, true);
  assert.equal((res.result as any).matched, 1);
  assert.equal(submitted.length, 1);
  assert.match(submitted[0].goal, /保存为 Markdown 并 push 发布。/);
  assert.match(submitted[0].goal, /My Article/);
  assert.match(submitted[0].goal, /https:\/\/example\.com\/42/);
  assert.match(submitted[0].goal, /Hello body/);
}));

test("triggerRuns stores recent runs in reverse chronological order and summarizes counts", withTempPluginEnv(() => {
  appendPluginTriggerRun({
    pluginId: "twitter-likes",
    action: "testFetch",
    source: "test",
    status: "error",
    startedAt: "2026-12-18T15:00:00.000Z",
    finishedAt: "2026-12-18T15:00:30.000Z",
    durationMs: 30000,
    error: "intercept failed: waiting for response timed out"
  });
  appendPluginTriggerRun({
    pluginId: "twitter-likes",
    action: "poll",
    source: "schedule",
    startedAt: "2026-12-18T15:30:00.000Z",
    finishedAt: "2026-12-18T15:30:02.000Z",
    durationMs: 2000,
    ...summarizeTriggerActionResult({ scanned: 10, matched: 2, created: 1, skippedExisting: 1 })
  });

  const runs = readPluginTriggerRuns("twitter-likes", 10);
  assert.equal(runs.length, 2);
  assert.equal(runs[0].source, "schedule");
  assert.equal(runs[0].created, 1);
  assert.equal(runs[1].source, "test");
  assert.equal(runs[1].status, "error");
  assert.match(runs[1].error ?? "", /intercept failed/);
}));

test("actionHost enforces timeoutMs, aborts in-flight hostBridge signal, and allows completion within timeout", withTempPluginEnv(async ({ packagesDir }) => {
  writePlugin(packagesDir, "slow-plugin", {
    manifestVersion: 1,
    id: "slow-plugin",
    name: "Slow Plugin",
    version: "0.1.0",
    category: "trigger",
    engines: { molibot: ">=2.0.0" },
    config: { schemaVersion: 1 },
    runtime: { entry: "runtime.mjs", actions: ["slow", "slowMcp"] },
    capabilities: ["mcp:invoke"],
    trigger: { mode: "poll", action: "slow", defaultIntervalMinutes: 30, timeoutMs: 120000, timeoutConfigKey: "timeoutSeconds" }
  }, `
    export async function slow(input) {
      await new Promise((r) => setTimeout(r, input?.delayMs ?? 1500));
      return { done: true };
    }
    export async function slowMcp(_input, ctx) {
      return ctx.host.mcp.call("grabby", "slow_tool", {});
    }
  `);

  const settings = structuredClone(defaultRuntimeSettings);
  settings.plugins.entries = { ...(settings.plugins.entries ?? {}), "slow-plugin": { enabled: true } };
  settings.mcpServers = [{
    id: "grabby",
    name: "Grabby",
    enabled: true,
    transport: "stdio",
    stdio: { command: "echo", args: [], env: {}, cwd: "" },
    http: { url: "", headers: {} },
    toolNamePrefix: "grabby"
  }];

  // 1. Exceeds timeoutMs -> aborted with timed out message
  const t0 = Date.now();
  const timedOut = await invokePluginSettingsAction({
    pluginId: "slow-plugin",
    action: "slow",
    input: { delayMs: 2000 },
    settings,
    timeoutMs: 250
  });
  const elapsed = Date.now() - t0;
  assert.equal(timedOut.ok, false);
  assert.match(timedOut.error ?? "", /timed out after 250ms/);
  assert.ok(elapsed < 1500, `expected timeout well before 1500ms, got ${elapsed}ms`);

  // 2. Finishes within timeoutMs -> succeeds
  const completed = await invokePluginSettingsAction({
    pluginId: "slow-plugin",
    action: "slow",
    input: { delayMs: 120 },
    settings,
    timeoutMs: 2000
  });
  assert.equal(completed.ok, true);
  assert.deepEqual(completed.result, { done: true });

  // 3. Aborts in-flight hostBridge signal on timeout
  let aborted = false;
  const mcpTimedOut = await invokePluginSettingsAction({
    pluginId: "slow-plugin",
    action: "slowMcp",
    settings,
    timeoutMs: 300,
    hostBridge: ({ pluginId, capabilities, signal }) => createPluginHostBridge({
      pluginId,
      capabilities,
      signal,
      settings,
      sessions: {} as any,
      loadMcpTools: async () => [{
        name: "mcp__grabby__slow_tool",
        label: "slow_tool",
        description: "hangs",
        parameters: {} as any,
        execute: async (_id, _args, sig) => new Promise((_resolve, reject) => {
          sig?.addEventListener("abort", () => {
            aborted = true;
            reject(new Error("aborted"));
          }, { once: true });
        })
      }]
    })
  });
  assert.equal(mcpTimedOut.ok, false);
  assert.match(mcpTimedOut.error ?? "", /timed out after 300ms/);
  assert.equal(aborted, true, "expected in-flight MCP AbortSignal to be aborted on worker timeout");

  // 4. resolvePluginTriggerTimeoutMs honors input override, persisted config, clamping, and manifest default
  const validated = readMolibotPluginManifest(path.join(packagesDir, "slow-plugin"), "slow-plugin");
  assert.equal(validated.ok, true);
  if (validated.ok) {
    assert.equal(resolvePluginTriggerTimeoutMs(validated.value.manifest), 120000);
    await getPluginConfigStore().writeConfig("slow-plugin", 1, { timeoutSeconds: 45 });
    assert.equal(resolvePluginTriggerTimeoutMs(validated.value.manifest), 45000);
    assert.equal(resolvePluginTriggerTimeoutMs(validated.value.manifest, { timeoutSeconds: 90 }), 90000);
    assert.equal(resolvePluginTriggerTimeoutMs(validated.value.manifest, { timeoutSeconds: 9999 }), 300000);
  }
}));
