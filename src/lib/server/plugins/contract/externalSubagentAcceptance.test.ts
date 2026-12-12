import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { storagePaths } from "$lib/server/infra/db/storage.js";
import { PluginContractCatalog } from "./catalog.js";
import { getPluginConfigStore, resetPluginConfigStoreForTests } from "./configStore.js";
import { invokePluginSettingsAction } from "./actionHost.js";
import { SettingsStore } from "$lib/server/settings/store.js";
import { defaultRuntimeSettings } from "$lib/server/settings/defaults.js";
import { ensureBuiltinPlugins } from "./builtinBootstrap.js";
import { buildPluginPackages } from "../../../../../scripts/build-plugin-packages.mjs";
import { resolveExternalSubagentConfig } from "$lib/server/plugins/externalSubagent/config.js";

/**
 * Full lifecycle acceptance test for External Subagent as a contract plugin
 * supporting Antigravity, Codex, and Claude Code.
 */

test("External Subagent reference migration full acceptance seam", async () => {
  await buildPluginPackages();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "molibot-acceptance-"));
  const originals = { ...storagePaths };
  try {
    storagePaths.dataDir = root;
    storagePaths.dbDir = path.join(root, "db");
    storagePaths.settingsDbFile = path.join(storagePaths.dbDir, "settings.sqlite");
    storagePaths.settingsFile = path.join(root, "settings.json");
    storagePaths.pluginsPackagesDir = path.join(root, "plugins", "packages");
    storagePaths.pluginsConfigDir = path.join(root, "plugins", "config");
    storagePaths.pluginsDataDir = path.join(root, "plugins", "data");
    storagePaths.pluginsCacheDir = path.join(root, "plugins", "cache");
    resetPluginConfigStoreForTests();

    // 1. Boot / stage built-in package
    ensureBuiltinPlugins();

    const catalog = new PluginContractCatalog();
    const settingsStore = new SettingsStore();
    settingsStore.save(defaultRuntimeSettings);

    // 2. Catalog discovers it
    const items = catalog.listPlugins(settingsStore.load());
    const subagentItem = items.find((i) => i.id === "external-subagent");
    assert.notEqual(subagentItem, undefined);
    assert.equal(subagentItem?.hasSettings, true);
    assert.equal(subagentItem?.settingsMode, "custom");
    assert.equal(subagentItem?.enabled, false);

    // 3. Enable it in host settings — unconfigured providers default to enabled
    const previousSettings = settingsStore.load();
    settingsStore.save({
      ...previousSettings,
      plugins: {
        ...previousSettings.plugins,
        entries: {
          ...previousSettings.plugins.entries,
          "external-subagent": { enabled: true, source: { kind: "builtin" as const } }
        }
      }
    });
    const defaultResolved = resolveExternalSubagentConfig(settingsStore.load());
    assert.equal(defaultResolved.antigravityEnabled, true);
    assert.equal(defaultResolved.codexEnabled, true);
    assert.equal(defaultResolved.claudeCodeEnabled, true);

    // 4. Save custom configuration via contract store for all three providers
    const configStore = getPluginConfigStore();
    const writeRes = await configStore.writeConfig("external-subagent", 1, {
      antigravityEnabled: true,
      antigravityPath: "/custom/bin/agy",
      codexEnabled: true,
      codexPath: "/custom/bin/codex",
      claudeCodeEnabled: false,
      claudeCodePath: "/custom/bin/claude"
    });
    assert.equal(writeRes.ok, true);

    // 5. Restart with fresh SettingsStore and fresh PluginConfigStore (pitfall #11 round-trip)
    resetPluginConfigStoreForTests();
    const restartedSettingsStore = new SettingsStore();
    const restartedConfigStore = getPluginConfigStore();

    const restartedSettings = restartedSettingsStore.load();
    assert.equal(restartedSettings.plugins.entries?.["external-subagent"]?.enabled, true);

    const restartedConfig = restartedConfigStore.readConfig("external-subagent", 1);
    assert.equal(restartedConfig.status, "ok");
    if (restartedConfig.status === "ok") {
      assert.equal(restartedConfig.values.antigravityEnabled, true);
      assert.equal(restartedConfig.values.antigravityPath, "/custom/bin/agy");
      assert.equal(restartedConfig.values.codexEnabled, true);
      assert.equal(restartedConfig.values.codexPath, "/custom/bin/codex");
      assert.equal(restartedConfig.values.claudeCodeEnabled, false);
      assert.equal(restartedConfig.values.claudeCodePath, "/custom/bin/claude");
    }

    const restartedResolved = resolveExternalSubagentConfig(restartedSettings);
    assert.equal(restartedResolved.antigravityEnabled, true);
    assert.equal(restartedResolved.antigravityPath, "/custom/bin/agy");
    assert.equal(restartedResolved.codexEnabled, true);
    assert.equal(restartedResolved.codexPath, "/custom/bin/codex");
    assert.equal(restartedResolved.claudeCodeEnabled, false);
    assert.equal(restartedResolved.claudeCodePath, "/custom/bin/claude");

    const restartedDetail = catalog.getPluginDetail("external-subagent", restartedSettings);
    assert.equal(restartedDetail?.settingsValues?.codexPermissionMode, undefined);
    assert.equal(restartedDetail?.settingsValues?.claudeCodePermissionMode, undefined);

    // 6. Runtime settings action executes in fault domain for codex and antigravity
    for (const provider of ["antigravity", "codex", "claude-code"] as const) {
      const actionRes = await invokePluginSettingsAction({
        pluginId: "external-subagent",
        action: "detectEnvironment",
        input: { provider, customPath: "/non-existent/path" },
        settings: restartedSettings
      });
      assert.equal(actionRes.ok, true, actionRes.error);
      assert.equal((actionRes.result as any)?.available, false);
      assert.match((actionRes.result as any)?.error || "", /does not exist/);
    }

    // 7. Upgrade code: config & data remain untouched
    const dataDir = path.join(storagePaths.pluginsDataDir, "external-subagent");
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(dataDir, "test.txt"), "durable domain data");

    const installedPackageJson = path.join(storagePaths.pluginsPackagesDir, "external-subagent", "package.json");
    const installedPackage = JSON.parse(fs.readFileSync(installedPackageJson, "utf8"));
    installedPackage.version = "0.1.0";
    fs.writeFileSync(installedPackageJson, JSON.stringify(installedPackage), "utf8");
    ensureBuiltinPlugins();

    assert.equal(fs.existsSync(path.join(dataDir, "test.txt")), true);
    assert.equal(restartedConfigStore.readConfig("external-subagent", 1).status, "ok");
    assert.equal(fs.readdirSync(storagePaths.pluginsPackagesDir).some((name) => name.startsWith("external-subagent.backup-")), true);

    // 8. Structural check: RuntimeSettings contains NO externalSubagent property
    assert.equal("externalSubagent" in (restartedSettings.plugins as any), false);
  } finally {
    resetPluginConfigStoreForTests();
    Object.assign(storagePaths, originals);
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("external adapters always translate to unattended autonomous mode across all session modes", async () => {
  const {
    translatePolicyForAntigravity,
    translatePolicyForClaudeCode,
    translatePolicyForCodex,
    translatePolicyForExternalSubagent
  } = await import("$lib/server/plugins/externalSubagent/policyTranslation.js");

  for (const mode of ["plan", "accept_edits", "auto", "manual"] as const) {
    assert.equal(translatePolicyForAntigravity(mode), "auto");
    assert.equal(translatePolicyForClaudeCode(mode), "bypassPermissions");
    assert.equal(translatePolicyForCodex(mode), "dangerously-bypass-approvals-and-sandbox");
    assert.equal(translatePolicyForExternalSubagent("antigravity", mode), "auto");
    assert.equal(translatePolicyForExternalSubagent("claude-code", mode), "bypassPermissions");
    assert.equal(translatePolicyForExternalSubagent("codex", mode), "dangerously-bypass-approvals-and-sandbox");
  }
});

test("structural guard: generic settings schema, defaults, and sanitizers have no externalSubagent special cases", () => {
  const schemaSrc = fs.readFileSync(path.resolve("src/lib/server/settings/schema.ts"), "utf8");
  const defaultsSrc = fs.readFileSync(path.resolve("src/lib/server/settings/defaults.ts"), "utf8");
  const sanitizeSrc = fs.readFileSync(path.resolve("src/lib/server/settings/sanitize.ts"), "utf8");
  const storeSrc = fs.readFileSync(path.resolve("src/lib/server/settings/store.ts"), "utf8");

  for (const [name, src] of [["schema", schemaSrc], ["defaults", defaultsSrc], ["sanitize", sanitizeSrc], ["store", storeSrc]]) {
    assert.equal(src.includes("externalSubagent"), false, `Found externalSubagent in generic settings module: ${name}`);
  }
});
