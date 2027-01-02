/**
 * Shared contracts for 超级入口 V1 (issue #70).
 *
 * The entry service owns request association/routing, execution adapter,
 * history query, presentation projection and its independent SQLite store.
 * These types are the single wire/presentation contract between the server
 * module and the Desktop client (and the simulated channel adapters).
 */

export type SuperMomoScope =
  | { kind: "app"; operatorId: string; workspaceId: string; timezone?: string }
  | {
      kind: "bot";
      channel: string;
      instanceId: string;
      chatId: string;
      threadId?: string;
      senderId?: string;
      /** True for group chats; group scopes cannot search or DM. */
      isGroup?: boolean;
      /** Stable per-workspace owner namespace used for scoped defaults. */
      workspaceId?: string;
      operatorId?: string;
      timezone?: string;
    };

export type SuperMomoTarget =
  | { kind: "agent"; agentId: string }
  | { kind: "project"; projectId: string };

export type SuperMomoRouteKind =
  | "agent"
  | "project"
  | "default_agent"
  | "clarify"
  | "reject";

export type SuperMomoRequestStatus =
  | "queued"
  | "running"
  | "waiting_approval"
  | "needs_clarification"
  | "completed"
  | "failed"
  | "cancelled"
  | "needs_verification";

export type SuperMomoMessageRole = "user" | "assistant" | "notice" | "clarification";

export type SuperMomoDeliveryStatus = "pending" | "sending" | "sent" | "failed" | "unknown";

/** Request-level action decided by the deterministic routing engine. */
export type SuperMomoAction =
  | "start"
  | "independent"
  | "steer"
  | "supplement"
  | "query"
  | "correct"
  | "new_session"
  | "clarify"
  | "reject";

export interface SuperMomoRequestInput {
  scope: SuperMomoScope;
  /** Stable inbound identifier used for idempotent dedupe (channel message id, or desktop message id). */
  sourceMessageId?: string;
  source?: "desktop" | "telegram" | "feishu" | "weixin" | "qq" | "web" | string;
  text: string;
  attachments?: SuperMomoAttachmentRef[];
  /** Explicit target requested by the user ("用 X Agent" / "打开 Y 项目"). */
  explicitTarget?: SuperMomoTarget;
  /** Explicit session reuse / new session phrase. */
  explicitSession?: string;
  /** Explicit conversation/session reference when the caller already selected one (Desktop). */
  explicitConversationId?: string;
  /** Explicit task/execution reference. */
  explicitTaskId?: string;
  /** The request selected for correction in the current scope. */
  correctionOfRequestId?: string;
  /** Explicit clarification id (disambiguates option ids across multiple pending clarifications). */
  clarificationId?: string;
  /** Explicit clarification option id. */
  clarificationOptionId?: string;
  /** Only allowed when the inbound scope is a trusted API caller acting for the owner. */
  timezone?: string;
  /** Who sent the request; used for clarification binding and group-chat restrictions. */
  operatorId?: string;
  /** Client-side optional correlation id. */
  clientRequestId?: string;
}

export interface SuperMomoAttachmentRef {
  kind: "attachment" | "artifact" | "file";
  id: string;
  name?: string;
  mediaType?: string;
  sizeBytes?: number;
  /** Controlled reference only; never inline raw file bytes in the entry DB. */
  ref?: string;
}

export interface SuperMomoConversationRef {
  kind: "agent" | "project";
  agentId?: string;
  sessionId?: string;
  projectId?: string;
  conversationId?: string;
}

export interface SuperMomoTargetResolution {
  kind: SuperMomoRouteKind;
  target?: SuperMomoTarget;
  agentId?: string;
  projectId?: string;
  /** Reuse an existing session when explicit or history-linked. */
  session?: SuperMomoConversationRef;
  newSession?: boolean;
  /** Cross-project follow-up that must start a new linked session with minimal approved summary. */
  linkedFromSessionId?: string;
  /** User-visible reason for every non-trivial decision (especially waiting / clarification / rejection). */
  reason?: string;
  /** Why the request cannot start yet. */
  blockedReason?: string;
}

export const SUPER_MOMO_CONTINUE_DEFAULT_OPTION = "continue_default";

export interface SuperMomoClarificationOption {
  id: string;
  label: string;
  description?: string;
  target?: SuperMomoTarget;
  session?: SuperMomoConversationRef;
  sessionTitle?: string;
  sessionUpdatedAt?: string;
  action?: SuperMomoAction;
}

export interface SuperMomoClarification {
  id: string;
  scopeKey: string;
  requestId: string;
  operatorId: string;
  prompt: string;
  options: SuperMomoClarificationOption[];
  selectedOptionId?: string;
  status: "pending" | "selected" | "cancelled" | "expired" | "invalid";
  expiresAt: string;
  createdAt: string;
  resolvedAt?: string;
  /** Immutable snapshot of candidates at creation time; revalidated on selection. */
  candidateTargets: SuperMomoTarget[];
}

export type SuperMomoActivityKind =
  | "request_routed"
  | "request_merged"
  | "request_steered"
  | "request_dispatched"
  | "request_completed"
  | "request_failed"
  | "request_cancelled"
  | "approval_requested"
  | "approval_resolved"
  | "delivery_sent"
  | "delivery_failed"
  | "correction_started"
  | "recovery_verified"
  | "recovery_unknown";

export interface SuperMomoActivity {
  id: string;
  scopeKey: string;
  requestId?: string;
  conversationId?: string;
  kind: SuperMomoActivityKind;
  summary: string;
  detail?: Record<string, unknown>;
  createdAt: string;
}

export interface SuperMomoDelivery {
  id: string;
  scopeKey: string;
  requestId: string;
  channel: string;
  chatId: string;
  threadId?: string;
  status: SuperMomoDeliveryStatus;
  /** Stable idempotency key per source request/attempt/segment. */
  idempotencyKey: string;
  content: string;
  platformMessageId?: string;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SuperMomoAttempt {
  id: string;
  requestId: string;
  conversationId?: string;
  sessionId?: string;
  target?: SuperMomoTarget;
  runId?: string;
  status: "running" | "waiting_approval" | "completed" | "failed" | "cancelled" | "needs_verification";
  approvalRequestId?: string;
  approvalStatus?: "pending" | "approved" | "rejected";
  startedAt: string;
  updatedAt: string;
  completedAt?: string;
  error?: string;
  /** Serialized references to owned side effects for correction checks. */
  sideEffects?: Array<{ kind: string; id?: string; target?: string; status?: "planned" | "started" | "completed" | "unknown" }>;
}

export interface SuperMomoRequestTimings {
  /** When the inbound message was committed (request_created). */
  receivedAt: string;
  /** When routing for this request settled on an action/target. */
  routedAt?: string;
  /** When execution actually started. */
  startedAt?: string;
  /** When the first real model content arrived (receipt notices never count). */
  firstContentAt?: string;
  /** First published progress (App preview or channel send acknowledged), excluding typing. */
  firstProgressAt?: string;
  /**
   * First substantive content the user can act on: a verified finding in a
   * progress update, a staged live summary, model body text, or the final answer.
   * Concrete action hints, tool counts, queueing and typing indicators do not count.
   */
  firstUsefulAt?: string;
  /**
   * First check completed with no publishable step, finding, summary or body.
   * Keeps silent tasks visible in latency metrics instead of dropping them.
   */
  noUsefulFeedbackAt?: string;
  completedAt?: string;
  routeMs?: number;
  modelCalls?: number;
  modelMs?: number;
  /** True when dispatching this request created a brand-new execution session. */
  sessionCreated?: boolean;
  /** When final delivery started after generation finished (ISO timestamp). */
  deliveryStartedAt?: string;
  /** When the channel confirmed the final delivery (ISO timestamp). */
  deliveredAt?: string;
  /** Time from generation completion to channel confirmation, if delivered. */
  generationToDeliveryMs?: number;
  /** Total wall time of the final channel delivery, including business retries and queue wait. */
  deliveryMs?: number;
  /** Sum of measured channel adapter call durations (excludes business retry sleeps). */
  channelSendMs?: number;
  /** Number of channel adapter call attempts made for the final delivery. */
  deliveryAttempts?: number;
  /** Extra channel attempts beyond the first (business-level retries such as rate limits). */
  deliveryRetries?: number;
  /** Outbox-level attempts reported by the channel transport, including transport retries. */
  outboxAttempts?: number;
  /** Time spent waiting in the channel outbox queue before the successful send. */
  outboxQueuedMs?: number;
  /** Time spent inside the successful outbox transport send call. */
  outboxSendMs?: number;
  /** Wall time from outbox enqueue commit to successful delivery, including retry waits. */
  outboxTotalMs?: number;
}

export interface SuperMomoRequest {
  id: string;
  scopeKey: string;
  sourceMessageId?: string;
  source?: string;
  operatorId: string;
  text: string;
  attachments?: SuperMomoAttachmentRef[];
  action: SuperMomoAction;
  routeKind: SuperMomoRouteKind;
  target?: SuperMomoTarget;
  status: SuperMomoRequestStatus;
  conversationId?: string;
  sessionId?: string;
  agentId?: string;
  projectId?: string;
  /** Request this request merges into (supplement/steer) or corrects. */
  parentRequestId?: string;
  /** True when this request started a new independent session. */
  independent?: boolean;
  waitingReason?: string;
  error?: string;
  clarificationId?: string;
  approvalRequestId?: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
  firstSendSeq: number;
  /** Presentation-only streaming text for the current attempt. */
  streamingText?: string;
  /** Staged live summary. Kept after it goes stale so routing can use it; only non-stale summaries are presented. */
  liveSummary?: string;
  /** True when a retained summary is no longer the current live display and is used only for routing. */
  liveSummaryStale?: boolean;
  /** Stage timestamps and routing metrics recorded per request. */
  timings?: SuperMomoRequestTimings;
}

export interface SuperMomoMessage {
  id: string;
  scopeKey: string;
  requestId?: string;
  conversationId?: string;
  role: SuperMomoMessageRole;
  content: string;
  attachments?: SuperMomoAttachmentRef[];
  retention: "standard" | "no_memory" | "not_searchable" | "turn_only";
  createdAt: string;
  /** Set when the assistant answer was interrupted/partial. */
  incomplete?: boolean;
}

export interface SuperMomoTopic {
  id: string;
  scopeKey: string;
  title: string;
  summary?: string;
  conversationRef?: SuperMomoConversationRef;
  lastActivityAt: string;
  lastRemovedAt?: string;
}

export interface SuperMomoFocusState {
  /** Ordered recent distinct sessions (latest first), max 10. */
  recentSessions: SuperMomoConversationRef[];
  current?: SuperMomoConversationRef;
  /** Last committed event sequence; client cursors below this can reattach. */
  lastCommittedSeq: number;
  /** First-send sequence of the most recently committed focus request. */
  lastFocusRequestSeq?: number;
  updatedAt: string;
}

export interface SuperMomoActiveSessionView {
  /** Owning scope when a view aggregates desktop and channel scopes. */
  scopeKey?: string;
  conversationRef: SuperMomoConversationRef;
  agentId?: string;
  projectId?: string;
  title?: string;
  status: "idle" | "running" | "waiting_approval" | "needs_verification";
  requestIds: string[];
  unreadRequestIds: string[];
  lastActivityAt: string;
}

/** One aggregated SuperMomo conversation: an app thread or one bot/chat scope. */
export interface SuperMomoConversationSummary {
  scopeKey: string;
  kind: "app" | "bot";
  /** "desktop" for the app conversation, otherwise the channel id. */
  source: string;
  channel?: string;
  instanceId?: string;
  /** Live channel instance name; falls back to the id when the instance is gone. */
  instanceName?: string;
  chatId?: string;
  /** Latest user turn text. */
  title: string;
  /** Latest assistant reply preview. */
  preview?: string;
  createdAt: string;
  updatedAt: string;
  requestCount: number;
  status: SuperMomoRequestStatus;
  active: boolean;
}

export interface SuperMomoRequestGroup {
  /** First request in the group (by firstSendSeq). */
  request: SuperMomoRequest;
  supplements: SuperMomoRequest[];
  corrections?: SuperMomoRequestGroup[];
  messages: SuperMomoMessage[];
  attempts: SuperMomoAttempt[];
  clarification?: SuperMomoClarification;
  pendingApproval?: { requestId: string; summary?: string; decisionStillValid: boolean };
  firstSendSeq: number;
}

export interface SuperMomoStateView {
  scope: SuperMomoScope;
  focus: SuperMomoFocusState;
  activeSessions: SuperMomoActiveSessionView[];
  requests: SuperMomoRequest[];
  clarifications: SuperMomoClarification[];
  /** Cursor for reconnecting to the event stream. */
  cursor: number;
}

export interface SuperMomoPage {
  items: SuperMomoRequestGroup[];
  /** Previously loaded groups refreshed independently of the page cursor. */
  watchedItems?: SuperMomoRequestGroup[];
  nextCursor?: string;
  hasMore: boolean;
}

export interface SuperMomoEvent {
  seq: number;
  scopeKey: string;
  type:
    | "request_created"
    | "request_updated"
    | "request_delta"
    | "request_summary"
    | "request_completed"
    | "clarification_created"
    | "clarification_resolved"
    | "message_created"
    | "approval_requested"
    | "notice";
  requestId?: string;
  conversationId?: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface SuperMomoProjectProfile {
  projectId: string;
  description: string;
  aliases: string[];
  updatedAt: string;
}

export interface SuperMomoBackupInfo {
  file: string;
  createdAt: string;
  sizeBytes: number;
}

export interface SuperMomoAgentRoutingProfile {
  name: string;
  description: string;
  useWhen: string;
  avoidWhen: string;
  updatedAt: string;
}

export interface SuperMomoAgentRoutingOption {
  id: string;
  name: string;
  description?: string;
  routingProfile?: SuperMomoAgentRoutingProfile;
}

export interface SuperMomoAppRoutingConfig {
  confirmedAgentIds: string[] | null;
  recommendedAgentIds: string[];
  eligibleAgents: SuperMomoAgentRoutingOption[];
}

export interface SuperMomoConfigView {
  appRouting?: SuperMomoAppRoutingConfig;
  scope: SuperMomoScope;
  allowed: {
    enabled: boolean;
    agentIds: string[];
    projectIds: string[];
    defaultAgentId?: string;
    /** Set when the bound Agent is missing/disabled or config is inconsistent. */
    bindingError?: string;
  };
  projects: Array<{ id: string; name: string; description: string; aliases: string[]; routingProfile?: SuperMomoAgentRoutingProfile }>;
  agents: SuperMomoAgentRoutingOption[];
  liveReply?: SuperMomoLiveReplyConfig;
}

export interface SuperMomoLiveReplyConfig {
  enabled: boolean;
  modelKey: string;
  modelLabel?: string;
  modelConfigured: boolean;
  thinkingOffSupported: boolean;
  reason?: "disabled" | "missing_model" | "model_unavailable" | "missing_credential" | "thinking_off_unsupported";
}

export interface SuperMomoSearchQuery {
  scope: SuperMomoScope;
  query?: string;
  from?: string;
  to?: string;
  timezone?: string;
  /** "yesterday" resolves local midnight-to-midnight half-open interval in the scope timezone. */
  day?: "today" | "yesterday";
  type?: "message" | "task" | "approval" | "artifact" | "request" | "all";
  target?: SuperMomoTarget;
  /** Default only searches the super-momo mainland dialog; explicit source adds ordinary search. */
  source?: "main" | "ordinary" | "all";
  taskId?: string;
  artifactId?: string;
  limit?: number;
  cursor?: string;
}

export interface SuperMomoSearchHit {
  id: string;
  kind: "message" | "task" | "approval" | "artifact" | "request";
  requestId?: string;
  conversationId?: string;
  title?: string;
  snippet: string;
  createdAt: string;
  target?: SuperMomoTarget;
  meta?: Record<string, unknown>;
}

export interface SuperMomoSearchResult {
  hits: SuperMomoSearchHit[];
  total: number;
  from?: string;
  to?: string;
  /** T5/T6/T7 answers backed by events; unknown facts are explicitly marked. */
  summary?: {
    kind: "task_progress" | "completion" | "history";
    text: string;
    evidenceRequestIds: string[];
    unknown?: boolean;
  };
  nextCursor?: string;
  hasMore: boolean;
}

export interface SuperMomoMemoryContext {
  shortTerm: SuperMomoMessage[];
  workingMemory: {
    projects: Array<{ id: string; name: string }>;
    topics: SuperMomoTopic[];
    activeTasks: Array<{ id: string; title: string; status: string; requestId?: string }>;
    pendingApprovals: Array<{ requestId: string; requestIdLabel?: string; summary?: string }>;
    recentDeliveries: SuperMomoDelivery[];
  };
  longTerm: Array<{ id: string; content: string; confirmed: boolean; scope?: string }>;
}

/** Phase 0 contract examples shared by tests and the channel adapter contract. */
export interface SuperMomoContractExample {
  name: string;
  inbound: SuperMomoRequestInput;
  expected: {
    action: SuperMomoAction;
    status: SuperMomoRequestStatus;
    routeKind?: SuperMomoRouteKind;
    reason?: string;
    mergesIntoRequestId?: boolean;
    notice?: string;
  };
}

export const SUPER_MOMO_CONTRACT_EXAMPLES: SuperMomoContractExample[] = [
  {
    name: "supplement_merges_before_start",
    inbound: { scope: { kind: "app", operatorId: "owner", workspaceId: "default" }, sourceMessageId: "m-1", text: "查一下明天上海天气" },
    expected: { action: "start", status: "queued", routeKind: "default_agent" }
  },
  {
    name: "supplement_waiting_request",
    inbound: { scope: { kind: "app", operatorId: "owner", workspaceId: "default" }, sourceMessageId: "m-2", text: "等等，只看浦东" },
    expected: { action: "supplement", status: "queued", reason: "merges_into_pending_request" }
  },
  {
    name: "independent_second_task_parallel",
    inbound: { scope: { kind: "app", operatorId: "owner", workspaceId: "default" }, sourceMessageId: "m-3", text: "新开一个任务：整理项目 README" },
    expected: { action: "independent", status: "queued", reason: "independent_request" }
  },
  {
    name: "reject_private_ref_without_project",
    inbound: { scope: { kind: "bot", channel: "telegram", instanceId: "bot-1", chatId: "c-1", senderId: "u-1" }, sourceMessageId: "m-4", text: "打开那个私有项目的文件" },
    expected: { action: "clarify", status: "needs_clarification", routeKind: "clarify", reason: "private_project_requires_authorized_target" }
  },
  {
    name: "unknown_result_after_restart",
    inbound: { scope: { kind: "app", operatorId: "owner", workspaceId: "default" }, sourceMessageId: "m-5", text: "刚才那个任务处理完了吗？" },
    expected: { action: "query", status: "needs_verification", reason: "unknown_execution_result" }
  }
];
