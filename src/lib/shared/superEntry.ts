/**
 * Shared contracts for 超级入口 V1 (issue #70).
 *
 * The entry service owns request association/routing, execution adapter,
 * history query, presentation projection and its independent SQLite store.
 * These types are the single wire/presentation contract between the server
 * module and the Desktop client (and the simulated channel adapters).
 */

export type SuperEntryScope =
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

export type SuperEntryTarget =
  | { kind: "agent"; agentId: string }
  | { kind: "project"; projectId: string };

export type SuperEntryRouteKind =
  | "agent"
  | "project"
  | "default_agent"
  | "clarify"
  | "reject";

export type SuperEntryRequestStatus =
  | "queued"
  | "running"
  | "waiting_approval"
  | "needs_clarification"
  | "completed"
  | "failed"
  | "cancelled"
  | "needs_verification";

export type SuperEntryMessageRole = "user" | "assistant" | "notice" | "clarification";

export type SuperEntryDeliveryStatus = "pending" | "sending" | "sent" | "failed" | "unknown";

/** Request-level action decided by the deterministic routing engine. */
export type SuperEntryAction =
  | "start"
  | "independent"
  | "steer"
  | "supplement"
  | "query"
  | "correct"
  | "new_session"
  | "clarify"
  | "reject";

export interface SuperEntryRequestInput {
  scope: SuperEntryScope;
  /** Stable inbound identifier used for idempotent dedupe (channel message id, or desktop message id). */
  sourceMessageId?: string;
  source?: "desktop" | "telegram" | "feishu" | "weixin" | "qq" | "web" | string;
  text: string;
  attachments?: SuperEntryAttachmentRef[];
  /** Explicit target requested by the user ("用 X Agent" / "打开 Y 项目"). */
  explicitTarget?: SuperEntryTarget;
  /** Explicit session reuse / new session phrase. */
  explicitSession?: string;
  /** Explicit conversation/session reference when the caller already selected one (Desktop). */
  explicitConversationId?: string;
  /** Explicit task/execution reference. */
  explicitTaskId?: string;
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

export interface SuperEntryAttachmentRef {
  kind: "attachment" | "artifact" | "file";
  id: string;
  name?: string;
  mediaType?: string;
  sizeBytes?: number;
  /** Controlled reference only; never inline raw file bytes in the entry DB. */
  ref?: string;
}

export interface SuperEntryConversationRef {
  kind: "agent" | "project";
  agentId?: string;
  sessionId?: string;
  projectId?: string;
  conversationId?: string;
}

export interface SuperEntryTargetResolution {
  kind: SuperEntryRouteKind;
  target?: SuperEntryTarget;
  agentId?: string;
  projectId?: string;
  /** Reuse an existing session when explicit or history-linked. */
  session?: SuperEntryConversationRef;
  newSession?: boolean;
  /** Cross-project follow-up that must start a new linked session with minimal approved summary. */
  linkedFromSessionId?: string;
  /** User-visible reason for every non-trivial decision (especially waiting / clarification / rejection). */
  reason?: string;
  /** Why the request cannot start yet. */
  blockedReason?: string;
}

export interface SuperEntryClarificationOption {
  id: string;
  label: string;
  description?: string;
  target?: SuperEntryTarget;
  session?: SuperEntryConversationRef;
  action?: SuperEntryAction;
}

export interface SuperEntryClarification {
  id: string;
  scopeKey: string;
  requestId: string;
  operatorId: string;
  prompt: string;
  options: SuperEntryClarificationOption[];
  selectedOptionId?: string;
  status: "pending" | "selected" | "cancelled" | "expired" | "invalid";
  expiresAt: string;
  createdAt: string;
  resolvedAt?: string;
  /** Immutable snapshot of candidates at creation time; revalidated on selection. */
  candidateTargets: SuperEntryTarget[];
}

export type SuperEntryActivityKind =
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

export interface SuperEntryActivity {
  id: string;
  scopeKey: string;
  requestId?: string;
  conversationId?: string;
  kind: SuperEntryActivityKind;
  summary: string;
  detail?: Record<string, unknown>;
  createdAt: string;
}

export interface SuperEntryDelivery {
  id: string;
  scopeKey: string;
  requestId: string;
  channel: string;
  chatId: string;
  threadId?: string;
  status: SuperEntryDeliveryStatus;
  /** Stable idempotency key per source request/attempt/segment. */
  idempotencyKey: string;
  content: string;
  platformMessageId?: string;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SuperEntryAttempt {
  id: string;
  requestId: string;
  conversationId?: string;
  sessionId?: string;
  target?: SuperEntryTarget;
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

export interface SuperEntryRequest {
  id: string;
  scopeKey: string;
  sourceMessageId?: string;
  source?: string;
  operatorId: string;
  text: string;
  attachments?: SuperEntryAttachmentRef[];
  action: SuperEntryAction;
  routeKind: SuperEntryRouteKind;
  target?: SuperEntryTarget;
  status: SuperEntryRequestStatus;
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
}

export interface SuperEntryMessage {
  id: string;
  scopeKey: string;
  requestId?: string;
  conversationId?: string;
  role: SuperEntryMessageRole;
  content: string;
  attachments?: SuperEntryAttachmentRef[];
  retention: "standard" | "no_memory" | "not_searchable" | "turn_only";
  createdAt: string;
  /** Set when the assistant answer was interrupted/partial. */
  incomplete?: boolean;
}

export interface SuperEntryTopic {
  id: string;
  scopeKey: string;
  title: string;
  summary?: string;
  conversationRef?: SuperEntryConversationRef;
  lastActivityAt: string;
  lastRemovedAt?: string;
}

export interface SuperEntryFocusState {
  /** Ordered recent distinct sessions (latest first), max 10. */
  recentSessions: SuperEntryConversationRef[];
  current?: SuperEntryConversationRef;
  /** Last committed event sequence; client cursors below this can reattach. */
  lastCommittedSeq: number;
  updatedAt: string;
}

export interface SuperEntryActiveSessionView {
  conversationRef: SuperEntryConversationRef;
  agentId?: string;
  projectId?: string;
  title?: string;
  status: "idle" | "running" | "waiting_approval" | "needs_verification";
  requestIds: string[];
  unreadRequestIds: string[];
  lastActivityAt: string;
}

export interface SuperEntryRequestGroup {
  /** First request in the group (by firstSendSeq). */
  request: SuperEntryRequest;
  supplements: SuperEntryRequest[];
  messages: SuperEntryMessage[];
  attempts: SuperEntryAttempt[];
  clarification?: SuperEntryClarification;
  pendingApproval?: { requestId: string; summary?: string; decisionStillValid: boolean };
  firstSendSeq: number;
}

export interface SuperEntryStateView {
  scope: SuperEntryScope;
  focus: SuperEntryFocusState;
  activeSessions: SuperEntryActiveSessionView[];
  requests: SuperEntryRequest[];
  clarifications: SuperEntryClarification[];
  /** Cursor for reconnecting to the event stream. */
  cursor: number;
}

export interface SuperEntryPage {
  items: SuperEntryRequestGroup[];
  nextCursor?: string;
  hasMore: boolean;
}

export interface SuperEntryEvent {
  seq: number;
  scopeKey: string;
  type:
    | "request_created"
    | "request_updated"
    | "request_delta"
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

export interface SuperEntryProjectProfile {
  projectId: string;
  description: string;
  aliases: string[];
  updatedAt: string;
}

export interface SuperEntryConfigView {
  scope: SuperEntryScope;
  allowed: {
    enabled: boolean;
    agentIds: string[];
    projectIds: string[];
    defaultAgentId?: string;
    /** Set when the bound Agent is missing/disabled or config is inconsistent. */
    bindingError?: string;
  };
  projects: Array<{ id: string; name: string; description: string; aliases: string[] }>;
  agents: Array<{ id: string; name: string; description?: string }>;
}

export interface SuperEntrySearchQuery {
  scope: SuperEntryScope;
  query?: string;
  from?: string;
  to?: string;
  timezone?: string;
  /** "yesterday" resolves local midnight-to-midnight half-open interval in the scope timezone. */
  day?: "today" | "yesterday";
  type?: "message" | "task" | "approval" | "artifact" | "request" | "all";
  target?: SuperEntryTarget;
  /** Default only searches the super-entry mainland dialog; explicit source adds ordinary search. */
  source?: "main" | "ordinary" | "all";
  taskId?: string;
  artifactId?: string;
  limit?: number;
  cursor?: string;
}

export interface SuperEntrySearchHit {
  id: string;
  kind: "message" | "task" | "approval" | "artifact" | "request";
  requestId?: string;
  conversationId?: string;
  title?: string;
  snippet: string;
  createdAt: string;
  target?: SuperEntryTarget;
  meta?: Record<string, unknown>;
}

export interface SuperEntrySearchResult {
  hits: SuperEntrySearchHit[];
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

export interface SuperEntryMemoryContext {
  shortTerm: SuperEntryMessage[];
  workingMemory: {
    projects: Array<{ id: string; name: string }>;
    topics: SuperEntryTopic[];
    activeTasks: Array<{ id: string; title: string; status: string; requestId?: string }>;
    pendingApprovals: Array<{ requestId: string; requestIdLabel?: string; summary?: string }>;
    recentDeliveries: SuperEntryDelivery[];
  };
  longTerm: Array<{ id: string; content: string; confirmed: boolean; scope?: string }>;
}

/** Phase 0 contract examples shared by tests and the channel adapter contract. */
export interface SuperEntryContractExample {
  name: string;
  inbound: SuperEntryRequestInput;
  expected: {
    action: SuperEntryAction;
    status: SuperEntryRequestStatus;
    routeKind?: SuperEntryRouteKind;
    reason?: string;
    mergesIntoRequestId?: boolean;
    notice?: string;
  };
}

export const SUPER_ENTRY_CONTRACT_EXAMPLES: SuperEntryContractExample[] = [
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
