import assert from "node:assert/strict";
import test from "node:test";
import { defaultRuntimeSettings } from "$lib/server/settings/defaults.js";
import { sanitizeSettings } from "$lib/server/settings/sanitize.js";
import type { RuntimeSettings } from "$lib/server/settings/schema.js";
import { readAttentionDigestSettings, updateAttentionDigestSettings } from "./attentionDigest.js";

function fakeRuntime(): { getSettings(): RuntimeSettings; updateSettings(patch: Partial<RuntimeSettings>): RuntimeSettings; patches: Array<Partial<RuntimeSettings>> } {
  let current = structuredClone(defaultRuntimeSettings);
  const patches: Array<Partial<RuntimeSettings>> = [];
  return {
    patches,
    getSettings: () => current,
    updateSettings: (patch) => {
      patches.push(patch);
      current = sanitizeSettings(patch, current);
      return current;
    }
  };
}

test("attention digest settings patch keeps untouched fields and applies chosen sources", () => {
  const runtime = fakeRuntime();
  const view = updateAttentionDigestSettings(runtime, {
    includeTaskResults: false,
    quietHoursStart: 23,
    quietHoursEnd: 8,
    sources: {
      githubActions: { enabled: true, repos: ["gusibi/molibot", "gusibi/Daylogue-Sync"], pollIntervalMinutes: 30, onlyFailures: false },
      enterpriseMail: { enabled: false, projectName: "onlinestool-content", importantSenders: ["ops@onlinestool.com", "@onlinestool.com"], keywords: ["账单", "审批"], maxItemsPerPoll: 5 }
    }
  });
  assert.equal(view.config.includeTaskResults, false);
  assert.equal(view.config.maxConditionalPerDay, defaultRuntimeSettings.attentionDigest.maxConditionalPerDay);
  assert.deepEqual(view.config.sources.githubActions.repos, ["gusibi/molibot", "gusibi/Daylogue-Sync"]);
  assert.equal(view.config.sources.githubActions.onlyFailures, false);
  assert.equal(view.config.sources.enterpriseMail.enabled, false);
  assert.equal(view.config.sources.enterpriseMail.projectName, "onlinestool-content");
  assert.equal(view.config.sources.enterpriseMail.maxItemsPerPoll, 5);
  assert.equal(runtime.patches.length, 1);

  // A later partial patch (only the mail switch) must not reset the earlier choices.
  const toggled = updateAttentionDigestSettings(runtime, { sources: { enterpriseMail: { enabled: true } } });
  assert.equal(toggled.config.sources.enterpriseMail.enabled, true);
  assert.equal(toggled.config.sources.enterpriseMail.projectName, "onlinestool-content");
  assert.deepEqual(toggled.config.sources.githubActions.repos, ["gusibi/molibot", "gusibi/Daylogue-Sync"]);
  assert.equal(readAttentionDigestSettings(runtime).config.includeTaskResults, false);
});

test("attention digest settings sanitize invalid repos, hours and caps", () => {
  const runtime = fakeRuntime();
  const view = updateAttentionDigestSettings(runtime, {
    quietHoursStart: 99,
    quietHoursEnd: -3,
    maxConditionalPerDay: 0,
    sourceCooldownHours: 999,
    sources: {
      githubActions: { repos: ["not a repo", "a/b/c", "owner/repo"], pollIntervalMinutes: 1 },
      enterpriseMail: { projectName: "../escape", pollIntervalMinutes: 99999, maxItemsPerPoll: 0 }
    }
  });
  assert.equal(view.config.quietHoursStart, 23);
  assert.equal(view.config.quietHoursEnd, 0);
  assert.equal(view.config.maxConditionalPerDay, 1);
  assert.equal(view.config.sourceCooldownHours, 168);
  assert.deepEqual(view.config.sources.githubActions.repos, ["owner/repo"]);
  assert.equal(view.config.sources.githubActions.pollIntervalMinutes, 5);
  assert.equal(view.config.sources.enterpriseMail.projectName, "onlinestool");
  assert.equal(view.config.sources.enterpriseMail.pollIntervalMinutes, 1440);
  assert.equal(view.config.sources.enterpriseMail.maxItemsPerPoll, 1);
});
