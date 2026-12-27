import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  BASIC_SETTINGS_SECTIONS,
  DEVELOPER_SETTINGS_SECTIONS,
  isDeveloperSettingsSection,
  isSettingsSectionVisible,
  normalizeSettingsMode,
  resolveSettingsTarget
} from "./lib/settings/settingsNavigation.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

/**
 * Settings navigation is grouped on one axis: what the pages in a group configure.
 * A new section must therefore land in exactly one group, and it must have an icon,
 * or it silently disappears from the sidebar.
 */
test("every settings section is declared once and grouped exactly once", () => {
  const navSource = read("./lib/settings/settingsNavigation.ts");
  const app = read("./App.svelte");

  const union = navSource.match(/export type SettingsSection =([^;]+);/);
  assert.ok(union, "SettingsSection union not found");
  const declared = [...union[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);

  const navIds = [...app.match(/const SETTINGS_NAV[^=]*=\s*\[([\s\S]*?)\n  \];/)[1].matchAll(/id:\s*"([^"]+)"/g)].map((match) => match[1]);

  const groupsBlock = app.match(/const SETTINGS_GROUPS[^=]*=\s*\[([\s\S]*?)\n  \];/)[1];
  const groupIds = [...groupsBlock.matchAll(/id:\s*"([^"]+)"/g)].map((match) => match[1]);
  const grouped = [...groupsBlock.matchAll(/sections:\s*\[([^\]]*)\]/g)].flatMap((match) => [...match[1].matchAll(/"([^"]+)"/g)].map((entry) => entry[1]));

  assert.equal(new Set(groupIds).size, groupIds.length, `Duplicate settings group id: ${groupIds.join(", ")}`);
  assert.deepEqual(
    [...declared].sort(),
    [...navIds].sort(),
    "Every settings section needs exactly one SETTINGS_NAV entry with an icon",
  );
  assert.deepEqual(
    [...declared].sort(),
    [...grouped].sort(),
    "Every settings section must appear in exactly one group",
  );
  for (const group of groupsBlock.split(/\},\s*\{/)) {
    assert.match(group, /sections:\s*\[\s*"/, `Empty settings group: ${group.slice(0, 40)}`);
  }
});

test("legacy deep links resolve to merged settings tabs or promoted workspaces", () => {
  assert.deepEqual(resolveSettingsTarget("embeddingModels"), { kind: "settings", section: "models", tab: "embedding" });
  assert.deepEqual(resolveSettingsTarget("decisionModels"), { kind: "settings", section: "models", tab: "decision" });
  assert.deepEqual(resolveSettingsTarget("searchRouting"), { kind: "settings", section: "models", tab: "search" });
  assert.deepEqual(resolveSettingsTarget("skillSearch"), { kind: "settings", section: "models", tab: "search" });
  assert.deepEqual(resolveSettingsTarget("webSearch"), { kind: "settings", section: "media", tab: "search" });
  assert.deepEqual(resolveSettingsTarget("ttsGenerate"), { kind: "settings", section: "media", tab: "speech" });
  assert.deepEqual(resolveSettingsTarget("plugins"), { kind: "settings", section: "extensions", tab: "plugins" });
  assert.deepEqual(resolveSettingsTarget("hostBash"), { kind: "settings", section: "permissions", tab: "approvals" });
  assert.deepEqual(resolveSettingsTarget("sessionManagement"), { kind: "settings", section: "data", tab: "sessions" });
  assert.deepEqual(resolveSettingsTarget("logs"), { kind: "settings", section: "observability", tab: "logs" });
  assert.deepEqual(resolveSettingsTarget("diagnostics"), { kind: "settings", section: "system", tab: "diagnostics" });
  assert.deepEqual(resolveSettingsTarget("runtimeEnv"), { kind: "settings", section: "system", tab: "service" });
  assert.deepEqual(resolveSettingsTarget("memory"), { kind: "settings", section: "memory" });
  assert.deepEqual(resolveSettingsTarget("skills"), { kind: "workspace", pane: "skills", openSettings: true });
});

test("basic and developer tiers partition all settings sections without overlap", () => {
  const navSource = read("./lib/settings/settingsNavigation.ts");
  const union = navSource.match(/export type SettingsSection =([^;]+);/);
  assert.ok(union, "SettingsSection union not found");
  const declared = [...union[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);

  const combined = [...BASIC_SETTINGS_SECTIONS, ...DEVELOPER_SETTINGS_SECTIONS];
  assert.equal(new Set(combined).size, combined.length, "Duplicate section across basic/developer tiers");
  assert.deepEqual([...declared].sort(), [...combined].sort(), "Basic + Developer tiers must cover all sections");
  assert.equal(BASIC_SETTINGS_SECTIONS.length, 8);
  assert.equal(DEVELOPER_SETTINGS_SECTIONS.length, 6);
});

test("settings complexity mode hides developer sections in basic mode except during search or active deep link", () => {
  assert.equal(normalizeSettingsMode(null), "basic");
  assert.equal(normalizeSettingsMode("unknown"), "basic");
  assert.equal(normalizeSettingsMode("developer"), "developer");

  assert.equal(isDeveloperSettingsSection("providers"), false);
  assert.equal(isDeveloperSettingsSection("extensions"), true);

  // Basic mode hides developer sections when idle on a basic section
  assert.equal(isSettingsSectionVisible("providers", { mode: "basic", query: "", activeSection: "general" }), true);
  assert.equal(isSettingsSectionVisible("extensions", { mode: "basic", query: "", activeSection: "general" }), false);

  // Search reveals developer sections even in basic mode
  assert.equal(isSettingsSectionVisible("extensions", { mode: "basic", query: "mcp", activeSection: "general" }), true);

  // Deep link / active section stays visible even in basic mode
  assert.equal(isSettingsSectionVisible("extensions", { mode: "basic", query: "", activeSection: "extensions" }), true);

  // Developer mode reveals everything
  assert.equal(isSettingsSectionVisible("extensions", { mode: "developer", query: "", activeSection: "general" }), true);
});
