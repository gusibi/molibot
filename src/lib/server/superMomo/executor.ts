import { randomUUID } from "node:crypto";
import { getRuntime } from "$lib/server/app/runtime.js";
import { getApprovalBroker } from "$lib/server/approval/approvalBroker.js";
import { resolveDesktopBrokerApproval } from "$lib/server/app/desktopApprovals.js";
import { resumeSuspendedBrokerApproval } from "$lib/server/channels/shared/brokerApprovalResume.js";
import { getTurnOrchestrator } from "$lib/server/agent/core/turnOrchestrator.js";
import { readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { naturalReply } from "./channelAdapter.js";
import type { MomRuntimeStore } from "$lib/server/agent/session/store.js";
import type { ChannelInboundMessage, RunnerUiEvent } from "$lib/server/agent/core/types.js";
import { buildRunnerProjectContext } from "$lib/server/projects/context.js";
import { getProjectStore } from "$lib/server/projects/store.js";
import { requireEnabledAgent } from "$lib/server/sessions/sessionAgentService.js";
import {
  getAgentRuntimeContext,
  getProjectRuntimeContext,
  resolveRunnerChatId
} from "$lib/server/web/runtimeContext.js";
import { resolveWorkspaceId } from "$lib/server/workspaces/store.js";
import type {
  SuperMomoAttachmentRef,
  SuperMomoConversationRef,
  SuperMomoScope,
  SuperMomoTarget
} from "$lib/shared/superMomo.js";
import type { SuperMomoRequestStatus } from "$lib/shared/superMomo.js";

export interface ExecutionSession {
  conversation: SuperMomoConversationRef;
  conversationId: string;
  agentId?: string;
  projectId?: string;
  externalUserId: string;
  runnerChatId: string;
  /** True when this call created a brand-new execution session (never true for reused ones). */
  created?: boolean;
}

export interface ExecutionHooks {
  onRunStarted?(info: { runId: string; stage: "run" | "resume"; conversationId: string }): void;
  onDelta?(fullText: string, delta: string): void;
  onReplace?(text: string): void;
  onApproval?(info: { approvalRequestId: string; runId?: string; summary?: string }): void;
  /** Tool result text for the current request; the shared service filters/redacts before any summary use. */
  onEvidence?(evidence: { id: string; toolName: string; isError: boolean; summary: string }): void;
  onProgress?(step: { toolName: string; label: string; hint?: string }): void;
  onArtifact?(ref: SuperMomoAttachmentRef): void;
}

export interface ExecutionOutcome {
  status: Extract<SuperMomoRequestStatus, "completed" | "failed" | "cancelled" | "waiting_approval" | "needs_verification">;
  text: string;
  runId?: string;
  error?: string;
  approvalRequestId?: string;
  approvalSummary?: string;
  incomplete?: boolean;
  sideEffects?: Array<{ kind: string; id?: string; target?: string; status?: "planned" | "started" | "completed" | "unknown" }>;
}

/** Trusted inbound data only. Public attachment refs never authorize a filesystem read. */
export type InboundMediaAttachment = ChannelInboundMessage["attachments"][number] & {
  /** Per-file root when merged media came from more than one upload staging directory. */
  workspaceDir?: string;
};

export interface InboundMedia {
  attachments: InboundMediaAttachment[];
  imageContents: ChannelInboundMessage["imageContents"];
  workspaceDir: string;
  /** Server-owned staging directories removed when the request settles. */
  cleanupDirs?: string[];
}

export interface ExecutionRunInput {
  media?: InboundMedia;
  scope: SuperMomoScope;
  workspaceId: string;
  requestId: string;
  session: ExecutionSession;
  target: SuperMomoTarget;
  text: string;
  attachments?: SuperMomoAttachmentRef[];
  hooks: ExecutionHooks;
}

export interface SteerResult {
  accepted: boolean;
  consumed?: boolean;
  runId?: string;
}

export interface StopResult {
  stopped: boolean;
  status: SuperMomoRequestStatus | "completed" | "failed" | "unknown";
}

export interface SuperMomoExecutor {
  createOrResolveSession(input: {
    scope: SuperMomoScope;
    workspaceId: string;
    target: SuperMomoTarget;
    /** Existing session to reuse explicitly. */
    conversation?: SuperMomoConversationRef;
    /** Force a brand-new session. */
    newSession: boolean;
  }): Promise<ExecutionSession>;
  run(input: ExecutionRunInput): Promise<ExecutionOutcome>;
  steer(input: {
    session: ExecutionSession;
    runId?: string;
    text: string;
    media?: InboundMedia;
  }): Promise<SteerResult>;
  stop(input: {
    session: ExecutionSession;
    runId?: string;
    reason?: string;
  }): Promise<StopResult>;
  resolveApproval(input: {
    scope?: SuperMomoScope;
    workspaceId: string;
    session: ExecutionSession;
    target: SuperMomoTarget;
    approvalRequestId: string;
    decision: "approve" | "reject";
    hooks: ExecutionHooks;
  }): Promise<{ resolved: boolean; resumed: boolean; completion?: Promise<ExecutionOutcome> }>;
  /** Inspect live runner state after a restart: running? done? unknown. */
  probe(session: ExecutionSession, runId?: string): Promise<"running" | "completed" | "unknown">;
}

export function superMomoExternalUserId(scope: SuperMomoScope): string {
  if (scope.kind === "app") {
    return `super-momo:app:${encodeURIComponent(scope.workspaceId)}:${encodeURIComponent(scope.operatorId)}`;
  }
  return [
    "super-momo", "bot", scope.channel, scope.instanceId, scope.chatId,
    scope.threadId ?? "", scope.senderId ?? ""
  ].map((part) => encodeURIComponent(part)).join(":");
}

function sessionToConversationRef(session: ExecutionSession): SuperMomoConversationRef {
  return session.conversation;
}

export class RealSuperMomoExecutor implements SuperMomoExecutor {
  private readonly orchestrator = getTurnOrchestrator();

  async createOrResolveSession(input: {
    scope: SuperMomoScope;
    workspaceId: string;
    target: SuperMomoTarget;
    conversation?: SuperMomoConversationRef;
    newSession: boolean;
  }): Promise<ExecutionSession> {
    const runtime = getRuntime();
    const settings = runtime.getSettings();
    const sessions = runtime.sessions;
    const externalUserId = superMomoExternalUserId(input.scope);

    if (input.target.kind === "agent") {
      requireEnabledAgent(settings, input.target.agentId);
      if (!input.newSession && input.conversation) {
        const existingId = input.conversation.sessionId ?? input.conversation.conversationId;
        if (existingId) {
          const existing = sessions.getConversationById(existingId, "web", externalUserId);
          if (existing && !existing.projectId && existing.agentId === input.target.agentId) {
            return {
              conversation: { kind: "agent", agentId: input.target.agentId, sessionId: existing.id, conversationId: existing.id },
              conversationId: existing.id, agentId: input.target.agentId, externalUserId,
              runnerChatId: resolveRunnerChatId(existing.id, externalUserId), created: false
            };
          }
        }
      }
      const created = sessions.createWebConversation(externalUserId, "internal:super-momo", input.target.agentId);
      return {
        conversation: { kind: "agent", agentId: input.target.agentId, sessionId: created.id, conversationId: created.id },
        conversationId: created.id, agentId: input.target.agentId, externalUserId,
        runnerChatId: resolveRunnerChatId(created.id, externalUserId), created: true
      };
    }

    const project = getProjectStore().get(input.target.projectId);
    if (!project) throw new Error(`Unknown project: ${input.target.projectId}`);
    if (!input.newSession && input.conversation) {
      const existingId = input.conversation.conversationId ?? input.conversation.sessionId;
      if (existingId) {
        const existing = sessions.getProjectConversation(input.target.projectId, existingId);
        if (existing && existing.externalUserId === externalUserId) {
          return {
            conversation: { kind: "project", projectId: input.target.projectId, conversationId: existing.id, sessionId: existing.id },
            conversationId: existing.id, projectId: input.target.projectId, externalUserId,
            runnerChatId: resolveRunnerChatId(existing.id, externalUserId), created: false
          };
        }
      }
    }
    const created = sessions.createProjectConversation(input.target.projectId, externalUserId, "web", "internal:super-momo");
    return {
      conversation: { kind: "project", projectId: input.target.projectId, conversationId: created.id, sessionId: created.id },
      conversationId: created.id, projectId: input.target.projectId, externalUserId,
      runnerChatId: resolveRunnerChatId(created.id, externalUserId), created: true
    };
  }

  private runtimeFor(input: { workspaceId: string; session: ExecutionSession }) {
    if (input.session.projectId) return getProjectRuntimeContext(input.session.projectId);
    if (input.session.agentId) return getAgentRuntimeContext(input.session.agentId, input.workspaceId);
    return getAgentRuntimeContext("default", input.workspaceId);
  }

  async run(input: ExecutionRunInput): Promise<ExecutionOutcome> {
    const runtimeStore = this.runtimeFor(input);
    const runner = runtimeStore.pool.get(input.session.runnerChatId, input.session.conversationId);
    const sessions = getRuntime().sessions;
    const now = new Date();
    const messageId = now.getTime();
    const ts = String(messageId / 1000);
    const workspaceId = resolveWorkspaceId();
    const sessionStore = runtimeStore.store.forSession(input.session.runnerChatId, input.session.conversationId);
    const media = input.media;
    const attachments = await this.loadInboundAttachments(input.session, sessionStore, media, ts);
    sessions.appendMessage(input.session.conversationId, "user", input.text, {
      attachments: attachments.length ? attachments : undefined,
      sourceEntryId: input.requestId,
      retention: "standard"
    });
    const message: Record<string, unknown> = {
      chatId: input.session.runnerChatId,
      workspaceId,
      chatType: "private" as const,
      messageId,
      userId: input.session.externalUserId,
      userName: input.session.externalUserId,
      text: input.text,
      ts,
      attachments,
      imageContents: media?.imageContents ?? [],
      sessionId: input.session.conversationId
    };
    // Prepare the turn ourselves so the exact runId is known for steering and stopping.
    const prepared = this.orchestrator.prepareTurn({
      chatId: input.session.runnerChatId,
      sessionId: input.session.conversationId,
      message: message as any,
      now: now.getTime()
    });
    message.runId = prepared.runId;
    message.workspaceId = prepared.workspaceId;
    const outcome = await this.invokeRunner({
      runner,
      runtimeStore,
      session: input.session,
      target: input.target,
      message,
      hooks: input.hooks,
      stage: "run",
      scope: input.scope,
      preparedRunId: prepared.runId,
      ts,
      workspaceId
    });
    return outcome;
  }

  private async invokeRunner(input: {
    runner: ReturnType<ReturnType<RealSuperMomoExecutor["runtimeFor"]>["pool"]["get"]>;
    runtimeStore: ReturnType<RealSuperMomoExecutor["runtimeFor"]>;
    session: ExecutionSession;
    target: SuperMomoTarget;
    message: Record<string, unknown>;
    hooks: ExecutionHooks;
    stage: "run" | "resume";
    scope?: SuperMomoScope;
    preparedRunId?: string;
    ts: string;
    workspaceId: string;
  }): Promise<ExecutionOutcome> {
    const { runner, runtimeStore, session, hooks } = input;
    const project = session.projectId ? getProjectStore().get(session.projectId) : undefined;
    const store = runtimeStore.store.forSession(session.runnerChatId, session.conversationId);
    const runnerChatId = session.runnerChatId;
    let finalText = "";
    let streaming = "";
    let respondedText = "";
    const appendPreview = (delta: string) => {
      streaming += delta;
      hooks.onDelta?.(streaming, delta);
    };
    let sideEffects: NonNullable<ExecutionOutcome["sideEffects"]> = [];
    let approval: { approvalRequestId: string; runId?: string; summary?: string } | undefined;

    hooks.onRunStarted?.({ runId: String(input.preparedRunId ?? input.message.runId ?? ""), stage: input.stage, conversationId: session.conversationId });

    const result = await (runner as any).run({
      channel: "web",
      preferEarlyReply: true,
      replyChannel: input.scope?.kind === "bot" ? input.scope.channel : undefined,
      workspaceDir: store.getWorkspaceDir(),
      chatDir: store.getChatDir(runnerChatId),
      project: buildRunnerProjectContext(project, store.getScratchDir(runnerChatId)),
      modelKeyOverride: project?.modelKey,
      thinkingLevelOverride: project?.thinkingLevel,
      message: {
        chatId: runnerChatId,
        workspaceId: input.workspaceId,
        chatType: "private",
        messageId: input.message.messageId,
        userId: session.externalUserId,
        userName: session.externalUserId,
        text: String(input.message.text ?? ""),
        ts: input.ts,
        attachments: input.message.attachments ?? [],
        imageContents: input.message.imageContents ?? [],
        sessionId: session.conversationId,
        ...(input.message.runId ? { runId: input.message.runId } : {}),
        ...(input.message.isEvent ? { isEvent: true } : {}),
        ...(input.message.budgetId ? { budgetId: input.message.budgetId } : {})
      },
      respond: async (text: string, shouldLog = true) => {
        if (!shouldLog) return;
        respondedText += text;
        appendPreview(text);
      },
      replaceMessage: async (text: string) => {
        finalText = text;
        streaming = text;
        hooks.onReplace?.(text);
      },
      sendSupplement: async (text: string) => {
        finalText = [finalText.trim(), text.trim()].filter(Boolean).join("\n\n");
        streaming = finalText;
        hooks.onReplace?.(finalText);
      },
      beginContinuationResponse: async (partialText: string, notice: string) => {
        const finalized = [partialText.trim(), notice.trim()].filter(Boolean).join("\n\n");
        if (finalized) hooks.onReplace?.(finalized);
        finalText = "";
        respondedText = "";
        streaming = "";
      },
      respondInThread: async () => {},
      setTyping: async () => {},
      setWorking: async () => {},
      // MOMO resumes broker approvals from the suspended run.
      onApprovalRequest: async () => "defer",
      deleteMessage: async () => {
        finalText = "";
        respondedText = "";
        streaming = "";
        hooks.onReplace?.("");
      },
      uploadFile: async (filePath: string, title?: string) => {
        hooks.onArtifact?.({ kind: "artifact", id: randomUUID(), name: title ?? filePath.split(/[\\/]/).pop() ?? "artifact", ref: filePath });
      },
      onRunnerEvent: async (event: RunnerUiEvent) => {
        if (event.type === "assistant_message_event" && event.event.type === "thinking_start") {
          hooks.onProgress?.({ toolName: "thinking", label: "思考并规划" });
          return;
        }
        if (event.type === "assistant_message_event" && event.event.type === "text_delta") {
          appendPreview(event.event.delta);
          return;
        }
        if (event.type === "tool_execution_end" && event.hostBashApproval?.requestId) {
          approval = {
            approvalRequestId: event.hostBashApproval.requestId,
            runId: input.preparedRunId,
            summary: event.hostBashApproval.request.displayName
          };
          hooks.onApproval?.(approval);
        }
        if (event.type === "tool_execution_end") {
          sideEffects.push({
            kind: event.toolName,
            id: event.toolCallId,
            status: event.isError ? "unknown" : "completed"
          });
          hooks.onEvidence?.({
            id: `tool:${event.toolCallId}`,
            toolName: event.toolName,
            isError: event.isError,
            summary: event.summary
          });
        }
        if (event.type === "tool_execution_start") {
          hooks.onProgress?.({
            toolName: event.toolName,
            label: event.label || event.displayName || event.toolName,
            ...(event.progressHint ? { hint: event.progressHint } : {})
          });
        }
      }
    });

    let approvalRequestId = approval?.approvalRequestId;
    if (result?.stopReason === "waiting_for_approval") {
      const pending = getApprovalBroker().listPendingRequests().filter((item) => item.sessionId === session.conversationId);
      if (pending.length > 0) {
        approvalRequestId = approvalRequestId ?? pending[0].id;
        const summary = approval?.summary ?? pending[0].action?.command ?? pending[0].action?.path ?? pending[0].capability;
        approval = { approvalRequestId, runId: input.preparedRunId, summary };
        hooks.onApproval?.(approval);
      }
    }

    // Streamed deltas can be pre-tool text or a failed draft. The transcript
    // uses the committed reply or the existing non-streamed response path.
    const answer = naturalReply(finalText.trim() || (result?.stopReason === "waiting_for_approval" ? "" : respondedText.trim()), String(input.message.text ?? ""));
    if (result?.stopReason !== "waiting_for_approval") {
      try {
        getRuntime().sessions.appendMessage(session.conversationId, "assistant", answer, {
          model: undefined,
          sourceEntryId: input.preparedRunId,
          activities: undefined
        });
      } catch {
        // Ordinary transcript mirroring is best-effort; the entry DB is authoritative.
      }
    }

    if (result?.stopReason === "waiting_for_approval") {
      return {
        status: "waiting_approval",
        text: answer,
        runId: input.preparedRunId,
        approvalRequestId,
        approvalSummary: approval?.summary,
        sideEffects
      };
    }
    if (result?.stopReason === "aborted") {
      return {
        status: "cancelled",
        text: answer,
        runId: input.preparedRunId,
        error: result.errorMessage,
        incomplete: true,
        sideEffects
      };
    }
    if (result?.stopReason === "error") {
      return {
        status: answer ? "completed" : "failed",
        text: answer,
        runId: input.preparedRunId,
        error: result.errorMessage,
        incomplete: Boolean(answer),
        sideEffects
      };
    }
    return {
      status: "completed",
      text: answer,
      runId: input.preparedRunId,
      sideEffects
    };
  }

  private async loadInboundAttachments(
    session: ExecutionSession,
    sessionStore: MomRuntimeStore,
    media: InboundMedia | undefined,
    ts: string
  ): Promise<ChannelInboundMessage["attachments"]> {
    const attachments: ChannelInboundMessage["attachments"] = [];
    if (!media?.attachments.length) return attachments;
    for (const file of media.attachments) {
      const root = await realpath(file.workspaceDir ?? media.workspaceDir);
      const source = await realpath(path.resolve(root, file.local));
      const relative = path.relative(root, source);
      if (relative.startsWith("..") || path.isAbsolute(relative) || path.basename(path.dirname(source)) !== "attachments") {
        throw new Error("invalid_channel_attachment");
      }
      if (source === path.resolve(sessionStore.getWorkspaceDir(), file.local)) {
        attachments.push(file);
        continue;
      }
      const bytes = await readFile(source);
      attachments.push(sessionStore.saveAttachment(session.runnerChatId, file.original, ts, bytes, file));
    }
    return attachments;
  }

  private liveRunner(session: ExecutionSession) {
    const runtimeStore = this.runtimeFor({ workspaceId: "", session });
    const runner = runtimeStore.pool.get(session.runnerChatId, session.conversationId);
    return { runtimeStore, runner };
  }

  async steer(input: { session: ExecutionSession; runId?: string; text: string; media?: InboundMedia }): Promise<SteerResult> {
    const runtimeStore = this.runtimeFor({ workspaceId: "", session: input.session });
    const { runner } = this.liveRunner(input.session);
    const runId = input.runId;
    if (!runId || runner.snapshotActiveRun()?.runId !== runId) return { accepted: false };
    const sessionStore = runtimeStore.store.forSession(input.session.runnerChatId, input.session.conversationId);
    const attachments = await this.loadInboundAttachments(input.session, sessionStore, input.media, String(Date.now() / 1000));
    if (runner.snapshotActiveRun()?.runId !== runId) return { accepted: false };
    const workspaceDir = sessionStore.getWorkspaceDir();
    const accepted = runner.steer(input.text, {
      images: input.media?.imageContents ?? [],
      attachmentPaths: attachments.map((attachment) => `${workspaceDir}/${attachment.local}`)
    });
    return { accepted, runId };
  }

  async stop(input: { session: ExecutionSession; runId?: string; reason?: string }): Promise<StopResult> {
    const { runner } = this.liveRunner(input.session);
    const snapshot = runner.snapshotActiveRun();
    if (!snapshot) {
      const cleared = input.runId
        ? this.orchestrator.failRunIfRunning(input.runId, input.reason ?? "Stopped from super momo.")
        : this.orchestrator.abortRunningTurnsForSession(input.session.conversationId, input.reason ?? "Stopped from super momo.") > 0;
      return { stopped: cleared, status: cleared ? "cancelled" : "unknown" };
    }
    // Exact runId control: never stop a different run that reused the session.
    if (input.runId && snapshot.runId && snapshot.runId !== input.runId) {
      return { stopped: false, status: "unknown" };
    }
    if (input.runId && snapshot.runId && !runner.ownsActiveRun(input.runId)) {
      return { stopped: false, status: "unknown" };
    }
    runner.abort("user_stop");
    return { stopped: true, status: "cancelled" };
  }

  async resolveApproval(input: {
    scope?: SuperMomoScope;
    workspaceId: string;
    session: ExecutionSession;
    target: SuperMomoTarget;
    approvalRequestId: string;
    decision: "approve" | "reject";
    hooks: ExecutionHooks;
  }): Promise<{ resolved: boolean; resumed: boolean; completion?: Promise<ExecutionOutcome> }> {
    const broker = getApprovalBroker();
    const request = broker.getRequest(input.approvalRequestId);
    if (!request || request.status !== "pending" || request.sessionId !== input.session.conversationId) {
      return { resolved: false, resumed: false };
    }
    const resolved = resolveDesktopBrokerApproval(broker, {
      sessionId: input.session.conversationId,
      requestId: input.approvalRequestId,
      decision: input.decision === "reject" ? "reject" : "approve_once"
    });
    if (!resolved) return { resolved: false, resumed: false };

    const runtimeStore = this.runtimeFor(input);
    const runner = runtimeStore.pool.get(input.session.runnerChatId, input.session.conversationId);
    let settle!: (outcome: ExecutionOutcome) => void;
    let reject!: (error: unknown) => void;
    const completion = new Promise<ExecutionOutcome>((resolve, rejectPromise) => {
      settle = resolve;
      reject = rejectPromise;
    });
    const resumed = await resumeSuspendedBrokerApproval({
      scopeId: input.session.runnerChatId,
      sessionId: input.session.conversationId,
      requestId: input.approvalRequestId,
      status: resolved.status,
      store: runtimeStore.store,
      pool: runtimeStore.pool,
      channel: "web",
      sessionStore: getRuntime().sessions,
      onWarn: () => {},
      runContinuation: async (message) => {
        try {
          const workspaceId = resolveWorkspaceId();
          const outcome = await this.invokeRunner({
            runner,
            runtimeStore,
            session: input.session,
            target: input.target,
            message: message as unknown as Record<string, unknown>,
            hooks: input.hooks,
            stage: "resume",
            scope: input.scope,
            preparedRunId: message.runId,
            ts: message.ts,
            workspaceId
          });
          settle(outcome);
        } catch (error) {
          reject(error);
        }
      }
    });
    if (!resumed) {
      // The suspended run was not found; the decision is committed but no continuation exists.
      return { resolved: true, resumed: false };
    }
    completion.catch(() => {});
    return { resolved: true, resumed: true, completion };
  }

  async probe(session: ExecutionSession, runId?: string): Promise<"running" | "completed" | "unknown"> {
    try {
      const { runner } = this.liveRunner(session);
      const snapshot = runner.snapshotActiveRun();
      if (snapshot && (!runId || snapshot.runId === runId)) return "running";
      if (runId) {
        const waiting = this.orchestrator.getWaitingApprovalRun(session.conversationId);
        if (waiting?.id === runId) return "running";
      }
    } catch {
      // Runner unavailable after restart is unknown, never assumed completed.
    }
    return "unknown";
  }
}

export function defaultSuperMomoExecutor(): SuperMomoExecutor {
  return new RealSuperMomoExecutor();
}

export { sessionToConversationRef };
