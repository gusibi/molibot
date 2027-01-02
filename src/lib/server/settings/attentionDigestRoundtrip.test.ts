import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { storagePaths } from "$lib/server/infra/db/storage.js";
import { defaultRuntimeSettings } from "./defaults.js";
import { SettingsStore } from "./store.js";
import { sanitizeSettings } from "./sanitize.js";

test("attentionDigest settings survive save -> new store -> load whole-object round-trip", t => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-attention-settings-"));
  const original = { ...storagePaths };
  storagePaths.settingsFile = path.join(root, "settings.json");
  storagePaths.settingsDbFile = path.join(root, "settings.sqlite");
  t.after(() => { Object.assign(storagePaths, original); rmSync(root, { recursive: true, force: true }); });

  const store = new SettingsStore();
  const expected = sanitizeSettings({
    attentionDigest: {
      enabled: true,
      includeTaskResults: false,
      quietHoursStart: 23,
      quietHoursEnd: 8,
      maxConditionalPerDay: 3,
      sourceCooldownHours: 12,
      sources: {
        githubActions: { enabled: true, repos: ["gusibi/molibot", "gusibi/Daylogue-Sync"], pollIntervalMinutes: 30, onlyFailures: false },
        enterpriseMail: { enabled: true, projectName: "onlinestool-content", pollIntervalMinutes: 20, importantSenders: ["ops@onlinestool.com"], keywords: ["账单"], maxItemsPerPoll: 5 }
      }
    }
  }, defaultRuntimeSettings);
  store.save(expected);

  const reloaded = new SettingsStore().load();
  assert.deepEqual(reloaded.attentionDigest, expected.attentionDigest);
  assert.deepEqual(reloaded, expected);

  // Out-of-range values clamp rather than leaking invalid quiet hours or caps.
  const clamped = sanitizeSettings({
    attentionDigest: {
      enabled: false,
      quietHoursStart: 99,
      quietHoursEnd: -1,
      maxConditionalPerDay: 0,
      sourceCooldownHours: 999
    }
  }, defaultRuntimeSettings);
  assert.deepEqual(
    { ...clamped.attentionDigest, sources: undefined },
    {
      enabled: false,
      includeTaskResults: true,
      quietHoursStart: 23,
      quietHoursEnd: 0,
      maxConditionalPerDay: 1,
      sourceCooldownHours: 168,
      sources: undefined
    }
  );
  assert.deepEqual(clamped.attentionDigest.sources, defaultRuntimeSettings.attentionDigest.sources);
});
