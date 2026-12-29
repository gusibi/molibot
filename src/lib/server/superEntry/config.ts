import { getRuntime } from "$lib/server/app/runtime.js";
import { getProjectStore } from "$lib/server/projects/store.js";
import { isValidTimeZone, normalizeTimeZone } from "$lib/server/time.js";
import { agentOfBot } from "$lib/server/sessions/executionIdentity.js";
import { DEFAULT_AGENT_ID, normalizeChannelAgentId, type ChannelInstanceSettings, type RuntimeSettings } from "$lib/server/settings/schema.js";
import type { SuperEntryScope, SuperEntryTarget } from "$lib/shared/superEntry.js";

export interface SuperEntryAccess {
  enabled: boolean;
  channel?: string;
  instanceId?: string;
  /** Agent bound to the Bot instance (or undefined for App scope). */
  defaultAgentId?: string;
  agentIds: string[];
  projectIds: string[];
  bindingError?: string;
  timezone: string;
}

export interface SuperEntryScopeContext {
  scopeKey: string;
  access: SuperEntryAccess;
  workspaceId: string;
  settings: RuntimeSettings;
}

export function resolveScopeTimezone(scope: SuperEntryScope, settings?: RuntimeSettings): string {
  const scoped = scope.timezone ? String(scope.timezone).trim() : "";
  if (scoped && isValidTimeZone(scoped)) return normalizeTimeZone(scoped);
  const configured = String(settings?.timezone ?? "").trim();
  if (configured && isValidTimeZone(configured)) return normalizeTimeZone(configured);
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function findBotInstance(
  settings: RuntimeSettings,
  channel: string,
  instanceId: string
): ChannelInstanceSettings | undefined {
  return (settings.channels?.[channel]?.instances ?? []).find((instance) => instance.id === instanceId);
}

/** Legal Agents for a channel binding: enabled and not deleted. */
export function legalAgentIds(settings: RuntimeSettings): string[] {
  return (settings.agents ?? [])
    .filter((agent) => agent.enabled !== false && !(settings.deletedAgentIds ?? []).includes(agent.id))
    .map((agent) => agent.id);
}

/** Resolve access from LIVE settings/projects so revocation applies immediately. */
export function resolveSuperEntryAccess(input: {
  settings: RuntimeSettings;
  scope: SuperEntryScope;
  instance?: ChannelInstanceSettings;
  projectIds: string[];
}): SuperEntryAccess {
  const { settings, scope } = input;
  const legalAgents = new Set(legalAgentIds(settings));
  const legalProjects = new Set(input.projectIds);
  const timezone = resolveScopeTimezone(scope, settings);

  if (scope.kind === "app") {
    return {
      enabled: true,
      agentIds: [...legalAgents],
      defaultAgentId: legalAgents.has(DEFAULT_AGENT_ID) ? DEFAULT_AGENT_ID : [...legalAgents][0],
      projectIds: [...legalProjects],
      timezone
    };
  }

  const instance = input.instance ?? findBotInstance(settings, scope.channel, scope.instanceId);
  if (!instance) {
    return {
      enabled: false, channel: scope.channel, instanceId: scope.instanceId,
      agentIds: [], projectIds: [], bindingError: "instance_not_found", timezone
    };
  }
  const rawSuperEntry = instance.superEntry;
  // Missing or malformed config is off. Never infer enabled from anything else.
  if (!rawSuperEntry || rawSuperEntry.enabled !== true) {
    return {
      enabled: false, channel: scope.channel, instanceId: scope.instanceId,
      agentIds: [], projectIds: [], timezone
    };
  }

  const binding = agentOfBot(settings, scope.channel, scope.instanceId);
  if (binding.kind === "invalid") {
    return {
      enabled: true, channel: scope.channel, instanceId: scope.instanceId,
      agentIds: [], projectIds: [], bindingError: `invalid_agent_binding:${binding.agentId}:${binding.reason}`, timezone
    };
  }
  if (binding.kind === "unknown") {
    return {
      enabled: true, channel: scope.channel, instanceId: scope.instanceId,
      agentIds: [], projectIds: [], bindingError: "unknown_bot_binding", timezone
    };
  }
  const boundAgentId = binding.agentId;
  if (!legalAgents.has(boundAgentId)) {
    return {
      enabled: true, channel: scope.channel, instanceId: scope.instanceId,
      defaultAgentId: boundAgentId, agentIds: [], projectIds: [],
      bindingError: `bound_agent_unavailable:${boundAgentId}`, timezone
    };
  }

  const configuredAgentIds = Array.isArray(rawSuperEntry.allowedAgentIds)
    ? Array.from(new Set(rawSuperEntry.allowedAgentIds.map((id) => String(id ?? "").trim()).filter(Boolean)))
    : [];
  const requestedAgents = configuredAgentIds.length > 0 ? configuredAgentIds : [boundAgentId];
  let agentIds = requestedAgents.filter((id) => legalAgents.has(id));
  let bindingError: string | undefined;
  if (agentIds.length === 0) {
    bindingError = "no_legal_agents";
    agentIds = [];
  }
  // The bound Agent remains the default only when it is legally allowed.
  const defaultAgentId = agentIds.includes(boundAgentId) ? boundAgentId : undefined;

  const configuredProjectIds = Array.isArray(rawSuperEntry.allowedProjectIds)
    ? Array.from(new Set(rawSuperEntry.allowedProjectIds.map((id) => String(id ?? "").trim()).filter(Boolean)))
    : [];
  // Missing or invalid project list never grants access; filter to live projects.
  const projectIds = configuredProjectIds.filter((id) => legalProjects.has(id));

  return {
    enabled: true, channel: scope.channel, instanceId: scope.instanceId,
    defaultAgentId, agentIds, projectIds, bindingError, timezone
  };
}

export function resolveSuperEntryScope(scope: SuperEntryScope): SuperEntryScopeContext {
  const runtime = getRuntime();
  const settings = runtime.getSettings();
  const projectIds = getProjectStore().list().map((project) => project.id);
  const instance = scope.kind === "bot" ? findBotInstance(settings, scope.channel, scope.instanceId) : undefined;
  const allowed = resolveSuperEntryAccess({ settings, scope, instance, projectIds });
  const normalizedScope: SuperEntryScope = scope.kind === "bot"
    ? { ...scope, timezone: allowed.timezone }
    : scope;
  const workspaceId = scope.kind === "app"
    ? scope.workspaceId
    : (scope.workspaceId ?? `bot:${scope.channel}:${scope.instanceId}`);
  const scopeKey = scopeKeyFor(normalizedScope);
  return { scopeKey, access: allowed, workspaceId, settings };
}

function scopeKeyFor(scope: SuperEntryScope): string {
  if (scope.kind === "app") return `app:${encodeURIComponent(scope.operatorId)}:${encodeURIComponent(scope.workspaceId)}`;
  return ["bot", scope.channel, scope.instanceId, scope.chatId, scope.threadId ?? "", scope.senderId ?? ""]
    .map((part) => encodeURIComponent(part)).join(":");
}

export function isTargetAllowed(access: SuperEntryAccess, target: SuperEntryTarget | undefined): boolean {
  if (!access.enabled || access.bindingError || !target) return false;
  if (target.kind === "agent") return access.agentIds.includes(target.agentId);
  return access.projectIds.includes(target.projectId);
}

export function allowedTargets(access: SuperEntryAccess): SuperEntryTarget[] {
  if (!access.enabled || access.bindingError) return [];
  return [
    ...access.agentIds.map((agentId) => ({ kind: "agent" as const, agentId })),
    ...access.projectIds.map((projectId) => ({ kind: "project" as const, projectId }))
  ];
}

/** Whether this App/Bot scope is enabled for super entry at all. */
export function isSuperEntryEnabled(settings: RuntimeSettings, channel: string, instanceId: string): boolean {
  const instance = findBotInstance(settings, channel, instanceId);
  return instance?.superEntry?.enabled === true;
}

/** Candidate revision must re-check current permission, not just a stored snapshot. */
export function isTargetStillAuthorized(scope: SuperEntryScope, target: SuperEntryTarget): boolean {
  try {
    const context = resolveSuperEntryScope(scope);
    return isTargetAllowed(context.access, target);
  } catch {
    return false;
  }
}

export { DEFAULT_AGENT_ID, normalizeChannelAgentId };
