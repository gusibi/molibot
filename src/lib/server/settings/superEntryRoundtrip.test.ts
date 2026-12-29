import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { storagePaths } from "$lib/server/infra/db/storage.js";
import { defaultRuntimeSettings } from "./defaults.js";
import { SettingsStore } from "./store.js";
import { sanitizeChannelSuperEntrySettings, sanitizeSettings } from "./sanitize.js";
import { buildDesktopChannelInstance, saveDesktopChannelInstance } from "$lib/server/app/desktopChannels.js";
import type { RuntimeSettings } from "./schema.js";

test("channel superEntry settings survive save -> new store -> load round-trip", (t) => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-super-entry-settings-"));
  const original = { ...storagePaths };
  storagePaths.settingsFile = path.join(root, "settings.json");
  storagePaths.settingsDbFile = path.join(root, "settings.sqlite");
  t.after(() => { Object.assign(storagePaths, original); rmSync(root, { recursive: true, force: true }); });

  const base = new SettingsStore().load() ?? { ...defaultRuntimeSettings };
  const next = sanitizeSettings({
    ...base,
    channels: {
      ...base.channels,
      telegram: {
        instances: [{
          id: "tg-main", name: "Main", enabled: true, agentId: "default",
          credentials: { token: "secret-token" }, allowedChatIds: ["chat-1"],
          superEntry: { enabled: true, allowedAgentIds: [" default ", "writer", "writer"], allowedProjectIds: ["p1"] }
        }]
      }
    }
  }, base);
  new SettingsStore().save(next);

  const loaded = new SettingsStore().load();
  const instance = loaded.channels.telegram?.instances?.find((item) => item.id === "tg-main");
  assert.deepEqual(instance?.superEntry, {
    enabled: true,
    allowedAgentIds: ["default", "writer"],
    allowedProjectIds: ["p1"]
  });
  assert.equal(instance?.credentials.token, "secret-token");

  const view = buildDesktopChannelInstance(instance!, "telegram");
  assert.deepEqual(view.superEntry, { enabled: true, allowedAgentIds: ["default", "writer"], allowedProjectIds: ["p1"] });
  assert.equal(JSON.stringify(view).includes("secret-token"), false);

  // Partial desktop updates preserve existing lists; explicit null clears the config.
  const runtimeLike = { agents: [{ id: "default", name: "Default", description: "", enabled: true }] } as unknown as RuntimeSettings;
  const cleared = saveDesktopChannelInstance({ ...runtimeLike, channels: { telegram: { instances: [instance!] } } } as RuntimeSettings, {
    channel: "telegram", id: "tg-main", name: "Main", enabled: true, agentId: "default",
    allowedChatIds: ["chat-1"], permissionMode: null, fields: { streamOutput: "true" }, superEntry: null
  });
  assert.equal(cleared[0].superEntry, undefined);
  const toggled = saveDesktopChannelInstance({ ...runtimeLike, channels: { telegram: { instances: [cleared[0]] } } } as RuntimeSettings, {
    channel: "telegram", id: "tg-main", name: "Main", enabled: true, agentId: "default",
    allowedChatIds: ["chat-1"], permissionMode: null, fields: { streamOutput: "true" }, superEntry: { enabled: true }
  });
  assert.deepEqual(toggled[0].superEntry, { enabled: true, allowedAgentIds: [], allowedProjectIds: [] });
});

test("superEntry sanitize fails closed when disabled or malformed", () => {
  assert.equal(sanitizeChannelSuperEntrySettings(undefined), undefined);
  assert.equal(sanitizeChannelSuperEntrySettings([]), undefined);
  assert.deepEqual(sanitizeChannelSuperEntrySettings({}), { enabled: false, allowedAgentIds: [], allowedProjectIds: [] });
  assert.deepEqual(sanitizeChannelSuperEntrySettings({ enabled: "true", allowedAgentIds: "default", allowedProjectIds: [null, " p1 ", "p1"] }), {
    enabled: false, allowedAgentIds: [], allowedProjectIds: ["p1"]
  });
});
