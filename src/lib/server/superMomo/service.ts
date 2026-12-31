import { SUPER_MOMO_CONTINUE_DEFAULT_OPTION } from "$lib/shared/superMomo.js";
import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { getRuntime } from "$lib/server/app/runtime.js";
import { getApprovalBroker } from "$lib/server/approval/approvalBroker.js";
import { getProjectStore, type ProjectRecord } from "$lib/server/projects/store.js";
import { storagePaths } from "$lib/server/infra/db/storage.js";
import { resolveRunnerChatId } from "$lib/server/web/runtimeContext.js";
import { resolveSuperMomoAccess, resolveSuperMomoScope, findBotInstance, isTargetAllowed } from "./config.js";
import type { SuperMomoAccess, SuperMomoScopeContext } from "./config.js";
import type { ExecutionHooks, ExecutionOutcome, ExecutionSession, SteerResult, StopResult, SuperMomoExecutor } from "./executor.js";
import { defaultSuperMomoExecutor, superMomoExternalUserId } from "./executor.js";
import { buildMemoryContext, saveExplicitPreference, type PreferenceStoreLike } from "./memory.js";
import {
  buildClarificationOptions,
  routeSuperMomoRequest,
  type ModelClassifyInput,
  type RouterDecision
} from "./router.js";
import { classifySuperMomoRoute, type SuperMomoRouteClassifier } from "./routeClassifier.js";
import { generateAgentRoutingProfile, generateRoutingProfile } from "./agentRoutingProfile.js";
import { searchSuperMomo, resolveLocalDayRange, type SuperMomoSearchDeps } from "./search.js";
import {
  SuperMomoStore,
  superMomoScopeKey,
  isGroupScope,
  sameSessionRef
} from "./store.js";
import type { SuperMomoSearchQuery, SuperMomoSearchResult } from "$lib/shared/superMomo.js";
import type {
  SuperMomoActivity,
  SuperMomoAttachmentRef,
  SuperMomoBackupInfo,
  SuperMomoClarification,
  SuperMomoConfigView,
  SuperMomoAppRoutingConfig,
  SuperMomoAgentRoutingOption,
  SuperMomoAgentRoutingProfile,
  SuperMomoConversationRef,
  SuperMomoDelivery,
  SuperMomoEvent,
  SuperMomoFocusState,
  SuperMomoMemoryContext,
  SuperMomoMessage,
  SuperMomoPage,
  SuperMomoProjectProfile,
  SuperMomoRequest,
  SuperMomoRequestGroup,
  SuperMomoRequestInput,
  SuperMomoRequestStatus,
  SuperMomoRequestTimings,
  SuperMomoScope,
  SuperMomoStateView,
  SuperMomoTarget
} from "$lib/shared/superMomo.js";
import {
  formatClarificationText,
  type ChannelDeliveryAdapter,
  type ChannelSendResult
} from "./channelAdapter.js";
import {
  DEFAULT_LIVE_REPLY_TIMING,
  LIVE_SUMMARY_SYSTEM_PROMPT,
  buildLiveSummaryPrompts,
  defaultLiveSummaryTransport,
  evidenceLikelyInvalidatesSummary,
  formatStagedRetraction,
  formatStagedSummary,
  inspectLiveReplyConfig,
  normalizeSummaryKey,
  resolveLiveReplyModel,
  sanitizeEvidence,
  sanitizeSummaryOutput,
  type LiveReplyTiming,
  type LiveSummaryTransport
} from "./liveSummary.js";

const APP_ROUTING_AGENT_LIMIT = 5;

export const SUPER_MOMO_CLARIFICATION_TTL_MS = 15 * 60 * 1000;

export interface SuperMomoSubmitOptions {
  adapter?: ChannelDeliveryAdapter;
}

export interface SuperMomoSubmitResult {
  ok: boolean;
  request?: SuperMomoRequest;
  duplicate?: boolean;
  notice?: string;
  error?: string;
  clarification?: SuperMomoClarification;
}

export interface SuperMomoServiceDeps {
  store?: SuperMomoStore;
  executor?: SuperMomoExecutor;
  preferences?: PreferenceStoreLike | null;
  now?: () => Date;
  searchDeps?: Omit<SuperMomoSearchDeps, "store">;
  /** Test seams: injected live access/project lookups instead of the global runtime. */
  resolveScopeContext?: (scope: SuperMomoScope) => SuperMomoScopeContext;
  listProjects?: () => Array<{ id: string; name: string; instructions?: string }>;
  getProject?: (id: string) => Pick<ProjectRecord, "id" | "name" | "instructions" | "customCommands"> | undefined;
  tasks?: import("./tasks.js").DurableTaskSummary[];
  stopWaitMs?: number;
  /** Test seam: inject the semantic route classifier; null disables model routing. */
  routeClassifier?: SuperMomoRouteClassifier | null;
  /** Test seams for the optional live-summary scheduler and model transport. */
  liveReplyTiming?: Partial<LiveReplyTiming>;
  liveReplyTransport?: LiveSummaryTransport;
}

interface ResolvedScope {
  scope: SuperMomoScope;
  scopeKey: string;
  access: SuperMomoAccess;
  workspaceId: string;
  operatorId: string;
  settings: ReturnType<typeof getRuntime>["getSettings"] extends () => infer S ? S : never;
}

interface RequestRuntime {
  resolved: ResolvedScope;
  adapter?: ChannelDeliveryAdapter;
  artifacts: SuperMomoAttachmentRef[];
  fragmentSeq: number;
  approvalDecision?: "approve" | "reject";
  streamText?: string;
  streamDelta?: string;
  streamReplace?: boolean;
  streamDirty?: boolean;
  streamTimer?: ReturnType<typeof setTimeout>;
  streamingClosed?: boolean;
  /** True once firstContentAt has been recorded for this runtime (actual model output only). */
  firstContentRecorded?: boolean;
  liveReply?: LiveReplyRuntimeState;
}

interface LiveReplyDeliveryItem {
  kind: "summary" | "retraction";
  text?: string;
  version: number;
}

interface LiveReplyRuntimeState {
  requestId: string;
  attemptId: string;
  resolved: ResolvedScope;
  runtime: RequestRuntime;
  epoch: number;
  modelKey: string;
  closed: boolean;
  paused: boolean;
  mainTextVisible: boolean;
  deliveryDisabled: boolean;
  firstCheckDone: boolean;
  firstCheckTimer?: ReturnType<typeof setTimeout>;
  nextTimer?: ReturnType<typeof setTimeout>;
  rateLimitTimer?: ReturnType<typeof setTimeout>;
  evidence: Array<{ id: string; toolName: string; text: string }>;
  evidenceIds: Set<string>;
  evidenceVersion: number;
  attemptedEvidenceVersion: number;
  generationCount: number;
  lastStartedAt?: number;
  inflight?: { controller: AbortController };
  summaryVersion: number;
  previousSummary?: string;
  botBinding: { messageId: string } | null;
  lastPublishedText?: string;
  pendingDelivery?: LiveReplyDeliveryItem;
  writingDelivery: boolean;
  currentWrite?: Promise<void>;
  /** Final text written to the bound message, used to repair late summary edits. */
  terminalText?: string;
  terminalRepairing?: boolean;
}

/** Coalesce high-frequency model deltas into bounded streaming persistence. */
export const SUPER_MOMO_STREAM_FLUSH_MS = 100;

interface InflightExecution {
  attemptId: string;
  runId?: string;
  promise: Promise<void>;
}

type AdmittedInput = SuperMomoRequestInput & { inboundId: string };

type DependencyOutcome = "completed" | "failed" | "cancelled" | "unknown";

function dependencyOutcomeOf(status: SuperMomoRequestStatus): DependencyOutcome {
  if (status === "completed") return "completed";
  if (status === "failed") return "failed";
  if (status === "cancelled") return "cancelled";
  return "unknown";
}

function terminalStatus(status: SuperMomoRequestStatus): boolean {
  return status === "completed" || status === "failed" || status === "cancelled" || status === "needs_verification";
}

function targetKeyOf(target: SuperMomoTarget | undefined): string {
  if (!target) return "none";
  return target.kind === "project" ? `project:${target.projectId}` : `agent:${target.agentId}`;
}

function sessionFromRequest(
  scope: SuperMomoScope,
  request: SuperMomoRequest
): ExecutionSession | null {
  const target = request.target;
  const conversationId = request.conversationId ?? request.sessionId;
  if (!target || !conversationId) return null;
  const externalUserId = superMomoExternalUserId(scope);
  return {
    conversation: target.kind === "project"
      ? { kind: "project", projectId: target.projectId, conversationId, sessionId: conversationId }
      : { kind: "agent", agentId: target.agentId, conversationId, sessionId: conversationId },
    conversationId,
    agentId: target.kind === "agent" ? target.agentId : request.agentId,
    projectId: target.kind === "project" ? target.projectId : request.projectId,
    externalUserId,
    runnerChatId: resolveRunnerChatId(conversationId, externalUserId)
  };
}

function cloneRef(ref: SuperMomoConversationRef): SuperMomoConversationRef {
  return { ...ref };
}

export class SuperMomoService {
  private storeInstance?: SuperMomoStore;
  private executorInstance?: SuperMomoExecutor;
  private readonly deps: SuperMomoServiceDeps;
  private readonly inflight = new Map<string, InflightExecution>();
  private readonly runtimes = new Map<string, RequestRuntime>();
  private readonly scopeAdapters = new Map<string, ChannelDeliveryAdapter>();
  private readonly profileGenerations = new Map<string, Promise<SuperMomoAgentRoutingProfile>>();
  private readonly savingAppRouting = new Set<string>();
  private readonly liveStates = new Map<string, LiveReplyRuntimeState>();
  private liveEpoch = 0;
  private reconcilePromise?: Promise<void>;
  private reconciling = false;
  private fragmentCounter = 0;

  constructor(deps: SuperMomoServiceDeps = {}) {
    this.deps = deps;
  }

  get store(): SuperMomoStore {
    if (!this.storeInstance) {
      this.storeInstance = this.deps.store ?? new SuperMomoStore();
    }
    return this.storeInstance;
  }

  get executor(): SuperMomoExecutor {
    if (!this.executorInstance) {
      this.executorInstance = this.deps.executor ?? defaultSuperMomoExecutor();
    }
    return this.executorInstance;
  }

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  private resolveScope(scope: SuperMomoScope): ResolvedScope {
    const resolvedContext = (this.deps.resolveScopeContext ?? resolveSuperMomoScope)(scope);
    const operatorId = scope.kind === "app" ? scope.operatorId : (scope.operatorId || scope.senderId || "owner");
    return {
      scope,
      scopeKey: resolvedContext.scopeKey,
      access: resolvedContext.access,
      workspaceId: resolvedContext.workspaceId,
      operatorId,
      settings: resolvedContext.settings
    };
  }

  private routingScope(resolved: ResolvedScope, confirmed?: string[] | null): ResolvedScope {
    if (resolved.scope.kind !== "app") return resolved;
    const { access, scopeKey } = resolved;
    const saved = confirmed === undefined ? this.store.getAppRoutingAgentIds(scopeKey) : confirmed;
    const agentIds = (saved ?? []).filter((id) => access.agentIds.includes(id) && id !== access.defaultAgentId);
    if (access.defaultAgentId) agentIds.unshift(access.defaultAgentId);
    return { ...resolved, access: { ...access, agentIds } };
  }

  private async ensureReconciled(): Promise<void> {
    if (!this.reconcilePromise) this.reconcilePromise = this.reconcile();
    await this.reconcilePromise;
  }

  /** Crash reconciliation: never blindly replay unknown runs or approvals. */
  async reconcile(): Promise<void> {
    if (this.reconciling) return;
    this.reconciling = true;
    try {
      await this.runReconcile();
    } finally {
      this.reconciling = false;
    }
  }

  private async runReconcile(): Promise<void> {
    const attempts = this.store.listUnfinishedAttempts();
    const now = this.now().toISOString();
    this.store.interruptRouting(now);
    for (const attempt of attempts) {
      const request = this.store.getRequest(attempt.requestId);
      if (!request) continue;
      if (this.inflight.has(request.id)) continue;
      const scope = await this.scopeFromKey(request.scopeKey);
      if (!scope) continue;
      const approvalId = attempt.approvalRequestId ?? request.approvalRequestId;
      if (attempt.status === "waiting_approval" || request.status === "waiting_approval") {
        let pending = false;
        if (approvalId) {
          try {
            pending = getApprovalBroker().getRequest(approvalId)?.status === "pending";
          } catch {
            pending = false;
          }
        }
        if (pending) continue;
      }
      if (attempt.status === "running") {
        const session = sessionFromRequest(scope.scope, request);
        if (session) {
          try {
            const probe = await this.executor.probe(session, attempt.runId);
            if (probe === "running") continue;
          } catch {
            // Fall through to needs_verification.
          }
        }
      }
      const error = "服务重启后无法确认该请求的最终结果，未自动重放。请核对原执行记录后再决定是否重发。";
      this.store.updateAttempt(attempt.id, {
        status: "needs_verification",
        completedAt: now,
        error,
        approvalStatus: attempt.approvalStatus === "pending" ? (attempt.approvalStatus as "pending") : attempt.approvalStatus
      });
      this.store.updateRequest(request.id, {
        status: "needs_verification",
        waitingReason: "unknown_result_after_restart",
        error,
        streamingText: undefined,
        liveSummary: undefined,
        completedAt: now,
        timings: { completedAt: now }
      });
      const liveReply = this.store.getLiveReply(request.id);
      if (liveReply) {
        this.store.updateLiveReply(request.id, {
          status: "verification_needed",
          bindingStatus: liveReply.bindingStatus === "bound" || liveReply.bindingStatus === "unknown" || liveReply.bindingStatus === "sending"
            ? "verification_needed" : liveReply.bindingStatus
        });
      }
      this.store.appendMessage({
        id: randomUUID(), scopeKey: request.scopeKey, requestId: request.id,
        conversationId: request.conversationId, role: "notice", content: error,
        retention: "standard", createdAt: now
      });
      this.store.addActivity({
        id: randomUUID(), scopeKey: request.scopeKey, requestId: request.id,
        conversationId: request.conversationId, kind: "recovery_unknown",
        summary: "重启后发现结果未知，已标记待核对", detail: { attemptId: attempt.id }, createdAt: now
      });
      this.store.appendEvent({
        scopeKey: request.scopeKey, type: "request_updated", requestId: request.id,
        conversationId: request.conversationId, payload: { status: "needs_verification", reason: "unknown_result_after_restart" },
        createdAt: now
      });
      this.runtimes.delete(request.id);
      await this.releaseWaiters(scope, request.id, "unknown");
    }
    await this.reconcileQueuedDependencies();
  }

  /** Recover queued waiters left behind if a crash happened between parent finalization and release. */
  private async reconcileQueuedDependencies(): Promise<void> {
    const waiters = this.store.listDependencyWaiters();
    for (const waiter of waiters) {
      const current = this.store.getRequest(waiter.id);
      if (!current || current.status !== "queued" || current.waitingReason !== waiter.waitingReason) continue;
      const reason = waiter.waitingReason ?? "";
      const scope = await this.scopeFromKey(waiter.scopeKey);
      if (!scope) continue;
      if (reason.startsWith("waiting_for_request:")) {
        const parentId = reason.slice("waiting_for_request:".length);
        const parent = this.store.getRequest(parentId);
        if (!parent || terminalStatus(parent.status)) {
          await this.releaseWaiters(scope, parentId, parent ? dependencyOutcomeOf(parent.status) : "unknown", waiter.id);
        }
      } else if (reason.startsWith("waiting_for_session:")) {
        const conversationId = reason.slice("waiting_for_session:".length);
        if (this.hasActiveSessionRequest(scope.scopeKey, conversationId)) continue;
        const parent = this.store.listRequests({
          scopeKey: scope.scopeKey, conversationId,
          statuses: ["completed", "failed", "cancelled", "needs_verification"], limit: 1
        })[0];
        if (parent) {
          await this.releaseSessionWaiters(scope, parent.id, dependencyOutcomeOf(parent.status));
        } else {
          const blocked = this.blockedDependencyNotice("unknown", true);
          await this.markWaiterBlockedAndRelease(scope, waiter, blocked.reason, blocked.notice);
        }
      }
    }
  }

  /** Reconstruct a minimal resolved scope from the persisted scope key (for reconcile). */
  private async scopeFromKey(scopeKey: string): Promise<ResolvedScope | null> {
    if (scopeKey.startsWith("app:")) {
      const parts = scopeKey.split(":");
      if (parts.length < 3) return null;
      const scope: SuperMomoScope = {
        kind: "app",
        operatorId: decodeURIComponent(parts[1]),
        workspaceId: decodeURIComponent(parts.slice(2).join(":"))
      };
      return this.resolveScope(scope);
    }
    const parts = scopeKey.split(":");
    if (parts[0] !== "bot" || parts.length < 6) return null;
    const scope: SuperMomoScope = {
      kind: "bot",
      channel: decodeURIComponent(parts[1]),
      instanceId: decodeURIComponent(parts[2]),
      chatId: decodeURIComponent(parts[3]),
      threadId: parts[4] ? decodeURIComponent(parts[4]) : undefined,
      senderId: parts[5] ? decodeURIComponent(parts[5]) : undefined
    };
    return this.resolveScope(scope);
  }

  private assertEnabled(resolved: ResolvedScope): void {
    if (resolved.access.enabled && !resolved.access.bindingError) return;
    // Pending clarifications lose their validity immediately when the entry is disabled/revoked.
    this.store.invalidatePendingClarifications(resolved.scopeKey);
    if (!resolved.access.enabled) throw new Error("super_momo_disabled");
    throw new Error(resolved.access.bindingError || "super_momo_binding_error");
  }

  private projectCandidates(resolved: ResolvedScope) {
    const projects = this.deps.listProjects ? this.deps.listProjects() : getProjectStore().list();
    const profiles = new Map(this.store.listProjectProfiles(resolved.workspaceId).map((profile) => [profile.projectId, profile]));
    const generated = this.store.listProjectRoutingProfiles(resolved.workspaceId);
    return projects
      .filter((project) => resolved.scope.kind === "app" || resolved.access.projectIds.includes(project.id))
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

  private agentCandidates(resolved: ResolvedScope): Array<SuperMomoAgentRoutingOption & {
    useWhen?: string; avoidWhen?: string; aliases?: string[];
  }> {
    const ids = new Set(resolved.access.agentIds);
    const profiles = resolved.scope.kind === "app" ? this.store.listAppAgentRoutingProfiles(resolved.scopeKey) : undefined;
    return resolved.settings.agents.filter((agent) => ids.has(agent.id)).map((agent) => {
      const routingProfile = profiles?.get(agent.id);
      if (!routingProfile) return { id: agent.id, name: agent.name, description: agent.description };
      return {
        id: agent.id, name: routingProfile.name, description: routingProfile.description,
        useWhen: routingProfile.useWhen, avoidWhen: routingProfile.avoidWhen,
        aliases: [agent.name], routingProfile
      };
    });
  }

  private agentOptions(resolved: ResolvedScope): SuperMomoAgentRoutingOption[] {
    return this.agentCandidates(resolved).map(({ id, name, description, routingProfile }) =>
      ({ id, name, description, ...(routingProfile ? { routingProfile } : {}) })
    );
  }

  private reconcilePendingClarifications(resolved: ResolvedScope): void {
    const nowIso = this.now().toISOString();
    const allPending = this.store.listClarifications(resolved.scopeKey).filter((item) => item.status === "pending");
    for (const clarification of allPending) {
      if (clarification.expiresAt <= nowIso) {
        this.store.updateClarification(clarification.id, { status: "expired", resolvedAt: nowIso });
        const request = this.store.getRequest(clarification.requestId);
        if (request && request.status === "needs_clarification") {
          const error = "澄清问题已过期，请重新发起请求。";
          this.store.updateRequest(request.id, {
            status: "failed", error, waitingReason: "clarification_expired", completedAt: nowIso, timings: { completedAt: nowIso }
          });
          this.store.appendMessage({
            id: randomUUID(), scopeKey: request.scopeKey, requestId: request.id, role: "notice",
            content: error, retention: "standard", createdAt: nowIso
          });
          this.store.addActivity({
            id: randomUUID(), scopeKey: request.scopeKey, requestId: request.id,
            kind: "request_failed", summary: "澄清问题已过期", detail: { clarificationId: clarification.id }, createdAt: nowIso
          });
          this.store.appendEvent({
            scopeKey: request.scopeKey, type: "clarification_resolved", requestId: request.id,
            payload: { clarificationId: clarification.id, status: "expired" }, createdAt: nowIso
          });
          void this.releaseWaiters(resolved, request.id, "failed");
        }
      }
    }
    const pending = this.store.listPendingClarifications(resolved.scopeKey, nowIso);
    for (const clarification of pending) {
      if (clarification.operatorId && clarification.operatorId !== resolved.operatorId) continue;
      if (clarification.candidateTargets.length === 0) continue;
      const stillAny = clarification.candidateTargets.some((target) => isTargetAllowed(resolved.access, target));
      if (stillAny) continue;
      this.store.updateClarification(clarification.id, { status: "invalid", resolvedAt: this.now().toISOString() });
      const request = this.store.getRequest(clarification.requestId);
      if (request && request.status === "needs_clarification") {
        const error = "可选的入口目标权限已变化，请重新发起请求。";
        const at = this.now().toISOString();
        this.store.updateRequest(request.id, {
          status: "failed", error, waitingReason: "clarification_invalidated", completedAt: at, timings: { completedAt: at }
        });
        this.store.appendMessage({
          id: randomUUID(), scopeKey: request.scopeKey, requestId: request.id, role: "notice",
          content: error, retention: "standard", createdAt: this.now().toISOString()
        });
        this.store.appendEvent({
          scopeKey: request.scopeKey, type: "request_updated", requestId: request.id,
          payload: { status: "failed", reason: "clarification_invalidated" }, createdAt: this.now().toISOString()
        });
        void this.releaseWaiters(resolved, request.id, "failed");
      }
    }
  }

  getConfig(scope: SuperMomoScope): SuperMomoConfigView {
    const resolved = this.resolveScope(scope);
    const appRouting = scope.kind === "app" ? this.appRoutingConfig(resolved) : undefined;
    const { access } = this.routingScope(resolved, appRouting?.confirmedAgentIds);
    return {
      scope,
      ...(appRouting ? { appRouting } : {}),
      allowed: {
        enabled: access.enabled,
        agentIds: [...access.agentIds],
        projectIds: [...access.projectIds],
        defaultAgentId: access.defaultAgentId,
        bindingError: access.bindingError
      },
      projects: this.projectCandidates(resolved),
      agents: this.agentOptions({ ...resolved, access }),
      liveReply: inspectLiveReplyConfig(resolved.settings)
    };
  }

  private appRoutingConfig(resolved: ResolvedScope): SuperMomoAppRoutingConfig {
    const eligibleAgents = this.agentOptions(resolved).filter((agent) => agent.id !== resolved.access.defaultAgentId);
    const ranked = [...eligibleAgents].sort((a, b) =>
      Number(Boolean(b.description?.trim())) - Number(Boolean(a.description?.trim())) || a.id.localeCompare(b.id)
    );
    const descriptions = new Set<string>();
    const distinct = ranked.filter((agent) => {
      const description = agent.description?.trim().replace(/\s+/g, " ").toLowerCase();
      if (!description || descriptions.has(description)) return false;
      descriptions.add(description);
      return true;
    });
    const recommendedAgentIds = [...new Set([...distinct, ...ranked].map((agent) => agent.id))].slice(0, APP_ROUTING_AGENT_LIMIT);
    return {
      confirmedAgentIds: this.store.getAppRoutingAgentIds(resolved.scopeKey),
      recommendedAgentIds,
      eligibleAgents
    };
  }

  private requireAppRoutingAgent(resolved: ResolvedScope, agentId: string) {
    const agent = resolved.settings.agents.find((candidate) => candidate.id === agentId);
    if (!agent || agentId === resolved.access.defaultAgentId || !isTargetAllowed(resolved.access, { kind: "agent", agentId })) {
      throw new Error("app_routing_agent_unavailable");
    }
    return agent;
  }

  async initializeAppRoutingProfile(scope: SuperMomoScope, agentId: string, refresh = false): Promise<SuperMomoAgentRoutingProfile> {
    if (scope.kind !== "app") throw new Error("app_routing_requires_app_scope");
    const resolved = this.resolveScope(scope);
    const agent = this.requireAppRoutingAgent(resolved, agentId);
    const key = JSON.stringify([resolved.scopeKey, agentId]);
    const inflight = this.profileGenerations.get(key);
    if (inflight) return inflight;
    const cached = this.store.listAppAgentRoutingProfiles(resolved.scopeKey).get(agentId);
    if (cached && !refresh) return cached;

    const pending = generateAgentRoutingProfile({ agent, settings: resolved.settings, workspaceId: resolved.workspaceId })
      .then((content) => {
        this.requireAppRoutingAgent(this.resolveScope(scope), agentId);
        const profile = { ...content, updatedAt: this.now().toISOString() };
        this.store.saveAppAgentRoutingProfile(resolved.scopeKey, agentId, profile);
        return profile;
      })
      .finally(() => this.profileGenerations.delete(key));
    this.profileGenerations.set(key, pending);
    return pending;
  }

  async saveAppRouting(scope: SuperMomoScope, agentIds: string[]): Promise<SuperMomoAppRoutingConfig> {
    if (scope.kind !== "app") throw new Error("app_routing_requires_app_scope");
    const resolved = this.resolveScope(scope);
    if (agentIds.length > APP_ROUTING_AGENT_LIMIT || new Set(agentIds).size !== agentIds.length) {
      throw new Error("app_routing_requires_at_most_five_distinct_agents");
    }
    for (const id of agentIds) this.requireAppRoutingAgent(resolved, id);
    if (this.savingAppRouting.has(resolved.scopeKey)) throw new Error("app_routing_save_in_progress");
    this.savingAppRouting.add(resolved.scopeKey);
    try {
      const results = await Promise.allSettled(agentIds.map((id) => this.initializeAppRoutingProfile(scope, id)));
      const failure = results.find((result) => result.status === "rejected");
      if (failure) throw failure.reason;
      const fresh = this.resolveScope(scope);
      for (const id of agentIds) this.requireAppRoutingAgent(fresh, id);
      this.store.saveAppRoutingAgentIds(fresh.scopeKey, agentIds);
      return this.appRoutingConfig(fresh);
    } finally {
      this.savingAppRouting.delete(resolved.scopeKey);
    }
  }

  async initializeProjectRoutingProfile(scope: SuperMomoScope, projectId: string, refresh = false): Promise<SuperMomoAgentRoutingProfile> {
    if (scope.kind !== "app") throw new Error("app_routing_requires_app_scope");
    const resolved = this.resolveScope(scope);
    const getProject = this.deps.getProject ?? ((id: string) => getProjectStore().get(id));
    const project = getProject(projectId);
    const target = { kind: "project", projectId } as const;
    if (!project || !isTargetAllowed(resolved.access, target)) throw new Error("project_not_authorized");

    const key = JSON.stringify(["project", resolved.workspaceId, projectId]);
    const inflight = this.profileGenerations.get(key);
    if (inflight) return inflight;
    const cached = this.store.listProjectRoutingProfiles(resolved.workspaceId).get(projectId);
    if (cached && !refresh) return cached;
    const legacy = this.store.listProjectProfiles(resolved.workspaceId).find((profile) => profile.projectId === projectId);
    const pending = generateRoutingProfile(resolved.settings, "Project", {
      id: projectId,
      existingLabel: project.name.slice(0, 80),
      existingSummary: legacy?.description.slice(0, 400),
      aliases: legacy?.aliases.slice(0, 8).map((alias) => alias.slice(0, 80)),
      commands: project.customCommands?.slice(0, 8).map(({ name, description }) => ({
        name: name.slice(0, 80), description: description?.slice(0, 160)
      }))
    }).then((content) => {
      if (!getProject(projectId) || !isTargetAllowed(this.resolveScope(scope).access, target)) throw new Error("project_not_authorized");
      const profile = { ...content, updatedAt: this.now().toISOString() };
      this.store.saveProjectRoutingProfile(resolved.workspaceId, projectId, profile);
      return profile;
    }).finally(() => this.profileGenerations.delete(key));
    this.profileGenerations.set(key, pending);
    return pending;
  }

  saveProjectProfile(scope: SuperMomoScope, input: { projectId: string; description?: string; aliases?: string[] }): SuperMomoProjectProfile {
    const resolved = this.resolveScope(scope);
    const projectId = String(input.projectId ?? "").trim();
    if (!projectId) throw new Error("projectId is required");
    const project = this.deps.getProject ? this.deps.getProject(projectId) : getProjectStore().get(projectId);
    if (!project) throw new Error("Unknown project");
    if (resolved.scope.kind === "bot") {
      if (!resolved.access.enabled || resolved.access.bindingError) throw new Error("super_momo_disabled");
      if (!resolved.access.projectIds.includes(projectId)) throw new Error("project_not_authorized");
    }
    return this.store.upsertProjectProfile(resolved.workspaceId, {
      projectId,
      description: input.description,
      aliases: input.aliases
    });
  }

  async getState(scope: SuperMomoScope): Promise<SuperMomoStateView> {
    await this.ensureReconciled();
    const resolved = this.resolveScope(scope);
    this.assertEnabled(resolved);
    this.reconcilePendingClarifications(resolved);
    const focus = this.store.getFocus(resolved.scopeKey);
    const requests = this.store.listRequests({ scopeKey: resolved.scopeKey, limit: 200 });
    const activeSessions = this.buildActiveSessions(resolved.scopeKey, requests);
    const clarifications = this.store.listPendingClarifications(resolved.scopeKey, this.now().toISOString())
      .filter((item) => !item.operatorId || item.operatorId === resolved.operatorId);
    return {
      scope,
      focus,
      activeSessions,
      requests,
      clarifications,
      cursor: focus.lastCommittedSeq
    };
  }

  private buildActiveSessions(scopeKey: string, requests: SuperMomoRequest[]): SuperMomoStateView["activeSessions"] {
    const byKey = new Map<string, SuperMomoStateView["activeSessions"][number]>();
    for (const request of requests) {
      if (!request.conversationId || !request.target) continue;
      if (request.parentRequestId && (request.action === "supplement" || request.action === "steer")) continue;
      const key = `${targetKeyOf(request.target)}:${request.conversationId}`;
      let entry = byKey.get(key);
      if (!entry) {
        entry = {
          conversationRef: request.target.kind === "project"
            ? { kind: "project", projectId: request.target.projectId, conversationId: request.conversationId, sessionId: request.sessionId ?? request.conversationId }
            : { kind: "agent", agentId: request.target.agentId, conversationId: request.conversationId, sessionId: request.sessionId ?? request.conversationId },
          agentId: request.agentId,
          projectId: request.projectId,
          title: request.text.slice(0, 60),
          status: "idle",
          requestIds: [],
          unreadRequestIds: [],
          lastActivityAt: request.updatedAt
        };
        byKey.set(key, entry);
      }
      entry.requestIds.push(request.id);
      if (request.status === "running" || request.status === "queued") entry.status = "running";
      else if (request.status === "waiting_approval" && entry.status !== "running") entry.status = "waiting_approval";
      else if (request.status === "needs_verification" && entry.status === "idle") entry.status = "needs_verification";
      if (["completed", "failed", "cancelled"].includes(request.status) && entry.status === "idle") {
        entry.unreadRequestIds.push(request.id);
      }
      if (request.updatedAt > entry.lastActivityAt) entry.lastActivityAt = request.updatedAt;
    }
    return [...byKey.values()];
  }

  getHistory(scope: SuperMomoScope, options: { cursor?: string | null; limit?: number; watch?: string[] } = {}): SuperMomoPage {
    const resolved = this.resolveScope(scope);
    this.assertEnabled(resolved);
    this.reconcilePendingClarifications(resolved);
    const page = this.store.pageRequestGroups(resolved.scopeKey, options.cursor, options.limit ?? 50);
    const watchedItems: SuperMomoRequestGroup[] = [];
    const pageIds = new Set(page.groups.map((group) => group.request.id));
    const watchIds = [...new Set(options.watch ?? [])].filter((id) => !pageIds.has(id));
    if (watchIds.length > 0) {
      const byId = new Map(this.store.getRequestsByIds(watchIds, resolved.scopeKey).map((request) => [request.id, request]));
      const watchedRequests = watchIds
        .map((id) => byId.get(id))
        .filter((request): request is SuperMomoRequest =>
          Boolean(request) && request!.scopeKey === resolved.scopeKey && !request!.parentRequestId);
      watchedItems.push(...this.store.buildRequestGroups(watchedRequests));
    }
    const groups = [...page.groups, ...watchedItems];
    for (const group of groups) {
      groups.push(...(group.corrections ?? []));
      const request = group.request;
      if (!request) continue;
      if (request.status === "waiting_approval") {
        const attempt = group.attempts.find((item) => item.status === "waiting_approval" || item.approvalStatus === "pending");
        const approvalId = attempt?.approvalRequestId ?? request.approvalRequestId;
        let decisionStillValid = false;
        if (approvalId) {
          try {
            decisionStillValid = getApprovalBroker().getRequest(approvalId)?.status === "pending";
          } catch {
            decisionStillValid = false;
          }
        }
        group.pendingApproval = { requestId: request.id, summary: attempt?.approvalRequestId ? `approval:${attempt.approvalRequestId}` : undefined, decisionStillValid };
      }
    }
    return { items: page.groups, watchedItems, nextCursor: page.nextCursor, hasMore: page.hasMore };
  }

  async waitForChange(scope: SuperMomoScope, cursor: number, signal: AbortSignal) {
    const resolved = this.resolveScope(scope);
    this.assertEnabled(resolved);
    const store = this.store;
    await store.waitForChange(resolved.scopeKey, cursor, signal);
    if (signal.aborted || store !== this.store) return null;
    this.assertEnabled(this.resolveScope(scope));
    // Only pure text changes can skip the authoritative state/history refresh.
    // Send snapshots so a concurrent refresh cannot duplicate a fragment.
    const events = store.listEvents(resolved.scopeKey, cursor, 32);
    const previewTypes = new Set(["request_delta", "request_summary"]);
    if (!events.length || events.length === 32 || events.some(event => !previewTypes.has(event.type) || !event.requestId)) return null;
    const ids = [...new Set(events.map(event => event.requestId!))];
    const requests = store.getRequestsByIds(ids, resolved.scopeKey);
    if (requests.length !== ids.length || requests.some(request => request.status !== "running")) return null;
    return {
      cursor: events[events.length - 1].seq,
      previews: requests.map(({ id, streamingText, liveSummary }) => ({
        id, streamingText, ...(liveSummary !== undefined ? { liveSummary } : {})
      }))
    };
  }

  listEvents(scope: SuperMomoScope, afterSeq = 0): SuperMomoEvent[] {
    const resolved = this.resolveScope(scope);
    this.assertEnabled(resolved);
    return this.store.listEvents(resolved.scopeKey, afterSeq, 500);
  }

  private async handleClarificationSelection(
    resolved: ResolvedScope,
    input: SuperMomoRequestInput,
    options: SuperMomoSubmitOptions
  ): Promise<SuperMomoSubmitResult | null> {
    const nowIso = this.now().toISOString();
    const pending = this.store.listPendingClarifications(resolved.scopeKey, nowIso)
      .filter((item) => item.operatorId === resolved.operatorId || !item.operatorId);
    let clarification: SuperMomoClarification | undefined;
    let optionId: string | undefined;

    if (input.clarificationOptionId) {
      const raw = String(input.clarificationOptionId).trim();
      const [maybeClar, maybeOpt] = raw.includes(":") ? raw.split(":", 2) : [undefined, raw];
      const explicitId = maybeClar ?? input.clarificationId;
      if (explicitId) {
        const found = this.store.getClarification(explicitId);
        if (!found || found.scopeKey !== resolved.scopeKey || (found.operatorId && found.operatorId !== resolved.operatorId)) {
          return { ok: false, notice: "该澄清问题已失效，请重新选择。", error: "invalid_clarification_option" };
        }
        clarification = found;
        optionId = maybeOpt;
      } else {
        const matches = pending.filter((item) => item.options.some((option) => option.id === raw));
        if (matches.length === 1) {
          clarification = matches[0];
          optionId = raw;
        } else if (matches.length > 1) {
          return { ok: false, notice: "存在多个待澄清选项，请引用完整选项后再选择。", error: "ambiguous_clarification_option" };
        } else {
          return { ok: false, notice: "该选项已失效或不存在，请重新选择。", error: "invalid_clarification_option" };
        }
      }
    }
    if (!clarification) return null;
    if (clarification.status !== "pending") {
      const error = clarification.status === "expired" ? "clarification_expired"
        : clarification.status === "invalid" ? "clarification_target_unauthorized" : "clarification_not_pending";
      return { ok: false, request: this.store.getRequest(clarification.requestId) ?? undefined, notice: "该澄清问题已失效或已处理。", error };
    }
    if (clarification.expiresAt <= nowIso) {
      this.store.updateClarification(clarification.id, { status: "expired", resolvedAt: nowIso });
      const request = this.store.getRequest(clarification.requestId);
      if (request) {
        this.store.updateRequest(request.id, {
          status: "failed", error: "澄清问题已过期，请重新发起请求。", waitingReason: "clarification_expired",
          completedAt: nowIso, timings: { completedAt: nowIso }
        });
        await this.releaseWaiters(resolved, request.id, "failed");
      }
      return { ok: false, request: request ?? undefined, notice: "该澄清问题已过期，请重新发起请求。", error: "clarification_expired" };
    }
    if (clarification.operatorId && clarification.operatorId !== resolved.operatorId) {
      return { ok: false, notice: "该澄清问题不属于当前操作者，无法选择。", error: "clarification_operator_mismatch" };
    }
    const request = this.store.getRequest(clarification.requestId);
    if (!request) return { ok: false, notice: "原始请求不存在。", error: "clarification_request_missing" };
    if (request.status !== "needs_clarification") {
      return { ok: false, request, notice: "原始请求已处理，无需再次选择。", error: "clarification_already_resolved" };
    }
    const option = clarification.options.find((item) => item.id === optionId);
    if (!option) return { ok: false, request, notice: "未找到对应选项，请重新选择。", error: "clarification_option_missing" };

    const runtime: RequestRuntime = {
      resolved,
      adapter: options.adapter,
      artifacts: [],
      fragmentSeq: 0
    };
    if (options.adapter) this.scopeAdapters.set(resolved.scopeKey, options.adapter);

    if (option.action === "reject" || option.id === "cancel" || !option.target) {
      if (option.id === "cancel" || option.action === "reject") {
        this.store.updateClarification(clarification.id, { status: "cancelled", selectedOptionId: option.id, resolvedAt: nowIso });
        const updated = this.store.updateRequest(request.id, {
          status: "cancelled", waitingReason: "clarification_cancelled", completedAt: nowIso, error: undefined,
          timings: { completedAt: nowIso }
        })!;
        const notice = "已取消，不创建会话，也不改变当前焦点。";
        this.store.appendMessage({
          id: randomUUID(), scopeKey: resolved.scopeKey, requestId: request.id, role: "notice",
          content: notice, retention: "standard", createdAt: nowIso
        });
        this.store.addActivity({
          id: randomUUID(), scopeKey: resolved.scopeKey, requestId: request.id, kind: "request_cancelled",
          summary: "用户取消澄清", createdAt: nowIso
        });
        this.store.appendEvent({
          scopeKey: resolved.scopeKey, type: "clarification_resolved", requestId: request.id,
          payload: { clarificationId: clarification.id, selectedOptionId: option.id, status: "cancelled" }, createdAt: nowIso
        });
        await this.deliverNotice(runtime, updated, "clarification_cancelled", notice, "notice");
        await this.releaseWaiters(resolved, request.id, "cancelled");
        return { ok: true, request: updated, notice };
      }
    }
    const selectedTarget = option.target;
    if (!selectedTarget) {
      return { ok: false, request, notice: "该选项缺少目标，请重新选择。", error: "clarification_option_missing_target" };
    }
    const defaultChanged = option.id === SUPER_MOMO_CONTINUE_DEFAULT_OPTION
      && (selectedTarget.kind !== "agent" || selectedTarget.agentId !== resolved.access.defaultAgentId);
    if (defaultChanged || !isTargetAllowed(resolved.access, selectedTarget)) {
      this.store.updateClarification(clarification.id, { status: "invalid", selectedOptionId: option.id, resolvedAt: nowIso });
      const updated = this.store.updateRequest(request.id, {
        status: "failed", error: "所选目标已无权访问，请重新发起请求。", waitingReason: "clarification_target_unauthorized",
        completedAt: nowIso, timings: { completedAt: nowIso }
      })!;
      const notice = "所选目标已无权访问，请重新发起请求。";
      this.store.appendMessage({
        id: randomUUID(), scopeKey: resolved.scopeKey, requestId: request.id, role: "notice",
        content: notice, retention: "standard", createdAt: nowIso
      });
      this.store.appendEvent({
        scopeKey: resolved.scopeKey, type: "clarification_resolved", requestId: request.id,
        payload: { clarificationId: clarification.id, selectedOptionId: option.id, status: "invalid" }, createdAt: nowIso
      });
      await this.deliverNotice(runtime, updated, "clarification_invalid", notice, "notice");
      await this.releaseWaiters(resolved, request.id, "failed");
      return { ok: false, request: updated, notice, error: "clarification_target_unauthorized" };
    }

    this.store.updateClarification(clarification.id, { status: "selected", selectedOptionId: option.id, resolvedAt: nowIso });
    const routeKind = selectedTarget.kind === "project" ? "project" : "agent";
    const updated = this.store.updateRequest(request.id, {
      action: option.action ?? "start",
      routeKind,
      target: selectedTarget,
      status: "queued",
      waitingReason: undefined,
      error: undefined,
      completedAt: undefined
    })!;
    this.store.addActivity({
      id: randomUUID(), scopeKey: resolved.scopeKey, requestId: request.id, kind: "request_routed",
      summary: `澄清已选择：${option.label}`, detail: { clarificationId: clarification.id, optionId: option.id }, createdAt: nowIso
    });
    this.store.appendEvent({
      scopeKey: resolved.scopeKey, type: "clarification_resolved", requestId: request.id,
      payload: { clarificationId: clarification.id, optionId: option.id, target: option.target }, createdAt: nowIso
    });
    const decision: RouterDecision = {
      action: "start",
      routeKind,
      target: selectedTarget,
      session: option.session,
      newSession: false,
      reason: "clarification_selected"
    };
    await this.dispatchRequest(updated, decision, runtime);
    return { ok: true, request: this.store.getRequest(updated.id) ?? updated };
  }

  async submit(input: SuperMomoRequestInput, options: SuperMomoSubmitOptions = {}): Promise<SuperMomoSubmitResult> {
    await this.ensureReconciled();
    if (input.scope.kind === "bot" && isGroupScope(input.scope)) {
      return { ok: false, error: "group_scope_cannot_use_super_momo", notice: "群聊不能使用 MOMO 搜索或私聊。" };
    }
    let resolved = this.routingScope(this.resolveScope(input.scope));
    let enabledError: string | null = null;
    if (!resolved.access.enabled) enabledError = "super_momo_disabled";
    else if (resolved.access.bindingError) enabledError = resolved.access.bindingError;
    if (enabledError) {
      this.store.invalidatePendingClarifications(resolved.scopeKey);
      return {
        ok: false, error: enabledError,
        notice: enabledError === "super_momo_disabled"
          ? "MOMO 未启用。"
          : "MOMO 配置无效，请在实例设置中修复 Agent 绑定。"
      };
    }
    this.reconcilePendingClarifications(resolved);

    // Idempotent dedupe by inbound message id.
    if (input.sourceMessageId) {
      const existing = this.store.getRequestBySource(resolved.scopeKey, input.sourceMessageId);
      if (existing) return { ok: true, request: existing, duplicate: true };
    }
    const text = String(input.text ?? "").trim();
    if (!text && !input.clarificationOptionId) {
      return { ok: false, error: "empty_request", notice: "消息内容为空。" };
    }

    const correctionId = input.correctionOfRequestId;
    const previous = correctionId ? this.store.getRequest(correctionId) : null;
    if (correctionId && (!previous || previous.scopeKey !== resolved.scopeKey
      || previous.operatorId !== resolved.operatorId || !isTargetAllowed(resolved.access, previous.target))) {
      return { ok: false, notice: "这条请求已找不到或无法访问，请重新选择。", error: "correction_request_unavailable" };
    }
    if (input.clarificationOptionId) return (await this.handleClarificationSelection(resolved, input, options))!;
    const admittedAt = this.now().toISOString();
    const admitted = this.store.admitMessage({
      id: randomUUID(), scopeKey: resolved.scopeKey, operatorId: resolved.operatorId,
      sourceMessageId: input.sourceMessageId, source: input.source ?? (resolved.scope.kind === "app" ? "desktop" : resolved.scope.channel),
      text: input.text, attachments: input.attachments, action: "start", routeKind: "default_agent",
      status: "queued", waitingReason: "routing", createdAt: admittedAt,
      timings: { receivedAt: admittedAt }
    });
    if (admitted.duplicate) return { ok: true, ...admitted };
    const inboundId = admitted.request.id;
    const adapter = options.adapter;
    if (resolved.scope.kind === "bot" && adapter?.showTyping) {
      const store = this.store;
      const showTyping = async () => {
        if (store !== this.store) return;
        const current = store.getRequest(inboundId);
        if (current?.status === "running" || current?.waitingReason === "routing") await adapter.showTyping?.();
      };
      setTimeout(() => {
        void showTyping().catch(() => { /* Optional indicator, never retry as a message. */ });
      }, 200).unref();
    }
    try {
      const result = await this.processInbound({ ...input, inboundId }, options, resolved, admitted.request, previous);
      if (this.store.getRequest(inboundId)?.waitingReason === "routing") {
        const settledAt = this.now().toISOString();
        this.store.updateRequest(inboundId, {
          action: "query", status: result.ok ? "completed" : "failed", waitingReason: undefined,
          error: result.ok ? undefined : result.notice, completedAt: settledAt,
          timings: { completedAt: settledAt }
        });
      }
      const settled = this.store.getRequest(inboundId);
      if (settled && !settled.conversationId && terminalStatus(settled.status)) {
        await this.releaseWaiters(resolved, inboundId, dependencyOutcomeOf(settled.status));
      }
      return result;
    } catch (error) {
      if (this.store.getRequest(inboundId)?.waitingReason === "routing") {
        const failedAt = this.now().toISOString();
        this.store.updateRequest(inboundId, {
          status: "failed", waitingReason: "routing_failed", completedAt: failedAt,
          timings: { completedAt: failedAt }
        });
        await this.releaseWaiters(resolved, inboundId, "unknown");
      }
      throw error;
    }
  }

  private async processInbound(input: AdmittedInput, options: SuperMomoSubmitOptions, resolved: ResolvedScope,
    inbound: SuperMomoRequest, previous: SuperMomoRequest | null,
    priorMetrics?: { routeMs: number; modelCalls: number; modelMs: number }): Promise<SuperMomoSubmitResult> {
    const text = inbound.text;
    const runtime: RequestRuntime = {
      resolved,
      adapter: options.adapter,
      artifacts: [],
      fragmentSeq: 0
    };
    if (options.adapter) this.scopeAdapters.set(resolved.scopeKey, options.adapter);

    const pending = this.store.listPendingClarifications(resolved.scopeKey, this.now().toISOString());
    const activeRequests = this.store.listRequests({
      scopeKey: resolved.scopeKey,
      statuses: ["queued", "running", "waiting_approval"],
      limit: 100
    }).filter((request) => request.firstSendSeq < inbound.firstSendSeq && request.operatorId === resolved.operatorId && !(request.parentRequestId && (request.action === "supplement" || request.action === "steer")));
    const focus = this.store.getFocus(resolved.scopeKey);
    const routeClassifier = this.deps.routeClassifier === null
      ? undefined
      : (this.deps.routeClassifier
        ?? ((classifyInput: ModelClassifyInput) => classifySuperMomoRoute(classifyInput, { settings: resolved.settings })));
    let modelCalls = 0;
    let modelMs = 0;
    const timedClassifier = routeClassifier
      ? async (classifyInput: ModelClassifyInput) => {
        modelCalls += 1;
        const startedAt = Date.now();
        try {
          return await routeClassifier(classifyInput);
        } finally {
          modelMs += Date.now() - startedAt;
        }
      }
      : undefined;
    const focusAgent = focus.current?.kind === "agent" ? focus.current.agentId : undefined;
    const focusConversation = focus.current?.conversationId ?? focus.current?.sessionId;
    const focusedRequest = routeClassifier && focusConversation && focusAgent && resolved.access.agentIds.includes(focusAgent)
      ? this.store.listRequests({
        scopeKey: resolved.scopeKey, conversationId: focusConversation,
        statuses: ["running", "waiting_approval", "completed"], limit: 1
      })[0]
      : undefined;
    const focusRequestText = focusedRequest?.operatorId === resolved.operatorId
      && focusedRequest?.target?.kind === "agent" && focusedRequest.target.agentId === focusAgent
      ? focusedRequest.text : undefined;
    const routeStartedAt = Date.now();
    const decision = await routeSuperMomoRequest({
      text,
      scope: resolved.scope.kind,
      access: resolved.access,
      projects: this.projectCandidates(resolved),
      agents: this.agentCandidates(resolved),
      focus: focus.current,
      focusRequestText,
      recentSessions: focus.recentSessions,
      activeRequests,
      recentRequests: this.store.listRequests({ scopeKey: resolved.scopeKey, statuses: ["completed", "failed", "cancelled", "needs_verification"], limit: 50 })
        .filter(r => r.firstSendSeq < inbound.firstSendSeq && r.action !== "query" && r.action !== "steer" && r.action !== "supplement" && !!r.conversationId),
      pendingClarifications: pending.filter(item => (!item.operatorId || item.operatorId === resolved.operatorId)
        && (!input.clarificationId || input.clarificationId === item.id)).map((item) => ({
        id: item.id, requestId: item.requestId, expiresAt: item.expiresAt,
        options: item.options.map((option) => ({ id: option.id, label: option.label, target: option.target, session: option.session }))
      })),
      explicitTarget: input.explicitTarget,
      explicitConversationId: input.explicitConversationId,
      explicitSession: input.explicitSession,
      explicitTaskId: input.explicitTaskId,
      ...(previous?.target ? { correction: { requestId: previous.id, target: previous.target } } : {}),
      selectedClarificationOptionId: input.clarificationOptionId,
      operatorId: resolved.operatorId,
      now: this.now().toISOString(),
      ...(timedClassifier ? { classifyWithModel: timedClassifier } : {})
    });
    const accumulatedModelCalls = modelCalls + (priorMetrics?.modelCalls ?? 0);
    const accumulatedModelMs = modelMs + (priorMetrics?.modelMs ?? 0);
    const routeMs = Math.max(0, Date.now() - routeStartedAt) + (priorMetrics?.routeMs ?? 0);
    const routingMetrics = {
      routeMs,
      ...(accumulatedModelCalls > 0 ? { modelCalls: accumulatedModelCalls, modelMs: accumulatedModelMs } : {})
    };

    resolved = this.routingScope(this.resolveScope(input.scope));
    runtime.resolved = resolved;
    const fresh = this.store.getRequest(inbound.id);
    if (!fresh || fresh.status !== "queued" || fresh.waitingReason !== "routing") {
      return { ok: false, error: "routing_cancelled", notice: "请求已取消或已处理。" };
    }
    if (fresh.text !== text) {
      return this.processInbound(input, options, resolved, fresh, previous, {
        routeMs, modelCalls: accumulatedModelCalls, modelMs: accumulatedModelMs
      });
    }
    const routedAt = this.now().toISOString();
    this.store.updateRequest(inbound.id, {
      timings: {
        routedAt, routeMs,
        ...(accumulatedModelCalls > 0 ? { modelCalls: accumulatedModelCalls, modelMs: accumulatedModelMs } : {})
      }
    });
    const notice = "执行目标已不可用，请重新选择。";
    if (!resolved.access.enabled || resolved.access.bindingError ||
      (decision.target && !isTargetAllowed(resolved.access, decision.target)) ||
      decision.clarify?.candidateTargets.some((target) => !isTargetAllowed(resolved.access, target))) {
      await this.deliverRawNotice(runtime, input.sourceMessageId ?? randomUUID(), notice);
      return { ok: false, error: "target_unauthorized", notice };
    }

    if (decision.blockedDependency) {
      const nowIso = this.now().toISOString();
      const blocked = this.blockedDependencyNotice(decision.blockedDependency, false);
      const request = this.finishRouting(input, {
        action: "start", routeKind: decision.routeKind, target: decision.target,
        status: "needs_verification", waitingReason: blocked.reason, error: blocked.notice,
        completedAt: nowIso, createdAt: nowIso, timings: { completedAt: nowIso }
      });
      this.store.appendMessage({
        id: randomUUID(), scopeKey: resolved.scopeKey, requestId: request.id, role: "notice",
        content: blocked.notice, retention: "standard", createdAt: nowIso
      });
      this.store.appendEvent({
        scopeKey: resolved.scopeKey, type: "request_updated", requestId: request.id,
        payload: { status: "needs_verification", reason: blocked.reason }, createdAt: nowIso
      });
      await this.deliverNotice(runtime, request, "dependency_blocked", blocked.notice, "notice");
      await this.releaseWaiters(resolved, request.id, "unknown");
      return { ok: false, request, notice: blocked.notice, error: blocked.reason };
    }

    const control = decision.control;
    if (control) {
      if (control.intent === "select" && control.optionId && control.clarificationId &&
          pending.some(card => card.id === control.clarificationId && card.options.some(o => o.id === control.optionId))) {
        return (await this.handleClarificationSelection(resolved, {
          ...input, clarificationId: control.clarificationId, clarificationOptionId: control.optionId
        }, options))!;
      }
      const parent = activeRequests.find(r => r.id === control.requestId);
      if (!parent || (parent.waitingReason !== "routing" && !isTargetAllowed(resolved.access, parent.target))) {
        return { ok: false, error: "invalid_control_target", notice: "无法确定操作对应的任务。" };
      }
      if (control.intent === "stop") return this.stopRequest(input.scope, {
        requestId: parent.id, adapter: options.adapter, sourceMessageId: input.sourceMessageId
      });
      if (control.intent === "approve" && parent.approvalRequestId) {
        return { ok: false, request: parent, error: "approval_confirmation_required", notice: "请在对应任务的审批卡片上确认授权。" };
      }
      if (control.intent === "reject_approval" && parent.approvalRequestId) {
        return this.decideApproval(input.scope, { requestId: parent.id, approvalRequestId: parent.approvalRequestId,
          decision: "reject", adapter: options.adapter, sourceMessageId: input.sourceMessageId });
      }
      return { ok: false, error: "invalid_control", notice: "该操作已不可用。" };
    }

    // Explicit preference declaration is stored long-term only through the explicit Mory path.
    if (decision.savePreference && decision.routeKind !== "clarify" && decision.routeKind !== "reject") {
      await saveExplicitPreference({
        scope: resolved.scope,
        scopeKey: resolved.scopeKey,
        access: resolved.access,
        operatorId: resolved.operatorId,
        content: text,
        requestId: input.inboundId,
        agentId: decision.target?.kind === "agent" ? decision.target.agentId : undefined,
        projectId: decision.target?.kind === "project" ? decision.target.projectId : undefined,
        store: this.deps.preferences
      });
    }

    switch (decision.action) {
      case "clarify": {
        const clarify = decision.clarify ?? buildClarificationOptions({
          text, scope: resolved.scope.kind, access: resolved.access,
          projects: this.projectCandidates(resolved),
          agents: this.agentCandidates(resolved),
          focus: focus.current, recentSessions: focus.recentSessions,
          activeRequests, operatorId: resolved.operatorId
        }, decision.reason);
        if (input.correctionOfRequestId) {
          return { ok: false, notice: clarify.prompt, error: decision.reason };
        }
        const choices = clarify.options.map((option) => {
          const conversationId = option.session?.conversationId ?? option.session?.sessionId;
          if (!conversationId) return option;
          const recent = this.store.listRequests({ scopeKey: resolved.scopeKey, conversationId, limit: 1 })[0];
          if (!recent || targetKeyOf(recent.target) !== targetKeyOf(option.target)) return option;
          const summary = recent.text.replace(/\s+/g, " ").trim();
          const title = summary.length > 44 ? `${summary.slice(0, 44)}…` : summary;
          const time = new Date(recent.createdAt).toLocaleString("zh-CN", {
            month: "short", day: "numeric", hour: "2-digit", minute: "2-digit"
          });
          return {
            ...option, label: `${option.label} · ${title} · ${time}`,
            sessionTitle: title, sessionUpdatedAt: recent.createdAt
          };
        });
        const nowIso = this.now().toISOString();
        const request = this.finishRouting(input, {
          action: "clarify", routeKind: "clarify", status: "needs_clarification",
          waitingReason: decision.reason, createdAt: nowIso
        });
        const clarification = this.store.createClarification({
          id: randomUUID(), scopeKey: resolved.scopeKey, requestId: request.id,
          operatorId: resolved.operatorId, prompt: clarify.prompt,
          options: choices, status: "pending",
          expiresAt: new Date(this.now().getTime() + SUPER_MOMO_CLARIFICATION_TTL_MS).toISOString(),
          candidateTargets: clarify.candidateTargets, createdAt: nowIso
        });
        const updated = this.store.updateRequest(request.id, { clarificationId: clarification.id })!;
        this.store.appendMessage({
          id: randomUUID(), scopeKey: resolved.scopeKey, requestId: request.id, role: "clarification",
          content: formatClarificationText(clarification), retention: "standard", createdAt: nowIso
        });
        this.store.addActivity({
          id: randomUUID(), scopeKey: resolved.scopeKey, requestId: request.id, kind: "request_routed",
          summary: `需要澄清：${decision.reason}`, detail: { clarificationId: clarification.id, ...routingMetrics }, createdAt: nowIso
        });
        this.store.appendEvent({
          scopeKey: resolved.scopeKey, type: "clarification_created", requestId: request.id,
          payload: { clarificationId: clarification.id, prompt: clarification.prompt, options: clarification.options }, createdAt: nowIso
        });
        await this.deliverNotice(runtime, updated, "clarification", formatClarificationText(clarification), "clarification", clarification);
        return { ok: true, request: updated, clarification, notice: formatClarificationText(clarification) };
      }
      case "reject": {
        const nowIso = this.now().toISOString();
        const notice = decision.blockedReason ?? "该请求无法通过 MOMO 执行。";
        const request = this.finishRouting(input, {
          action: "reject", routeKind: "reject", status: "failed",
          error: notice, waitingReason: decision.reason, completedAt: nowIso, createdAt: nowIso,
          timings: { completedAt: nowIso }
        });
        this.store.appendMessage({
          id: randomUUID(), scopeKey: resolved.scopeKey, requestId: request.id, role: "notice",
          content: notice, retention: "standard", createdAt: nowIso
        });
        this.store.addActivity({
          id: randomUUID(), scopeKey: resolved.scopeKey, requestId: request.id, kind: "request_failed",
          summary: decision.reason, detail: { reason: decision.reason }, createdAt: nowIso
        });
        this.store.appendEvent({
          scopeKey: resolved.scopeKey, type: "request_updated", requestId: request.id,
          payload: { status: "failed", reason: decision.reason, notice }, createdAt: nowIso
        });
        await this.deliverNotice(runtime, request, "rejected", notice, "notice");
        return { ok: false, request, notice, error: decision.reason };
      }
      case "query": {
        return this.handleQuery(decision, input, resolved, runtime, activeRequests);
      }
      case "correct": {
        return this.handleCorrection(decision, input, resolved, runtime);
      }
      case "supplement":
      case "steer": {
        const targetRequestId = decision.mergesIntoRequestId;
        const parent = targetRequestId ? this.store.getRequest(targetRequestId) : null;
        if (!parent) return { ok: false, error: "parent_missing", notice: "找不到原请求，未另开会话。" };
        if (parent.scopeKey !== resolved.scopeKey || parent.operatorId !== resolved.operatorId
          || (parent.waitingReason !== "routing" && (!isTargetAllowed(resolved.access, parent.target)
            || (decision.target && targetKeyOf(parent.target) !== targetKeyOf(decision.target))))) {
          return { ok: false, notice: "原任务的去向已变更，请确认后重新发送。", error: "request_target_changed" };
        }
        if (parent.status === "queued") {
          if (decision.action === "steer") {
            // Race: parent hasn't started run yet -> supplement merges before start.
          }
          return this.mergeSupplementBeforeStart(parent, input, resolved);
        }
        if (parent.status === "running") {
          return this.steerRunningRequest(parent, text, input, resolved, runtime);
        }
        if (parent.status === "waiting_approval") {
          const nowIso = this.now().toISOString();
          const request = this.createBasicRequest(resolved, text, input, "supplement", decision.routeKind, parent.target ?? decision.target, "queued");
          const waiting = this.store.updateRequest(request.id, {
            waitingReason: `waiting_for_request:${parent.id}`, conversationId: parent.conversationId, sessionId: parent.sessionId,
            agentId: parent.agentId, projectId: parent.projectId
          })!;
          this.store.addActivity({
            id: randomUUID(), scopeKey: resolved.scopeKey, requestId: waiting.id, kind: "request_routed",
            summary: `等待依赖请求完成：${parent.id}`, detail: { waitingFor: parent.id }, createdAt: nowIso
          });
          return { ok: true, request: waiting, notice: "已排队，等待依赖的请求完成。" };
        }
        // Parent already ended: explicit task follow-up continues in the source session.
        const request = this.createBasicRequest(resolved, text, input, "start", decision.routeKind, parent.target ?? decision.target, "queued");
        const parentSession = parent.target && parent.conversationId
          ? (parent.target.kind === "project"
            ? { kind: "project" as const, projectId: parent.target.projectId, conversationId: parent.conversationId, sessionId: parent.sessionId ?? parent.conversationId }
            : { kind: "agent" as const, agentId: parent.target.agentId, conversationId: parent.conversationId, sessionId: parent.sessionId ?? parent.conversationId })
          : undefined;
        await this.dispatchRequest(request, {
          action: "start", routeKind: decision.routeKind, target: parent.target ?? decision.target,
          session: parentSession, newSession: false, reason: "follow_up_after_parent_completed"
        }, runtime);
        return { ok: true, request: this.store.getRequest(request.id) ?? request };
      }
      case "independent":
      case "new_session":
      case "start":
      default: {
        const action = decision.action === "independent" || decision.action === "new_session" ? decision.action : "start";
        const nowIso = this.now().toISOString();
        const request = this.finishRouting(input, {
          action, routeKind: decision.routeKind, target: decision.target,
          status: "queued", independent: Boolean(decision.independent),
          waitingReason: decision.waitForRequestId ? `waiting_for_request:${decision.waitForRequestId}` : undefined,
          conversationId: decision.waitForRequestId ? decision.session?.conversationId ?? decision.session?.sessionId : undefined,
          sessionId: decision.waitForRequestId ? (decision.session?.sessionId ?? decision.session?.conversationId) : undefined,
          agentId: decision.target?.kind === "agent" ? decision.target.agentId : undefined,
          projectId: decision.target?.kind === "project" ? decision.target.projectId : undefined,
          createdAt: nowIso
        });
        if (!decision.target && !decision.waitForRequestId) {
          const updated = this.store.updateRequest(request.id, { status: "needs_clarification", waitingReason: "missing_target" })!;
          return { ok: true, request: updated, notice: "无法确定执行目标。" };
        }
        if (decision.waitForRequestId) {
          const updated = this.store.updateRequest(request.id, { waitingReason: `waiting_for_request:${decision.waitForRequestId}` })!;
          this.store.addActivity({
            id: randomUUID(), scopeKey: resolved.scopeKey, requestId: request.id, kind: "request_routed",
            summary: `等待依赖请求完成：${decision.waitForRequestId}`, detail: { waitingFor: decision.waitForRequestId }, createdAt: nowIso
          });
          this.store.appendEvent({
            scopeKey: resolved.scopeKey, type: "request_updated", requestId: request.id,
            payload: { status: "queued", waitingReason: updated.waitingReason, target: decision.target }, createdAt: nowIso
          });
          const parent = this.store.getRequest(decision.waitForRequestId);
          if (parent && terminalStatus(parent.status)) {
            await this.releaseWaiters(resolved, parent.id, dependencyOutcomeOf(parent.status), updated.id);
            return { ok: true, request: this.store.getRequest(updated.id) ?? updated };
          }
          return { ok: true, request: updated, notice: "该会话当前有请求在执行，已排队等待它完成（仅等待该请求）。" };
        }
        this.store.addActivity({
          id: randomUUID(), scopeKey: resolved.scopeKey, requestId: request.id, kind: "request_routed",
          summary: `路由到 ${decision.routeKind}：${decision.reason}`,
          detail: { reason: decision.reason, target: decision.target, ...(decision.usedModel ? { usedModel: true } : {}), ...routingMetrics }, createdAt: nowIso
        });
        await this.dispatchRequest(request, decision, runtime);
        return { ok: true, request: this.store.getRequest(request.id) ?? request };
      }
    }
  }

  private finishRouting(
    input: AdmittedInput,
    patch: Partial<Omit<SuperMomoRequest, "timings">> & { timings?: Partial<SuperMomoRequestTimings> }
  ): SuperMomoRequest {
    return this.store.updateRequest(input.inboundId, { waitingReason: undefined, ...patch })!;
  }

  private createBasicRequest(
    resolved: ResolvedScope,
    text: string,
    input: AdmittedInput,
    action: SuperMomoRequest["action"],
    routeKind: SuperMomoRequest["routeKind"],
    target: SuperMomoTarget | undefined,
    status: SuperMomoRequestStatus
  ): SuperMomoRequest {
    return this.finishRouting(input, {
      action, routeKind, target, status,
      agentId: target?.kind === "agent" ? target.agentId : undefined,
      projectId: target?.kind === "project" ? target.projectId : undefined,
      createdAt: this.now().toISOString()
    });
  }

  private mergeSupplementBeforeStart(
    parent: SuperMomoRequest,
    input: AdmittedInput,
    resolved: ResolvedScope
  ): SuperMomoSubmitResult {
    const nowIso = this.now().toISOString();
    const merged = this.store.mergeQueuedMessage(parent.id, input.inboundId, nowIso);
    if (!merged) return { ok: false, error: "supplement_merge_race", notice: "原请求状态已变更，补充未合并。" };
    const { supplement, mergedText } = merged;
    this.store.updateRequest(supplement.id, { timings: { completedAt: nowIso } });
    this.store.addActivity({
      id: randomUUID(), scopeKey: resolved.scopeKey, requestId: parent.id,
      kind: "request_merged", summary: "补充已合并到未开始的请求",
      detail: { supplementRequestId: supplement.id, version: parent.updatedAt }, createdAt: nowIso
    });
    this.store.appendEvent({
      scopeKey: resolved.scopeKey, type: "request_updated", requestId: parent.id,
      payload: { mergedSupplementId: supplement.id, text: mergedText }, createdAt: nowIso
    });
    return { ok: true, request: supplement, notice: "补充已合并到尚未开始的请求。" };
  }

  private async steerRunningRequest(
    parent: SuperMomoRequest,
    text: string,
    input: AdmittedInput,
    resolved: ResolvedScope,
    runtime: RequestRuntime
  ): Promise<SuperMomoSubmitResult> {
    const nowIso = this.now().toISOString();
    const supplement = this.finishRouting(input, {
      action: "steer", routeKind: parent.routeKind, target: parent.target,
      status: "queued", parentRequestId: parent.id,
      conversationId: parent.conversationId, sessionId: parent.sessionId,
      agentId: parent.agentId, projectId: parent.projectId,
      createdAt: nowIso
    });
    const session = sessionFromRequest(resolved.scope, parent);
    if (!session) {
      const updated = this.store.updateRequest(supplement.id, {
        status: "needs_verification", error: "原请求缺少会话信息，无法注入补充。",
        waitingReason: "steer_unknown_session", completedAt: nowIso, timings: { completedAt: nowIso }
      })!;
      const notice = "无法确认原任务会话，补充未注入，也未自动重放；请重新发送。";
      this.store.appendMessage({
        id: randomUUID(), scopeKey: resolved.scopeKey, requestId: updated.id, role: "notice",
        content: notice, retention: "standard", createdAt: nowIso
      });
      await this.deliverNotice(runtime, updated, "steer_unknown", notice, "notice");
      return { ok: false, request: updated, notice, error: "steer_unknown_session" };
    }
    const attempt = this.store.listAttempts(parent.id).find((item) => item.status === "running" || item.status === "waiting_approval");
    let steer: SteerResult;
    try {
      steer = await this.executor.steer({ session, runId: attempt?.runId, text });
    } catch {
      steer = { accepted: false };
    }
    if (!steer.accepted) {
      const updated = this.store.updateRequest(supplement.id, {
        status: "needs_verification", error: "原任务已结束或无法接收补充，未自动重放。",
        waitingReason: "steer_not_accepted", completedAt: nowIso,
        timings: { completedAt: nowIso }
      })!;
      const notice = "原任务已结束或无法接收补充，补充未生效；未自动重放，请重新发送。";
      this.store.appendMessage({
        id: randomUUID(), scopeKey: resolved.scopeKey, requestId: updated.id, role: "notice",
        content: notice, retention: "standard", createdAt: nowIso
      });
      this.store.addActivity({
        id: randomUUID(), scopeKey: resolved.scopeKey, requestId: parent.id,
        kind: "request_steered", summary: "补充未被运行中任务接受",
        detail: { supplementRequestId: supplement.id, accepted: false, consumed: "unknown" }, createdAt: nowIso
      });
      await this.deliverNotice(runtime, updated, "steer_rejected", notice, "notice");
      return { ok: false, request: updated, notice, error: "steer_not_accepted" };
    }
    const updated = this.store.updateRequest(supplement.id, {
      status: "completed", waitingReason: "steered_accepted_consumption_unknown",
      completedAt: nowIso, timings: { completedAt: nowIso }
    })!;
    this.store.addActivity({
      id: randomUUID(), scopeKey: resolved.scopeKey, requestId: parent.id,
      kind: "request_steered", summary: "补充已注入运行中任务",
      detail: { supplementRequestId: supplement.id, accepted: true, consumed: "unknown", runId: steer.runId }, createdAt: nowIso
    });
    this.store.appendEvent({
      scopeKey: resolved.scopeKey, type: "request_updated", requestId: parent.id,
      payload: { steeredSupplementId: supplement.id, accepted: true, consumed: "unknown" }, createdAt: nowIso
    });
    this.markLiveInputChanged(parent.id, this.runtimes.get(parent.id));
    return { ok: true, request: updated, notice: "补充已注入当前任务。" };
  }

  private async dispatchRequest(
    request: SuperMomoRequest,
    decision: RouterDecision,
    runtime: RequestRuntime
  ): Promise<void> {
    const resolved = this.routingScope(this.resolveScope(runtime.resolved.scope));
    runtime.resolved = resolved;
    const target = decision.target ?? request.target;
    const nowIso = this.now().toISOString();
    const rejectUnauthorized = async () => {
      const notice = "执行目标无权访问，请重新选择目标。";
      this.store.updateRequest(request.id, {
        status: "failed", error: notice, waitingReason: "target_unauthorized", completedAt: nowIso, streamingText: undefined,
        timings: { completedAt: nowIso }
      });
      this.store.appendMessage({
        id: randomUUID(), scopeKey: resolved.scopeKey, requestId: request.id, role: "notice",
        content: notice, retention: "standard", createdAt: nowIso
      });
      this.store.appendEvent({
        scopeKey: resolved.scopeKey, type: "request_updated", requestId: request.id,
        payload: { status: "failed", reason: "target_unauthorized" }, createdAt: nowIso
      });
      await this.deliverNotice(runtime, request, "target_unauthorized", notice, "notice");
      await this.releaseWaiters(resolved, request.id, "failed");
    };
    if (!target || !isTargetAllowed(resolved.access, target)) {
      await rejectUnauthorized();
      return;
    }
    const forceNew = decision.action === "new_session" || decision.action === "independent";
    const targetKey = targetKeyOf(target);
    let chosenConversation = decision.session;
    if (!forceNew && !chosenConversation) {
      chosenConversation = this.store.getDefaultSession(resolved.scopeKey, targetKey) ?? undefined;
    }
    let session: ExecutionSession;
    let sessionCreated = false;
    try {
      session = await this.executor.createOrResolveSession({
        scope: resolved.scope,
        workspaceId: resolved.workspaceId,
        target,
        conversation: chosenConversation,
        newSession: forceNew || !chosenConversation
      });
      sessionCreated = sessionCreated || (session.created ?? (forceNew || !chosenConversation));
      // Concurrent first requests may both start without a default session.
      // The loser must adopt the committed default instead of leaking an extra
      // orphan session and running twice in parallel.
      if (!forceNew && !decision.session && !chosenConversation) {
        const existingDefault = this.store.getDefaultSession(resolved.scopeKey, targetKey);
        if (existingDefault) {
          chosenConversation = existingDefault;
          session = await this.executor.createOrResolveSession({
            scope: resolved.scope,
            workspaceId: resolved.workspaceId,
            target,
            conversation: existingDefault,
            newSession: false
          });
          sessionCreated = sessionCreated || (session.created ?? false);
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const notice = `无法准备执行会话：${message}`;
      this.store.updateRequest(request.id, {
        status: "failed", error: notice, waitingReason: "session_prepare_failed", completedAt: nowIso,
        timings: { completedAt: nowIso, sessionCreated }
      });
      this.store.appendMessage({
        id: randomUUID(), scopeKey: resolved.scopeKey, requestId: request.id, role: "notice",
        content: notice, retention: "standard", createdAt: nowIso
      });
      this.store.appendEvent({
        scopeKey: resolved.scopeKey, type: "request_updated", requestId: request.id,
        payload: { status: "failed", error: message }, createdAt: nowIso
      });
      await this.deliverNotice(runtime, request, "session_prepare_failed", notice, "notice");
      await this.releaseWaiters(resolved, request.id, "failed");
      return;
    }
    runtime.resolved = this.routingScope(this.resolveScope(resolved.scope));
    if (!isTargetAllowed(runtime.resolved.access, target)) {
      await rejectUnauthorized();
      return;
    }
    const wasNew = !chosenConversation || forceNew;
    if (!forceNew && this.hasActiveSessionRequest(resolved.scopeKey, session.conversationId, request.id)) {
      const queuedNotice = "该会话当前有请求在执行，已排队等待它完成（同一会话互斥）。";
      const queued = this.store.updateRequest(request.id, {
        status: "queued",
        routeKind: target.kind === "project" ? "project" : "agent",
        target,
        waitingReason: `waiting_for_session:${session.conversationId}`,
        conversationId: session.conversationId,
        sessionId: session.conversation.conversationId ?? session.conversation.sessionId ?? session.conversationId,
        agentId: session.agentId,
        projectId: session.projectId,
        error: undefined,
        completedAt: undefined,
        timings: { sessionCreated }
      })!;
      this.store.addActivity({
        id: randomUUID(), scopeKey: resolved.scopeKey, requestId: request.id, conversationId: session.conversationId,
        kind: "request_routed", summary: "同一会话互斥排队", detail: { conversationId: session.conversationId }, createdAt: nowIso
      });
      this.store.appendEvent({
        scopeKey: resolved.scopeKey, type: "request_updated", requestId: request.id, conversationId: session.conversationId,
        payload: { status: "queued", waitingReason: queued.waitingReason }, createdAt: nowIso
      });
      await this.deliverNotice(runtime, queued, "session_busy", queuedNotice, "notice");
      return;
    }
    if (wasNew && !(decision.action === "independent") && !this.store.getDefaultSession(resolved.scopeKey, targetKey)) {
      this.store.setDefaultSession(resolved.scopeKey, targetKey, cloneRef(session.conversation));
    }
    const attemptId = randomUUID();
    const startedAt = this.now().toISOString();
    const updated = this.store.updateRequest(request.id, {
      status: "running", routeKind: target.kind === "project" ? "project" : "agent", target,
      conversationId: session.conversationId, sessionId: session.conversation.conversationId ?? session.conversation.sessionId ?? session.conversationId,
      agentId: session.agentId, projectId: session.projectId,
      waitingReason: undefined, error: undefined, completedAt: undefined, streamingText: "",
      timings: { startedAt, sessionCreated }
    })!;
    this.store.commitFocus(resolved.scopeKey, session.conversation, request.firstSendSeq);
    const attempt = this.store.createAttempt({
      id: attemptId, requestId: request.id, conversationId: session.conversationId,
      sessionId: updated.sessionId, target, status: "running", startedAt
    });
    this.store.addActivity({
      id: randomUUID(), scopeKey: resolved.scopeKey, requestId: request.id, conversationId: session.conversationId,
      kind: "request_dispatched", summary: "请求已开始执行",
      detail: { attemptId, target, sessionCreated }, createdAt: startedAt
    });
    this.store.appendEvent({
      scopeKey: resolved.scopeKey, type: "request_updated", requestId: request.id,
      conversationId: session.conversationId,
      payload: { status: "running", target, conversationId: session.conversationId, attemptId }, createdAt: nowIso
    });
    this.runtimes.set(request.id, runtime);
    const promise = this.runAttempt(updated, attempt.id, session, target, runtime)
      .finally(() => {
        const entry = this.inflight.get(request.id);
        if (entry?.attemptId === attempt.id) this.inflight.delete(request.id);
      });
    this.inflight.set(request.id, { attemptId: attempt.id, runId: attempt.runId, promise });
  }

  private scheduleStreamingFlush(requestId: string, attemptId: string, runtime: RequestRuntime): void {
    if (runtime.streamingClosed || runtime.streamTimer) return;
    runtime.streamTimer = setTimeout(() => {
      runtime.streamTimer = undefined;
      this.flushStreaming(requestId, attemptId, runtime);
    }, SUPER_MOMO_STREAM_FLUSH_MS);
    runtime.streamTimer.unref?.();
  }

  private flushStreaming(requestId: string, attemptId: string, runtime: RequestRuntime): void {
    if (runtime.streamTimer) {
      clearTimeout(runtime.streamTimer);
      runtime.streamTimer = undefined;
    }
    if (!runtime.streamDirty) return;
    const text = runtime.streamText ?? "";
    const replace = runtime.streamReplace === true;
    const delta = replace ? "" : (runtime.streamDelta ?? "");
    runtime.streamDirty = false;
    runtime.streamReplace = false;
    runtime.streamDelta = "";
    this.store.updateStreamingText(requestId, text, {
      scopeKey: runtime.resolved.scopeKey, type: "request_delta", requestId,
      payload: replace
        ? { attemptId, fragmentSeq: runtime.fragmentSeq, replace: true, fullText: text }
        : { attemptId, fragmentSeq: runtime.fragmentSeq, delta },
      createdAt: this.now().toISOString()
    });
  }

  private cancelStreaming(runtime: RequestRuntime, close = false): void {
    if (runtime.streamTimer) {
      clearTimeout(runtime.streamTimer);
      runtime.streamTimer = undefined;
    }
    runtime.streamDirty = false;
    runtime.streamReplace = false;
    runtime.streamDelta = "";
    runtime.streamText = undefined;
    if (close) runtime.streamingClosed = true;
  }

  private get liveTiming(): LiveReplyTiming {
    return { ...DEFAULT_LIVE_REPLY_TIMING, ...(this.deps.liveReplyTiming ?? {}) };
  }

  private liveAdapter(state: LiveReplyRuntimeState): ChannelDeliveryAdapter | undefined {
    return state.runtime.adapter ?? this.scopeAdapters.get(state.resolved.scopeKey);
  }

  private startLiveReply(request: SuperMomoRequest, attemptId: string, runtime: RequestRuntime): void {
    const previous = this.liveStates.get(request.id) ?? runtime.liveReply;
    if (previous) this.closeLiveReplyState(previous, { clearSummary: false, status: "closed" });
    const scope = runtime.resolved.scope;
    const freshResolved = this.resolveScope(scope);
    const config = inspectLiveReplyConfig(freshResolved.settings);
    if (!config.enabled || config.reason || !config.modelConfigured) return;
    if (scope.kind === "bot") {
      const adapter = runtime.adapter ?? this.scopeAdapters.get(runtime.resolved.scopeKey);
      if (!adapter?.canEdit || !adapter.editText) return;
    }
    const now = this.now();
    const row = this.store.ensureLiveReply(request.id, request.scopeKey, now.toISOString());
    if (scope.kind === "bot") {
      if (row.bindingStatus === "unknown" || row.bindingStatus === "failed" || row.bindingStatus === "verification_needed") return;
      if (row.bindingStatus === "bound" && !row.platformMessageId) return;
    }
    const lastStartedAt = row.lastGenerationAt ? Date.parse(row.lastGenerationAt) : undefined;
    const state: LiveReplyRuntimeState = {
      requestId: request.id,
      attemptId,
      resolved: runtime.resolved,
      runtime,
      epoch: ++this.liveEpoch,
      modelKey: config.modelKey,
      closed: false,
      paused: false,
      mainTextVisible: false,
      deliveryDisabled: false,
      firstCheckDone: false,
      evidence: [],
      evidenceIds: new Set(),
      evidenceVersion: row.evidenceVersion,
      attemptedEvidenceVersion: row.evidenceVersion,
      generationCount: row.generationCount,
      lastStartedAt: Number.isFinite(lastStartedAt) ? lastStartedAt : undefined,
      summaryVersion: row.summaryVersion,
      previousSummary: request.liveSummary,
      botBinding: scope.kind === "bot" && row.bindingStatus === "bound" && row.platformMessageId
        ? { messageId: row.platformMessageId }
        : null,
      writingDelivery: false
    };
    runtime.liveReply = state;
    this.liveStates.set(request.id, state);
    this.store.updateLiveReply(request.id, {
      attemptId,
      status: "active",
      ...(scope.kind === "bot"
        ? { channel: scope.channel, chatId: scope.chatId, threadId: scope.threadId }
        : {})
    });
    const delay = Math.max(0, this.liveTiming.firstCheckMs);
    state.firstCheckTimer = setTimeout(() => {
      state.firstCheckTimer = undefined;
      if (state.closed) return;
      state.firstCheckDone = true;
      this.maybeScheduleLiveGeneration(state);
    }, delay);
    state.firstCheckTimer.unref?.();
  }

  private closeLiveReplyState(
    state: LiveReplyRuntimeState,
    options: { clearSummary: boolean; status?: "active" | "paused" | "closed" | "unknown" | "verification_needed" }
  ): void {
    if (state.firstCheckTimer) { clearTimeout(state.firstCheckTimer); state.firstCheckTimer = undefined; }
    if (state.nextTimer) { clearTimeout(state.nextTimer); state.nextTimer = undefined; }
    if (state.rateLimitTimer) { clearTimeout(state.rateLimitTimer); state.rateLimitTimer = undefined; }
    state.closed = true;
    state.paused = true;
    state.pendingDelivery = undefined;
    state.inflight?.controller.abort();
    if (state.runtime.liveReply === state) state.runtime.liveReply = undefined;
    if (options.clearSummary) {
      const request = this.store.getRequest(state.requestId);
      if (request?.liveSummary) {
        state.summaryVersion += 1;
        state.previousSummary = undefined;
        this.store.updateRequest(state.requestId, { liveSummary: undefined });
        this.store.updateLiveReply(state.requestId, { summaryVersion: state.summaryVersion });
        this.store.appendEvent({
          scopeKey: state.resolved.scopeKey,
          type: "request_summary",
          requestId: state.requestId,
          payload: { attemptId: state.attemptId, summaryVersion: state.summaryVersion, cleared: true },
          createdAt: this.now().toISOString()
        });
      }
    }
    if (this.store.getLiveReply(state.requestId)) {
      this.store.updateLiveReply(state.requestId, {
        status: options.status ?? "closed",
        summaryVersion: state.summaryVersion,
        evidenceVersion: state.evidenceVersion,
        generationCount: state.generationCount,
        ...(state.lastStartedAt !== undefined ? { lastGenerationAt: new Date(state.lastStartedAt).toISOString() } : {})
      });
    }
  }

  private closeLiveReply(requestId: string, options: { clearSummary: boolean; status?: "active" | "paused" | "closed" | "unknown" | "verification_needed" }): void {
    const state = this.liveStates.get(requestId) ?? this.runtimes.get(requestId)?.liveReply;
    if (!state) return;
    this.closeLiveReplyState(state, options);
  }

  private releaseLiveReplyState(requestId: string): void {
    const state = this.liveStates.get(requestId);
    if (state) {
      if (state.runtime.liveReply === state) state.runtime.liveReply = undefined;
      this.liveStates.delete(requestId);
    }
  }

  private closeLiveForRejection(state: LiveReplyRuntimeState): void {
    if (state.closed) return;
    this.closeLiveReplyState(state, { clearSummary: true, status: "closed" });
    state.deliveryDisabled = true;
    const priorWrite = state.currentWrite;
    const retraction = (async () => {
      if (priorWrite) await priorWrite;
      const scope = state.resolved.scope;
      const request = this.store.getRequest(state.requestId);
      if (!request || scope.kind !== "bot" || state.terminalText) return;
      const messageId = state.botBinding?.messageId;
      const published = state.lastPublishedText;
      if (!messageId || !published) return;
      const text = formatStagedRetraction();
      if (published === text) return;
      const adapter = this.liveAdapter(state);
      if (!adapter?.canEdit || !adapter.editText) return;
      try {
        const result = await adapter.editText({
          chatId: scope.chatId,
          threadId: scope.threadId,
          messageId,
          text,
          idempotencyKey: `${state.resolved.scopeKey}:${state.requestId}:live-retract:${state.summaryVersion}`
        });
        if (result && result.uncertain) return;
        state.lastPublishedText = text;
        if (state.closed && state.terminalText) {
          await this.repairTerminalWrite(state, adapter, scope, state.requestId);
        }
      } catch {
        // Withdrawing the invalidated temporary content is best effort; the final delivery still owns the binding.
      }
    })().catch(() => {}).finally(() => {
      if (state.currentWrite === retraction) state.currentWrite = undefined;
    });
    state.currentWrite = retraction;
  }

  private handleLiveEvidence(
    requestId: string,
    runtime: RequestRuntime,
    evidence: { id: string; toolName: string; isError: boolean; summary: string }
  ): void {
    const state = runtime.liveReply;
    if (!state || state.closed || state.paused) return;
    const sanitized = sanitizeEvidence(evidence);
    if (!sanitized) return;
    if (state.evidenceIds.has(sanitized.id)) return;
    state.evidenceIds.add(sanitized.id);
    state.evidence.push(sanitized);
    state.evidenceVersion += 1;
    this.store.updateLiveReply(requestId, { evidenceVersion: state.evidenceVersion });
    if (state.previousSummary && evidenceLikelyInvalidatesSummary(state.previousSummary, sanitized.text)) {
      this.withdrawLiveSummary(state, "evidence_revision", !state.deliveryDisabled);
    }
    this.maybeScheduleLiveGeneration(state);
  }

  private markLiveInputChanged(requestId: string, runtime?: RequestRuntime): void {
    const state = runtime?.liveReply ?? this.liveStates.get(requestId);
    if (!state || state.closed || state.paused) return;
    this.withdrawLiveSummary(state, "input_changed", !state.deliveryDisabled);
    state.evidenceVersion += 1;
    this.store.updateLiveReply(requestId, { evidenceVersion: state.evidenceVersion });
    this.maybeScheduleLiveGeneration(state);
  }

  private setLiveMainTextVisible(requestId: string, runtime: RequestRuntime, visible: boolean): void {
    const state = runtime.liveReply;
    if (!state || state.closed) return;
    if (state.mainTextVisible === visible) return;
    state.mainTextVisible = visible;
    if (visible) {
      if (state.nextTimer) { clearTimeout(state.nextTimer); state.nextTimer = undefined; }
      if (state.inflight) {
        state.inflight.controller.abort();
        state.attemptedEvidenceVersion = Math.max(0, state.evidenceVersion - 1);
      }
      state.pendingDelivery = undefined;
    } else {
      this.maybeScheduleLiveGeneration(state);
    }
  }

  private pauseLiveForApproval(requestId: string, runtime: RequestRuntime): void {
    const state = runtime.liveReply ?? this.liveStates.get(requestId);
    if (!state || state.closed) return;
    if (state.firstCheckTimer) { clearTimeout(state.firstCheckTimer); state.firstCheckTimer = undefined; }
    if (state.nextTimer) { clearTimeout(state.nextTimer); state.nextTimer = undefined; }
    if (state.rateLimitTimer) { clearTimeout(state.rateLimitTimer); state.rateLimitTimer = undefined; }
    state.paused = true;
    state.pendingDelivery = undefined;
    state.inflight?.controller.abort();
    const request = this.store.getRequest(requestId);
    if (request?.liveSummary) {
      state.summaryVersion += 1;
      state.previousSummary = undefined;
      this.store.updateRequest(requestId, { liveSummary: undefined });
      this.store.updateLiveReply(requestId, { summaryVersion: state.summaryVersion });
      this.store.appendEvent({
        scopeKey: state.resolved.scopeKey,
        type: "request_summary",
        requestId,
        payload: { attemptId: state.attemptId, summaryVersion: state.summaryVersion, withdrawn: true, reason: "approval" },
        createdAt: this.now().toISOString()
      });
      if (state.resolved.scope.kind === "bot" && (state.botBinding || state.writingDelivery)) {
        this.queueLiveDelivery(state, { kind: "retraction", version: state.summaryVersion });
      }
    }
    this.store.updateLiveReply(requestId, { status: "paused" });
  }

  private maybeScheduleLiveGeneration(state: LiveReplyRuntimeState): void {
    if (state.closed || state.paused || state.mainTextVisible || state.deliveryDisabled) return;
    if (state.evidence.length === 0 || !state.firstCheckDone) return;
    if (state.inflight) return;
    if (state.generationCount >= this.liveTiming.maxCalls) return;
    if (state.evidenceVersion <= state.attemptedEvidenceVersion) return;
    if (state.resolved.scope.kind === "bot") {
      const adapter = this.liveAdapter(state);
      if (!adapter?.canEdit || !adapter.editText) return;
      const row = this.store.getLiveReply(state.requestId);
      if (row && (row.bindingStatus === "failed" || row.bindingStatus === "unknown" || row.bindingStatus === "verification_needed")) return;
    }
    const now = this.now().getTime();
    const earliest = state.lastStartedAt !== undefined ? state.lastStartedAt + this.liveTiming.minIntervalMs : now;
    if (now < earliest) {
      if (!state.nextTimer) {
        state.nextTimer = setTimeout(() => {
          state.nextTimer = undefined;
          this.maybeScheduleLiveGeneration(state);
        }, Math.max(0, earliest - now));
        state.nextTimer.unref?.();
      }
      return;
    }
    void this.startLiveGeneration(state);
  }

  private async startLiveGeneration(state: LiveReplyRuntimeState): Promise<void> {
    if (state.closed || state.paused || state.mainTextVisible || state.deliveryDisabled || state.inflight) return;
    if (state.evidence.length === 0 || state.evidenceVersion <= state.attemptedEvidenceVersion) return;
    if (state.generationCount >= this.liveTiming.maxCalls) return;
    const request = this.store.getRequest(state.requestId);
    const runtime = state.runtime;
    if (!request || request.status !== "running" || this.runtimes.get(state.requestId) !== runtime) return;
    const scope = runtime.resolved.scope;
    if (scope.kind === "bot") {
      const adapter = runtime.adapter ?? this.scopeAdapters.get(runtime.resolved.scopeKey);
      if (!adapter?.canEdit || !adapter.editText) return;
    }
    const fresh = this.resolveScope(scope);
    if (!fresh.access.enabled || fresh.access.bindingError || !request.target || !isTargetAllowed(fresh.access, request.target)) {
      this.closeLiveForRejection(state);
      return;
    }
    const config = inspectLiveReplyConfig(fresh.settings);
    if (!config.enabled || config.reason || config.modelKey !== state.modelKey) {
      this.closeLiveForRejection(state);
      return;
    }
    const controller = new AbortController();
    const inflight = { controller };
    state.inflight = inflight;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      const resolvedModel = await resolveLiveReplyModel(fresh.settings);
      if (state.inflight !== inflight || state.closed || state.paused || state.mainTextVisible || state.deliveryDisabled) return;
      if (!resolvedModel.ok) {
        this.closeLiveForRejection(state);
        return;
      }
      const currentRequest = this.store.getRequest(state.requestId);
      if (!currentRequest || currentRequest.status !== "running" || this.runtimes.get(state.requestId) !== runtime) return;
      state.attemptedEvidenceVersion = state.evidenceVersion;
      state.generationCount += 1;
      state.lastStartedAt = this.now().getTime();
      this.store.updateLiveReply(state.requestId, {
        generationCount: state.generationCount,
        lastGenerationAt: new Date(state.lastStartedAt).toISOString(),
        evidenceVersion: state.evidenceVersion
      });
      const supplements = this.store.listRequests({ scopeKey: request.scopeKey, parentRequestId: request.id, limit: 100 })
        .filter((item) => (item.action === "supplement" || item.action === "steer") && item.status === "completed")
        .sort((a, b) => a.firstSendSeq - b.firstSendSeq)
        .map((item) => item.text);
      const prompts = buildLiveSummaryPrompts({
        requestText: currentRequest.text,
        supplements,
        evidence: [...state.evidence],
        previousSummary: state.previousSummary ?? currentRequest.liveSummary,
        visibleBody: runtime.streamText && runtime.streamText.trim() ? runtime.streamText : undefined
      });
      const epoch = state.epoch;
      timeout = setTimeout(() => controller.abort(), this.liveTiming.generationTimeoutMs);
      timeout.unref?.();
      const transport = this.deps.liveReplyTransport ?? defaultLiveSummaryTransport;
      let raw: string | null = null;
      try {
        raw = await Promise.race([
          transport({
            model: resolvedModel.model,
            apiKey: resolvedModel.apiKey,
            systemPrompt: prompts.systemPrompt,
            userPrompt: prompts.userPrompt,
            maxTokens: 256,
            signal: controller.signal
          }),
          new Promise<never>((_, reject) => {
            if (controller.signal.aborted) reject(new Error("live_summary_timeout"));
            else controller.signal.addEventListener("abort", () => reject(new Error("live_summary_timeout")), { once: true });
          })
        ]);
      } catch {
        raw = null;
      }
      if (raw !== null) {
        if (state.closed || state.epoch !== epoch || state.paused || state.mainTextVisible || state.deliveryDisabled) return;
        const latest = this.store.getRequest(state.requestId);
        if (!latest || latest.status !== "running" || this.runtimes.get(state.requestId) !== runtime) return;
        const freshAfter = this.resolveScope(scope);
        if (!freshAfter.access.enabled || freshAfter.access.bindingError || !latest.target || !isTargetAllowed(freshAfter.access, latest.target)) {
          this.closeLiveForRejection(state);
          return;
        }
        const cfgAfter = inspectLiveReplyConfig(freshAfter.settings);
        if (!cfgAfter.enabled || cfgAfter.reason || cfgAfter.modelKey !== state.modelKey) {
          this.closeLiveForRejection(state);
          return;
        }
        const text = sanitizeSummaryOutput(raw, state.previousSummary ?? latest.liveSummary);
        if (text) {
          const current = this.store.getRequest(state.requestId)?.liveSummary;
          if (!(current && normalizeSummaryKey(current) === normalizeSummaryKey(text))) {
            this.publishLiveSummary(state, text);
          }
        }
      }
    } finally {
      if (timeout) clearTimeout(timeout);
      if (state.inflight === inflight) state.inflight = undefined;
      if (!state.closed && !state.paused && !state.mainTextVisible && !state.deliveryDisabled) {
        this.maybeScheduleLiveGeneration(state);
      }
    }
  }

  private publishLiveSummary(state: LiveReplyRuntimeState, text: string): void {
    const request = this.store.getRequest(state.requestId);
    if (!request || request.status !== "running") return;
    state.summaryVersion += 1;
    state.previousSummary = text;
    const nowIso = this.now().toISOString();
    this.store.updateRequest(state.requestId, { liveSummary: text });
    this.store.updateLiveReply(state.requestId, {
      summaryVersion: state.summaryVersion,
      evidenceVersion: state.evidenceVersion
    });
    this.store.appendEvent({
      scopeKey: state.resolved.scopeKey,
      type: "request_summary",
      requestId: state.requestId,
      payload: { attemptId: state.attemptId, summaryVersion: state.summaryVersion },
      createdAt: nowIso
    });
    if (state.resolved.scope.kind === "bot") {
      this.queueLiveDelivery(state, { kind: "summary", text, version: state.summaryVersion });
    }
  }

  private withdrawLiveSummary(state: LiveReplyRuntimeState, reason: string, publishRetraction: boolean): void {
    const request = this.store.getRequest(state.requestId);
    if (!request) return;
    if (!request.liveSummary && !state.previousSummary) return;
    state.summaryVersion += 1;
    state.previousSummary = undefined;
    this.store.updateRequest(state.requestId, { liveSummary: undefined });
    this.store.updateLiveReply(state.requestId, { summaryVersion: state.summaryVersion });
    this.store.appendEvent({
      scopeKey: state.resolved.scopeKey,
      type: "request_summary",
      requestId: state.requestId,
      payload: { attemptId: state.attemptId, summaryVersion: state.summaryVersion, withdrawn: true, reason },
      createdAt: this.now().toISOString()
    });
    if (publishRetraction && state.resolved.scope.kind === "bot" && (state.botBinding || state.writingDelivery)) {
      this.queueLiveDelivery(state, { kind: "retraction", version: state.summaryVersion });
    }
  }

  private queueLiveDelivery(state: LiveReplyRuntimeState, item: LiveReplyDeliveryItem): void {
    state.pendingDelivery = item;
    void this.drainLiveDelivery(state);
  }

  private liveDeliveryAuthorized(state: LiveReplyRuntimeState, item: LiveReplyDeliveryItem): boolean {
    const fresh = this.resolveScope(state.resolved.scope);
    if (!fresh.access.enabled || fresh.access.bindingError) return false;
    const request = this.store.getRequest(state.requestId);
    if (!request || !request.target || !isTargetAllowed(fresh.access, request.target)) return false;
    if (request.status !== "running" && request.status !== "waiting_approval") return false;
    if (item.kind === "summary") {
      const config = inspectLiveReplyConfig(fresh.settings);
      if (!config.enabled || config.reason || config.modelKey !== state.modelKey) return false;
      if (request.status !== "running") return false;
    }
    return true;
  }

  private async drainLiveDelivery(state: LiveReplyRuntimeState): Promise<void> {
    if (state.writingDelivery || state.closed || state.deliveryDisabled) return;
    if (state.rateLimitTimer) return;
    const item = state.pendingDelivery;
    if (!item) return;
    state.pendingDelivery = undefined;
    if (item.version !== state.summaryVersion) return;
    if (item.kind === "summary" && (state.paused || state.mainTextVisible)) return;
    if (item.kind === "retraction" && !state.botBinding) return;
    const adapter = this.liveAdapter(state);
    if (!adapter?.canEdit || !adapter.editText) return;
    if (!this.liveDeliveryAuthorized(state, item)) {
      state.deliveryDisabled = true;
      return;
    }
    state.writingDelivery = true;
    let write: Promise<void>;
    write = this.performLiveDelivery(state, item)
      .catch(() => {})
      .finally(() => {
        state.writingDelivery = false;
        if (state.currentWrite === write) state.currentWrite = undefined;
        if (state.pendingDelivery && !state.closed && !state.deliveryDisabled && !state.rateLimitTimer) {
          void this.drainLiveDelivery(state);
        }
      });
    state.currentWrite = write;
    await write;
  }

  private async performLiveDelivery(state: LiveReplyRuntimeState, item: LiveReplyDeliveryItem): Promise<void> {
    const request = this.store.getRequest(state.requestId);
    const scope = state.resolved.scope;
    if (!request || scope.kind !== "bot") return;
    const adapter = this.liveAdapter(state);
    if (!adapter?.canEdit || !adapter.editText) return;
    const timing = this.liveTiming;
    if (!state.botBinding) {
      if (item.kind !== "summary") return;
      const row = this.store.getLiveReply(state.requestId) ?? this.store.ensureLiveReply(state.requestId, request.scopeKey);
      if (row.bindingStatus === "bound" && row.platformMessageId) {
        state.botBinding = { messageId: row.platformMessageId };
      } else {
        if (row.bindingStatus !== "none") { state.deliveryDisabled = true; return; }
        const formatted = formatStagedSummary(item.text ?? "");
        this.store.updateLiveReply(state.requestId, {
          attemptId: state.attemptId,
          channel: scope.channel,
          chatId: scope.chatId,
          threadId: scope.threadId,
          bindingStatus: "sending"
        });
        try {
          const result = await adapter.sendText({
            chatId: scope.chatId,
            threadId: scope.threadId,
            replyToMessageId: this.replyToMessageIdFor(request, scope),
            text: formatted,
            idempotencyKey: `${request.scopeKey}:${request.id}:live`
          });
          if (result?.uncertain) {
            this.store.updateLiveReply(state.requestId, { bindingStatus: "unknown", status: "unknown" });
            state.deliveryDisabled = true;
            state.paused = true;
            state.inflight?.controller.abort();
            this.store.addActivity({
              id: randomUUID(), scopeKey: request.scopeKey, requestId: request.id,
              kind: "delivery_failed", summary: "阶段性摘要发送结果未知",
              detail: { kind: "live_summary", uncertain: true }, createdAt: this.now().toISOString()
            });
            return;
          }
          if (!result?.messageId) throw new Error("live_summary_delivery_missing_message_id");
          this.store.updateLiveReply(state.requestId, {
            bindingStatus: "bound",
            platformMessageId: result.messageId,
            status: "active"
          });
          state.botBinding = { messageId: result.messageId };
          state.lastPublishedText = formatted;
          if (state.closed && state.terminalText) {
            await this.repairTerminalWrite(state, adapter, scope, request.id);
          }
        } catch (error) {
          const uncertain = Boolean((error as { uncertain?: boolean } | null)?.uncertain);
          const message = error instanceof Error ? error.message : String(error);
          this.store.updateLiveReply(state.requestId, {
            bindingStatus: uncertain ? "unknown" : "failed",
            status: uncertain ? "unknown" : "paused"
          });
          state.deliveryDisabled = true;
          state.paused = true;
          state.inflight?.controller.abort();
          this.store.addActivity({
            id: randomUUID(), scopeKey: request.scopeKey, requestId: request.id,
            kind: "delivery_failed", summary: uncertain ? "阶段性摘要发送结果未知" : "阶段性摘要发送失败",
            detail: { kind: "live_summary", error: message, uncertain }, createdAt: this.now().toISOString()
          });
        }
        return;
      }
    }
    if (item.kind === "summary" && (state.closed || state.mainTextVisible || state.deliveryDisabled)) return;
    const formatted = item.kind === "retraction" ? formatStagedRetraction() : formatStagedSummary(item.text ?? "");
    if (formatted === state.lastPublishedText) return;
    if (!this.liveDeliveryAuthorized(state, item)) { state.deliveryDisabled = true; return; }
    try {
      const result: ChannelSendResult | void = await adapter.editText!({
        chatId: scope.chatId,
        threadId: scope.threadId,
        messageId: state.botBinding!.messageId,
        text: formatted,
        idempotencyKey: `${request.scopeKey}:${request.id}:live:${item.version}`
      });
      if (result?.uncertain) {
        state.deliveryDisabled = true;
        this.store.addActivity({
          id: randomUUID(), scopeKey: request.scopeKey, requestId: request.id,
          kind: "delivery_failed", summary: "阶段性摘要编辑结果未知",
          detail: { kind: "live_summary_edit", uncertain: true }, createdAt: this.now().toISOString()
        });
        return;
      }
      state.lastPublishedText = formatted;
      if (state.closed && state.terminalText) {
        await this.repairTerminalWrite(state, adapter, scope, request.id);
      }
    } catch (error) {
      if (state.closed && state.terminalText) {
        await this.repairTerminalWrite(state, adapter, scope, request.id);
      }
      const err = error as { message?: string; code?: string; retryAfterMs?: number; uncertain?: boolean } | null;
      const message = err?.message ?? String(error);
      const rateLimited = err?.code === "rate_limited" || typeof err?.retryAfterMs === "number"
        || /rate.?limit|429|too many requests/i.test(message);
      if (rateLimited) {
        if (item.version === state.summaryVersion && !state.closed && !state.deliveryDisabled) {
          if (!state.pendingDelivery) state.pendingDelivery = item;
          if (!state.rateLimitTimer) {
            const delay = Math.max(0, Math.min(60_000, Number(err?.retryAfterMs ?? timing.rateLimitRetryMs) || timing.rateLimitRetryMs));
            state.rateLimitTimer = setTimeout(() => {
              state.rateLimitTimer = undefined;
              if (!state.closed && !state.deliveryDisabled && state.pendingDelivery) void this.drainLiveDelivery(state);
            }, delay);
            state.rateLimitTimer.unref?.();
          }
        }
        return;
      }
      if (err?.uncertain) {
        state.deliveryDisabled = true;
        this.store.addActivity({
          id: randomUUID(), scopeKey: request.scopeKey, requestId: request.id,
          kind: "delivery_failed", summary: "阶段性摘要编辑结果未知",
          detail: { kind: "live_summary_edit", error: message, uncertain: true }, createdAt: this.now().toISOString()
        });
        return;
      }
      state.deliveryDisabled = true;
      state.paused = true;
      state.inflight?.controller.abort();
      this.store.updateLiveReply(state.requestId, { bindingStatus: "failed" });
      this.store.addActivity({
        id: randomUUID(), scopeKey: request.scopeKey, requestId: request.id,
        kind: "delivery_failed", summary: "阶段性摘要编辑失败",
        detail: { kind: "live_summary_edit", error: message }, createdAt: this.now().toISOString()
      });
    }
  }

  private async repairTerminalWrite(
    state: LiveReplyRuntimeState,
    adapter: ChannelDeliveryAdapter,
    scope: Extract<SuperMomoScope, { kind: "bot" }>,
    requestId: string
  ): Promise<void> {
    if (state.terminalRepairing || !state.terminalText || !state.botBinding || !adapter.editText) return;
    state.terminalRepairing = true;
    try {
      await adapter.editText({
        chatId: scope.chatId,
        threadId: scope.threadId,
        messageId: state.botBinding.messageId,
        text: state.terminalText,
        idempotencyKey: `${state.resolved.scopeKey}:${requestId}:terminal-repair`
      });
    } catch {
      // The terminal delivery already recorded its own outcome; repair is best effort.
    }
  }

  private replyToMessageIdFor(request: SuperMomoRequest, scope: Extract<SuperMomoScope, { kind: "bot" }>): string | undefined {
    const source = request.sourceMessageId?.trim();
    if (!source) return undefined;
    const prefix = `${scope.channel}:${scope.chatId}:`;
    if (!source.startsWith(prefix)) return undefined;
    const id = source.slice(prefix.length);
    if (!id || id.includes(":")) return undefined;
    return id;
  }

  private waitLiveWrites(requestId: string, timeoutMs: number): Promise<void> {
    const state = this.liveStates.get(requestId);
    const pending = state?.currentWrite;
    if (!pending) return Promise.resolve();
    return new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(finish, Math.max(0, timeoutMs));
      pending.then(finish, finish);
    });
  }

  private makeHooks(requestId: string, attemptId: string, runtime: RequestRuntime): ExecutionHooks {
    const markFirstContent = () => {
      if (runtime.firstContentRecorded) return;
      runtime.firstContentRecorded = true;
      const current = this.store.getRequest(requestId);
      if (!current || current.timings?.firstContentAt) return;
      this.store.updateRequest(requestId, { timings: { firstContentAt: this.now().toISOString() } });
    };
    return {
      onRunStarted: ({ runId, stage }) => {
        this.store.updateAttempt(attemptId, { runId, status: "running" });
        const entry = this.inflight.get(requestId);
        if (entry) entry.runId = runId;
        this.store.appendEvent({
          scopeKey: runtime.resolved.scopeKey, type: "request_updated", requestId,
          payload: { runId, stage }, createdAt: this.now().toISOString()
        });
      },
      onDelta: (fullText, delta) => {
        if (runtime.streamingClosed) return;
        if (fullText.length > 0 || delta.length > 0) markFirstContent();
        this.setLiveMainTextVisible(requestId, runtime, fullText.trim().length > 0);
        runtime.fragmentSeq = (runtime.fragmentSeq ?? 0) + 1;
        runtime.streamText = fullText;
        runtime.streamDirty = true;
        if (!runtime.streamReplace) runtime.streamDelta = (runtime.streamDelta ?? "") + delta;
        this.scheduleStreamingFlush(requestId, attemptId, runtime);
      },
      onReplace: (text) => {
        if (runtime.streamingClosed) return;
        if (text.length > 0) markFirstContent();
        this.setLiveMainTextVisible(requestId, runtime, text.trim().length > 0);
        runtime.fragmentSeq = (runtime.fragmentSeq ?? 0) + 1;
        runtime.streamText = text;
        runtime.streamDirty = true;
        runtime.streamReplace = true;
        runtime.streamDelta = "";
        this.scheduleStreamingFlush(requestId, attemptId, runtime);
      },
      onEvidence: (evidence) => {
        this.handleLiveEvidence(requestId, runtime, evidence);
      },
      onApproval: (info) => {
        const nowIso = this.now().toISOString();
        this.pauseLiveForApproval(requestId, runtime);
        this.store.updateRequest(requestId, {
          status: "waiting_approval", approvalRequestId: info.approvalRequestId,
          waitingReason: "waiting_for_approval"
        });
        this.store.updateAttempt(attemptId, {
          status: "waiting_approval", approvalRequestId: info.approvalRequestId, approvalStatus: "pending"
        });
        this.store.addActivity({
          id: randomUUID(), scopeKey: runtime.resolved.scopeKey, requestId,
          kind: "approval_requested", summary: info.summary ? `等待审批：${info.summary}` : "等待审批",
          detail: { approvalRequestId: info.approvalRequestId, attemptId }, createdAt: nowIso
        });
        this.store.appendEvent({
          scopeKey: runtime.resolved.scopeKey, type: "approval_requested", requestId,
          payload: { approvalRequestId: info.approvalRequestId, summary: info.summary }, createdAt: nowIso
        });
      },
      onProgress: () => {},
      onArtifact: (ref) => {
        runtime.artifacts.push(ref);
      }
    };
  }

  private async runAttempt(
    request: SuperMomoRequest,
    attemptId: string,
    session: ExecutionSession,
    target: SuperMomoTarget,
    runtime: RequestRuntime
  ): Promise<void> {
    this.cancelStreaming(runtime);
    runtime.streamingClosed = false;
    this.startLiveReply(request, attemptId, runtime);
    const hooks = this.makeHooks(request.id, attemptId, runtime);
    try {
      const outcome = await this.executor.run({
        scope: runtime.resolved.scope,
        workspaceId: runtime.resolved.workspaceId,
        requestId: request.id,
        session,
        target,
        text: request.text,
        attachments: request.attachments,
        hooks
      });
      await this.finalizeOutcome(request.id, attemptId, session, outcome, runtime);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.finalizeOutcome(request.id, attemptId, session, {
        status: "failed", text: "", error: message, sideEffects: []
      }, runtime);
    }
  }

  private async finalizeOutcome(
    requestId: string,
    attemptId: string,
    session: ExecutionSession,
    outcome: ExecutionOutcome,
    runtime: RequestRuntime
  ): Promise<void> {
    this.cancelStreaming(runtime, true);
    const resolved = runtime.resolved;
    const nowIso = this.now().toISOString();
    const request = this.store.getRequest(requestId);
    if (!request) return;
    if (outcome.status === "waiting_approval") {
      const approvalRequestId = outcome.approvalRequestId;
      this.closeLiveReply(requestId, { clearSummary: true, status: "paused" });
      this.store.updateAttempt(attemptId, {
        status: "waiting_approval", runId: outcome.runId, approvalRequestId,
        approvalStatus: "pending", sideEffects: outcome.sideEffects
      });
      const updated = this.store.updateRequest(requestId, {
        status: "waiting_approval", approvalRequestId, waitingReason: "waiting_for_approval",
        streamingText: undefined, liveSummary: undefined
      })!;
      this.store.addActivity({
        id: randomUUID(), scopeKey: resolved.scopeKey, requestId, conversationId: session.conversationId,
        kind: "approval_requested", summary: outcome.approvalSummary ? `等待审批：${outcome.approvalSummary}` : "等待审批",
        detail: { approvalRequestId, attemptId }, createdAt: nowIso
      });
      this.store.appendEvent({
        scopeKey: resolved.scopeKey, type: "approval_requested", requestId, conversationId: session.conversationId,
        payload: { approvalRequestId, summary: outcome.approvalSummary }, createdAt: nowIso
      });
      const notice = `任务需要审批${outcome.approvalSummary ? `：${outcome.approvalSummary}` : ""}。请在入口中批准或拒绝。`;
      await this.deliverNotice(runtime, updated, `approval:${approvalRequestId ?? attemptId}`, notice, "notice");
      this.releaseLiveReplyState(requestId);
      return;
    }
    this.closeLiveReply(requestId, { clearSummary: true, status: "closed" });

    const status: SuperMomoRequestStatus = outcome.status === "completed"
      ? (outcome.text ? "completed" : (outcome.incomplete ? "failed" : "completed"))
      : outcome.status;
    const finalStatus: SuperMomoRequestStatus = outcome.status === "failed" ? "failed" : status;
    const error = finalStatus === "failed" ? outcome.error : (finalStatus === "cancelled" ? outcome.error : undefined);
    const attemptStatus = finalStatus === "completed" ? "completed"
      : finalStatus === "cancelled" ? "cancelled"
      : finalStatus === "needs_verification" ? "needs_verification"
      : "failed";
    this.store.updateAttempt(attemptId, {
      status: attemptStatus, runId: outcome.runId, completedAt: nowIso,
      error: outcome.error, sideEffects: outcome.sideEffects,
      ...(runtime.approvalDecision ? { approvalStatus: runtime.approvalDecision === "approve" ? "approved" as const : "rejected" as const } : {})
    });
    if (outcome.text.trim()) {
      this.store.appendMessage({
        id: randomUUID(), scopeKey: resolved.scopeKey, requestId,
        conversationId: session.conversationId, role: "assistant", content: outcome.text.trim(),
        attachments: runtime.artifacts.length ? [...runtime.artifacts] : undefined,
        retention: "standard", incomplete: Boolean(outcome.incomplete) || undefined, createdAt: nowIso
      });
    } else if (error || finalStatus !== "completed") {
      const notice = error ?? (finalStatus === "cancelled" ? "任务已取消。" : "任务未返回结果。");
      this.store.appendMessage({
        id: randomUUID(), scopeKey: resolved.scopeKey, requestId,
        conversationId: session.conversationId, role: "notice", content: notice,
        retention: "standard", createdAt: nowIso
      });
    }
    const hasTextContent = outcome.text.trim().length > 0;
    const firstContentAt = hasTextContent && !request.timings?.firstContentAt ? nowIso : undefined;
    const updated = this.store.updateRequest(requestId, {
      status: finalStatus, completedAt: nowIso, streamingText: undefined, liveSummary: undefined,
      error: error ?? undefined, waitingReason: finalStatus === "needs_verification" ? "needs_verification" : undefined,
      timings: { completedAt: nowIso, ...(firstContentAt ? { firstContentAt } : {}) }
    })!;
    this.store.addActivity({
      id: randomUUID(), scopeKey: resolved.scopeKey, requestId, conversationId: session.conversationId,
      kind: finalStatus === "completed" ? "request_completed"
        : finalStatus === "cancelled" ? "request_cancelled"
        : finalStatus === "needs_verification" ? "recovery_unknown" : "request_failed",
      summary: finalStatus === "completed" ? "请求已完成"
        : finalStatus === "cancelled" ? "请求已取消"
        : finalStatus === "needs_verification" ? "请求结果待核对" : "请求失败",
      detail: { attemptId, status: finalStatus, error: error ?? undefined }, createdAt: nowIso
    });
    if (session.conversationId) {
      this.store.upsertTopic({
        id: `topic:${resolved.scopeKey}:${session.conversationId}`,
        scopeKey: resolved.scopeKey,
        title: request.text.slice(0, 60) || "主对话",
        summary: outcome.text.trim().slice(0, 160) || undefined,
        conversationRef: session.conversation,
        lastActivityAt: nowIso
      });
    }
    this.store.appendEvent({
      scopeKey: resolved.scopeKey, type: "request_completed", requestId, conversationId: session.conversationId,
      payload: { status: finalStatus, text: outcome.text, error: error ?? undefined, attemptId }, createdAt: nowIso
    });
    this.runtimes.delete(requestId);
    await this.releaseWaiters(resolved, requestId, dependencyOutcomeOf(finalStatus));
    if (finalStatus === "completed" || finalStatus === "failed" || finalStatus === "cancelled") {
      const answer = outcome.text.trim() || error || (finalStatus === "cancelled" ? "任务已取消。" : "任务未返回结果。");
      await this.deliverNotice(runtime, updated, "answer", answer, "answer");
    } else if (finalStatus === "needs_verification") {
      const notice = error ?? "任务结果未知，未自动重试。";
      await this.deliverNotice(runtime, updated, "needs_verification", notice, "notice");
    }
    this.releaseLiveReplyState(requestId);
  }

  private blockedDependencyNotice(outcome: Exclude<DependencyOutcome, "completed">, sessionScoped: boolean): { reason: string; notice: string } {
    const prefix = sessionScoped ? "session_dependency_" : "dependency_";
    if (outcome === "failed") {
      return {
        reason: `${prefix}failed`,
        notice: sessionScoped
          ? "同一会话前序请求失败，未自动开始该请求；请核对后重新发送。"
          : "依赖的请求失败，未自动开始该请求；请核对后重新发送。"
      };
    }
    if (outcome === "cancelled") {
      return {
        reason: `${prefix}cancelled`,
        notice: sessionScoped
          ? "同一会话前序请求已取消，未自动开始该请求；请核对后重新发送。"
          : "依赖的请求已取消，未自动开始该请求；请核对后重新发送。"
      };
    }
    return {
      reason: `${prefix}unknown`,
      notice: sessionScoped
        ? "同一会话前序请求结果未知，未自动开始该请求；请核对后重新发送。"
        : "依赖的请求结果未知，未自动开始该请求；请核对后重新发送。"
    };
  }

  private markWaiterBlocked(
    resolved: ResolvedScope,
    waiter: SuperMomoRequest,
    reason: string,
    notice: string
  ): void {
    const nowIso = this.now().toISOString();
    this.store.updateRequest(waiter.id, {
      status: "needs_verification", waitingReason: reason, error: notice, completedAt: nowIso,
      streamingText: undefined, timings: { completedAt: nowIso }
    });
    this.store.appendMessage({
      id: randomUUID(), scopeKey: resolved.scopeKey, requestId: waiter.id, role: "notice",
      content: notice, retention: "standard", createdAt: nowIso
    });
    this.store.appendEvent({
      scopeKey: resolved.scopeKey, type: "request_updated", requestId: waiter.id,
      payload: { status: "needs_verification", reason }, createdAt: nowIso
    });
  }

  private async markWaiterBlockedAndRelease(
    resolved: ResolvedScope,
    waiter: SuperMomoRequest,
    reason: string,
    notice: string
  ): Promise<void> {
    this.markWaiterBlocked(resolved, waiter, reason, notice);
    await this.blockRequestDependents(resolved, waiter.id);
  }

  private async blockRequestDependents(resolved: ResolvedScope, parentId: string): Promise<void> {
    const blocked = this.blockedDependencyNotice("unknown", false);
    const waiters = this.store.listRequests({
      scopeKey: resolved.scopeKey, statuses: ["queued"], limit: 100
    }).filter((item) => item.waitingReason === `waiting_for_request:${parentId}`)
      .sort((a, b) => a.firstSendSeq - b.firstSendSeq);
    for (const waiter of waiters) {
      const current = this.store.getRequest(waiter.id);
      if (current?.status !== "queued" || current.waitingReason !== waiter.waitingReason) continue;
      this.markWaiterBlocked(resolved, waiter, blocked.reason, blocked.notice);
      await this.blockRequestDependents(resolved, waiter.id);
    }
  }

  private async releaseWaiters(
    resolved: ResolvedScope,
    parentId: string,
    outcome: DependencyOutcome,
    waiterId?: string
  ): Promise<void> {
    const waiters = this.store.listRequests({
      scopeKey: resolved.scopeKey,
      statuses: ["queued"], requestId: waiterId,
      limit: 100
    }).filter((item) => item.waitingReason === `waiting_for_request:${parentId}`);
    const parent = this.store.getRequest(parentId);
    for (const waiter of waiters.reverse()) {
      const current = this.store.getRequest(waiter.id);
      if (current?.status !== "queued" || current.waitingReason !== waiter.waitingReason) continue;
      if (outcome !== "completed") {
        const blocked = this.blockedDependencyNotice(outcome, false);
        await this.markWaiterBlockedAndRelease(resolved, waiter, blocked.reason, blocked.notice);
        continue;
      }
      if (!waiter.target && (!parent?.conversationId || !isTargetAllowed(resolved.access, parent.target))) {
        await this.markWaiterBlockedAndRelease(
          resolved, waiter, "dependency_target_unavailable",
          "依赖请求的原始目标已不可用，未自动开始该请求；请核对后重新发送。"
        );
        continue;
      }
      const target = waiter.target ?? parent?.target;
      if (!target) continue;
      if (!isTargetAllowed(resolved.access, target)) {
        await this.markWaiterBlockedAndRelease(
          resolved, waiter, "dependency_target_unavailable",
          "依赖请求的目标已无权访问，未自动开始该请求；请核对后重新发送。"
        );
        continue;
      }
      const targetKey = targetKeyOf(target);
      const defaultSession = this.store.getDefaultSession(resolved.scopeKey, targetKey);
      const sessionRef = waiter.conversationId
        ? (target.kind === "project"
          ? { kind: "project" as const, projectId: target.projectId, conversationId: waiter.conversationId, sessionId: waiter.sessionId ?? waiter.conversationId }
          : { kind: "agent" as const, agentId: target.agentId, conversationId: waiter.conversationId, sessionId: waiter.sessionId ?? waiter.conversationId })
        : parent?.conversationId ? { ...target, conversationId: parent.conversationId, sessionId: parent.sessionId } : defaultSession ?? undefined;
      const updated = this.store.updateRequest(waiter.id, { waitingReason: undefined, target, routeKind: target.kind })!;
      const runtime: RequestRuntime = {
        resolved,
        adapter: this.scopeAdapters.get(resolved.scopeKey),
        artifacts: [], fragmentSeq: 0
      };
      await this.dispatchRequest(updated, {
        action: "start", routeKind: target.kind === "project" ? "project" : "agent",
        target, session: sessionRef, newSession: false, reason: "wait_released"
      }, runtime);
    }
    if (!waiterId) await this.releaseSessionWaiters(resolved, parentId, outcome);
  }

  private hasActiveSessionRequest(scopeKey: string, conversationId: string, excludeId?: string): boolean {
    return this.store.listRequests({
      scopeKey,
      statuses: ["running", "waiting_approval"],
      limit: 100
    }).some((item) => item.id !== excludeId && item.conversationId === conversationId);
  }

  private async releaseSessionWaiters(
    resolved: ResolvedScope,
    parentId: string,
    outcome: DependencyOutcome
  ): Promise<void> {
    const parent = this.store.getRequest(parentId);
    const conversationId = parent?.conversationId;
    if (!conversationId) return;
    if (this.hasActiveSessionRequest(resolved.scopeKey, conversationId, parentId)) return;
    const waiters = this.store.listRequests({
      scopeKey: resolved.scopeKey,
      statuses: ["queued"],
      limit: 100
    }).filter((item) => item.waitingReason === `waiting_for_session:${conversationId}`)
      .sort((a, b) => a.firstSendSeq - b.firstSendSeq);
    if (waiters.length === 0) return;
    if (outcome !== "completed") {
      const blocked = this.blockedDependencyNotice(outcome, true);
      for (const waiter of waiters) {
        const current = this.store.getRequest(waiter.id);
        if (current?.status !== "queued" || current.waitingReason !== waiter.waitingReason) continue;
        await this.markWaiterBlockedAndRelease(resolved, waiter, blocked.reason, blocked.notice);
      }
      return;
    }
    const waiter = waiters[0];
    const target = waiter.target;
    if (!target) return;
    if (!isTargetAllowed(resolved.access, target)) {
      await this.markWaiterBlockedAndRelease(
        resolved, waiter, "session_dependency_target_unavailable",
        "同一会话前序请求的目标已无权访问，未自动开始该请求；请核对后重新发送。"
      );
      return;
    }
    const sessionRef = target.kind === "project"
      ? { kind: "project" as const, projectId: target.projectId, conversationId, sessionId: waiter.sessionId ?? conversationId }
      : { kind: "agent" as const, agentId: target.agentId, conversationId, sessionId: waiter.sessionId ?? conversationId };
    const updated = this.store.updateRequest(waiter.id, { waitingReason: undefined })!;
    const runtime: RequestRuntime = {
      resolved,
      adapter: this.scopeAdapters.get(resolved.scopeKey),
      artifacts: [], fragmentSeq: 0
    };
    await this.dispatchRequest(updated, {
      action: "start", routeKind: target.kind === "project" ? "project" : "agent",
      target, session: sessionRef, newSession: false, reason: "session_wait_released"
    }, runtime);
  }

  private async handleQuery(
    decision: RouterDecision,
    input: AdmittedInput,
    resolved: ResolvedScope,
    runtime: RequestRuntime,
    activeRequests: SuperMomoRequest[]
  ): Promise<SuperMomoSubmitResult> {
    const nowIso = this.now().toISOString();
    const request = this.createBasicRequest(resolved, input.text, input, "query", decision.routeKind, decision.target, "completed");
    let updated = this.store.updateRequest(request.id, {
      completedAt: nowIso, timings: { completedAt: nowIso, firstContentAt: nowIso }
    })!;
    let answer: string;
    let sourceTarget: SuperMomoTarget | undefined;
    if (decision.queryKind === "status" || decision.queryKind === "subject") {
      const sessionId = decision.session?.conversationId ?? decision.session?.sessionId;
      const isVisibleMatch = (item: SuperMomoRequest) =>
        (!decision.sourceRequestId || item.id === decision.sourceRequestId) && !item.parentRequestId && item.status !== "needs_clarification" && item.action !== "query"
        && item.operatorId === resolved.operatorId && item.firstSendSeq < request.firstSendSeq
        && (isTargetAllowed(resolved.access, item.target) || item.waitingReason === "routing")
        && (!decision.target || targetKeyOf(item.target) === targetKeyOf(decision.target))
        && (!sessionId || item.conversationId === sessionId || item.sessionId === sessionId);
      const targetRequest = activeRequests.find(isVisibleMatch)
        ?? this.store.listRequests({ scopeKey: resolved.scopeKey, limit: 50 }).find(isVisibleMatch);
      sourceTarget = targetRequest?.target;
      if (!targetRequest) {
        answer = "没有找到相关任务记录，无法确认状态（结果未知）。";
      } else if (decision.queryKind === "subject") {
        answer = targetRequest.text;
      } else if (targetRequest.status === "running") {
        const attempt = this.store.listAttempts(targetRequest.id).find((item) => item.status === "running");
        if (this.inflight.has(targetRequest.id)) {
          answer = `任务仍在运行中：${targetRequest.text.slice(0, 80)}`;
        } else {
          let probe: "running" | "completed" | "unknown" = "unknown";
          const session = sessionFromRequest(resolved.scope, targetRequest);
          if (session) {
            try { probe = await this.executor.probe(session, attempt?.runId); } catch { probe = "unknown"; }
          }
          if (probe === "running") {
            answer = `任务仍在运行中：${targetRequest.text.slice(0, 80)}`;
          } else {
            if (attempt) {
              this.store.updateAttempt(attempt.id, { status: "needs_verification", completedAt: nowIso, error: "无法确认任务状态" });
            }
            this.store.updateRequest(targetRequest.id, {
              status: "needs_verification", waitingReason: "unknown_result", error: "无法确认任务状态，未自动重放。",
              completedAt: nowIso, timings: { completedAt: nowIso }
            });
            answer = "无法确认该任务的结果（服务可能重启过），未自动重放；请核对原记录后再决定是否重发。";
            await this.releaseWaiters(resolved, targetRequest.id, "unknown");
          }
        }
      } else if (targetRequest.status === "queued") {
        answer = targetRequest.waitingReason === "routing" ? "正在为这条请求选择执行目标。" : `任务正在排队：${targetRequest.waitingReason ?? "等待执行"}`;
      } else if (targetRequest.status === "waiting_approval") {
        answer = `任务正在等待审批${targetRequest.approvalRequestId ? `（${targetRequest.approvalRequestId}）` : ""}。`;
      } else if (targetRequest.status === "completed") {
        const messages = this.store.listMessagesForRequest(targetRequest.id);
        const last = [...messages].reverse().find((item) => item.role === "assistant");
        answer = `任务已完成：${(last?.content ?? "已完成").slice(0, 240)}`;
      } else if (targetRequest.status === "cancelled") {
        answer = "任务已取消。";
      } else if (targetRequest.status === "failed") {
        answer = `任务失败：${targetRequest.error ?? "未知错误"}`;
      } else if (targetRequest.status === "needs_verification") {
        answer = "任务结果未知（待核对），未自动重放。";
      } else {
        answer = "未找到相关任务记录，状态未知。";
      }
    } else {
      // History query uses the scoped search service, default main dialog only.
      const searchResult = await searchSuperMomo({
        scope: resolved.scope,
        query: "", day: decision.day,
        type: decision.queryKind === "history" ? "request" : "task",
        limit: 5,
        source: "main"
      }, {
        store: this.store, now: () => this.now(),
        completionOnly: decision.queryKind === "completion", excludeRequestId: input.inboundId,
        ...(this.deps.searchDeps ?? {}),
        resolveScopeContext: () => this.routingScope(this.resolveScope(resolved.scope))
      });
      const lines: string[] = [];
      if (searchResult.summary) lines.push(searchResult.summary.text);
      if (searchResult.hits.length > 0) {
        lines.push(`共找到 ${searchResult.total} 条匹配记录：`);
        for (const hit of searchResult.hits) lines.push(`- ${hit.snippet.slice(0, 160)}`);
      } else if (!searchResult.summary) {
        lines.push("没有在主对话历史中找到匹配记录（结果未知）。");
      }
      answer = lines.join("\n");
    }
    if (sourceTarget) {
      if (!isTargetAllowed(this.resolveScope(resolved.scope).access, sourceTarget)) {
        answer = "没有找到相关任务记录，无法确认状态（结果未知）。";
      } else {
        updated = this.store.updateRequest(request.id, {
          target: sourceTarget,
          routeKind: sourceTarget.kind,
          agentId: sourceTarget.kind === "agent" ? sourceTarget.agentId : undefined,
          projectId: sourceTarget.kind === "project" ? sourceTarget.projectId : undefined
        })!;
      }
    }
    this.store.appendMessage({
      id: randomUUID(), scopeKey: resolved.scopeKey, requestId: request.id,
      role: "assistant", content: answer, retention: "standard", createdAt: nowIso
    });
    this.store.addActivity({
      id: randomUUID(), scopeKey: resolved.scopeKey, requestId: request.id,
      kind: "request_completed", summary: "状态/历史查询已回复", detail: { queryKind: decision.queryKind }, createdAt: nowIso
    });
    this.store.appendEvent({
      scopeKey: resolved.scopeKey, type: "request_completed", requestId: request.id,
      payload: { status: "completed", text: answer, query: true }, createdAt: nowIso
    });
    await this.deliverNotice(runtime, updated, "answer", answer, "answer");
    return { ok: true, request: updated, notice: answer };
  }

  private async handleCorrection(
    decision: RouterDecision,
    input: AdmittedInput,
    resolved: ResolvedScope,
    runtime: RequestRuntime
  ): Promise<SuperMomoSubmitResult> {
    const nowIso = this.now().toISOString();
    const text = String(input.text ?? "").trim();
    const old = decision.correctionOfRequestId ? this.store.getRequest(decision.correctionOfRequestId) : null;
    if (!old || old.scopeKey !== resolved.scopeKey || old.operatorId !== resolved.operatorId) {
      const request = this.createBasicRequest(resolved, text, input, "clarify", "clarify", undefined, "needs_clarification");
      const notice = "未找到要修正的原请求，请重新发送完整请求。";
      this.store.appendMessage({ id: randomUUID(), scopeKey: resolved.scopeKey, requestId: request.id, role: "notice", content: notice, retention: "standard", createdAt: nowIso });
      this.store.updateRequest(request.id, { waitingReason: "correction_without_target", error: notice });
      await this.deliverNotice(runtime, request, "correction_missing", notice, "notice");
      return { ok: false, request, notice, error: "correction_without_target_request" };
    }
    const newTarget = decision.target ?? old.target;
    if (!newTarget || !isTargetAllowed(resolved.access, newTarget)) {
      const notice = "修正后的目标无权访问，未执行。";
      await this.deliverNotice(runtime, old, `correction_unauthorized:${input.sourceMessageId ?? randomUUID()}`, notice, "notice");
      return { ok: false, request: old, notice, error: "correction_target_unauthorized" };
    }
    // Cross-target reference requires current read/disclosure permission for both sides.
    if (old.target && targetKeyOf(old.target) !== targetKeyOf(newTarget)) {
      if (!isTargetAllowed(resolved.access, old.target)) {
        const notice = "跨目标引用缺少对原目标的读取/披露权限，未执行修正。";
        await this.deliverNotice(runtime, old, `correction_cross_target:${input.sourceMessageId ?? randomUUID()}`, notice, "notice");
        return { ok: false, request: old, notice, error: "cross_target_reference_forbidden" };
      }
    }
    // Unadmitted (queued) request: replace intent before acceptance.
    if (old.waitingReason === "routing" && old.status === "queued") {
      this.store.updateRequest(old.id, { text });
      this.finishRouting(input, {
        action: "correct", parentRequestId: old.id, status: "completed", completedAt: nowIso,
        timings: { completedAt: nowIso }
      });
      return { ok: true, request: this.store.getRequest(old.id)!, notice: "已更新正在路由的请求。" };
    }
    if (old.status === "queued" && !this.inflight.has(old.id)) {
      const routeKind = newTarget.kind === "project" ? "project" : "agent";
      const targetChanged = !old.target || targetKeyOf(old.target) !== targetKeyOf(newTarget);
      const updated = this.store.updateRequest(old.id, {
        text, action: "start", routeKind, target: newTarget,
        status: "queued", waitingReason: undefined, error: undefined, completedAt: undefined,
        conversationId: targetChanged ? undefined : old.conversationId,
        sessionId: targetChanged ? undefined : old.sessionId,
        agentId: newTarget.kind === "agent" ? newTarget.agentId : undefined,
        projectId: newTarget.kind === "project" ? newTarget.projectId : undefined
      })!;
      this.finishRouting(input, {
        action: "correct", parentRequestId: old.id, target: newTarget, routeKind, status: "completed", completedAt: nowIso,
        timings: { completedAt: nowIso }
      });
      this.store.addActivity({
        id: randomUUID(), scopeKey: resolved.scopeKey, requestId: old.id, kind: "correction_started",
        summary: "执行前修改意图已替换原请求", detail: { target: newTarget }, createdAt: nowIso
      });
      this.store.appendEvent({
        scopeKey: resolved.scopeKey, type: "request_updated", requestId: old.id,
        payload: { action: "corrected_before_start", target: newTarget, text }, createdAt: nowIso
      });
      await this.dispatchRequest(updated, {
        action: "start", routeKind, target: newTarget,
        session: targetChanged ? undefined : (old.conversationId ? undefined : decision.session),
        newSession: targetChanged ? true : false, reason: "corrected_before_start"
      }, runtime);
      return { ok: true, request: this.store.getRequest(old.id) ?? updated };
    }

    let oldUnknown = old.status === "needs_verification";
    let sideEffects: NonNullable<ExecutionOutcome["sideEffects"]> = this.store.listAttempts(old.id).flatMap((attempt) => attempt.sideEffects ?? []);
    if (old.status === "running" || old.status === "waiting_approval") {
      const stopResult = await this.stopActiveRequest(resolved, old, runtime, { suppressNotice: true });
      oldUnknown = oldUnknown || stopResult.unknown;
      const refreshedOld = this.store.getRequest(old.id);
      if (refreshedOld?.status === "needs_verification") oldUnknown = true;
      const lateAttempts = this.store.listAttempts(old.id);
      sideEffects = lateAttempts.flatMap((attempt) => attempt.sideEffects ?? []);
      if (lateAttempts.some((attempt) => attempt.status === "running" || attempt.status === "needs_verification")) oldUnknown = true;
    }
    const hasSideEffects = sideEffects.length > 0;
    const request = this.finishRouting(input, {
      action: "correct", routeKind: newTarget.kind === "project" ? "project" : "agent",
      target: newTarget, status: "queued", parentRequestId: old.id,
      agentId: newTarget.kind === "agent" ? newTarget.agentId : undefined,
      projectId: newTarget.kind === "project" ? newTarget.projectId : undefined,
      createdAt: nowIso
    });
    if (hasSideEffects || oldUnknown) {
      const notice = hasSideEffects
        ? "原请求可能已产生副作用或结果未知，未自动重试；请核对影响后再决定是否重新提交。"
        : "原请求结果未知，未自动重试；请核对后再决定是否重新提交。";
      const updated = this.store.updateRequest(request.id, {
        status: "needs_verification", waitingReason: "correction_requires_confirmation", error: notice,
        completedAt: nowIso, timings: { completedAt: nowIso }
      })!;
      this.store.appendMessage({
        id: randomUUID(), scopeKey: resolved.scopeKey, requestId: request.id, role: "notice",
        content: notice, retention: "standard", createdAt: nowIso
      });
      this.store.addActivity({
        id: randomUUID(), scopeKey: resolved.scopeKey, requestId: request.id, kind: "recovery_unknown",
        summary: "修正未自动重试", detail: { oldRequestId: old.id, sideEffects, oldUnknown }, createdAt: nowIso
      });
      this.store.appendEvent({
        scopeKey: resolved.scopeKey, type: "request_updated", requestId: request.id,
        payload: { status: "needs_verification", correctionOf: old.id }, createdAt: nowIso
      });
      await this.deliverNotice(runtime, updated, "correction_needs_verification", notice, "notice");
      return { ok: false, request: updated, notice, error: "correction_requires_confirmation" };
    }
    const sameTarget = old.target && targetKeyOf(old.target) === targetKeyOf(newTarget);
    const oldSession = sameTarget && old.conversationId
      ? (newTarget.kind === "project"
        ? { kind: "project" as const, projectId: newTarget.projectId, conversationId: old.conversationId, sessionId: old.sessionId ?? old.conversationId }
        : { kind: "agent" as const, agentId: newTarget.agentId, conversationId: old.conversationId, sessionId: old.sessionId ?? old.conversationId })
      : undefined;
    this.store.addActivity({
      id: randomUUID(), scopeKey: resolved.scopeKey, requestId: request.id, kind: "correction_started",
      summary: "修正请求已创建并关联旧请求", detail: { oldRequestId: old.id, oldStatus: old.status }, createdAt: nowIso
    });
    this.store.appendEvent({
      scopeKey: resolved.scopeKey, type: "request_updated", requestId: request.id,
      payload: { action: "correct", correctionOf: old.id, status: "queued" }, createdAt: nowIso
    });
    await this.dispatchRequest(request, {
      action: "start", routeKind: newTarget.kind === "project" ? "project" : "agent",
      target: newTarget, session: oldSession, newSession: !oldSession,
      reason: "correction_new_request"
    }, runtime);
    return { ok: true, request: this.store.getRequest(request.id) ?? request };
  }

  private async stopActiveRequest(
    resolved: ResolvedScope,
    request: SuperMomoRequest,
    runtime: RequestRuntime,
    options: { suppressNotice?: boolean } = {}
  ): Promise<{ stopped: boolean; unknown: boolean; request: SuperMomoRequest }> {
    const nowIso = this.now().toISOString();
    this.store.appendEvent({
      scopeKey: resolved.scopeKey, type: "request_updated", requestId: request.id,
      payload: { status: request.status, control: "stop_requested" }, createdAt: nowIso
    });
    if (request.status === "queued") {
      const updated = this.store.updateRequest(request.id, {
        status: "cancelled", waitingReason: "cancelled_before_start", completedAt: nowIso,
        timings: { completedAt: nowIso }
      })!;
      this.store.addActivity({
        id: randomUUID(), scopeKey: resolved.scopeKey, requestId: request.id,
        kind: "request_cancelled", summary: "排队请求已取消", createdAt: nowIso
      });
      this.store.appendEvent({
        scopeKey: resolved.scopeKey, type: "request_updated", requestId: request.id,
        payload: { status: "cancelled" }, createdAt: nowIso
      });
      await this.releaseWaiters(resolved, request.id, "cancelled");
      if (!options.suppressNotice) await this.deliverNotice(runtime, updated, "stopped", "已取消排队的任务。", "notice");
      return { stopped: true, unknown: false, request: updated };
    }
    if (request.status === "waiting_approval") {
      const activeRuntime = this.runtimes.get(request.id);
      if (activeRuntime) this.cancelStreaming(activeRuntime, true);
      this.closeLiveReply(request.id, { clearSummary: true, status: "closed" });
      const attempt = this.store.listAttempts(request.id).find((item) => item.status === "waiting_approval" || item.approvalStatus === "pending");
      const approvalId = attempt?.approvalRequestId ?? request.approvalRequestId;
      if (approvalId) {
        try {
          const broker = getApprovalBroker();
          if (broker.getRequest(approvalId)?.status === "pending") {
            broker.resolveRequest({ requestId: approvalId, status: "rejected" });
          }
        } catch {
          // Approval already expired/resolved; verify below via state change.
        }
      }
      if (attempt) this.store.updateAttempt(attempt.id, { status: "cancelled", approvalStatus: "rejected", completedAt: nowIso });
      const updated = this.store.updateRequest(request.id, {
        status: "cancelled", waitingReason: "cancelled_while_waiting_approval", completedAt: nowIso, streamingText: undefined,
        liveSummary: undefined, timings: { completedAt: nowIso }
      })!;
      this.store.addActivity({
        id: randomUUID(), scopeKey: resolved.scopeKey, requestId: request.id, kind: "request_cancelled",
        summary: "等待审批的任务已取消，审批不再可转移使用", detail: { approvalRequestId: approvalId }, createdAt: nowIso
      });
      this.store.appendEvent({
        scopeKey: resolved.scopeKey, type: "request_updated", requestId: request.id,
        payload: { status: "cancelled" }, createdAt: nowIso
      });
      await this.releaseWaiters(resolved, request.id, "cancelled");
      if (!options.suppressNotice) await this.deliverNotice(runtime, updated, "stopped", "已停止等待审批的任务。", "notice");
      return { stopped: true, unknown: false, request: updated };
    }
    if (request.status === "running") {
      const session = sessionFromRequest(resolved.scope, request);
      const attempt = this.store.listAttempts(request.id).find((item) => item.status === "running");
      if (!session) {
        return { stopped: false, unknown: true, request };
      }
      let stopResult: StopResult;
      try {
        stopResult = await this.executor.stop({ session, runId: attempt?.runId, reason: "用户停止请求" });
      } catch {
        stopResult = { stopped: false, status: "unknown" };
      }
      const inflight = this.inflight.get(request.id);
      if (stopResult.stopped && inflight) {
        const stopWaitMs = this.deps.stopWaitMs ?? 3000;
        await Promise.race([inflight.promise, new Promise<void>((resolve) => setTimeout(resolve, stopWaitMs))]);
      }
      const refreshed = this.store.getRequest(request.id)!;
      if (terminalStatus(refreshed.status)) {
        return { stopped: true, unknown: refreshed.status === "needs_verification", request: refreshed };
      }
      if (stopResult.stopped && !inflight) {
        this.closeLiveReply(request.id, { clearSummary: true, status: "closed" });
        const updated = this.store.updateRequest(request.id, {
          status: "cancelled", completedAt: nowIso, streamingText: undefined, liveSummary: undefined, timings: { completedAt: nowIso }
        })!;
        if (attempt) this.store.updateAttempt(attempt.id, { status: "cancelled", completedAt: nowIso });
        this.store.appendEvent({ scopeKey: resolved.scopeKey, type: "request_updated", requestId: request.id, payload: { status: "cancelled" }, createdAt: nowIso });
        await this.releaseWaiters(resolved, request.id, "cancelled");
        return { stopped: true, unknown: false, request: updated };
      }
      // Stop failed or terminal state could not be verified: unknown, never replay.
      const activeRuntime = this.runtimes.get(request.id);
      if (activeRuntime) this.cancelStreaming(activeRuntime, true);
      this.closeLiveReply(request.id, { clearSummary: true, status: "closed" });
      const notice = "无法确认任务是否已停止，结果未知；未自动重放，请核对后再操作。";
      if (attempt) this.store.updateAttempt(attempt.id, { status: "needs_verification", completedAt: nowIso, error: notice });
      const updated = this.store.updateRequest(request.id, {
        status: "needs_verification", waitingReason: "stop_result_unknown", error: notice, completedAt: nowIso,
        liveSummary: undefined, timings: { completedAt: nowIso }
      })!;
      this.store.addActivity({
        id: randomUUID(), scopeKey: resolved.scopeKey, requestId: request.id, kind: "recovery_unknown",
        summary: "停止结果未知", detail: { stopResult }, createdAt: nowIso
      });
      this.store.appendEvent({
        scopeKey: resolved.scopeKey, type: "request_updated", requestId: request.id,
        payload: { status: "needs_verification" }, createdAt: nowIso
      });
      await this.releaseWaiters(resolved, request.id, "unknown");
      if (!options.suppressNotice) await this.deliverNotice(runtime, updated, "stop_unknown", notice, "notice");
      return { stopped: false, unknown: true, request: updated };
    }
    return { stopped: false, unknown: false, request };
  }

  async stopRequest(
    scope: SuperMomoScope,
    options: { requestId?: string; adapter?: ChannelDeliveryAdapter; sourceMessageId?: string } = {}
  ): Promise<SuperMomoSubmitResult> {
    await this.ensureReconciled();
    const resolved = this.resolveScope(scope);
    this.assertEnabled(resolved);
    const runtime: RequestRuntime = { resolved, adapter: options.adapter, artifacts: [], fragmentSeq: 0 };
    if (options.adapter) this.scopeAdapters.set(resolved.scopeKey, options.adapter);
    const active = this.store.listRequests({
      scopeKey: resolved.scopeKey,
      statuses: ["queued", "running", "waiting_approval"],
      limit: 100
    }).filter((item) => !(item.parentRequestId && (item.action === "supplement" || item.action === "steer")));
    const target = options.requestId
      ? this.store.getRequest(options.requestId)
      : active[active.length - 1];
    if (!target || target.scopeKey !== resolved.scopeKey || target.operatorId !== resolved.operatorId) {
      const notice = "当前没有可停止的任务。";
      if (options.adapter) await this.deliverRawNotice(runtime, options.sourceMessageId ?? randomUUID(), notice);
      return { ok: true, notice };
    }
    if (!["queued", "running", "waiting_approval"].includes(target.status)) {
      const notice = `任务当前状态为 ${target.status}，无需停止。`;
      if (options.adapter) await this.deliverRawNotice(runtime, options.sourceMessageId ?? randomUUID(), notice);
      return { ok: true, request: target, notice };
    }
    const result = await this.stopActiveRequest(resolved, target, runtime, {});
    const notice = result.stopped
      ? (result.request.status === "cancelled" ? "任务已停止，部分结果（如有）已标记为未完成。" : "任务已停止。")
      : (result.request.error ?? "无法确认任务是否停止。");
    if (result.stopped && result.request.status === "cancelled") {
      this.store.appendMessage({
        id: randomUUID(), scopeKey: resolved.scopeKey, requestId: result.request.id, role: "notice",
        content: "任务已停止，部分结果（如有）已标记为未完成。", retention: "standard", createdAt: this.now().toISOString()
      });
      await this.deliverNotice(runtime, result.request, `stop_notice:${options.sourceMessageId ?? randomUUID()}`, notice, "notice");
    }
    if (result.stopped) this.releaseLiveReplyState(result.request.id);
    return { ok: result.stopped, request: result.request, notice, error: result.unknown ? "stop_result_unknown" : undefined };
  }

  async decideApproval(
    scope: SuperMomoScope,
    input: { requestId?: string; approvalRequestId?: string; decision: "approve" | "reject"; adapter?: ChannelDeliveryAdapter; sourceMessageId?: string }
  ): Promise<SuperMomoSubmitResult> {
    await this.ensureReconciled();
    const resolved = this.resolveScope(scope);
    this.assertEnabled(resolved);
    const runtime: RequestRuntime = {
      resolved, adapter: input.adapter, artifacts: [], fragmentSeq: 0,
      approvalDecision: input.decision
    };
    if (input.adapter) this.scopeAdapters.set(resolved.scopeKey, input.adapter);
    const requests = this.store.listRequests({ scopeKey: resolved.scopeKey, statuses: ["waiting_approval"], limit: 100 });
    const target = input.requestId
      ? this.store.getRequest(input.requestId)
      : requests.find((item) => !input.approvalRequestId || item.approvalRequestId === input.approvalRequestId || this.store.listAttempts(item.id).some((attempt) => attempt.approvalRequestId === input.approvalRequestId))
        ?? requests[requests.length - 1];
    if (!target || target.scopeKey !== resolved.scopeKey || target.operatorId !== resolved.operatorId) {
      const notice = "当前没有等待审批的任务。";
      if (input.adapter) await this.deliverRawNotice(runtime, input.sourceMessageId ?? randomUUID(), notice);
      return { ok: false, notice, error: "no_pending_approval" };
    }
    if (target.status !== "waiting_approval") {
      const notice = `任务当前状态为 ${target.status}，审批不可用。`;
      await this.deliverNotice(runtime, target, `approval_unavailable:${input.sourceMessageId ?? randomUUID()}`, notice, "notice");
      return { ok: false, request: target, notice, error: "approval_not_available" };
    }
    if (target.operatorId && target.operatorId !== resolved.operatorId) {
      const notice = "该审批不属于当前操作者。";
      return { ok: false, request: target, notice, error: "approval_operator_mismatch" };
    }
    if (!target.target || !isTargetAllowed(resolved.access, target.target)) {
      const notice = "任务目标已无权访问，审批已拒绝且不会继续执行。";
      await this.stopActiveRequest(resolved, target, runtime, { suppressNotice: true });
      await this.deliverNotice(runtime, target, `approval_revoked:${input.sourceMessageId ?? randomUUID()}`, notice, "notice");
      return { ok: false, request: this.store.getRequest(target.id) ?? target, notice, error: "approval_target_unauthorized" };
    }
    const attempt = this.store.listAttempts(target.id).find((item) => item.approvalRequestId || item.status === "waiting_approval");
    const approvalRequestId = input.approvalRequestId ?? attempt?.approvalRequestId ?? target.approvalRequestId;
    if (!approvalRequestId) {
      const notice = "任务缺少审批请求标识，无法处理。";
      await this.deliverNotice(runtime, target, `approval_missing:${input.sourceMessageId ?? randomUUID()}`, notice, "notice");
      return { ok: false, request: target, notice, error: "approval_missing" };
    }
    const session = sessionFromRequest(resolved.scope, target);
    if (!session) {
      const notice = "任务缺少会话信息，无法恢复审批。";
      return { ok: false, request: target, notice, error: "approval_session_missing" };
    }
    let resolvedApproval: { resolved: boolean; resumed: boolean; completion?: Promise<ExecutionOutcome> };
    try {
      resolvedApproval = await this.executor.resolveApproval({
        workspaceId: resolved.workspaceId,
        session,
        target: target.target!,
        approvalRequestId,
        decision: input.decision,
        hooks: this.makeHooks(target.id, attempt?.id ?? randomUUID(), runtime)
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { ok: false, request: target, notice: `审批处理失败：${message}`, error: "approval_resolve_failed" };
    }
    const nowIso = this.now().toISOString();
    if (!resolvedApproval.resolved) {
      const notice = "审批已失效或已被处理，无法继续；任务结果未知，未自动重放。";
      if (attempt) this.store.updateAttempt(attempt.id, { status: "needs_verification", approvalStatus: undefined, completedAt: nowIso, error: notice });
      const updated = this.store.updateRequest(target.id, {
        status: "needs_verification", waitingReason: "approval_stale", error: notice, completedAt: nowIso,
        timings: { completedAt: nowIso }
      })!;
      this.store.appendMessage({ id: randomUUID(), scopeKey: resolved.scopeKey, requestId: target.id, role: "notice", content: notice, retention: "standard", createdAt: nowIso });
      this.store.addActivity({
        id: randomUUID(), scopeKey: resolved.scopeKey, requestId: target.id, kind: "recovery_unknown",
        summary: "审批失效或已处理", detail: { approvalRequestId }, createdAt: nowIso
      });
      await this.releaseWaiters(resolved, target.id, "unknown");
      await this.deliverNotice(runtime, updated, `approval_stale:${approvalRequestId}`, notice, "notice");
      return { ok: false, request: updated, notice, error: "approval_stale" };
    }
    this.store.addActivity({
      id: randomUUID(), scopeKey: resolved.scopeKey, requestId: target.id,
      kind: "approval_resolved", summary: input.decision === "approve" ? "审批已批准" : "审批已拒绝",
      detail: { approvalRequestId, decision: input.decision, resumed: resolvedApproval.resumed }, createdAt: nowIso
    });
    this.store.appendEvent({
      scopeKey: resolved.scopeKey, type: "request_updated", requestId: target.id,
      payload: { approvalRequestId, decision: input.decision, resumed: resolvedApproval.resumed }, createdAt: nowIso
    });
    if (!resolvedApproval.resumed || !resolvedApproval.completion) {
      const notice = "审批已记录，但未找到可恢复的挂起任务；任务结果未知，未自动重放。";
      if (attempt) this.store.updateAttempt(attempt.id, {
        status: "needs_verification", approvalStatus: input.decision === "approve" ? "approved" : "rejected",
        completedAt: nowIso, error: notice
      });
      const updated = this.store.updateRequest(target.id, {
        status: "needs_verification", waitingReason: "approval_not_resumed", error: notice, completedAt: nowIso,
        timings: { completedAt: nowIso }
      })!;
      this.store.appendMessage({ id: randomUUID(), scopeKey: resolved.scopeKey, requestId: target.id, role: "notice", content: notice, retention: "standard", createdAt: nowIso });
      await this.releaseWaiters(resolved, target.id, "unknown");
      await this.deliverNotice(runtime, updated, `approval_not_resumed:${approvalRequestId}`, notice, "notice");
      return { ok: false, request: updated, notice, error: "approval_not_resumed" };
    }
    // Continuation is running; update request state and wait for completion before returning.
    if (attempt) {
      this.store.updateAttempt(attempt.id, {
        status: "running", approvalStatus: input.decision === "approve" ? "approved" : "rejected"
      });
    }
    const updatedForResume = this.store.updateRequest(target.id, { status: "running", waitingReason: undefined, error: undefined })!;
    this.runtimes.set(target.id, runtime);
    const attemptId = attempt?.id ?? randomUUID();
    if (target.status === "waiting_approval") {
      // The resume must revalidate access/model before any summary writes resume.
      this.startLiveReply(updatedForResume, attemptId, runtime);
    }
    const promise = resolvedApproval.completion.then(async (outcome) => {
      await this.finalizeOutcome(target.id, attemptId, session, outcome, runtime);
    }).catch(async (error) => {
      const message = error instanceof Error ? error.message : String(error);
      await this.finalizeOutcome(target.id, attemptId, session, { status: "failed", text: "", error: message, sideEffects: [] }, runtime);
    });
    this.inflight.set(target.id, { attemptId, promise });
    try { await promise; } finally { this.inflight.delete(target.id); }
    const finalRequest = this.store.getRequest(target.id) ?? target;
    return { ok: true, request: finalRequest };
  }

  async waitForRequest(requestId: string, timeoutMs = 5000): Promise<SuperMomoRequest | null> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const request = this.store.getRequest(requestId);
      if (!request) return null;
      const inflight = this.inflight.get(requestId);
      if (!inflight && (terminalStatus(request.status) || request.status === "waiting_approval" || request.status === "needs_clarification")) {
        return request;
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    return this.store.getRequest(requestId);
  }

  async search(input: SuperMomoSearchQuery & { scope: SuperMomoScope }): Promise<SuperMomoSearchResult> {
    await this.ensureReconciled();
    if (input.scope.kind === "bot" && isGroupScope(input.scope)) {
      throw new Error("group_scope_cannot_use_super_momo");
    }
    const resolved = this.resolveScope(input.scope);
    this.assertEnabled(resolved);
    if (resolved.scope.kind === "bot" && !resolved.access.enabled) throw new Error("super_momo_disabled");
    const result = await searchSuperMomo({ ...input, scope: resolved.scope }, {
      store: this.store,
      now: () => this.now(),
      ...(this.deps.resolveScopeContext ? { resolveScopeContext: this.deps.resolveScopeContext } : {}),
      ...(this.deps.searchDeps ?? {})
    });
    // Filter hits against live authorization (revocation hides immediately).
    const hitRequestIds = result.hits.map((hit) => hit.requestId).filter((id): id is string => Boolean(id));
    const requests = new Map(this.store.getRequestsByIds(hitRequestIds, resolved.scopeKey).map((request) => [request.id, request]));
    const visible = result.hits.filter((hit) => {
      if (!resolved.access.agentIds.length && !resolved.access.projectIds.length && resolved.scope.kind === "bot") return false;
      const target = hit.target ?? (hit.requestId ? requests.get(hit.requestId)?.target : undefined);
      if (target && !isTargetAllowed(resolved.access, target)) return false;
      if (hit.kind === "message" && hit.meta?.source === "main" && hit.requestId) {
        const request = requests.get(hit.requestId);
        if (request?.target && !isTargetAllowed(resolved.access, request.target)) return false;
      }
      return true;
    });
    const offset = Math.max(0, Number(input.cursor ?? 0) || 0);
    const limit = Math.max(1, Math.min(100, input.limit ?? 20));
    const page = offset === 0 ? visible.slice(0, limit) : visible.slice(offset, offset + limit);
    return {
      ...result,
      hits: page,
      total: offset === 0 ? visible.length : result.total,
      nextCursor: offset + limit < (offset === 0 ? visible.length : result.total) ? String(offset + limit) : undefined,
      hasMore: offset + limit < (offset === 0 ? visible.length : result.total)
    };
  }

  async memory(scope: SuperMomoScope): Promise<SuperMomoMemoryContext> {
    await this.ensureReconciled();
    const resolved = this.resolveScope(scope);
    this.assertEnabled(resolved);
    return buildMemoryContext({
      scope: resolved.scope,
      scopeKey: resolved.scopeKey,
      access: resolved.access,
      operatorId: resolved.operatorId,
      store: this.store,
      preferenceStore: this.deps.preferences,
      ...(this.deps.listProjects ? { projects: this.deps.listProjects() } : {}),
      ...(this.deps.tasks ? { tasks: this.deps.tasks } : {})
    });
  }

  exportScope(scope: SuperMomoScope): Record<string, unknown> {
    const resolved = this.resolveScope(scope);
    if (resolved.scope.kind === "bot" && (!resolved.access.enabled || resolved.access.bindingError)) {
      throw new Error(resolved.access.bindingError || "super_momo_disabled");
    }
    const data = this.store.exportScope(resolved.scopeKey);
    if (resolved.scope.kind === "app") return data;
    // Only derived records for currently allowed targets may leave the scope.
    const requests = (data.requests as SuperMomoRequest[]).filter((request) => !request.target || isTargetAllowed(resolved.access, request.target));
    const requestIds = new Set(requests.map((request) => request.id));
    const messages = (data.messages as SuperMomoMessage[]).filter((message) => !message.requestId || requestIds.has(message.requestId));
    const attempts = (data.attempts as Array<{ requestId: string }>).filter((attempt) => requestIds.has(attempt.requestId));
    const activities = (data.activities as SuperMomoActivity[]).filter((activity) => !activity.requestId || requestIds.has(activity.requestId));
    return { ...data, requests, messages, attempts, activities };
  }

  deleteScope(scope: SuperMomoScope): { deleted: true; messages: number; requests: number } {
    const resolved = this.resolveScope(scope);
    if (resolved.scope.kind === "bot") {
      const instance = findBotInstance(resolved.settings, resolved.scope.channel, resolved.scope.instanceId);
      if (!instance) throw new Error("instance_not_found");
    }
    return this.store.deleteScope(resolved.scopeKey);
  }

  backup(destination?: string): { path: string } {
    const target = destination ?? path.join(storagePaths.dataDir, "backups", `super-momo-${this.now().toISOString().replace(/[:.]/g, "-")}.sqlite`);
    this.store.backupTo(target);
    return { path: target };
  }

  listBackups(): SuperMomoBackupInfo[] {
    const dir = path.join(storagePaths.dataDir, "backups");
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((file) => file.startsWith("super-momo-") && file.endsWith(".sqlite"))
      .map((file) => {
        const stat = statSync(path.join(dir, file));
        return { file, createdAt: stat.mtime.toISOString(), sizeBytes: stat.size };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  restore(backupPath: string, destination?: string): { restored: true; path: string } {
    const target = destination ?? this.store.dbPath;
    const old = this.storeInstance;
    old?.close();
    const restored = SuperMomoStore.restoreFrom(backupPath, target);
    this.storeInstance = restored;
    this.reconcilePromise = undefined;
    return { restored: true, path: target };
  }

  async ingestChannelInbound(input: {
    scope: Extract<SuperMomoScope, { kind: "bot" }>;
    sourceMessageId: string;
    text: string;
    attachments?: SuperMomoAttachmentRef[];
    adapter: ChannelDeliveryAdapter;
    operatorId?: string;
  }): Promise<SuperMomoSubmitResult> {
    return this.submit({
      scope: input.scope,
      source: input.scope.channel,
      sourceMessageId: input.sourceMessageId,
      text: input.text,
      attachments: input.attachments,
      operatorId: input.operatorId ?? input.scope.senderId
    }, { adapter: input.adapter });
  }

  private async deliverRawNotice(runtime: RequestRuntime, key: string, text: string): Promise<void> {
    const scope = runtime.resolved.scope;
    if (scope.kind !== "bot") return;
    const adapter = runtime.adapter ?? this.scopeAdapters.get(runtime.resolved.scopeKey);
    if (!adapter) return;
    try {
      await adapter.sendText({
        chatId: scope.chatId,
        threadId: scope.threadId,
        text,
        idempotencyKey: `${runtime.resolved.scopeKey}:notice:${key}`
      });
    } catch {
      // Best-effort notice delivery.
    }
  }

  private async deliverNotice(
    runtime: RequestRuntime,
    request: SuperMomoRequest,
    suffix: string,
    content: string,
    kind: "answer" | "notice" | "clarification",
    clarification?: SuperMomoClarification
  ): Promise<void> {
    const scope = runtime.resolved.scope;
    if (scope.kind !== "bot") return;
    const adapter = runtime.adapter ?? this.scopeAdapters.get(runtime.resolved.scopeKey);
    if (!adapter) return;
    const nowIso = this.now().toISOString();
    const idempotencyKey = `${runtime.resolved.scopeKey}:${request.id}:${suffix}`;
    const { delivery, created } = this.store.ensureDelivery({
      id: randomUUID(), scopeKey: runtime.resolved.scopeKey, requestId: request.id,
      channel: scope.channel, chatId: scope.chatId, threadId: scope.threadId,
      idempotencyKey, content, createdAt: nowIso
    });
    if (!created) {
      if (delivery.status === "sent" || delivery.status === "sending" || delivery.status === "unknown") return;
    }
    this.store.updateDelivery(delivery.id, { status: "sending" });
    const liveStateBefore = this.liveStates.get(request.id);
    if (liveStateBefore?.currentWrite) {
      await this.waitLiveWrites(request.id, this.liveTiming.editWaitMs);
    }
    const liveState = this.liveStates.get(request.id);
    const row = this.store.getLiveReply(request.id);
    if (liveState && liveState.currentWrite && !liveState.botBinding && row?.bindingStatus === "sending") {
      // A first staged send is still unresolved after the bounded wait. Keep the
      // terminal content on the state so that if it lands late, that message is
      // immediately repaired instead of leaving a staged summary behind.
      liveState.terminalText = content;
    }
    const stagedBinding = liveState?.botBinding
      ?? (row?.bindingStatus === "bound" && row.platformMessageId
        ? { messageId: row.platformMessageId }
        : undefined);
    const stagedOtherwise = row?.bindingStatus === "unknown"
      || row?.bindingStatus === "verification_needed"
      || (row?.bindingStatus === "failed" && Boolean(row.platformMessageId));
    const replyToMessageId = this.replyToMessageIdFor(request, scope);
    const fallbackText = (() => {
      if (kind === "clarification") return content;
      if (stagedBinding || stagedOtherwise) {
        return `${kind === "answer" ? "正式答案" : "最终状态"}：\n${content}`;
      }
      return content;
    })();
    if (stagedBinding && adapter.canEdit && adapter.editText && kind !== "clarification") {
      const latestState = this.liveStates.get(request.id);
      const messageId = latestState?.botBinding?.messageId ?? stagedBinding.messageId;
      const editInput = {
        chatId: scope.chatId,
        threadId: scope.threadId,
        messageId,
        text: content,
        idempotencyKey: `${idempotencyKey}:edit`
      };
      try {
        let result: ChannelSendResult | void;
        for (let attempt = 0; ; attempt += 1) {
          try {
            result = await adapter.editText(editInput);
            break;
          } catch (error) {
            const err = error as { code?: string; retryAfterMs?: number; message?: string } | null;
            const rateLimited = err?.code === "rate_limited" || typeof err?.retryAfterMs === "number"
              || /rate.?limit|429|too many requests/i.test(err?.message ?? "");
            if (!rateLimited || attempt >= 2) throw error;
            const delay = Math.max(0, Math.min(5000, Number(err?.retryAfterMs ?? this.liveTiming.rateLimitRetryMs) || this.liveTiming.rateLimitRetryMs));
            await new Promise<void>((resolve) => setTimeout(resolve, delay));
          }
        }
        if (result && result.uncertain) {
          this.store.updateDelivery(delivery.id, { status: "unknown", platformMessageId: messageId, error: "delivery_outcome_uncertain" });
          this.store.updateLiveReply(request.id, { bindingStatus: "unknown", status: "unknown" });
          this.store.addActivity({
            id: randomUUID(), scopeKey: runtime.resolved.scopeKey, requestId: request.id,
            kind: "delivery_failed", summary: "渠道回执结果未知", detail: { deliveryId: delivery.id, uncertain: true, edited: true }, createdAt: this.now().toISOString()
          });
          return;
        }
        if (latestState) latestState.terminalText = content;
        this.store.updateDelivery(delivery.id, { status: "sent", platformMessageId: messageId });
        this.store.updateLiveReply(request.id, { status: "closed" });
        this.store.addActivity({
          id: randomUUID(), scopeKey: runtime.resolved.scopeKey, requestId: request.id,
          kind: "delivery_sent", summary: "回执已发送到原聊天", detail: { deliveryId: delivery.id, kind, edited: true }, createdAt: this.now().toISOString()
        });
        return;
      } catch (error) {
        const err = error as { message?: string; uncertain?: boolean } | null;
        if (err?.uncertain) {
          const message = err.message ?? "delivery_outcome_uncertain";
          this.store.updateDelivery(delivery.id, { status: "unknown", platformMessageId: messageId, error: message });
          this.store.updateLiveReply(request.id, { bindingStatus: "unknown", status: "unknown" });
          this.store.addActivity({
            id: randomUUID(), scopeKey: runtime.resolved.scopeKey, requestId: request.id,
            kind: "delivery_failed", summary: "渠道回执结果未知", detail: { deliveryId: delivery.id, error: message, edited: true }, createdAt: this.now().toISOString()
          });
          return;
        }
        // Editing is definitively unavailable for this message: remove the staged
        // label if possible, then send one clearly labeled final answer instead.
        const clearText = "阶段性摘要：\n最终结果见后续消息。";
        try {
          await adapter.editText({
            chatId: scope.chatId,
            threadId: scope.threadId,
            messageId,
            text: clearText,
            idempotencyKey: `${idempotencyKey}:clear`
          });
          if (latestState) latestState.terminalText = clearText;
        } catch {
          // The old message may be gone; fall back to the labeled final answer.
        }
        this.store.updateLiveReply(request.id, { bindingStatus: "failed" });
      }
    }
    try {
      const input = {
        chatId: scope.chatId,
        threadId: scope.threadId,
        ...(replyToMessageId ? { replyToMessageId } : {}),
        text: fallbackText,
        idempotencyKey
      };
      const result = kind === "clarification" && clarification && adapter.sendClarification
        ? await adapter.sendClarification({ ...input, clarification })
        : await adapter.sendText(input);
      if (result && result.uncertain) {
        this.store.updateDelivery(delivery.id, { status: "unknown", platformMessageId: result.messageId, error: "delivery_outcome_uncertain" });
        this.store.addActivity({
          id: randomUUID(), scopeKey: runtime.resolved.scopeKey, requestId: request.id,
          kind: "delivery_failed", summary: "渠道回执结果未知", detail: { deliveryId: delivery.id, uncertain: true }, createdAt: this.now().toISOString()
        });
        return;
      }
      this.store.updateDelivery(delivery.id, { status: "sent", platformMessageId: result?.messageId });
      this.store.addActivity({
        id: randomUUID(), scopeKey: runtime.resolved.scopeKey, requestId: request.id,
        kind: "delivery_sent", summary: "回执已发送到原聊天", detail: { deliveryId: delivery.id, kind }, createdAt: this.now().toISOString()
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const uncertain = Boolean((error as { uncertain?: boolean } | null)?.uncertain);
      this.store.updateDelivery(delivery.id, { status: uncertain ? "unknown" : "failed", error: message });
      this.store.addActivity({
        id: randomUUID(), scopeKey: runtime.resolved.scopeKey, requestId: request.id,
        kind: "delivery_failed", summary: uncertain ? "渠道回执结果未知" : "渠道回执发送失败",
        detail: { deliveryId: delivery.id, error: message }, createdAt: this.now().toISOString()
      });
    }
  }
}

let sharedService: SuperMomoService | undefined;

export function getSuperMomoService(): SuperMomoService {
  if (!sharedService) sharedService = new SuperMomoService();
  return sharedService;
}

export function setSuperMomoServiceForTests(service: SuperMomoService | undefined): void {
  sharedService = service;
}
