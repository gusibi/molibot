import assert from "node:assert/strict";
import test from "node:test";
import { defaultRuntimeSettings } from "$lib/server/settings/defaults.js";
import type { RuntimeSettings } from "$lib/server/settings/schema.js";
import { resolveSuperEntryAccess, isTargetAllowed, allowedTargets, resolveScopeTimezone } from "./config.js";

function settings(overrides: Partial<RuntimeSettings> = {}): RuntimeSettings {
  return {
    ...defaultRuntimeSettings,
    agents: [
      { id: "default", name: "Default", enabled: true, description: "" },
      { id: "writer", name: "Writer", enabled: true, description: "" },
      { id: "disabled", name: "Disabled", enabled: false, description: "" }
    ],
    deletedAgentIds: ["deleted"],
    channels: {
      telegram: {
        instances: [
          {
            id: "bot-1", name: "Bot", enabled: true, agentId: "default",
            credentials: { token: "x" }, allowedChatIds: [],
            superEntry: { enabled: true, allowedAgentIds: ["writer", "default", "disabled", "deleted"], allowedProjectIds: ["p1", "missing", "deleted-project"] }
          },
          {
            id: "bot-off", name: "Off", enabled: true, agentId: "default",
            credentials: { token: "y" }, allowedChatIds: []
          }
        ]
      }
    },
    ...overrides
  } as RuntimeSettings;
}

test("bot super entry defaults off and non-configured instance grants nothing", () => {
  const access = resolveSuperEntryAccess({
    settings: settings(),
    scope: { kind: "bot", channel: "telegram", instanceId: "bot-off", chatId: "c1", senderId: "u1" },
    projectIds: ["p1"]
  });
  assert.equal(access.enabled, false);
  assert.deepEqual(access.agentIds, []);
  assert.deepEqual(access.projectIds, []);
  assert.equal(isTargetAllowed(access, { kind: "agent", agentId: "default" }), false);
});

test("bot super entry filters agent access to live enabled agents and live projects", () => {
  const access = resolveSuperEntryAccess({
    settings: settings(),
    scope: { kind: "bot", channel: "telegram", instanceId: "bot-1", chatId: "c1", senderId: "u1" },
    projectIds: ["p1", "p2"]
  });
  assert.equal(access.enabled, true);
  assert.equal(access.bindingError, undefined);
  assert.deepEqual([...access.agentIds].sort(), ["default", "writer"]);
  assert.deepEqual(access.projectIds, ["p1"]);
  assert.equal(access.defaultAgentId, "default");
  assert.deepEqual(allowedTargets(access).map((t) => t.kind === "agent" ? `a:${t.agentId}` : `p:${t.projectId}`), ["a:writer", "a:default", "p:p1"]);
  assert.equal(isTargetAllowed(access, { kind: "agent", agentId: "disabled" }), false);
  assert.equal(isTargetAllowed(access, { kind: "project", projectId: "missing" }), false);
});

test("bot binding errors fail closed instead of falling back", () => {
  const base = settings();
  const instance = base.channels.telegram.instances[0];
  instance.agentId = "deleted";
  const invalid = resolveSuperEntryAccess({
    settings: base,
    scope: { kind: "bot", channel: "telegram", instanceId: "bot-1", chatId: "c1" },
    projectIds: ["p1"]
  });
  assert.equal(invalid.enabled, true);
  assert.match(invalid.bindingError ?? "", /invalid_agent_binding:deleted/);
  assert.deepEqual(invalid.agentIds, []);

  const unknownSettings = settings();
  unknownSettings.channels.telegram.instances[0].agentId = "ghost";
  const unknown = resolveSuperEntryAccess({
    settings: unknownSettings,
    scope: { kind: "bot", channel: "telegram", instanceId: "bot-1", chatId: "c1" },
    projectIds: []
  });
  assert.match(unknown.bindingError ?? "", /invalid_agent_binding:ghost/);

  const onlyUnavailable = settings();
  onlyUnavailable.channels.telegram.instances[0].superEntry = { enabled: true, allowedAgentIds: ["disabled"], allowedProjectIds: [] };
  const none = resolveSuperEntryAccess({
    settings: onlyUnavailable,
    scope: { kind: "bot", channel: "telegram", instanceId: "bot-1", chatId: "c1" },
    projectIds: []
  });
  assert.equal(none.bindingError, "no_legal_agents");
  assert.deepEqual(none.agentIds, []);
});

test("bound default agent is excluded when allowedAgentIds omits it", () => {
  const custom = settings();
  custom.channels.telegram.instances[0].superEntry = { enabled: true, allowedAgentIds: ["writer"], allowedProjectIds: [] };
  const access = resolveSuperEntryAccess({
    settings: custom,
    scope: { kind: "bot", channel: "telegram", instanceId: "bot-1", chatId: "c1" },
    projectIds: []
  });
  assert.deepEqual(access.agentIds, ["writer"]);
  assert.equal(access.defaultAgentId, undefined);
});

test("app scope exposes legal agents and all live projects", () => {
  const access = resolveSuperEntryAccess({
    settings: settings(),
    scope: { kind: "app", operatorId: "owner", workspaceId: "default" },
    projectIds: ["p1", "p2"]
  });
  assert.equal(access.enabled, true);
  assert.deepEqual([...access.agentIds].sort(), ["default", "writer"]);
  assert.deepEqual(access.projectIds, ["p1", "p2"]);
  assert.equal(isTargetAllowed(access, { kind: "project", projectId: "p2" }), true);
});

test("revocation applies immediately to a fresh resolution", () => {
  const live = settings();
  const scope = { kind: "bot" as const, channel: "telegram", instanceId: "bot-1", chatId: "c1" };
  const before = resolveSuperEntryAccess({ settings: live, scope, projectIds: ["p1"] });
  assert.deepEqual(before.projectIds, ["p1"]);
  const after = resolveSuperEntryAccess({ settings: live, scope, projectIds: [] });
  assert.deepEqual(after.projectIds, []);
  const inst = live.channels.telegram.instances[0];
  inst.superEntry = { enabled: false, allowedAgentIds: inst.superEntry!.allowedAgentIds, allowedProjectIds: inst.superEntry!.allowedProjectIds };
  const disabled = resolveSuperEntryAccess({ settings: live, scope, projectIds: ["p1"] });
  assert.equal(disabled.enabled, false);
});

test("timezone falls back to settings then system", () => {
  assert.equal(resolveScopeTimezone({ kind: "app", operatorId: "o", workspaceId: "w", timezone: "Asia/Shanghai" }, { ...settings(), timezone: "UTC" } as RuntimeSettings), "Asia/Shanghai");
  assert.equal(resolveScopeTimezone({ kind: "app", operatorId: "o", workspaceId: "w" }, { ...settings(), timezone: "America/New_York" } as RuntimeSettings), "America/New_York");
});
