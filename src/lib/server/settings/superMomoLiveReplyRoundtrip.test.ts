import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { storagePaths } from "$lib/server/infra/db/storage.js";
import { defaultRuntimeSettings } from "./defaults.js";
import { SettingsStore } from "./store.js";
import { sanitizeSettings, sanitizeSuperMomoLiveReplySettings } from "./sanitize.js";

test("superMomoLiveReply defaults off and malformed values never enable it", () => {
  assert.deepEqual(defaultRuntimeSettings.superMomoLiveReply, { enabled: false, modelKey: "" });
  assert.deepEqual(sanitizeSuperMomoLiveReplySettings(undefined), { enabled: false, modelKey: "" });
  assert.deepEqual(sanitizeSuperMomoLiveReplySettings([]), { enabled: false, modelKey: "" });
  assert.deepEqual(sanitizeSuperMomoLiveReplySettings({ enabled: "true", modelKey: 42 }), { enabled: false, modelKey: "42" });
  assert.deepEqual(sanitizeSuperMomoLiveReplySettings({ enabled: true, modelKey: " pi|openai|gpt-4o-mini " }), {
    enabled: true,
    modelKey: "pi|openai|gpt-4o-mini"
  });
});

test("superMomoLiveReply survives save -> new store -> load and incremental patch", (t) => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-live-reply-settings-"));
  const original = { ...storagePaths };
  storagePaths.settingsFile = path.join(root, "settings.json");
  storagePaths.settingsDbFile = path.join(root, "settings.sqlite");
  t.after(() => { Object.assign(storagePaths, original); rmSync(root, { recursive: true, force: true }); });

  const base = new SettingsStore().load();
  assert.deepEqual(base.superMomoLiveReply, { enabled: false, modelKey: "" });

  const enabled = sanitizeSettings({
    ...base,
    superMomoLiveReply: { enabled: true, modelKey: "pi|openai|gpt-4o-mini" }
  }, base);
  new SettingsStore().save(enabled);

  const loaded = new SettingsStore().load();
  assert.deepEqual(loaded.superMomoLiveReply, { enabled: true, modelKey: "pi|openai|gpt-4o-mini" });
  assert.deepEqual(loaded, enabled);

  // Partial updates preserve the stored model key; an invalid value fails closed.
  const toggled = sanitizeSettings({ superMomoLiveReply: { enabled: false } } as never, loaded);
  assert.deepEqual(toggled.superMomoLiveReply, { enabled: false, modelKey: "pi|openai|gpt-4o-mini" });
  const reset = sanitizeSettings({ superMomoLiveReply: { enabled: "yes", modelKey: "" } } as never, loaded);
  assert.deepEqual(reset.superMomoLiveReply, { enabled: false, modelKey: "" });
});
