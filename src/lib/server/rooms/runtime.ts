import { piRecoveryCandidates } from "$lib/server/app/piRecovery.js";
import { PiRecoveryStore } from "$lib/server/agent/core/piRecoveryStore.js";
import { readFileSync, rmSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { resolveWebInboundFileMeta, toConversationAttachment, saveWebResponseAttachment } from "$lib/server/web/attachments.js";
import path from "node:path";
import { getTurnOrchestrator } from "$lib/server/agent/core/turnOrchestrator.js";
import { getRuntime } from "$lib/server/app/runtime.js";
import { storagePaths } from "$lib/server/infra/db/storage.js";
import { MomRuntimeStore } from "$lib/server/agent/session/store.js";
import { MomRunner } from "$lib/server/agent/core/runner.js";
import type { MomContext } from "$lib/server/agent/core/types.js";
import { RoomService, retentionRank, type RoomRunnerInput } from "./service.js";
import { RoomStore } from "./store.js";
import { roomSettings, roomPolicy, isStricter } from "./identity.js";
import { buildSystemPrompt } from "$lib/server/agent/prompts/prompt.js";
import { resolveModelSelection } from "$lib/server/agent/routing/modelRouting.js";
import { resolveProjectContext, buildRunnerProjectContext } from "$lib/server/projects/context.js";
import { getSessionLifecycleStore } from "$lib/server/sessions/sessionLifecycleStore.js";
import { retentionCapabilities } from "$lib/server/sessions/retentionPolicy.js";
import { ConversationActivityCollector } from "$lib/server/app/conversationActivity.js";
import { getHostBashStore } from "$lib/server/hostBash/index.js";
import { getApprovalBroker } from "$lib/server/approval/approvalBroker.js";
import { getRuntimeToolClassification, isReadOnlyTool } from "$lib/server/agent/tools/toolClassification.js";

let store: RoomStore | undefined;
let service: RoomService | undefined;
export function reconcileRoomAgents() { service?.reconcileAgents(); }
export function getRoomStore() { return store ??= new RoomStore(storagePaths.sessionsDbFile); }
export function purgeRoomArtifacts(id: string): boolean {
  const roomStore = getRoomStore();
  const roomId = roomStore.sessionRoomId(id);
  if (!roomId) return false;
  if (roomHasWork(id)) throw new Error("Room conversation is busy");
  if (id === roomId) {
    const runtime = getRuntime();
    for (const session of roomStore.sessions(roomId)) {
      if (session.id === id) continue;
      try { runtime.backgroundJobs.removeJobsForSession(session.id); } catch { /* best-effort */ }
      const projectId = runtime.sessions.getConversationProjectId(session.id);
      if (projectId) runtime.sessions.deleteProjectConversation(projectId, session.id);
      else runtime.sessions.deleteConversation(session.id, "web", "web:default:owner");
    }
    try { runtime.backgroundJobs.removeJobsForSession(roomId); } catch { /* best-effort */ }
    rmSync(path.join(storagePaths.webWorkspaceDir, "rooms", roomId), { recursive: true, force: true });
    roomStore.purge(roomId);
  } else {
    const session = roomStore.sessions(roomId).find(s => s.id === id)!;
    const contextStore = new MomRuntimeStore(path.join(storagePaths.webWorkspaceDir, "rooms", roomId, "runtime"));
    for (const context of session.contexts) contextStore.deleteSessionArtifacts(roomId, context.contextId);
    roomStore.purgeSession(id);
  }
  return true;
}
export function roomHasWork(id: string): boolean {
  const roomId = getRoomStore().sessionRoomId(id);
  if (!roomId) return false;
  return getRoomStore().executions(roomId, id === roomId ? undefined : id)
    .some(e => ["queued", "running", "waiting_approval", "cancelling", "paused"].includes(e.status));
}
function project(room: { projectId?: string }) {
  const result = resolveProjectContext(room.projectId);
  if (!result.ok) throw new Error(result.error);
  return result.project;
}
function available(id: string): boolean {
  const state = getSessionLifecycleStore().get(id);
  const sessions = getRuntime().sessions;
  return state?.state !== "trashed" && Boolean(sessions.getWebConversationOwner(id) || sessions.getConversationProjectId(id));
}
function createRunner(input: RoomRunnerInput) {
  input.assertAuthority();
  const runtime = getRuntime();
  const p = project(input.room);
  const original = getRoomStore().dispatchesInput(input.dispatchId);
  const settings = structuredClone(roomSettings(runtime.getSettings(), input.agent, p));
  if (original?.modelKey) settings.modelRouting.textModelKey = original.modelKey;
  const policy = roomPolicy(settings, input.room, input.agent, input.mode);
  const allowance = contextAllowance(input.room, input.agentId, { submissionId: input.dispatchId, text: input.text, attachments: original?.attachments, modelKey: original?.modelKey, thinkingLevel: original?.thinkingLevel }, input.session);
  if (Math.ceil(JSON.stringify(input.snapshot).length / 2) > allowance) throw new Error("The accepted Room snapshot cannot fit the current model. Send a new explicit message.");
  const workspace = path.join(storagePaths.webWorkspaceDir, "rooms", input.room.id, "runtime");
  const contextStore = new MomRuntimeStore(workspace);
  const runner = new MomRunner("web", input.room.id, input.contextId, contextStore, () => settings,
    runtime.updateSettings, runtime.usageTracker, runtime.modelErrorTracker, runtime.memory, runtime.hookManager, undefined,
    { agentId: input.agentId, roomId: input.roomId, executionId: input.id });
  const retainedEntries = contextStore.listSessionMessageEntries(input.roomId, input.contextId).filter(entry => retentionCapabilities(entry.retention).futureContext);
  const retention = retainedEntries.reduce((policy, entry) => entry.retention && retentionRank[entry.retention] > retentionRank[policy] ? entry.retention : policy, input.retention);
  const presentRuns = new Set(retainedEntries.flatMap(entry => entry.runId ? [entry.runId] : []));
  const ownSources = getRoomStore().contextSourceDispatches(input.roomId, input.contextId, presentRuns);
  const shared = input.snapshot.filter(m => !(ownSources.has(m.dispatchId) && (m.role === "user" || m.authorAgentId === input.agentId)));
  const assertAuthority = (toolId: string) => {
    input.assertAuthority();
    const now = runtime.getSettings();
    const agent = now.agents.find(a => a.id === input.agentId && a.enabled !== false);
    if (!agent) throw new Error("Agent authority revoked");
    const room = getRoomStore().get(input.roomId);
    if (!room) throw new Error("Room unavailable");
    const current = roomPolicy(now, room, agent, input.mode);
    if (current.readOnly && !isReadOnlyTool(toolId, getRuntimeToolClassification(toolId).effect)) throw new Error("Read-only discussion cannot modify state or execute commands");
    if (getRuntimeToolClassification(toolId).effect !== "read" && isStricter(current, policy)) throw new Error("Permissions changed; start a new Run under the current restrictions");
  };
  return {
    retention,
    abort: () => runner.abort(),
    steer: (text: string) => runner.steer(text),
    run: async (hooks: Parameters<import("./service.js").RoomRunner["run"]>[0]) => {
      const collector = new ConversationActivityCollector();
      let text = "";
      const outputAttachments: import("$lib/shared/types/message.js").ConversationAttachment[] = [];
      const noOp = async () => {};
      const original = getRoomStore().dispatchesInput(input.dispatchId);
      const message = { chatId: input.roomId, chatType: "private" as const, messageId: Date.now(), userId: "owner", text: input.text,
        ts: input.createdAt, attachments: (original?.attachments ?? []).map(a => ({ ...a, isImage: a.mediaType === "image", isAudio: a.mediaType === "audio" })), imageContents: (original?.attachments ?? []).filter(a => a.mediaType === "image").map(a => ({ type: "image" as const, mimeType: a.mimeType || "image/jpeg", data: readFileSync(path.join(workspace, a.local)).toString("base64") })) };
      const ctx: MomContext = {
        channel: "web", workspaceDir: workspace, chatDir: contextStore.getChatDir(input.roomId), message,
        thinkingLevelOverride: original?.thinkingLevel,
        awaitToolQuiescence: true, approvalWaitTimeoutMs: Infinity, retention, executionPolicy: policy, assertToolAuthority: assertAuthority,
        project: buildRunnerProjectContext(p, contextStore.getScratchDir(input.roomId)),
        roomRouting: { agentId: input.agentId, agentName: input.agent.name, recipients: getRoomStore().executions(input.roomId)
          .filter(execution => execution.dispatchId === input.dispatchId)
          .map(execution => ({id: execution.agentId, name: runtime.getSettings().agents.find(agent => agent.id === execution.agentId)?.name ?? execution.agentId})) },
        sharedRoomContext: JSON.stringify(shared.map(m => ({ sourceId: m.id, author: m.authorName ?? "user", text: m.content, attachments: m.attachments }))),
        executionHistory: input.retryOf ? JSON.stringify(getRoomStore().operations(input.retryOf)) : undefined,
        respond: async (value) => { text = value; hooks.onText(text); }, replaceMessage: async (value) => { text = value; hooks.onText(text); },
        commitMainAnswer: async (value) => { text = value; hooks.onText(text); }, respondInThread: noOp,
        setTyping: noOp, setWorking: noOp, deleteMessage: noOp, uploadFile: async (filePath, title) => {
          const attachment = saveWebResponseAttachment({ store: contextStore, externalUserId: input.roomId, filePath, title });
          getRoomStore().saveFile(randomUUID(), input.roomId, attachment);
          outputAttachments.push(attachment);
        },
        onRunnerEvent: async (event) => { const activity = collector.record(event); if (activity) hooks.onActivity(activity); },
        onApprovalRequest: async (request) => {
          assertAuthority(request.prompt.request.toolId);
          await hooks.onApproval(request.requestId, { command: request.prompt.request.command, reason: request.prompt.request.reason, displayName: request.prompt.request.displayName, permissionMode: policy.mode });
          return "wait";
        },
        onToolSideEffectPreflight: async (effect) => {
          assertAuthority(effect.toolId);
          let previousId = input.retryOf;
          while (previousId) {
            if (getRoomStore().operations(previousId).some(op => op.id === effect.idempotencyKey && op.status === "completed")) throw new Error("This operation already completed in an earlier execution; automatic repetition is blocked");
            previousId = getRoomStore().executions(input.roomId).find(e => e.id === previousId)?.retryOf;
          }
          getRoomStore().operation(input.id, effect.idempotencyKey, "unknown", `${effect.toolId}: ${effect.targetSummary}`);
        },
        onToolSideEffectReceipt: async (effect, result) => {
          getRoomStore().operation(input.id, effect.idempotencyKey, result.ok ? "completed" : "unknown", `${effect.toolId}: ${effect.targetSummary}`);
        }
      };
      getRoomStore().recordContextRun(input.id, input.id);
      const recovery = new PiRecoveryStore(storagePaths.dataDir);
      let admitted;
      try { admitted = recovery.read(input.id); } finally { recovery.close(); }
      const turn = admitted && getTurnOrchestrator().getRunStatus(input.id) === "running"
        ? { runId: input.id, workspaceId: admitted.workspaceId }
        : getTurnOrchestrator().prepareTurn({ chatId: input.roomId, sessionId: input.contextId, message: { ...message, runId: input.id } });
      let result: Awaited<ReturnType<typeof runner.run>>;
      try {
        // A person confirmed the uncertain calls during recovery review: pass them
        // through so Pi settles them as interrupted instead of replaying them.
        if (admitted?.context.approvedRecoveryCallIds) ctx.approvedRecoveryCallIds = admitted.context.approvedRecoveryCallIds;
        result = await runner.run({ ...ctx, message: { ...message, runId: turn.runId, workspaceId: turn.workspaceId } });
      } catch (error) {
        try {
          getTurnOrchestrator().failRunIfRunning(
            turn.runId,
            error instanceof Error ? error.message : String(error)
          );
        } catch {
          // Best-effort lock release.
        }
        throw error;
      }
      return { status: result.stopReason === "stop" ? "completed" as const : result.stopReason === "aborted" ? "cancelled" as const : "failed" as const,
        text, attachments: outputAttachments, error: result.errorMessage, activities: collector.finalSnapshot() };
    }
  };
}
function contextAllowance(room: import("$lib/shared/rooms.js").AgentRoom, agentId: string, input: import("$lib/shared/rooms.js").RoomSubmission, session: import("$lib/shared/rooms.js").RoomSession): number {
  const runtime = getRuntime();
  const agent = runtime.getSettings().agents.find(a => a.id === agentId && a.enabled !== false);
  if (!agent) throw new Error("Agent unavailable");
  const p = project(room);
  const settings = roomSettings(runtime.getSettings(), agent, p);
  if (input.modelKey) settings.modelRouting.textModelKey = input.modelKey;
  const model = resolveModelSelection(settings).model;
  const workspace = path.join(storagePaths.webWorkspaceDir, "rooms", room.id, "runtime");
  const contextStore = new MomRuntimeStore(workspace);
  const contextId = session.contexts.find(m => m.agentId === agentId)?.contextId;
  const privateTokens = contextId ? contextStore.getSessionStatusSnapshot(room.id, contextId).estimatedContextTokens : 0;
  const instructions = buildSystemPrompt(workspace, room.id, contextId ?? room.id, "", { settings, agentId, channel: "web", project: buildRunnerProjectContext(p, contextStore.getScratchDir(room.id)) });
  const inputTokens = Math.ceil(JSON.stringify(input).length / 2) + (input.attachments?.filter(a => a.mediaType === "image").length ?? 0) * 4096;
  return (model.contextWindow ?? settings.compaction.defaultContextWindow) - privateTokens - Math.ceil(instructions.length / 2) - inputTokens - Math.max(4000, settings.compaction.reserveTokens);
}
export function getRoomService(): RoomService {
  if (service) return service;
  const runtime = getRuntime();
  const roomStore = getRoomStore();
  service = new RoomService({
    syncTranscript: (id, messages) => runtime.sessions.syncProjectedMessages(id, messages.map(m => ({ ...m, conversationId: id }))),
    store: roomStore, agents: () => runtime.getSettings().agents,
    memberModelKey: (room, agent) => {
      const selection = resolveModelSelection(roomSettings(runtime.getSettings(), agent, project(room)));
      return `${selection.source}|${selection.providerId}|${selection.modelId}`;
    },
    createSession: (input) => {
      project(input);
      const origin = input.roomId ? "internal:agent-room-session" : "agent-room";
      const s = input.projectId ? runtime.sessions.createProjectConversation(input.projectId, "web:default:owner", "web", origin) : runtime.sessions.createWebConversation("web:default:owner", origin);
      runtime.sessions.renameConversation(s.id, "web", "web:default:owner", input.title);
      return s;
    },
    isSessionAvailable: available,
    renameSession: (id, title) => { runtime.sessions.renameConversation(id, "web", "web:default:owner", title); },
    deleteSession: (id) => {
      const result = runtime.sessionLifecycle.trash({ conversationId: id, requesterExternalUserId: "web:default:owner" });
      if (result.status !== "succeeded") throw new Error(`Session deletion refused: ${result.status}`);
    },
    contextAllowance,
    createRunner,
    assertApprovalAuthority: (e) => {
      const room = roomStore.get(e.roomId);
      const agent = runtime.getSettings().agents.find(a => a.id === e.agentId && a.enabled !== false);
      if (!room || !agent || !room.participants.some(p => p.agentId === e.agentId && p.active)) throw new Error("Approval authority revoked");
      const current = roomPolicy(runtime.getSettings(), room, agent, e.mode);
      if (current.mode === "plan" || (e.approval?.permissionMode && isStricter(current, { mode: e.approval.permissionMode, source: "agent", executionTarget: "none" }))) throw new Error("Approval authority revoked by current restrictions");
    },
    resolveApproval: (e, decision, live) => {
      if (!e.approvalId) throw new Error("Approval unavailable");
      const room = roomStore.get(e.roomId);
      const agent = runtime.getSettings().agents.find(a => a.id === e.agentId && a.enabled !== false);
      if (!room || !agent || !room.participants.some(p => p.agentId === e.agentId && p.active)) throw new Error("Approval authority revoked");
      // Approval always uses current restrictions; the suspended request cannot widen them.
      if (roomPolicy(runtime.getSettings(), room, agent, e.mode).mode === "plan") throw new Error("Approval authority revoked by Plan mode");
      const broker = getApprovalBroker();
      const request = broker.getRequest(e.approvalId);
      if (!live && (request?.capability !== "recovery_review" || request.runId !== e.id)) throw new Error("Approval is no longer live");
      if (request) {
        if (request.status !== "pending" || request.actorId !== e.agentId || request.sessionId !== e.contextId) throw new Error("Approval identity mismatch");
        broker.resolveRequest({ requestId: request.id, status: decision === "reject" ? "rejected" : "approved", selectedScope: "once" });
      } else {
        const host = getHostBashStore();
        const record = host.getApprovalRecord(e.approvalId);
        if (!record || record.status !== "pending" || record.sessionId !== e.contextId || record.scopeId !== e.roomId || record.owner?.kind !== "agent" || record.owner.id !== e.agentId) throw new Error("Approval identity mismatch");
        if (decision === "reject") host.reject(e.roomId, e.approvalId, e.contextId);
        else host.approve(e.roomId, e.approvalId, { scope: "once", persistWhitelist: false, sessionId: e.contextId });
      }
    },
    interruptExecution: (e) => {
      const runId = getRoomStore().contextRun(e.id);
      if (runId) getTurnOrchestrator().updateRunStatus(runId, "interrupted", "Room runtime restarted");
    },
    invalidateApprovals: (e) => {
      if (e.approvalId) {
        getApprovalBroker().resolveRequest({ requestId: e.approvalId, status: "rejected" });
        getHostBashStore().expirePending(e.approvalId);
      }
    }
  });
  service.recover(new Set(piRecoveryCandidates(storagePaths.dataDir, id => getTurnOrchestrator().getRunStatus(id))
    .flatMap(owner => owner.runtimeIdentity?.roomId ? [owner.runtimeIdentity.executionId] : [])));
  return service;
}

export async function saveRoomFile(roomId: string, file: File) {
  getRoomService().view(roomId);
  const bytes = Buffer.from(await file.arrayBuffer());
  const workspace = path.join(storagePaths.webWorkspaceDir, "rooms", roomId, "runtime");
  const attachment = toConversationAttachment(new MomRuntimeStore(workspace).saveAttachment(roomId, file.name, String(Date.now() / 1000), bytes, resolveWebInboundFileMeta(file)));
  const id = randomUUID();
  getRoomStore().saveFile(id, roomId, attachment);
  return { id, attachment };
}
