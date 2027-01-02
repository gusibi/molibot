import { formatIsoInTimeZone } from "$lib/server/time.js";
import { DEFAULT_WORKSPACE_ID } from "$lib/server/workspaces/store.js";
import type { SuperMomoAgentRoutingProfile, SuperMomoClarification, SuperMomoConversationRef, SuperMomoRequest, SuperMomoScope, SuperMomoTarget } from "$lib/shared/superMomo.js";
import { isTargetAllowed, type SuperMomoAccess } from "./config.js";
import type { ModelClassifyInput, RouterAgentCandidate, RouterContext, RouterProjectCandidate } from "./router.js";
import type { SuperMomoStore } from "./store.js";

/** Agent routing profiles are generated on the desktop side and reused by channel entries of the default workspace. */
export const SUPER_MOMO_APP_OWNER_OPERATOR_ID = "owner";

export function appRoutingProfileScopeKey(workspaceId: string, operatorId = SUPER_MOMO_APP_OWNER_OPERATOR_ID): string {
  return `app:${encodeURIComponent(operatorId)}:${encodeURIComponent(workspaceId)}`;
}

/**
 * Which stored profiles a scope routes with. App scopes use their own workspace.
 * Bot entries are not workspace-bound, so they read the profiles generated for
 * the default workspace instead of a synthetic `bot:<channel>:<instance>` key.
 */
export function superMomoRoutingProfileScope(input: {
  scopeKind: SuperMomoScope["kind"];
  scopeKey: string;
  workspaceId: string;
}): { workspaceId: string; agentProfileScopeKey: string } {
  if (input.scopeKind === "app") {
    return { workspaceId: input.workspaceId, agentProfileScopeKey: input.scopeKey };
  }
  return {
    workspaceId: DEFAULT_WORKSPACE_ID,
    agentProfileScopeKey: appRoutingProfileScopeKey(DEFAULT_WORKSPACE_ID)
  };
}

export type BuiltSuperMomoProjectCandidate = RouterProjectCandidate & {
  description: string;
  aliases: string[];
  routingProfile?: SuperMomoAgentRoutingProfile;
};

export function buildSuperMomoProjectCandidates(input: {
  store: Pick<SuperMomoStore, "listProjectProfiles" | "listProjectRoutingProfiles">;
  projects: Array<{ id: string; name: string; description?: string | null }>;
  workspaceId: string;
  /** Bot entries only see explicitly allowed projects; app entries see every project. */
  allowedProjectIds?: string[];
}): BuiltSuperMomoProjectCandidate[] {
  const profiles = new Map(input.store.listProjectProfiles(input.workspaceId).map((profile) => [profile.projectId, profile]));
  const generated = input.store.listProjectRoutingProfiles(input.workspaceId);
  const allowed = input.allowedProjectIds ? new Set(input.allowedProjectIds) : undefined;
  return input.projects
    .filter((project) => !allowed || allowed.has(project.id))
    .map((project) => {
      const profile = profiles.get(project.id);
      const routingProfile = generated.get(project.id);
      return {
        id: project.id,
        name: project.name,
        description: routingProfile?.description ?? profile?.description ?? "",
        aliases: profile?.aliases ?? [],
        routingDescription: routingProfile?.description ?? profile?.description ?? "",
        ...(routingProfile ? { routingProfile } : {})
      };
    });
}

export function buildSuperMomoAgentCandidates(input: {
  store: Pick<SuperMomoStore, "listAppAgentRoutingProfiles">;
  agents: Array<{ id: string; name: string; description?: string }>;
  agentIds: string[];
  profileScopeKey: string;
}): Array<RouterAgentCandidate & { routingProfile?: SuperMomoAgentRoutingProfile }> {
  const ids = new Set(input.agentIds);
  const profiles = input.store.listAppAgentRoutingProfiles(input.profileScopeKey);
  return input.agents.filter((agent) => ids.has(agent.id)).map((agent) => {
    const routingProfile = profiles.get(agent.id);
    if (!routingProfile) return { id: agent.id, name: agent.name, description: agent.description };
    return {
      id: agent.id, name: routingProfile.name, description: routingProfile.description,
      useWhen: routingProfile.useWhen, avoidWhen: routingProfile.avoidWhen,
      aliases: [agent.name], routingProfile
    };
  });
}

export interface SuperMomoRoutingContextInput {
  store: Pick<SuperMomoStore, "listRoutingTurns" | "listRequests" | "listPendingClarifications">;
  scope: SuperMomoScope;
  access: SuperMomoAccess;
  scopeKey: string;
  operatorId: string;
  timezone: string;
  text: string;
  firstSendSeq: number;
  focus: { current?: SuperMomoConversationRef; recentSessions: SuperMomoConversationRef[] };
  activeRequests: SuperMomoRequest[];
  pending: SuperMomoClarification[];
  projects: RouterProjectCandidate[];
  agents: RouterAgentCandidate[];
  useModel: boolean;
  nowIso: string;
  explicitTarget?: SuperMomoTarget;
  explicitConversationId?: string;
  explicitSession?: string;
  explicitTaskId?: string;
  clarificationId?: string;
  clarificationOptionId?: string;
  previous?: SuperMomoRequest | null;
}

/**
 * Builds the routing context exactly as the production service does, so the
 * live request path and reconstruction/replay scripts share one implementation.
 */
export function buildSuperMomoRoutingContext(input: SuperMomoRoutingContextInput): RouterContext {
  const focus = input.focus;
  const focusId = focus.current?.conversationId ?? focus.current?.sessionId;
  const routingTurns = input.useModel && input.explicitSession !== "new"
    ? input.store.listRoutingTurns({
      scopeKey: input.scopeKey, operatorId: input.operatorId, beforeSeq: input.firstSendSeq,
      now: input.nowIso, agentIds: input.access.agentIds, projectIds: input.access.projectIds
    }) : [];
  const replies = new Map(routingTurns.map(({ request, assistant }) => [request.id, assistant]));
  const recentRequests = input.store.listRequests({
    scopeKey: input.scopeKey, statuses: ["completed", "failed", "cancelled", "needs_verification"], limit: 50
  }).filter(r => r.status !== "completed" || r.id === input.explicitTaskId || !input.useModel);
  const history = new Map<string, NonNullable<ModelClassifyInput["history"]>[number]>();
  const busy = new Map(input.activeRequests.filter(r => r.conversationId).map(r => [r.conversationId!, r]));
  for (const { request: r, assistant } of routingTurns) {
    if (!r.conversationId || !r.target || !isTargetAllowed(input.access, r.target)) continue;
    recentRequests.push(r);
    if (r.conversationId === focusId) continue;
    const key = JSON.stringify([
      r.target.kind === "project" ? `project:${r.target.projectId}` : `agent:${r.target.agentId}`,
      r.conversationId
    ]);
    const entry = history.get(key) ?? {
      target: r.target, requestId: r.id, lastActiveAt: r.createdAt, turns: []
    };
    entry.requestId = busy.get(r.conversationId)?.id ?? r.id;
    entry.lastActiveAt = formatIsoInTimeZone(new Date(r.completedAt ?? r.createdAt), input.timezone);
    entry.turns.push({ time: formatIsoInTimeZone(new Date(r.createdAt), input.timezone), user: r.text, assistant });
    history.set(key, entry);
  }
  return {
    text: input.text,
    scope: input.scope.kind,
    access: input.access,
    projects: input.projects,
    agents: input.agents,
    focus: focus.current,
    history: [...history.values()],
    readReply: request => replies.get(request.id),
    recentSessions: focus.recentSessions,
    activeRequests: input.activeRequests,
    recentRequests: recentRequests
      .filter(r => r.firstSendSeq < input.firstSendSeq && r.action !== "query" && r.action !== "steer"
        && r.action !== "supplement" && !!r.conversationId),
    pendingClarifications: input.pending
      .filter(item => (!item.operatorId || item.operatorId === input.operatorId)
        && (!input.clarificationId || input.clarificationId === item.id))
      .map((item) => ({
        id: item.id, requestId: item.requestId, expiresAt: item.expiresAt,
        options: item.options.map((option) => ({ id: option.id, label: option.label, target: option.target, session: option.session }))
      })),
    explicitTarget: input.explicitTarget,
    explicitConversationId: input.explicitConversationId,
    explicitSession: input.explicitSession,
    explicitTaskId: input.explicitTaskId,
    ...(input.previous?.target ? { correction: { requestId: input.previous.id, target: input.previous.target } } : {}),
    selectedClarificationOptionId: input.clarificationOptionId,
    operatorId: input.operatorId,
    now: input.nowIso
  };
}
