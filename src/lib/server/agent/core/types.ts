import type { SessionPlanProgress } from "../tools/updatePlan.js";
import type { AssistantMessageEvent, ImageContent } from "@earendil-works/pi-ai";
import type { RuntimeThinkingSelection, RuntimeThinkingLevel } from "$lib/server/settings/index.js";
import type { HostBashApprovalPrompt } from "$lib/server/hostBash/index.js";
import type { RunBudgetSnapshot } from "$lib/server/agent/core/runtimeBudget.js";
import type { ToolApprovalRequest, ToolExecutionContext, ToolResult, ToolSideEffect } from "$lib/server/agent/tools/toolTypes.js";
import type { DurablePrefixEntry } from "$lib/server/agent/durable/types.js";
import type { DurablePreflightDecision } from "$lib/server/agent/durable/preflight.js";
import type { ConversationPlan } from "$lib/shared/types/message.js";
import type { MiniAppResultCard } from "$lib/shared/miniappCard.js";
import type { A2uiSurface } from "$lib/shared/a2ui/types.js";
import type { SessionContextSnapshot } from "$lib/server/agent/session/session.js";
import type { ComputerUseActivityInfo } from "$lib/shared/computerUse.js";

export type AttachmentMediaType = "image" | "audio" | "video" | "file";

export interface FileAttachment {
  original: string;
  local: string;
  mediaType: AttachmentMediaType;
  mimeType?: string;
  size?: number;
  isImage: boolean;
  isAudio: boolean;
  isVideo?: boolean;
}

export type ChannelChatType = "private" | "group" | "supergroup" | "channel";

export interface ChannelInboundMessage {
  chatId: string;
  scopeId?: string;
  workspaceId?: string;
  chatType: ChannelChatType;
  messageId: number;
  messageThreadId?: number;
  platformMessageId?: string;
  platformThreadId?: string;
  platformParentMessageId?: string;
  platformRootMessageId?: string;
  userId: string;
  userName?: string;
  text: string;
  ts: string;
  attachments: FileAttachment[];
  imageContents: ImageContent[];
  hasInlineAudioTranscript?: boolean;
  isEvent?: boolean;
  taskId?: string;
  /** Fixed owner of an ordinary scheduled Event. */
  agentId?: string;
  /** Explicit Project owner for a shared automation attempt. */
  projectId?: string;
  /** Task-scoped working directory override (Kanban Task execution). */
  workingDir?: string;
  // fresh: scheduled-event run should start a new task session instead of the chat's active session.
  sessionMode?: "fresh" | "chat";
  sessionId?: string;
  initialStatusText?: string;
  initialStatusMessageId?: number;
  runId?: string;
  /** Internal: resume only this execution from a shared automation archive. */
  contextRunId?: string;
  /** Shared step budget identity, stable across execution attempts and approval resume. */
  budgetId?: string;
  /** Internal: active chat Session to restore after a suspended run finishes. */
  restoreSessionId?: string;
  /** Visible UI conversation session ID backing a background Durable/Kanban attempt. */
  uiSessionId?: string;
}

export interface LoggedMessage {
  date: string;
  ts: string;
  messageId: number;
  user: string;
  userName?: string;
  text: string;
  attachments: FileAttachment[];
  isBot: boolean;
}

export interface RunResult {
  runId?: string;
  workspaceId?: string;
  assistantSourceEntryId?: string;
  stopReason: "stop" | "aborted" | "error" | "waiting_for_approval";
  errorMessage?: string;
  usage?: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    totalTokens: number;
  };
}

export interface DurableAttemptResult {
  text?: string;
  result: RunResult;
  contextSessionId: string;
  approval?: ToolApprovalRequest;
  lastCallUsage?: RunResult["usage"];
  provider?: string;
  model?: string;
  contextBreakdown?: SessionContextSnapshot;
}

export interface DurablePromotionRequest {
  message: string;
  runId: string;
  effect: ToolSideEffect;
  decision: DurablePreflightDecision;
  prefix: DurablePrefixEntry[];
}

export interface DurablePromotionResult {
  notice: string;
  executionId?: string;
}

export interface DurableAttemptHooks {
  execution?: Pick<MomContext, "clientSignal" | "awaitToolQuiescence" | "executionPolicy" | "assertToolAuthority">;
  onRunnerEvent?: (event: RunnerUiEvent) => Promise<void>;
  onToolSideEffectPreflight?: ToolExecutionContext["onSideEffectPreflight"];
  onToolSideEffectReceipt?: (effect: ToolSideEffect, result: ToolResult) => Promise<void>;
  onApprovalRequest?: ToolExecutionContext["onApprovalRequest"];
  consumeDurableApproval?: ToolExecutionContext["consumeDurableApproval"];
  readDurableEvidence?: ToolExecutionContext["readDurableEvidence"];
  submitKanbanReceipt?: ToolExecutionContext["submitKanbanReceipt"];
  /**
   * Invoked once the attempt's runner target resolves; the callback receives a
   * steer closure that injects text into the live run (false = not running).
   */
  registerSteer?: (steer: (text: string) => boolean) => void;
}

export type RunnerUiEvent =
  | {
      type: "thinking_config";
      requestedThinkingLevel: RuntimeThinkingLevel;
      effectiveThinkingLevel: RuntimeThinkingLevel;
      thinkingStrategy?: "fixed" | "auto";
      adaptiveFallbackReason?: string;
      provider: string;
      model: string;
      reasoningSupported: boolean;
    }
  | {
      type: "payload";
      provider: string;
      model: string;
      api: string;
      requestedThinkingLevel: RuntimeThinkingLevel;
      effectiveThinkingLevel: RuntimeThinkingLevel;
      thinkingStrategy?: "fixed" | "auto";
      adaptiveFallbackReason?: string;
      summary: string;
    }
  | {
      type: "assistant_message_event";
      event: AssistantMessageEvent;
    }
  | {
      type: "tool_execution_start";
      toolCallId: string;
      toolName: string;
      displayName?: string;
      label: string;
      /** Safe, concrete description derived from the call when the model label is generic. */
      progressHint?: string;
      /** Project-relative paths the call touches, when the tool takes a file path. */
      paths?: string[];
      /** True when those paths are written rather than read. */
      mutates?: boolean;
      /** Engine-agnostic Computer Use metadata, when this call drives a desktop-control engine. */
      computerUse?: ComputerUseActivityInfo;
      startedAt?: string;
    }
  | {
      type: "tool_execution_update";
      toolCallId: string;
      toolName: string;
      summary: string;
    }
  | {
      type: "tool_execution_end";
      toolCallId: string;
      toolName: string;
      displayName?: string;
      isError: boolean;
      summary: string;
      /**
       * Unified patch for a call that changed a file, when the tool produced
       * one. Carried separately from `summary` because the summary is the text
       * the *model* reads ("Updated src/x.ts") while this is what a person needs
       * to see; collapsing them would make one of the two readers worse.
       */
      diff?: string;
      /** Successful Project or Session scratch result, normalized from the tool receipt. */
      fileOutput?: {
        path: string;
        rootKind: "project" | "scratch";
        action: "created" | "modified";
      };
      /** Display-only Mini App shortcut card emitted by a successful Mini App tool call. */
      miniAppCard?: MiniAppResultCard;
      /** Declarative A2UI surface emitted by a successful `render_ui` tool call. */
      a2uiSurface?: A2uiSurface;
      finishedAt?: string;
      exitCode?: number;
      lineCount?: number;
      tokenUsage?: number;
      hostBashApproval?: HostBashApprovalPrompt;
      /** Engine-agnostic Computer Use metadata carried through to the terminal activity. */
      computerUse?: ComputerUseActivityInfo;
      /** True when the tool result contained a screenshot cached for the transcript/HUD. */
      computerUseScreenshot?: boolean;
    }
  | {
      type: "durable_preflight";
      sideEffectClass: "idempotent" | "queryable" | "non_idempotent";
      mode: "ordinary" | "promote";
      reason: string;
      preflightIndex: number;
    }
  | {
      type: "plan_proposal";
      plan: ConversationPlan;
    }
  | {
      type: "subagent_execution";
      phase: "start" | "task_start" | "task_end" | "end";
      mode: "single" | "parallel" | "chain";
      agent?: string;
      task?: string;
      taskIndex?: number;
      taskCount: number;
      stopReason?: "stop" | "aborted" | "error" | "waiting_for_approval";
      /** The persisted approval request a suspending subagent is parked on. */
      approvalRequestId?: string;
      errorMessage?: string;
      progress?: string;
      budget?: RunBudgetSnapshot;
      model?: string;
      sessionId?: string;
    }
  | {
      type: "model_retry";
      phase: "scheduled" | "countdown" | "attempt_start" | "recovered" | "failed" | "cancelled";
      attempt: number;
      maxRetries: number;
      delayMs?: number;
      remainingSeconds?: number;
      error?: string;
      strategy?: "app";
      key?: string;
      model?: string;
    }
  | {
      type: "assistant_usage";
      usage: {
        inputTokens: number;
        outputTokens: number;
        cacheReadTokens: number;
        cacheWriteTokens: number;
        totalTokens: number;
      };
      model?: string;
    };

export interface MomContext {
  /** Explicit installed command admitted by the shared command service, never supplied by a model. */
  nativeToolCall?: { name: string; args: unknown };
  /** Transport cancellation belongs only to this foreground run. */
  clientSignal?: AbortSignal;
  /** Hold execution ownership until a cancelled tool handler settles. */
  awaitToolQuiescence?: boolean;
  approvalWaitTimeoutMs?: number;
  retention?: import("$lib/shared/types/message.js").TurnRetentionPolicy;
  /** Runtime-injected continuation prompts may reach the model without becoming transcript messages. */
  persistUserPrompt?: boolean;
  /** Overrides the retention of assistant replies when a control-only turn must still keep its visible answer. */
  assistantRetention?: import("$lib/shared/types/message.js").TurnRetentionPolicy;
  sharedRoomContext?: string;
  roomRouting?: { agentId: string; agentName: string; recipients: Array<{ id: string; name: string }> };
  executionPolicy?: import("$lib/server/agent/permissions/resolvePermissionMode.js").EffectiveExecutionPolicy;
  /**
   * Tool call ids a person explicitly confirmed during recovery review. Pi is
   * allowed to settle these as interrupted instead of blocking the whole run.
   */
  approvedRecoveryCallIds?: string[];
  assertToolAuthority?: (toolId: string, input: unknown) => void;
  /** Runner-owned observation of a platform reply ID; never changes delivery behavior. */
  recordDeliveredMessage?: (messageId: string) => void;
  deliveryTarget?: { channel: string; instanceId: string; workspaceDir: string; chatId: string };
  channel: string;
  message: ChannelInboundMessage;
  workspaceDir: string;
  chatDir: string;
  project?: {
    id: string;
    name: string;
    rootPath: string;
    instructions?: string;
    scratchDir: string;
    toolProgress?: "off" | "new" | "all" | "verbose";
    showReasoning?: "off" | "on" | "stream" | "new";
    runLogNotice?: boolean;
  };
  /** Overrides the tool working directory for this run (task workDir), winning over the project root. */
  workingDirOverride?: string;
  thinkingLevelOverride?: RuntimeThinkingSelection;
  thinkingStrategySource?: "request" | "session" | "project" | "global";
  modelKeyOverride?: string;
  /** App ordinary conversations use bounded same-model recovery; absent retains the existing policy. */
  retryPolicy?: "app";
  respond: (text: string, shouldLog?: boolean) => Promise<void>;
  replaceMessage: (text: string) => Promise<void>;
  commitMainAnswer?: (text: string) => Promise<void>;
  sendSupplement?: (text: string) => Promise<void>;
  beginContinuationResponse?: (partialText: string, notice: string) => Promise<void>;
  respondInThread: (text: string) => Promise<void>;
  setTyping: (isTyping: boolean) => Promise<void>;
  setWorking: (isWorking: boolean) => Promise<void>;
  deleteMessage: () => Promise<void>;
  uploadFile: (filePath: string, title?: string, text?: string) => Promise<void>;
  onRunnerEvent?: (event: RunnerUiEvent) => Promise<void>;
  onToolSideEffectPreflight?: ToolExecutionContext["onSideEffectPreflight"];
  onToolSideEffectReceipt?: (effect: ToolSideEffect, result: ToolResult) => Promise<void>;
  onApprovalRequest?: ToolExecutionContext["onApprovalRequest"];
  consumeDurableApproval?: ToolExecutionContext["consumeDurableApproval"];
  readDurableEvidence?: ToolExecutionContext["readDurableEvidence"];
  submitKanbanReceipt?: ToolExecutionContext["submitKanbanReceipt"];
  sessionPlanProgress?: SessionPlanProgress;
  executionHistory?: string;
  preferEarlyReply?: boolean;
  replyChannel?: "telegram" | "feishu" | "weixin" | "qq";
  onDurablePromotion?: (input: DurablePromotionRequest) => Promise<DurablePromotionResult>;
}

export interface RunnerLike {
  isRunning(): boolean;
  run(ctx: MomContext): Promise<RunResult>;
  abort(): void;
  steer(text: string, options?: { images?: ImageContent[]; attachmentPaths?: string[] }): boolean;
  followUp(text: string): boolean;
}
