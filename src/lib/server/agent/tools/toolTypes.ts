import type { ApprovalRequest } from "$lib/server/approval/approvalTypes.js";
import type { RunDetailEntry } from "$lib/server/agent/session/runDetail.js";
import type { SideEffectClass } from "$lib/server/agent/durable/types.js";
import type { DurableEvidenceRead } from "$lib/server/agent/durable/evidence.js";
import type { HostBashApprovalPrompt } from "$lib/server/hostBash/types.js";
import type { ThirdPartyHint, ToolEffect } from "$lib/server/agent/tools/toolClassification.js";
import type { Usage } from "@earendil-works/pi-ai";
import type { BackgroundJobsToolApi } from "$lib/server/agent/backgroundJobs/index.js";

export type ToolRiskLevel = "low" | "medium" | "high" | "critical";
export type ToolSource = "builtin" | "mcp" | "plugin" | "host" | "skill_script";

export interface SafeFsApi {
  readText(path: string): Promise<string>;
  writeText(path: string, content: string): Promise<void>;
  readBuffer?(path: string): Promise<Buffer>;
  /** Identity of a source file used to prove a cached read is still fresh. */
  stat?(path: string): Promise<{ version: string } | undefined>;
}

export interface ShellRunResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  sandboxApplied?: boolean;
  warning?: string;
  timedOut?: boolean;
  timeoutSeconds?: number;
}

export interface PreparedShellRun {
  execute(): Promise<ShellRunResult>;
}

export interface SafeShellApi {
  run(command: string, options?: { cwd?: string; timeoutMs?: number; onOutput?: (output: string) => void }): Promise<ShellRunResult>;
  /** Run sandbox/environment preparation before a command's intent is recorded. */
  prepare?(command: string, options?: { cwd?: string; timeoutMs?: number; onOutput?: (output: string) => void }): Promise<PreparedShellRun>;
}

export interface SafeNetworkApi {
  fetch(input: string, init?: unknown): Promise<unknown>;
}

export interface ToolResult {
  ok: boolean;
  content?: unknown;
  error?: string;
  metadata?: Record<string, unknown>;
  details?: Record<string, any>;
  usage?: Usage;
  /** Ask the pi agent loop to stop after this tool batch. */
  terminate?: boolean;
}

export interface ToolPreflightOutcome {
  /** Stop the current agent turn without executing the tool handler. */
  terminate?: boolean;
  reason?: string;
  details?: Record<string, unknown>;
}

export interface ToolApprovalRequest {
  backend: "approval_broker" | "host_bash";
  requestId: string;
  prompt: HostBashApprovalPrompt;
  request?: ApprovalRequest;
}

export interface ToolApprovalConsumptionRequest {
  backend: "approval_broker" | "host_bash";
  actionKey: string;
  toolId: string;
  command?: string;
}

export interface ToolExecutionContext {
  sessionSource?: Partial<import("$lib/server/sessions/agentStorage.js").SessionSource>;
  runId: string;
  sessionId: string;
  workspaceId: string;
  actorId: string;
  /** Hold execution ownership until a cancelled tool handler settles. */
  awaitToolQuiescence?: boolean;
  approvalWaitTimeoutMs?: number;
  assertAuthority?: (toolId: string, input: unknown) => void;
  cwd: string;
  fs: SafeFsApi;
  shell: SafeShellApi;
  network: SafeNetworkApi;
  /** Server-side background process supervision for this session. */
  backgroundJobs?: BackgroundJobsToolApi;
  emit: (event: RunDetailEntry) => void;
  signal?: AbortSignal;
  /** The originating agent tool-call id. Unique per call, unlike runId which is shared by every call in a run. */
  toolCallId?: string;
  /** Persisted pre-intent decision of this native tool task. */
  resumeApprovalRequestId?: string;
  /** Native pre-intent stages retain receipts and reject interrupted effects with unknown outcomes. */
  preparationEffects?: {
    run<T>(stage: string, input: unknown, execute: () => Promise<T>, options?: { prepare?: () => Promise<void> }): Promise<T>;
  };
  /** Streaming progress callback from the agent loop; handlers that delegate to AgentTool.execute must pass it through. */
  onUpdate?: (update: any) => void;
  /**
   * Durable runs install this hook at the shared tool boundary. It runs after
   * approval and immediately before the handler, so an intent is durable
   * before any external side effect can start.
   */
  onSideEffectPreflight?: (effect: ToolSideEffect) => Promise<ToolPreflightOutcome | void>;
  /** Durable runs install this hook after the handler settles to persist a receipt. */
  onSideEffectReceipt?: (effect: ToolSideEffect, result: ToolResult) => Promise<void>;
  /**
   * The run's approval disposition. `"defer"` parks the run on a persisted
   * request for an out-of-band approve -> resume; `"deny"` fails the tool call
   * without creating a request — the unattended-automation disposition, where
   * no user could ever answer the card. Absent/void keeps the inline handshake.
   */
  onApprovalRequest?: (request: ToolApprovalRequest) => Promise<"defer" | "deny" | "wait" | void>;
  /** Durable retries may consume an already approved, execution-scoped action exactly once. */
  consumeDurableApproval?: (request: ToolApprovalConsumptionRequest) => Promise<false | "once" | "session" | "persistent">;
  /** Durable attempts may read only evidence references already attached to their execution. */
  readDurableEvidence?: (evidenceId: string) => Promise<DurableEvidenceRead>;
  /** Kanban Task attempts record their structured round receipt through this hook. */
  submitKanbanReceipt?: (actions: unknown) => Promise<{ ok: boolean; receiptId?: string; recorded?: boolean; error?: string }>;
}

export interface ToolSideEffect {
  toolId: string;
  toolCallId?: string;
  /** Persisted pre-intent decision of this native tool task. */
  resumeApprovalRequestId?: string;
  sideEffectClass: SideEffectClass;
  idempotencyKey: string;
  targetSummary: string;
  contentSummary: string;
}

export interface ToolDefinition {
  id: string;
  name: string;
  description: string;
  inputSchema: unknown;
  risk: ToolRiskLevel;
  source: ToolSource;
  /**
   * What this call does to the world. The permission gate reads this; `risk`
   * keeps only its display and audit duty. Optional so a tool registered before
   * the dimension existed still loads — the gate classifies by id in that case
   * rather than assuming anything.
   */
  effect?: ToolEffect;
  /** Composite execution delegates serialized effects to its owned nested tasks. This does not make replay safe. */
  delegatesEffects?: boolean;
  /** Third party's own declaration, for `third_party` effects. */
  thirdPartyHint?: ThirdPartyHint;
  /** Explicit recovery semantics. Omitted third-party tools are conservative. */
  sideEffectClass?: SideEffectClass;
  requiredPermissions?: string[];
  /**
   * Declares a pure read whose result may be reused while its source is
   * provably unchanged. Only reads may declare this; side-effecting tools must
   * never be cached.
   */
  resultReuse?: ToolResultReuse;
  /**
   * Source identities this call changes. After a successful execution the
   * shared runtime drops matching cached reads so reuse cannot hide an edit.
   */
  invalidatesSources?: (input: unknown, ctx: ToolExecutionContext) => string[];
  /** Resolve tool-specific authorization before the execution intent is recorded. */
  prepare?: (input: unknown, ctx: ToolExecutionContext) => Promise<ToolResult | PreparedToolInvocation | undefined>;
  handler: (input: unknown, ctx: ToolExecutionContext) => Promise<ToolResult>;
}

export interface ToolResultReuse {
  /** Identity of this exact read request. Same key + same version => reusable. */
  key: (input: unknown, ctx: ToolExecutionContext) => string | null;
  /** Source identities this read depends on, for write-triggered invalidation. */
  sources: (input: unknown, ctx: ToolExecutionContext) => string[];
  /** Freshness token for the sources, or null when freshness cannot be proven. */
  version: (input: unknown, ctx: ToolExecutionContext) => Promise<string | null>;
  /** Human-readable source name for the reuse notice; defaults to the key. */
  label?: (input: unknown, ctx: ToolExecutionContext) => string;
}

export interface PreparedToolInvocation {
  execute: (ctx: ToolExecutionContext) => Promise<ToolResult>;
  cancel?: () => void;
}

export type PolicyDecision =
  | { type: "allow" }
  | { type: "sandbox" }
  | { type: "approval_required"; request: ApprovalRequest }
  | { type: "deny"; reason: string };

export interface ToolCallInput {
  toolId: string;
  input: unknown;
  context: ToolExecutionContext;
}
