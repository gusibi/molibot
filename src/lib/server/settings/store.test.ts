import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { defaultRuntimeSettings } from "$lib/server/settings/defaults.js";
import { resolveChannelIdleCompaction } from "$lib/server/settings/schema.js";
import { storagePaths } from "$lib/server/infra/db/storage.js";
import { SettingsStore } from "$lib/server/settings/store.js";

test("SettingsStore legacy table migration works and drops old tables", () => {
  const db = new DatabaseSync(":memory:");

  // Create legacy tables
  db.exec(`
    CREATE TABLE settings_web_search (
      id TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL,
      default_route TEXT NOT NULL,
      default_engine TEXT NOT NULL,
      engine_selection_strategy TEXT NOT NULL,
      max_results INTEGER NOT NULL,
      timeout_ms INTEGER NOT NULL,
      retry_timeout_ms INTEGER NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE settings_web_search_engines (
      engine_id TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL,
      api_key TEXT NOT NULL,
      base_url TEXT,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE settings_dynamic (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  // Insert legacy search data
  db.prepare(`
    INSERT INTO settings_web_search (id, enabled, default_route, default_engine, engine_selection_strategy, max_results, timeout_ms, retry_timeout_ms, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run("global", 1, "china", "baidu", "priority", 5, 5000, 10000, "2026-06-06T12:00:00Z");

  db.prepare(`
    INSERT INTO settings_web_search_engines (engine_id, enabled, api_key, base_url, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `).run("baidu", 1, "baidu-key-123", "https://api.baidu.com", "2026-06-06T12:00:00Z");

  // Instantiate SettingsStore (mock storage path is not triggered since we call helper directly)
  const store = new SettingsStore();

  // Run the migration
  store["migrateLegacyTables"](db);

  // Check if legacy tables were dropped
  const checkWebSearch = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='settings_web_search'").get();
  const checkWebSearchEngines = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='settings_web_search_engines'").get();
  assert.equal(checkWebSearch, undefined, "settings_web_search table should be dropped");
  assert.equal(checkWebSearchEngines, undefined, "settings_web_search_engines table should be dropped");

  // Check if data is now in settings_dynamic
  const dynamicRow = db.prepare("SELECT value_json FROM settings_dynamic WHERE key = ?").get("settings_web_search") as { value_json: string } | undefined;
  assert.ok(dynamicRow, "settings_web_search key should exist in settings_dynamic");

  const webSearch = JSON.parse(dynamicRow.value_json);
  assert.equal(webSearch.enabled, true);
  assert.equal(webSearch.defaultRoute, "china");
  assert.equal(webSearch.defaultEngine, "baidu");
  assert.equal(webSearch.maxResults, 5);
  assert.equal(webSearch.engines.baidu.enabled, true);
  assert.equal(webSearch.engines.baidu.apiKey, "baidu-key-123");
  assert.equal(webSearch.engines.baidu.baseUrl, "https://api.baidu.com");
});

test("settings store persists ttsGenerate dynamic settings", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE settings_dynamic (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  const store = new SettingsStore();
  const initial = defaultRuntimeSettings;
  const updated = {
    ...initial,
    ttsGenerate: {
      ...initial.ttsGenerate,
      enabled: true,
      defaultProvider: "xiaomi" as const,
      providers: {
        ...initial.ttsGenerate.providers,
        xiaomi: {
          enabled: true,
          apiKey: "persisted-key",
          baseUrl: "https://api.xiaomimimo.com/v1",
          model: "mimo-v2-tts",
          voice: "default_en",
          format: "wav" as const
        }
      }
    }
  };

  store["saveTtsGenerateSettings"](db, updated.ttsGenerate);
  const reloaded = store["loadTtsGenerateSettings"](db);

  assert.equal(updated.ttsGenerate.defaultProvider, "xiaomi");
  assert.equal(updated.ttsGenerate.providers.xiaomi.apiKey, "persisted-key");
  assert.ok(reloaded);
  assert.equal(reloaded.defaultProvider, "xiaomi");
  assert.equal(reloaded.providers.xiaomi.apiKey, "persisted-key");
  assert.equal(reloaded.providers.xiaomi.voice, "default_en");
});

test("settings serialization keeps full plugins block (reflection, daily materials, hooks, feature settings)", () => {
  const store = new SettingsStore();
  const settings = {
    ...defaultRuntimeSettings,
    plugins: {
      ...defaultRuntimeSettings.plugins,
      memory: {
        ...defaultRuntimeSettings.plugins.memory,
        enabled: true,
        reflectionTime: "05:15",
        reflectionNotifications: false,
        dailyMaterials: {
          ...defaultRuntimeSettings.plugins.memory.dailyMaterials,
          enabled: true,
          time: "22:45",
          projectId: "proj-1"
        }
      },
      hooks: [{ id: "daily-review", enabled: true }],
      // Dynamic feature-plugin settings keyed by the plugin's settingsKey.
      myFeature: { apiKey: "k", mode: "fast" }
    } as typeof defaultRuntimeSettings.plugins
  };

  const raw = store["toStaticSettings"](settings) as unknown as { plugins: Record<string, unknown> };
  const memory = raw.plugins.memory as Record<string, unknown>;
  assert.equal(memory.reflectionTime, "05:15");
  assert.equal(memory.reflectionNotifications, false);
  const daily = memory.dailyMaterials as Record<string, unknown>;
  assert.equal(daily.enabled, true);
  assert.equal(daily.time, "22:45");
  assert.equal(daily.projectId, "proj-1");
  assert.deepEqual(raw.plugins.hooks, [{ id: "daily-review", enabled: true }]);
  assert.deepEqual(raw.plugins.myFeature, { apiKey: "k", mode: "fast" });
});

test("Mini App enable state and built-in tombstones survive a settings store restart", () => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-miniapp-settings-"));
  const originalSettingsFile = storagePaths.settingsFile;
  const originalSettingsDbFile = storagePaths.settingsDbFile;
  storagePaths.settingsFile = path.join(root, "settings.json");
  storagePaths.settingsDbFile = path.join(root, "settings.sqlite");

  try {
    new SettingsStore().save({
      ...defaultRuntimeSettings,
      plugins: {
        ...defaultRuntimeSettings.plugins,
        miniApps: {
          ai: {
            textModelKey: "custom|local|small-text",
            transcriptionModelKey: "custom|local|whisper"
          },
          entries: {
            todo: { enabled: false, removedBuiltin: true },
            expenses: { enabled: true },
            budget: { enabled: false }
          }
        }
      }
    });

    const restarted = new SettingsStore().load();
    // The tombstone is the field a narrow serializer drops first, and losing it
    // silently reinstalls a built-in the owner deliberately removed.
    assert.deepEqual(restarted.plugins.miniApps.entries.todo, { enabled: false, removedBuiltin: true });
    assert.deepEqual(restarted.plugins.miniApps.entries.expenses, { enabled: true });
    assert.deepEqual(restarted.plugins.miniApps.entries.budget, { enabled: false });
    assert.deepEqual(restarted.plugins.miniApps.ai, {
      textModelKey: "custom|local|small-text",
      transcriptionModelKey: "custom|local|whisper"
    });
  } finally {
    storagePaths.settingsFile = originalSettingsFile;
    storagePaths.settingsDbFile = originalSettingsDbFile;
    rmSync(root, { recursive: true, force: true });
  }
});

test("custom provider model alias survives a settings store restart", () => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-model-alias-settings-"));
  const originalSettingsFile = storagePaths.settingsFile;
  const originalSettingsDbFile = storagePaths.settingsDbFile;
  storagePaths.settingsFile = path.join(root, "settings.json");
  storagePaths.settingsDbFile = path.join(root, "settings.sqlite");

  try {
    new SettingsStore().save({
      ...defaultRuntimeSettings,
      customProviders: [
        {
          id: "cliproxy",
          name: "CliProxyAPI",
          enabled: true,
          protocol: "openai-compatible",
          baseUrl: "https://example.test",
          apiKey: "sk-test",
          models: [
            { id: "deepseek/deepseek-v4-pro-0711", alias: "DeepSeek V4", tags: ["text"], supportedRoles: ["system", "user", "assistant", "tool"], enabled: true },
            { id: "plain", tags: ["text"], supportedRoles: ["system", "user", "assistant", "tool"], enabled: true }
          ],
          defaultModel: "deepseek/deepseek-v4-pro-0711",
          path: "/v1/chat/completions"
        }
      ]
    });

    const restarted = new SettingsStore().load();
    const models = restarted.customProviders.find((provider) => provider.id === "cliproxy")?.models ?? [];
    assert.equal(models.find((model) => model.id === "deepseek/deepseek-v4-pro-0711")?.alias, "DeepSeek V4");
    // A model with no alias must load back as undefined, not "".
    assert.equal(models.find((model) => model.id === "plain")?.alias, undefined);
  } finally {
    storagePaths.settingsFile = originalSettingsFile;
    storagePaths.settingsDbFile = originalSettingsDbFile;
    rmSync(root, { recursive: true, force: true });
  }
});

test("legacy provider embedding model migrates to an embedding lane and survives restart", () => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-embedding-model-settings-"));
  const originalSettingsFile = storagePaths.settingsFile;
  const originalSettingsDbFile = storagePaths.settingsDbFile;
  storagePaths.settingsFile = path.join(root, "settings.json");
  storagePaths.settingsDbFile = path.join(root, "settings.sqlite");

  try {
    new SettingsStore().save({
      ...defaultRuntimeSettings,
      customProviders: [{
        id: "local",
        name: "Local",
        enabled: true,
        protocol: "openai-compatible",
        baseUrl: "https://example.test",
        apiKey: "sk-test",
        models: [{ id: "chat", tags: ["text"], supportedRoles: ["system", "user", "assistant", "tool"], enabled: true }],
        defaultModel: "chat",
        embeddingModel: "bge-m3",
        path: "/v1/chat/completions"
      }]
    });

    const restarted = new SettingsStore().load();
    assert.equal(restarted.customProviders[0]?.embeddingModel, undefined);
    const lane = restarted.plugins.memory.embeddingModels[0];
    assert.equal(lane?.model, "bge-m3");
    assert.equal(lane?.baseUrl, "https://example.test");
    assert.equal(lane?.apiKey, "sk-test");
    assert.equal(restarted.plugins.memory.activeEmbeddingModelId, lane?.id);
  } finally {
    storagePaths.settingsFile = originalSettingsFile;
    storagePaths.settingsDbFile = originalSettingsDbFile;
    rmSync(root, { recursive: true, force: true });
  }
});

test("embedding model lanes survive a whole-settings restart", () => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-embedding-lanes-"));
  const originalSettingsFile = storagePaths.settingsFile;
  const originalSettingsDbFile = storagePaths.settingsDbFile;
  storagePaths.settingsFile = path.join(root, "settings.json");
  storagePaths.settingsDbFile = path.join(root, "settings.sqlite");

  try {
    const first = {
      ...defaultRuntimeSettings,
      plugins: {
        ...defaultRuntimeSettings.plugins,
        memory: {
          ...defaultRuntimeSettings.plugins.memory,
          embeddingModels: [
            { id: "lane-a", name: "Remote", enabled: true, baseUrl: "https://api.example.test", apiKey: "sk-a", model: "model-a" },
            { id: "lane-b", name: "Local", enabled: true, baseUrl: "http://127.0.0.1:11434", apiKey: "", model: "bge-m3" }
          ],
          activeEmbeddingModelId: "lane-b"
        }
      }
    };
    new SettingsStore().save(first);
    const restarted = new SettingsStore().load();
    assert.deepEqual(restarted.plugins.memory.embeddingModels, first.plugins.memory.embeddingModels);
    assert.equal(restarted.plugins.memory.activeEmbeddingModelId, "lane-b");
  } finally {
    storagePaths.settingsFile = originalSettingsFile;
    storagePaths.settingsDbFile = originalSettingsDbFile;
    rmSync(root, { recursive: true, force: true });
  }
});

test("custom provider model sampling parameters survive a whole-settings restart", () => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-model-sampling-settings-"));
  const originalSettingsFile = storagePaths.settingsFile;
  const originalSettingsDbFile = storagePaths.settingsDbFile;
  storagePaths.settingsFile = path.join(root, "settings.json");
  storagePaths.settingsDbFile = path.join(root, "settings.sqlite");

  try {
    new SettingsStore().save({
      ...defaultRuntimeSettings,
      customProviders: [{
        id: "vllm",
        name: "vLLM",
        enabled: true,
        protocol: "openai-compatible",
        baseUrl: "https://example.test",
        apiKey: "sk-test",
        models: [{
          id: "reasoning-model",
          tags: ["text"],
          supportedRoles: ["system", "user", "assistant", "tool"],
          samplingParams: {
            top_p: 0.92,
            top_k: 40,
            repetition_penalty: 1.05,
            chat_template_kwargs: { enable_thinking: true }
          },
          enabled: true
        }],
        defaultModel: "reasoning-model",
        path: "/v1/chat/completions"
      }]
    });

    const restarted = new SettingsStore().load();
    assert.deepEqual(restarted.customProviders[0]?.models[0]?.samplingParams, {
      top_p: 0.92,
      top_k: 40,
      repetition_penalty: 1.05,
      chat_template_kwargs: { enable_thinking: true }
    });
  } finally {
    storagePaths.settingsFile = originalSettingsFile;
    storagePaths.settingsDbFile = originalSettingsDbFile;
    rmSync(root, { recursive: true, force: true });
  }
});

test("custom image engines survive a settings store restart and can be removed", () => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-image-engine-settings-"));
  const originalSettingsFile = storagePaths.settingsFile;
  const originalSettingsDbFile = storagePaths.settingsDbFile;
  storagePaths.settingsFile = path.join(root, "settings.json");
  storagePaths.settingsDbFile = path.join(root, "settings.sqlite");

  try {
    const customEngine = {
      enabled: true,
      apiKey: "custom-secret",
      baseUrl: "https://images.example.test/v1",
      model: "custom-image-model",
      name: "Custom Images",
      protocol: "images-generations" as const
    };
    const settings = {
      ...defaultRuntimeSettings,
      imageGenerate: {
        ...defaultRuntimeSettings.imageGenerate,
        defaultEngine: "custom-images",
        engines: {
          ...defaultRuntimeSettings.imageGenerate.engines,
          pi: { ...defaultRuntimeSettings.imageGenerate.engines.pi, enabled: true, model: "pi|fixture|image-model" },
          "custom-images": customEngine
        }
      }
    };

    new SettingsStore().save(settings);
    const restarted = new SettingsStore().load();
    assert.deepEqual(JSON.parse(JSON.stringify(restarted.imageGenerate)), JSON.parse(JSON.stringify(settings.imageGenerate)));
    assert.deepEqual(restarted.imageGenerate.engines["custom-images"], customEngine);
    assert.equal(restarted.imageGenerate.defaultEngine, "custom-images");

    const { ["custom-images"]: _removed, ...builtinEngines } = restarted.imageGenerate.engines;
    new SettingsStore().save({
      ...restarted,
      imageGenerate: {
        ...restarted.imageGenerate,
        defaultEngine: "auto",
        engines: builtinEngines
      }
    });

    const afterRemoval = new SettingsStore().load();
    assert.equal(afterRemoval.imageGenerate.engines["custom-images"], undefined);
    assert.equal(afterRemoval.imageGenerate.defaultEngine, "auto");
  } finally {
    storagePaths.settingsFile = originalSettingsFile;
    storagePaths.settingsDbFile = originalSettingsDbFile;
    rmSync(root, { recursive: true, force: true });
  }
});

test("plugin entries host settings survive a settings store restart", () => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-plugin-entries-settings-"));
  const originalSettingsFile = storagePaths.settingsFile;
  const originalSettingsDbFile = storagePaths.settingsDbFile;
  storagePaths.settingsFile = path.join(root, "settings.json");
  storagePaths.settingsDbFile = path.join(root, "settings.sqlite");

  try {
    const settings = {
      ...defaultRuntimeSettings,
      plugins: {
        ...defaultRuntimeSettings.plugins,
        entries: {
          "external-subagent": {
            enabled: true,
            source: { kind: "builtin" as const }
          },
          "cloudflare-html": {
            enabled: false
          }
        }
      }
    };

    new SettingsStore().save(settings);
    const restarted = new SettingsStore().load();
    assert.deepEqual(restarted.plugins.entries?.["external-subagent"], {
      enabled: true,
      source: { kind: "builtin" }
    });
    assert.deepEqual(restarted.plugins.entries?.["cloudflare-html"], {
      enabled: false
    });
  } finally {
    storagePaths.settingsFile = originalSettingsFile;
    storagePaths.settingsDbFile = originalSettingsDbFile;
    rmSync(root, { recursive: true, force: true });
  }
});

test("image recognition settings survive save to a fresh store load", () => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-image-recognition-settings-"));
  const originalSettingsFile = storagePaths.settingsFile;
  const originalSettingsDbFile = storagePaths.settingsDbFile;
  storagePaths.settingsFile = path.join(root, "settings.json");
  storagePaths.settingsDbFile = path.join(root, "settings.sqlite");

  try {
    const imageRecognition = {
      enabled: true,
      maxImageSizeKiB: 2048,
      defaultEngine: "vision-b",
      engineOrder: ["vision-b", "vision-a"],
      engines: {
        "vision-a": { enabled: true, name: "Vision A", modelKey: "custom|provider-a|model-a" },
        "vision-b": { enabled: true, name: "Vision B", modelKey: "pi|google|gemini-2.5-flash" }
      }
    };

    new SettingsStore().save({ ...defaultRuntimeSettings, imageRecognition });
    const restarted = new SettingsStore().load();

    assert.deepEqual(restarted.imageRecognition, imageRecognition);
  } finally {
    storagePaths.settingsFile = originalSettingsFile;
    storagePaths.settingsDbFile = originalSettingsDbFile;
    rmSync(root, { recursive: true, force: true });
  }
});

test("search routing settings survive save to a fresh store load", () => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-search-routing-settings-"));
  const originalSettingsFile = storagePaths.settingsFile;
  const originalSettingsDbFile = storagePaths.settingsDbFile;
  storagePaths.settingsFile = path.join(root, "settings.json");
  storagePaths.settingsDbFile = path.join(root, "settings.sqlite");

  try {
    const searchRouting = {
      decisionModelId: "llm:main",
      timeoutMs: 12345,
      minConfidence: 0.72,
      skills: { localEnabled: true, decisionEnabled: true },
      tools: { localEnabled: true, decisionEnabled: false },
      mcp: { localEnabled: false, decisionEnabled: true }
    };

    new SettingsStore().save({ ...defaultRuntimeSettings, searchRouting });
    const restarted = new SettingsStore().load();

    assert.deepEqual(restarted.searchRouting, searchRouting);
  } finally {
    storagePaths.settingsFile = originalSettingsFile;
    storagePaths.settingsDbFile = originalSettingsDbFile;
    rmSync(root, { recursive: true, force: true });
  }
});

test("pi extension enable state and per-bot exclusions survive a settings store restart", () => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-pi-extension-settings-"));
  const originalSettingsFile = storagePaths.settingsFile;
  const originalSettingsDbFile = storagePaths.settingsDbFile;
  storagePaths.settingsFile = path.join(root, "settings.json");
  storagePaths.settingsDbFile = path.join(root, "settings.sqlite");

  try {
    new SettingsStore().save({
      ...defaultRuntimeSettings,
      plugins: {
        ...defaultRuntimeSettings.plugins,
        piExtensions: {
          enabled: true,
          entries: {
            "hello-ext": { enabled: false, disabledBots: ["momo", "work-bot"], flags: { verbose: true } },
            "other-ext": { enabled: true, disabledBots: [] }
          }
        }
      }
    });

    const restarted = new SettingsStore().load();
    assert.equal(restarted.plugins.piExtensions.enabled, true);
    assert.equal(restarted.plugins.piExtensions.mode, "server", "legacy settings retain their existing runtime");
    assert.equal(restarted.plugins.piExtensions.entries["hello-ext"].enabled, false);
    assert.deepEqual(restarted.plugins.piExtensions.entries["hello-ext"].disabledBots, ["momo", "work-bot"]);
    assert.deepEqual(restarted.plugins.piExtensions.entries["hello-ext"].flags, { verbose: true });
    assert.equal(restarted.plugins.piExtensions.entries["other-ext"].enabled, true);
  } finally {
    storagePaths.settingsFile = originalSettingsFile;
    storagePaths.settingsDbFile = originalSettingsDbFile;
    rmSync(root, { recursive: true, force: true });
  }
});

test("native Pi runtime mode survives a whole settings round-trip", () => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-native-pi-settings-"));
  const originalFile = storagePaths.settingsFile;
  const originalDb = storagePaths.settingsDbFile;
  storagePaths.settingsFile = path.join(root, "settings.json");
  storagePaths.settingsDbFile = path.join(root, "settings.sqlite");
  try {
    new SettingsStore().save(defaultRuntimeSettings);
    const expected = new SettingsStore().load();
    expected.plugins.piExtensions = { enabled: true, mode: "native", entries: { native: { enabled: true, disabledBots: ["excluded"], flags: { example: "value" } } } };
    new SettingsStore().save(expected);
    assert.deepEqual(new SettingsStore().load(), expected);
  } finally {
    storagePaths.settingsFile = originalFile;
    storagePaths.settingsDbFile = originalDb;
    rmSync(root, { recursive: true, force: true });
  }
});

test("parent and subagent runtime budgets survive a settings store restart independently", () => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-agent-budget-settings-"));
  const originalSettingsFile = storagePaths.settingsFile;
  const originalSettingsDbFile = storagePaths.settingsDbFile;
  storagePaths.settingsFile = path.join(root, "settings.json");
  storagePaths.settingsDbFile = path.join(root, "settings.sqlite");

  try {
    new SettingsStore().save({
      ...defaultRuntimeSettings,
      budget: { maxToolCalls: 40, maxToolFailures: 4, maxModelAttempts: 5 },
      subagentRuntime: {
        maxToolCalls: 140,
        maxToolFailures: 10,
        maxModelRetries: 24,
        deadlineMs: 3_600_000,
        maxTasks: 7,
        maxConcurrency: 3,
        compactionEnabled: true,
        persistSessions: true
      }
    });

    const restarted = new SettingsStore().load();
    assert.deepEqual(restarted.budget, {
      maxToolCalls: 40,
      maxToolFailures: 4,
      maxModelAttempts: 5
    });
    assert.deepEqual(restarted.subagentRuntime, {
      maxToolCalls: 140,
      maxToolFailures: 10,
      maxModelRetries: 24,
      deadlineMs: 3_600_000,
      maxTasks: 7,
      maxConcurrency: 3,
      compactionEnabled: true,
      persistSessions: true
    });
  } finally {
    storagePaths.settingsFile = originalSettingsFile;
    storagePaths.settingsDbFile = originalSettingsDbFile;
    rmSync(root, { recursive: true, force: true });
  }
});

test("MCP server enable state and transport configuration survive a settings store restart", () => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-mcp-settings-"));
  const originalSettingsFile = storagePaths.settingsFile;
  const originalSettingsDbFile = storagePaths.settingsDbFile;
  storagePaths.settingsFile = path.join(root, "settings.json");
  storagePaths.settingsDbFile = path.join(root, "settings.sqlite");

  const mcpServers: import("./schema.js").McpServerConfig[] = [
    {
      id: "local-tools",
      name: "Local tools",
      enabled: false,
      transport: "stdio" as const,
      stdio: { command: "node", args: ["server.mjs"], env: { TOKEN: "secret" }, cwd: "workspace" },
      http: { url: "", headers: {} },
      auth: { mode: "headers" as const, oauth: { authServerMetadataUrl: "", clientName: "" } },
      toolNamePrefix: "local"
    },
    {
      timeoutMs: 45_000,
      id: "remote-tools",
      name: "Remote tools",
      enabled: true,
      transport: "http" as const,
      stdio: { command: "", args: [], env: {}, cwd: "" },
      http: { url: "http://127.0.0.1:9123/mcp", headers: { Authorization: "Bearer secret" } },
      auth: { mode: "headers" as const, oauth: { authServerMetadataUrl: "", clientName: "" } },
      toolNamePrefix: "remote"
    },
    {
      timeoutMs: 300_000,
      id: "oauth-tools",
      name: "OAuth tools",
      enabled: true,
      transport: "http" as const,
      stdio: { command: "", args: [], env: {}, cwd: "" },
      http: { url: "https://oauth.example.com/mcp", headers: {} },
      auth: { mode: "oauth" as const, oauth: { authServerMetadataUrl: "https://auth.example.com/meta", clientName: "Molibot" } },
      toolNamePrefix: "oauth"
    }
  ];

  try {
    new SettingsStore().save({ ...defaultRuntimeSettings, mcpServers });
    const restarted = new SettingsStore().load();
    assert.deepEqual(restarted.mcpServers, mcpServers);
  } finally {
    storagePaths.settingsFile = originalSettingsFile;
    storagePaths.settingsDbFile = originalSettingsDbFile;
    rmSync(root, { recursive: true, force: true });
  }
});

test("OpenConnector settings survive a full save and settings store restart", () => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-open-connector-settings-"));
  const originalSettingsFile = storagePaths.settingsFile;
  const originalSettingsDbFile = storagePaths.settingsDbFile;
  storagePaths.settingsFile = path.join(root, "settings.json");
  storagePaths.settingsDbFile = path.join(root, "settings.sqlite");
  const openConnector = { enabled: true, baseUrl: "https://opc.example.com", consoleUrl: "https://opc.example.com/providers", runtimeToken: "oct-secret" };
  try {
    new SettingsStore().save({ ...defaultRuntimeSettings, openConnector });
    assert.deepEqual(new SettingsStore().load().openConnector, openConnector);
  } finally {
    storagePaths.settingsFile = originalSettingsFile;
    storagePaths.settingsDbFile = originalSettingsDbFile;
    rmSync(root, { recursive: true, force: true });
  }
});

test("advanced sandbox restrictions survive a full save and settings store restart", () => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-sandbox-settings-"));
  const originalSettingsFile = storagePaths.settingsFile;
  const originalSettingsDbFile = storagePaths.settingsDbFile;
  storagePaths.settingsFile = path.join(root, "settings.json");
  storagePaths.settingsDbFile = path.join(root, "settings.sqlite");

  const toolSandbox = {
    ...defaultRuntimeSettings.toolSandbox,
    env: { inheritMode: "allowlist" as const, allow: ["CI"], deny: ["TOKEN"] },
    network: { allowedDomains: ["registry.npmjs.org"], deniedDomains: ["example.com"] },
    filesystem: { denyRead: [".env"], allowWrite: ["scratch"], denyWrite: ["*.pem"] }
  };

  try {
    // A payload still carrying the removed enabled/initFailureMode controls
    // round-trips without them: sanitize drops the obsolete fields on save and
    // load, so a stale client cannot resurrect the enable switch.
    new SettingsStore().save({ ...defaultRuntimeSettings, toolSandbox: { ...toolSandbox, enabled: true, initFailureMode: "block" } as never });
    const restarted = new SettingsStore().load();
    assert.deepEqual(restarted.toolSandbox, toolSandbox);
  } finally {
    storagePaths.settingsFile = originalSettingsFile;
    storagePaths.settingsDbFile = originalSettingsDbFile;
    rmSync(root, { recursive: true, force: true });
  }
});

test("memory reflection and daily materials survive a settings store restart", () => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-plugin-settings-"));
  const originalSettingsFile = storagePaths.settingsFile;
  const originalSettingsDbFile = storagePaths.settingsDbFile;
  storagePaths.settingsFile = path.join(root, "settings.json");
  storagePaths.settingsDbFile = path.join(root, "settings.sqlite");

  try {
    const firstStore = new SettingsStore();
    const memory = {
      ...defaultRuntimeSettings.plugins.memory,
      enabled: true,
      backend: "mory",
      reflectionTime: "05:15",
      reflectionModelKey: "pi|opencode-go|deepseek-v4.1-flash",
      reflectionNotifications: false,
      reflectionNotificationTarget: { channel: "feishu" as const, botId: "momo", chatId: "oc_daily" },
      dailyMaterials: {
        ...defaultRuntimeSettings.plugins.memory.dailyMaterials,
        enabled: true,
        time: "22:45",
        projectId: "project-1"
      }
    };
    firstStore.save({
      ...defaultRuntimeSettings,
      plugins: {
        ...defaultRuntimeSettings.plugins,
        memory
      }
    });

    const restarted = new SettingsStore().load();
    assert.deepEqual(restarted.plugins.memory, memory);
  } finally {
    storagePaths.settingsFile = originalSettingsFile;
    storagePaths.settingsDbFile = originalSettingsDbFile;
    rmSync(root, { recursive: true, force: true });
  }
});

test("legacy Default Agent migrates to Momo across a settings restart without renaming custom Agents", () => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-default-agent-settings-"));
  const originalSettingsFile = storagePaths.settingsFile;
  const originalSettingsDbFile = storagePaths.settingsDbFile;
  storagePaths.settingsFile = path.join(root, "settings.json");
  storagePaths.settingsDbFile = path.join(root, "settings.sqlite");

  try {
    new SettingsStore().save({
      ...defaultRuntimeSettings,
      agents: [
        {
          id: "default",
          name: "Default",
          description: "Default assistant used by Web and new channel profiles.",
          enabled: true
        },
        { id: "custom", name: "My Coach", description: "Keep this name", enabled: true }
      ]
    });

    const restarted = new SettingsStore().load();
    assert.equal(restarted.agents.find((agent) => agent.id === "default")?.name, "Momo");
    assert.equal(restarted.agents.find((agent) => agent.id === "custom")?.name, "My Coach");
  } finally {
    storagePaths.settingsFile = originalSettingsFile;
    storagePaths.settingsDbFile = originalSettingsDbFile;
    rmSync(root, { recursive: true, force: true });
  }
});

test("a raised tool-call budget carries the failure budget with it unless one is set explicitly", () => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-budget-scaling-"));
  const originalSettingsFile = storagePaths.settingsFile;
  const originalSettingsDbFile = storagePaths.settingsDbFile;
  storagePaths.settingsFile = path.join(root, "settings.json");
  storagePaths.settingsDbFile = path.join(root, "settings.sqlite");

  try {
    // The two limits are one policy, but only maxToolCalls is discoverable.
    // Raising it to 100 and leaving the failure budget at 6 meant a long run
    // still died on its sixth failed tool — not what the owner asked for.
    new SettingsStore().save({
      ...defaultRuntimeSettings,
      budget: { maxToolCalls: 100 } as never
    });
    assert.equal(new SettingsStore().load().budget.maxToolFailures, 25);

    // An explicit value always wins, in either direction.
    new SettingsStore().save({
      ...defaultRuntimeSettings,
      budget: { maxToolCalls: 100, maxToolFailures: 3 } as never
    });
    assert.equal(new SettingsStore().load().budget.maxToolFailures, 3);
  } finally {
    storagePaths.settingsFile = originalSettingsFile;
    storagePaths.settingsDbFile = originalSettingsDbFile;
    rmSync(root, { recursive: true, force: true });
  }
});

test("model max output tokens survives a settings store restart", () => {
  // docs/pitfalls.md pitfall 11: append to `toStaticSettings` or the field silently
  // resets on restart. This field is hand-edited in settings.json, so a reset
  // would silently drop a raised output limit back to 8192.
  const root = mkdtempSync(path.join(tmpdir(), "molibot-max-output-settings-"));
  const originalSettingsFile = storagePaths.settingsFile;
  const originalSettingsDbFile = storagePaths.settingsDbFile;
  storagePaths.settingsFile = path.join(root, "settings.json");
  storagePaths.settingsDbFile = path.join(root, "settings.sqlite");

  try {
    new SettingsStore().save({ ...defaultRuntimeSettings, maxOutputTokens: 32768 });
    assert.equal(new SettingsStore().load().maxOutputTokens, 32768);
    // Out-of-range values clamp instead of disabling the cap.
    new SettingsStore().save({ ...defaultRuntimeSettings, maxOutputTokens: 999999 });
    assert.equal(new SettingsStore().load().maxOutputTokens, 262144);
  } finally {
    storagePaths.settingsFile = originalSettingsFile;
    storagePaths.settingsDbFile = originalSettingsDbFile;
    rmSync(root, { recursive: true, force: true });
  }
});

test("permission mode survives a settings store restart at every level", () => {
  // docs/pitfalls.md pitfall 11: a new settings field needs save -> fresh store ->
  // load against a temporary database, because narrow serialization silently
  // resets fields on restart. `toStaticSettings` enumerates its fields, so
  // omitting one there is exactly how that happens.
  const root = mkdtempSync(path.join(tmpdir(), "molibot-permission-mode-settings-"));
  const originalSettingsFile = storagePaths.settingsFile;
  const originalSettingsDbFile = storagePaths.settingsDbFile;
  storagePaths.settingsFile = path.join(root, "settings.json");
  storagePaths.settingsDbFile = path.join(root, "settings.sqlite");

  try {
    new SettingsStore().save({
      ...defaultRuntimeSettings,
      permissionMode: "manual",
      agents: defaultRuntimeSettings.agents.map((agent) =>
        agent.id === "default" ? { ...agent, permissionMode: "plan" as const } : agent
      )
    });

    const restarted = new SettingsStore().load();
    assert.equal(restarted.permissionMode, "manual", "the global default must survive");
    assert.equal(
      restarted.agents.find((agent) => agent.id === "default")?.permissionMode,
      "plan",
      "the agent-level override must survive"
    );
    // The other axis is untouched: mode and sandbox are orthogonal.
    assert.deepEqual(restarted.toolSandbox, defaultRuntimeSettings.toolSandbox);
  } finally {
    storagePaths.settingsFile = originalSettingsFile;
    storagePaths.settingsDbFile = originalSettingsDbFile;
    rmSync(root, { recursive: true, force: true });
  }
});

test("an unset permission mode loads as the Accept edits default, not as undefined", () => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-permission-mode-default-"));
  const originalSettingsFile = storagePaths.settingsFile;
  const originalSettingsDbFile = storagePaths.settingsDbFile;
  storagePaths.settingsFile = path.join(root, "settings.json");
  storagePaths.settingsDbFile = path.join(root, "settings.sqlite");

  try {
    // A settings file written before this field existed.
    new SettingsStore().save({ ...defaultRuntimeSettings, permissionMode: undefined as never });
    const restarted = new SettingsStore().load();
    assert.equal(restarted.permissionMode, "accept_edits");

    // ...and a value this build does not recognize must not become the gate.
    new SettingsStore().save({ ...defaultRuntimeSettings, permissionMode: "bypass" as never });
    assert.equal(new SettingsStore().load().permissionMode, "accept_edits");
  } finally {
    storagePaths.settingsFile = originalSettingsFile;
    storagePaths.settingsDbFile = originalSettingsDbFile;
    rmSync(root, { recursive: true, force: true });
  }
});

test("plugin entry enable state survives a settings store restart", () => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-settings-plugins-"));
  const originals = { ...storagePaths };
  try {
    storagePaths.dataDir = root;
    storagePaths.dbDir = path.join(root, "db");
    storagePaths.settingsDbFile = path.join(storagePaths.dbDir, "settings.sqlite");
    storagePaths.settingsFile = path.join(root, "settings.json");

    new SettingsStore().save({
      ...defaultRuntimeSettings,
      plugins: {
        ...defaultRuntimeSettings.plugins,
        entries: {
          "sample-plugin": { enabled: true, source: { kind: "builtin" } },
          "disabled-one": { enabled: false }
        }
      }
    });

    const loaded = new SettingsStore().load();
    assert.equal(loaded.plugins.entries?.["sample-plugin"]?.enabled, true);
    assert.deepEqual(loaded.plugins.entries?.["sample-plugin"]?.source, { kind: "builtin" });
    assert.equal(loaded.plugins.entries?.["disabled-one"]?.enabled, false);
  } finally {
    Object.assign(storagePaths, originals);
    rmSync(root, { recursive: true, force: true });
  }
});

test("global Bot bindings persist canonical Momo through a channel-only save and settings restart", () => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-momo-binding-"));
  const originals = { ...storagePaths };
  storagePaths.settingsFile = path.join(root, "settings.json");
  storagePaths.settingsDbFile = path.join(root, "settings.sqlite");
  try {
    const store = new SettingsStore();
    const before = store.load();
    const instance = { id: "global-bot", name: "Global Bot", enabled: false, agentId: "", credentials: { token: "fixture" }, allowedChatIds: ["chat"], permissionMode: "manual" as const, display: { toolProgress: "verbose" as const, showReasoning: "stream" as const, gatewayNotifyInterval: 15, runLogNotice: true } };
    const channels = { ...before.channels, fixture: { instances: [instance] } };
    store.saveChannels({ ...before, channels, systemPrompt: "must not overwrite another setting" });
    const restarted = new SettingsStore().load();
    assert.deepEqual(JSON.parse(JSON.stringify(restarted)), JSON.parse(JSON.stringify({ ...before, channels: { ...channels, fixture: { instances: [{ ...instance, agentId: "default" }] } } })));
    const db = new DatabaseSync(storagePaths.settingsDbFile, { readOnly: true });
    try {
      assert.equal(db.prepare("SELECT agent_id FROM settings_channel_instances WHERE channel_key = ? AND id = ?").get("fixture", "global-bot")?.agent_id, "default");
    } finally { db.close(); }
  } finally {
    Object.assign(storagePaths, originals);
    rmSync(root, { recursive: true, force: true });
  }
});

test("Agent settings preserve the entire object through save and a new store load", () => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-agent-settings-roundtrip-"));
  const originals = { ...storagePaths };
  storagePaths.settingsFile = path.join(root, "settings.json");
  storagePaths.settingsDbFile = path.join(root, "settings.sqlite");
  try {
    const store = new SettingsStore();
    const before = store.load();
    const expected = { ...before, agents: [...before.agents, { id: "researcher", name: "Researcher", description: "Independent Agent", enabled: true, visible: false, avatar: "/api/desktop/agent-avatar?id=researcher&file=" + "a".repeat(64) + ".png", shareOwnerMemory: false, permissionMode: "manual" as const, modelRouting: { textModelKey: "custom:fixture", sttModelKey: "custom:speech" }, disabledSkillPaths: ["skills/research/SKILL.md"], disabledTools: ["bash", "webSearch"] }] };
    store.save(expected);
    const restarted = new SettingsStore().load();
    assert.deepEqual(JSON.parse(JSON.stringify(restarted)), JSON.parse(JSON.stringify(expected)));
  } finally {
    Object.assign(storagePaths, originals);
    rmSync(root, { recursive: true, force: true });
  }
});

test("idle compaction and memory idle extraction settings persist across save, saveChannels, and a new SettingsStore load", () => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-idle-compaction-settings-"));
  const originals = { ...storagePaths };
  storagePaths.settingsFile = path.join(root, "settings.json");
  storagePaths.settingsDbFile = path.join(root, "settings.sqlite");

  try {
    const store = new SettingsStore();
    const initial = store.load();
    assert.equal(initial.plugins.memory.idleExtractionMinutes, 1.5);

    const saved = {
      ...initial,
      plugins: {
        ...initial.plugins,
        memory: {
          ...initial.plugins.memory,
          idleExtractionMinutes: 2.5
        }
      },
      channels: {
        ...initial.channels,
        feishu: {
          instances: [
            {
              id: "fs-1",
              name: "Feishu Main",
              enabled: true,
              agentId: "default",
              credentials: { appId: "cli_1" },
              allowedChatIds: [],
              idleCompaction: { enabled: true, idleMinutes: 90, minContextTokens: 8000 }
            }
          ]
        },
        telegram: {
          instances: [
            {
              id: "tg-1",
              name: "Telegram Main",
              enabled: true,
              agentId: "default",
              credentials: { token: "tok_1" },
              allowedChatIds: [],
              idleCompaction: { enabled: true, idleMinutes: 45, minContextTokens: 6000 }
            }
          ]
        },
        web: {
          instances: [
            {
              id: "web-1",
              name: "Desktop Web",
              enabled: true,
              agentId: "default",
              credentials: {},
              allowedChatIds: [],
              idleCompaction: { enabled: true, idleMinutes: 15, minContextTokens: 500 }
            }
          ]
        }
      }
    };

    store.save(saved);

    const restarted = new SettingsStore().load();
    assert.equal(restarted.plugins.memory.idleExtractionMinutes, 2.5);
    assert.deepEqual(restarted.channels.feishu?.instances[0]?.idleCompaction, {
      enabled: true,
      idleMinutes: 90,
      minContextTokens: 8000
    });
    assert.deepEqual(restarted.channels.telegram?.instances[0]?.idleCompaction, {
      enabled: true,
      idleMinutes: 45,
      minContextTokens: 6000
    });
    assert.equal(restarted.channels.web?.instances[0]?.idleCompaction, undefined);

    const db = new DatabaseSync(storagePaths.settingsDbFile, { readOnly: true });
    try {
      const row = db
        .prepare("SELECT idle_compaction_json FROM settings_channel_instances WHERE channel_key = ? AND id = ?")
        .get("feishu", "fs-1") as { idle_compaction_json?: string | null } | undefined;
      assert.deepEqual(JSON.parse(String(row?.idle_compaction_json ?? "{}")), {
        enabled: true,
        idleMinutes: 90,
        minContextTokens: 8000
      });
    } finally {
      db.close();
    }

    restarted.channels.feishu.instances[0] = {
      ...restarted.channels.feishu.instances[0],
      idleCompaction: { enabled: false, idleMinutes: 120, minContextTokens: 12000 }
    };
    store.saveChannels(restarted);

    const afterChannelsSave = new SettingsStore().load();
    assert.equal(afterChannelsSave.plugins.memory.idleExtractionMinutes, 2.5);
    assert.deepEqual(afterChannelsSave.channels.feishu?.instances[0]?.idleCompaction, {
      enabled: false,
      idleMinutes: 120,
      minContextTokens: 12000
    });
  } finally {
    Object.assign(storagePaths, originals);
    rmSync(root, { recursive: true, force: true });
  }
});

test("resolveChannelIdleCompaction applies channel defaults and forces web disabled", () => {
  assert.deepEqual(resolveChannelIdleCompaction("feishu"), {
    enabled: true,
    idleMinutes: 60,
    minContextTokens: 4000
  });
  assert.deepEqual(resolveChannelIdleCompaction("weixin"), {
    enabled: true,
    idleMinutes: 60,
    minContextTokens: 4000
  });
  assert.deepEqual(resolveChannelIdleCompaction("telegram"), {
    enabled: false,
    idleMinutes: 60,
    minContextTokens: 4000
  });
  assert.deepEqual(resolveChannelIdleCompaction("qq"), {
    enabled: false,
    idleMinutes: 60,
    minContextTokens: 4000
  });
  assert.deepEqual(
    resolveChannelIdleCompaction("web", { enabled: true, idleMinutes: 10, minContextTokens: 500 }),
    { enabled: false, idleMinutes: 60, minContextTokens: 4000 }
  );
  assert.equal(resolveChannelIdleCompaction("feishu", { idleMinutes: 1 }).idleMinutes, 5);
  assert.equal(resolveChannelIdleCompaction("feishu", { idleMinutes: 0 }).idleMinutes, 5);
  assert.equal(resolveChannelIdleCompaction("feishu", { idleMinutes: 99999 }).idleMinutes, 1440);
});

test("custom provider sttPath survives a settings store restart and sanitize", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-provider-stt-path-"));
  const originalSettingsFile = storagePaths.settingsFile;
  const originalSettingsDbFile = storagePaths.settingsDbFile;
  storagePaths.settingsFile = path.join(root, "settings.json");
  storagePaths.settingsDbFile = path.join(root, "settings.sqlite");

  try {
    const { sanitizeSettings } = await import("$lib/server/settings/sanitize.js");
    const provider = {
      id: "modelscope",
      name: "ModelScope",
      enabled: true,
      protocol: "openai-compatible" as const,
      baseUrl: "https://api-inference.modelscope.cn",
      apiKey: "ms-test",
      models: [
        { id: "Qwen/Qwen3-32B", tags: ["text" as const], supportedRoles: ["system", "user", "assistant", "tool"] as const, enabled: true },
        { id: "iic/SenseVoiceSmall", tags: ["stt" as const], supportedRoles: ["system", "user", "assistant", "tool"] as const, enabled: true }
      ],
      defaultModel: "Qwen/Qwen3-32B",
      path: "/v1/chat/completions",
      sttPath: "/v1/audio/transcriptions"
    };
    new SettingsStore().save({
      ...defaultRuntimeSettings,
      customProviders: [
        { ...provider, models: provider.models.map((model) => ({ ...model, supportedRoles: [...model.supportedRoles] })) }
      ]
    });
    const restarted = new SettingsStore().load();
    const saved = restarted.customProviders.find((item) => item.id === "modelscope");
    assert.equal(saved?.path, "/v1/chat/completions");
    assert.equal(saved?.sttPath, "/v1/audio/transcriptions");
    assert.equal(sanitizeSettings({ customProviders: [saved] }, restarted).customProviders[0]?.sttPath, "/v1/audio/transcriptions");
    const withoutSttPath = sanitizeSettings({ customProviders: [{ ...saved, sttPath: undefined }] }, restarted).customProviders[0];
    assert.equal(withoutSttPath?.sttPath, undefined);
  } finally {
    storagePaths.settingsFile = originalSettingsFile;
    storagePaths.settingsDbFile = originalSettingsDbFile;
    rmSync(root, { recursive: true, force: true });
  }
});
