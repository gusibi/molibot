export interface MemoryScope {
  channel: string;
  externalUserId: string;
  botId?: string;
  agentId?: string;
  ownerId?: string;
  projectId?: string;
  conversationId?: string;
  shareOwner?: boolean;
}

export type MemoryLayer = "long_term" | "daily";
export type MemorySearchMode = "keyword" | "recent" | "hybrid";
export type MemoryDomain = "owner" | "project" | "agent_self" | "content";
export type MemorySemanticType = "user_preference" | "user_fact" | "skill" | "event" | "task" | "world_knowledge" | "topic";
export type MemoryNodeKind = "atomic" | "topic";
export type MemoryVerificationStatus = "unverified" | "confirmed" | "disputed";
export type MemoryNamespace = `owner:${string}` | `chat:${string}:${string}:${string}` | `project:${string}:${string}` | `agent:${string}` | `content:${string}`;
export type MemoryState = "active" | "disputed" | "dormant" | "archived";
export type MemoryMutableState = Exclude<MemoryState, "archived">;

export interface MemoryAccessScope extends MemoryScope {
  authorizedNamespaces: MemoryNamespace[];
}

export interface MemoryOrigin {
  botId?: string;
  channel?: string;
  externalUserId?: string;
  projectId?: string;
  conversationId?: string;
}

export interface MemorySourceRef {
  channel: string;
  sessionId: string;
  conversationMessageId: string;
  platformMessageId?: string;
  observedAt?: string;
}

export interface MemorySkillDraftSuggestion {
  description: string;
  inputs: string[];
  outputs: string[];
  boundaries: string[];
  successfulExecutionCount: number;
}

export interface MemoryRecord {
  id: string;
  hasEmbedding?: boolean;
  channel: string;
  externalUserId: string;
  title?: string;
  content: string;
  detail?: string;
  nodeKind?: MemoryNodeKind;
  verificationStatus?: MemoryVerificationStatus;
  evidenceSummary?: string;
  links?: string[];
  lastDreamedAt?: string;
  tags: string[];
  layer: MemoryLayer;
  namespace?: MemoryNamespace;
  domain?: MemoryDomain;
  type?: MemorySemanticType;
  subject?: string;
  path?: string;
  state: MemoryState;
  version: number;
  supersedes?: string;
  lowConfidencePath?: boolean;
  confidence?: number;
  importance?: number;
  utility?: number;
  accessCount: number;
  lastAccessedAt?: string;
  injectionCount: number;
  lastInjectedAt?: string;
  reason?: string;
  sources?: MemorySourceRef[];
  pinned?: boolean;
  allowInjection?: boolean;
  privacySuppressed?: boolean;
  suppressionKey?: string;
  origin?: MemoryOrigin;
  factKey?: string;
  hasConflict?: boolean;
  sourceSessionId?: string;
  expiresAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MemoryAddInput {
  content: string;
  title?: string;
  detail?: string;
  nodeKind?: MemoryNodeKind;
  verificationStatus?: MemoryVerificationStatus;
  evidenceSummary?: string;
  links?: string[];
  tags?: string[];
  layer?: MemoryLayer;
  sourceSessionId?: string;
  expiresAt?: string;
  namespace?: MemoryNamespace;
  domain?: MemoryDomain;
  type?: MemorySemanticType;
  subject?: string;
  confidence?: number;
  reason?: string;
  sources?: MemorySourceRef[];
  pinned?: boolean;
  allowInjection?: boolean;
}

export type MemoryCandidateStatus = "pending" | "confirmed" | "kept" | "ignored" | "edited-then-confirmed";

export interface MemoryCandidate {
  id: string;
  fingerprint: string;
  runKey?: string;
  namespace: MemoryNamespace;
  domain: MemoryDomain;
  type: MemorySemanticType;
  subject: string;
  path: string;
  value: string;
  confidence: number;
  reason: string;
  sources: MemorySourceRef[];
  layer: MemoryLayer;
  expiresAt?: string;
  pinned?: boolean;
  supersedesMemoryId?: string;
  disputesMemoryId?: string;
  occurrenceCount?: number;
  evidenceDates?: string[];
  possibleRelations?: Array<{ candidateId: string; kind: "possible_duplicate" | "possible_conflict" }>;
  skillDraftSuggestion?: MemorySkillDraftSuggestion;
  status: MemoryCandidateStatus;
  confirmedMemoryId?: string;
  createdAt: string;
  updatedAt: string;
}

export type MemoryCandidateCreateInput = Omit<MemoryCandidate, "id" | "fingerprint" | "status" | "confirmedMemoryId" | "createdAt" | "updatedAt"> & { fingerprint?: string };
export type MemoryCandidateEdit = Partial<Pick<MemoryCandidate, "namespace" | "domain" | "type" | "subject" | "value" | "confidence" | "reason" | "sources" | "layer" | "expiresAt" | "pinned" | "supersedesMemoryId" | "disputesMemoryId">>;

export interface MemoryUpdateInput {
  content?: string;
  title?: string;
  detail?: string;
  verificationStatus?: MemoryVerificationStatus;
  evidenceSummary?: string;
  links?: string[];
  lastDreamedAt?: string;
  tags?: string[];
  expiresAt?: string | null;
  pinned?: boolean;
  allowInjection?: boolean;
  state?: MemoryMutableState;
  confidence?: number;
  utility?: number;
  /** Governance-only: ordinary edit surfaces must not expose this field. */
  privacySuppressed?: boolean;
  /** Governance-only deterministic key retained independently of record lifecycle. */
  suppressionKey?: string | null;
}

export interface MemorySearchInput {
  query: string;
  limit?: number;
  mode?: MemorySearchMode;
  embeddingTimeoutMs?: number;
}

export interface MemoryPromptSnapshot {
  createdAt: string;
  scope: MemoryScope;
  query: string;
  fingerprint: string;
  promptText: string;
  longTerm: MemoryRecord[];
  daily: MemoryRecord[];
  selected: MemoryRecord[];
  profile?: MemoryProfileTurnSnapshot;
}

export interface MemoryProfileTurnSnapshot {
  version: 1;
  baseFingerprint: string;
  baseItems: MemoryInjectionItem[];
  revokedMemoryIds: string[];
  effectiveItems: MemoryInjectionItem[];
}

export interface MemoryInjectionItem {
  memoryId: string;
  order: number;
  /** Exact numbered line serialized into the model context. */
  promptText: string;
  /** Citation short id (M1, M2, …) assigned at injection time. */
  shortId?: string;
  source: "profile" | "retrieved";
  namespace?: MemoryNamespace;
  domain?: MemoryDomain;
  snapshot: {
    displayText: string;
    content: string;
    /** Stable fact slot; lets injection dedupe profile and retrieved rows. */
    subject?: string;
    layer: MemoryRecord["layer"];
    type?: string;
    confidence?: number;
    reason?: string;
    tags: string[];
    updatedAt: string;
  };
}

export interface MemoryInjectionSnapshot {
  createdAt: string;
  query: string;
  fingerprint: string;
  /** Exact memory block placed between the current-memory tags. */
  promptText: string;
  items: MemoryInjectionItem[];
}

export interface MemoryFlushResult {
  scannedMessages: number;
  addedCount: number;
  memories: MemoryRecord[];
  updatedCursorConversations: number;
}

export interface MemoryCompactResult {
  scannedCount: number;
  removedCount: number;
  scopesAffected: number;
}

export interface MemorySyncResult {
  scannedFiles: number;
  importedCount: number;
}

export interface MemoryBackendCapabilities {
  supportsHybridSearch: boolean;
  supportsVectorSearch: boolean;
  supportsIncrementalFlush: boolean;
  supportsLayeredMemory: boolean;
  supportsDomains?: boolean;
  supportsVersioning?: boolean;
  supportsCandidates?: boolean;
}

export interface MemoryBackend {
  capabilities(): MemoryBackendCapabilities;
  get(scope: MemoryScope, id: string): Promise<MemoryRecord | null>;
  add(scope: MemoryScope, input: MemoryAddInput): Promise<MemoryRecord>;
  search(scope: MemoryScope, input: MemorySearchInput): Promise<MemoryRecord[]>;
  searchNamespaces?(namespaces: MemoryNamespace[], scope: MemoryScope, input: MemorySearchInput): Promise<MemoryRecord[]>;
  listProfileRecords?(namespaces: MemoryNamespace[], scope: MemoryScope, limit: number): Promise<MemoryRecord[]>;
  listMaintenanceRecords?(scope: MemoryScope, limit: number): Promise<MemoryRecord[]>;
  readByPath?(scope: MemoryScope, path: string): Promise<MemoryRecord[]>;
  dream?(
    scope: MemoryScope,
    options: Omit<import("#mory").DreamPassOptions, "userId"> & { namespaces?: MemoryNamespace[] },
    deps: Omit<import("#mory").MoryDreamDeps, "storage" | "embedder" | "now">
  ): Promise<import("#mory").DreamPassResult[]>;
  versions?(scope: MemoryScope, id: string): Promise<MemoryRecord[]>;
  configureEmbedder?(embedder?: (text: string, signal?: AbortSignal) => Promise<number[]>, modelVersion?: string): void;
  backfillEmbeddings?(limit?: number): Promise<{ scannedCount: number; updatedCount: number; remainingCount: number }>;
  searchAll(input: MemorySearchInput): Promise<MemoryRecord[]>;
  delete(scope: MemoryScope, id: string): Promise<boolean>;
  update(scope: MemoryScope, id: string, input: MemoryUpdateInput): Promise<MemoryRecord | null>;
  restoreArchived?(scope: MemoryScope, id: string): Promise<MemoryRecord | null>;
  recordInjectionUsage?(scope: MemoryScope, id: string, eventKey: string, injectedAt: string): Promise<boolean>;
  flush(scope: MemoryScope): Promise<MemoryFlushResult>;
  compact(scope?: MemoryScope): Promise<MemoryCompactResult>;
}
