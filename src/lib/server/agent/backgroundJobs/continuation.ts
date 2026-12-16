import type { ChannelManager } from "$lib/server/channels/registry.js";
import type { RuntimeSettings } from "$lib/server/settings/index.js";
import type { MemoryGateway } from "$lib/server/memory/gateway.js";
import type { AiUsageTracker } from "$lib/server/usage/tracker.js";
import type { ModelErrorTracker } from "$lib/server/usage/modelErrorTracker.js";
import type { HookManager } from "$lib/server/agent/hooks/index.js";
import type { SessionStore } from "$lib/server/sessions/store.js";
import type { ChannelInboundMessage } from "$lib/server/agent/core/types.js";
import { RunnerPool, snapshotAllRuntimeRuns } from "$lib/server/agent/core/runnerPool.js";
import { getTurnOrchestrator } from "$lib/server/agent/core/turnOrchestrator.js";
import { MomRuntimeStore } from "$lib/server/agent/session/store.js";
import { buildRunnerProjectContext } from "$lib/server/projects/context.js";
import { getProjectStore } from "$lib/server/projects/store.js";
import {
  getOrCreateProjectRuntimeHandle,
  projectRuntimeWorkspaceDir
} from "$lib/server/projects/runtimeCache.js";
import { getHostBashStore } from "$lib/server/hostBash/index.js";
import { getApprovalBroker } from "$lib/server/approval/approvalBroker.js";
import { runBackgroundConversation } from "$lib/server/app/backgroundConversation.js";
import type { BackgroundJobRecord, ContinueBackgroundJob } from "./types.js";

export interface BackgroundContinuationDeps {
  sessions: SessionStore;
  getSettings: () => RuntimeSettings;
  updateSettings: (patch: Partial<RuntimeSettings>) => RuntimeSettings;
  usageTracker: AiUsageTracker;
  modelErrorTracker: ModelErrorTracker;
  memory: MemoryGateway;
  hookManager: HookManager;
  channelManagers: Map<string, Map<string, ChannelManager>>;
}

function isSessionBusy(sessionId: string): boolean {
  try {
    if (snapshotAllRuntimeRuns().some((run) => run.sessionId === sessionId)) return true;
  } catch {
    // A monitoring failure must not wedge completion delivery.
  }
  try {
    if (getTurnOrchestrator().getWaitingApprovalRun(sessionId)) return true;
  } catch {
    // Best-effort busy probe.
  }
  try {
    if (getHostBashStore().listPending().some((request) => request.sessionId === sessionId)) return true;
  } catch {
    // Best-effort busy probe.
  }
  try {
    if (getApprovalBroker().listPendingRequests().some((request) => request.sessionId === sessionId)) return true;
  } catch {
    // Best-effort busy probe.
  }
  return false;
}

function buildContinuationMessage(job: BackgroundJobRecord): ChannelInboundMessage {
  const lines = [
    "[Background job update]",
    "A background shell command started earlier in this session has finished.",
    `Job ID: ${job.id}`,
    `Status: ${job.status}`,
    `Exit code: ${job.exitCode === null ? "none" : job.exitCode}`,
    ...(job.signal ? [`Signal: ${job.signal}`] : []),
    ...(job.error ? [`Runtime error: ${job.error}`] : []),
    `Command: ${job.command}`,
    `Working directory: ${job.cwd}`,
    `Log file: ${job.logPath}`,
    `Started: ${job.startedAt}`,
    `Finished: ${job.finishedAt ?? "unknown"}`,
    "",
    "Continue this conversation and give the user a concise update in their language. Read the log file with the read tool if you need details. Explain what happened, whether it succeeded or failed, and the next step if it failed. Do not start unrelated work."
  ];
  const now = Date.now();
  return {
    chatId: job.messageChatId || job.runnerChatId,
    workspaceId: job.workspaceId,
    chatType: "private",
    messageId: now,
    userId: "EVENT",
    userName: "EVENT",
    text: lines.join("\n"),
    ts: (now / 1000).toFixed(6),
    attachments: [],
    imageContents: [],
    isEvent: true,
    sessionId: job.sessionId,
    ...(job.agentId ? { agentId: job.agentId } : {})
  };
}

function fallbackAnswer(job: BackgroundJobRecord, chinese: boolean): string {
  if (chinese) {
    if (job.status === "completed") {
      return `后台任务 ${job.id} 已完成。日志：${job.logPath}`;
    }
    const reason = job.error ? `原因：${job.error}` : `状态：${job.status}`;
    return `后台任务 ${job.id} 未成功完成（${reason}）。日志：${job.logPath}`;
  }
  if (job.status === "completed") {
    return `Background job ${job.id} completed. Log: ${job.logPath}`;
  }
  const reason = job.error ? `Reason: ${job.error}` : `Status: ${job.status}`;
  return `Background job ${job.id} did not complete successfully (${reason}). Log: ${job.logPath}`;
}

export function createBackgroundJobContinuation(deps: BackgroundContinuationDeps): ContinueBackgroundJob {
  return async (job, helpers) => {
    if (isSessionBusy(job.sessionId)) {
      return { status: "waiting", reason: "session_busy" };
    }

    let answer = (job.continuationAnswer ?? "").trim();
    if (!answer) {
      const settings = deps.getSettings();
      const project = job.projectId ? getProjectStore().get(job.projectId) : undefined;
      if (job.projectId && !project) {
        throw new Error(`Project ${job.projectId} is no longer available.`);
      }

      let runnerStore: MomRuntimeStore;
      let runnerPool: RunnerPool;
      let runnerChatId = job.runnerChatId;
      let projectContext: ReturnType<typeof buildRunnerProjectContext>;
      if (project) {
        const handle = getOrCreateProjectRuntimeHandle(project.id, () => {
          const store = new MomRuntimeStore(projectRuntimeWorkspaceDir(project.id));
          const pool = new RunnerPool(
            "web",
            store,
            deps.getSettings,
            deps.updateSettings,
            deps.usageTracker,
            deps.modelErrorTracker,
            deps.memory,
            deps.hookManager
          );
          return { store, pool };
        });
        runnerStore = handle.store;
        runnerPool = handle.pool;
        projectContext = buildRunnerProjectContext(project, runnerStore.getScratchDir(runnerChatId));
      } else {
        runnerStore = new MomRuntimeStore(job.workspaceDir, {
          source: { channel: job.channel, botId: job.storeBotId }
        });
        runnerPool = new RunnerPool(
          job.channel,
          runnerStore,
          deps.getSettings,
          deps.updateSettings,
          deps.usageTracker,
          deps.modelErrorTracker,
          deps.memory,
          deps.hookManager
        );
        projectContext = undefined;
      }

      const runner = runnerPool.get(runnerChatId, job.sessionId);
      const message = buildContinuationMessage(job);
      const outcome = await runBackgroundConversation(runner, {
        channel: job.channel,
        message,
        workspaceDir: runnerStore.getWorkspaceDir(),
        chatDir: runnerStore.getChatDir(runnerChatId),
        project: projectContext,
        modelKeyOverride: job.modelKeyOverride ?? project?.modelKey,
        retention: "turn_only",
        assistantRetention: "standard"
      }, deps.sessions);
      if (outcome.stopReason === "waiting_for_approval") {
        return { status: "waiting", reason: "waiting_for_approval" };
      }
      const chinese = /^zh/i.test(String(settings.locale ?? "zh"));
      answer = outcome.answer.trim() || outcome.errorMessage?.trim() || fallbackAnswer(job, chinese);
      helpers.setAnswer(answer);
    }

    const delivery = job.deliveryTarget;
    if (delivery.channel !== "web") {
      const manager = deps.channelManagers.get(delivery.channel)?.get(delivery.instanceId);
      if (!manager?.sendInternalNotice) {
        return { status: "waiting", reason: "channel_manager_unavailable" };
      }
      if (manager.getWorkspaceDir && delivery.workspaceDir && manager.getWorkspaceDir() !== delivery.workspaceDir) {
        return { status: "waiting", reason: "channel_workspace_unavailable" };
      }
      await manager.sendInternalNotice(delivery.chatId, answer, {
        kind: "background_job",
        filename: job.id,
        deliveryKey: job.deliveryKey
      });
    }
    return { status: "delivered", answer };
  };
}
