import type { HookManager } from "$lib/server/agent/hooks/types.js";
import { appendFileSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { filterWeixinMarkdown } from "#weixin-agent-sdk/src/messaging/send.js";
import { type IncomingMessage, WeixinBot } from "$lib/server/channels/weixin/client.js";
import type { RuntimeSettings } from "$lib/server/settings/index.js";
import { isDirectEventDelivery, resolveEventSessionMode, type EventDeliveryMode, type MomEvent } from "$lib/server/agent/events.js";
import { createRunId, momError, momLog, momWarn } from "$lib/server/agent/common/log.js";
import { buildNonInteractiveHostBashApprovalText } from "$lib/server/hostBash/index.js";
import { createRunArchiveNoticeOnComplete } from "$lib/server/channels/shared/runArchiveNotice.js";
import { SharedRuntimeCommandService } from "$lib/server/agent/commands/channelCommands.js";
import type { ChannelInboundMessage } from "$lib/server/agent/core/types.js";
import type { SessionStore } from "$lib/server/sessions/store.js";
import type { MemoryGateway } from "$lib/server/memory/gateway.js";
import type { AiUsageTracker } from "$lib/server/usage/tracker.js";
import type { ModelErrorTracker } from "$lib/server/usage/modelErrorTracker.js";
import { BaseChannelRuntime } from "$lib/server/channels/shared/baseRuntime.js";
import { isEntryStop, isSuperMomoEnabled } from "$lib/server/superMomo/config.js";
import { getSuperMomoService } from "$lib/server/superMomo/service.js";
import type { ChannelDeliveryAdapter } from "$lib/server/superMomo/channelAdapter.js";
import type { SuperMomoAttachmentRef } from "$lib/shared/superMomo.js";
import { rebuildImageContentsFromAttachments } from "$lib/server/channels/shared/attachmentImageContents.js";
import { InboundTaskCoordinator } from "$lib/server/channels/shared/inboundCoordinator.js";
import { SqliteOutbox } from "$lib/server/channels/shared/outbox.js";
import { getProjectStore } from "$lib/server/projects/store.js";
import { extractWeixinAttachments, extractWeixinText, hasWeixinInlineVoiceTranscript } from "$lib/server/channels/weixin/media.js";
import { hasWeixinImageReferenceText, sendWeixinFile, sendWeixinImageReferenceText } from "$lib/server/channels/weixin/outbound.js";
import {
  createToolProgressBatcher,
  formatWeixinToolProgressText,
  isToolProgressBatchText,
  isTransientRunnerProgress,
  isWeixinToolProgressDeliveryText
} from "$lib/server/channels/weixin/toolProgress.js";

export interface WeixinConfig {
  baseUrl?: string;
  allowedChatIds: string[];
}

interface WeixinInboundEvent extends ChannelInboundMessage {
  sourceMessage: IncomingMessage;
}

interface WeixinTextOutboxPayload {
  chatId: string;
  text: string;
  rawText?: string;
  preferReply: boolean;
  sourceMessageId: string;
  contextToken: string;
}

interface WeixinQueuedTaskPayload {
  event: Omit<WeixinInboundEvent, "imageContents" | "sourceMessage">;
  sourceMessage: {
    userId: string;
    text: string;
    type: IncomingMessage["type"];
    rawMessageId: number;
    contextToken: string;
    timestamp: string;
  };
}

function hashNumber(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

function normalizeTimestamp(value: Date): string {
  const millis = Number.isFinite(value.getTime()) ? value.getTime() : Date.now();
  return `${Math.floor(millis / 1000)}.${String(millis % 1000).padStart(3, "0")}`;
}

function normalizeText(text: string): string {
  return String(text ?? "").replace(/\r\n?/g, "\n").trim();
}

function isInlineTextFile(filePath: string): boolean {
  return [".txt", ".md", ".json", ".csv", ".log"].includes(extname(filePath).toLowerCase());
}

function normalizeBufferedErrorText(text: string): string {
  const normalized = normalizeText(text);
  const shortError = normalized.match(/^_Error:\s*([\s\S]*?)_$/);
  if (shortError?.[1]) return `Error: ${shortError[1].trim()}`;
  return normalized;
}

function isWeixinInvalidPayloadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /sendMessage failed:\s*code=-2(?:\D|$)/.test(message);
}

function isRunnerErrorNotice(text: string): boolean {
  const normalized = normalizeText(text);
  return (
    /^_Error:[\s\S]*_$/.test(normalized) ||
    /^Error:/i.test(normalized) ||
    /^Run failed:/i.test(normalized) ||
    normalized === "Sorry, something went wrong." ||
    /^\*✗\s+/.test(normalized)
  );
}

export class WeixinManager extends BaseChannelRuntime {
  private readonly commandService: SharedRuntimeCommandService<IncomingMessage>;

  private bot: WeixinBot | undefined;
  private startSequence = 0;
  private startPromise: Promise<void> | null = null;
  private currentBaseUrl = "";
  private currentAllowedChatIdsKey = "";
  private stopped = true;
  private readonly outbox: SqliteOutbox<WeixinTextOutboxPayload, { delivered: true }>;
  private readonly inboundTasks: InboundTaskCoordinator<WeixinQueuedTaskPayload, IncomingMessage>;
  private readonly sourceMessages = new Map<string, IncomingMessage>();

  constructor(
    getSettings: () => RuntimeSettings,
    updateSettings?: (patch: Partial<RuntimeSettings>) => RuntimeSettings,
    sessionStore?: SessionStore,
    options?: {
      workspaceDir?: string;
      instanceId?: string;
      memory: MemoryGateway;
      usageTracker: AiUsageTracker;
      modelErrorTracker: ModelErrorTracker;
      hookManager: HookManager;
    }
  ) {
    super({
      channel: "weixin",
      defaultWorkspaceName: "channels/weixin",
      getSettings,
      updateSettings,
      sessionStore,
      options
    });
    this.inboundTasks = new InboundTaskCoordinator<WeixinQueuedTaskPayload, IncomingMessage>({
      channel: "weixin",
      instanceId: this.instanceId,
      prepareAdmission: (scopeId, payload, retry) => this.prepareQueuedAdmission(scopeId, payload, retry),
      process: async (payload) => {
        try {
          await this.processEvent(this.rehydrateQueuedEvent(payload));
        } catch (error) {
          momError("weixin", "queue_job_uncaught", {
            botId: this.instanceId,
            chatId: payload.event.chatId,
            queueId: payload.event.messageId,
            error: error instanceof Error ? error.message : String(error)
          });
          await this.sendText(
            payload.event.chatId,
            this.rehydrateSourceMessage(payload.sourceMessage),
            "Internal error."
          );
          throw error;
        }
      },
      enqueueFrontFromCommand: async (input, text) => this.enqueueSyntheticTask(input.scopeId, input.target, text, true)
    });
    this.commandService = this.createSharedCommandService<IncomingMessage>({
      authScopePrefix: "weixin",
      isRunning: (scopeId) => this.isScopeBusy(scopeId),
      stopRun: (scopeId) => this.stopChatWork(scopeId),
      steerRun: (scopeId, text) => this.steerChatWork(scopeId, text),
      followUpRun: (scopeId, text) => this.followUpChatWork(scopeId, text),
      sendText: (sourceMessage, text) => this.replyCommand((sourceMessage as IncomingMessage).userId, sourceMessage, text),
      uploadFile: (sourceMessage, filePath, title, text) =>
        this.sendCommandFile((sourceMessage as IncomingMessage).userId, sourceMessage as IncomingMessage, filePath, title, text),
      onSessionMutation: (scopeId) => {
        void this.writePromptPreview([scopeId]);
      },
      ...this.inboundTasks.toCommandOptions()
    });
    this.outbox = new SqliteOutbox<WeixinTextOutboxPayload, { delivered: true }>({
      channel: "weixin",
      instanceId: this.instanceId,
      deliver: async (payload, record) => {
        await this.deliverTextNow(payload, record.id);
        return { delivered: true };
      }
    });
  }

  apply(cfg: WeixinConfig): void {
    const baseUrl = String(cfg.baseUrl ?? "").trim();
    const allowedChatIds = cfg.allowedChatIds.map((v) => v.trim()).filter(Boolean);
    const allowedChatIdsKey = JSON.stringify([...allowedChatIds].sort());

    momLog("weixin", "apply", {
      botId: this.instanceId,
      hasBaseUrl: Boolean(baseUrl),
      allowedChatCount: allowedChatIds.length
    });

    if (
      this.bot &&
      this.currentBaseUrl === baseUrl &&
      this.currentAllowedChatIdsKey === allowedChatIdsKey
    ) {
      momLog("weixin", "apply_noop_same_config", { botId: this.instanceId });
      void this.writePromptPreview(allowedChatIds);
      return;
    }

    this.stop();

    this.currentBaseUrl = baseUrl;
    this.currentAllowedChatIdsKey = allowedChatIdsKey;
    this.stopped = false;

    const allowed = new Set(allowedChatIds);
    momLog("weixin", "allowed_chat_ids_loaded", {
      mode: allowed.size > 0 ? "whitelist" : "all_chats",
      allowedChatIds: Array.from(allowed)
    });

    const startId = ++this.startSequence;
    this.startPromise = this.startBot(startId, allowed, baseUrl);
    void this.writePromptPreview(allowedChatIds);
  }

  stop(): void {
    this.stopped = true;
    this.startSequence += 1;
    this.startPromise = null;
    if (this.bot) {
      try {
        this.bot.stop();
      } catch (error) {
        momWarn("weixin", "adapter_stop_failed", {
          botId: this.instanceId,
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }
    this.bot = undefined;
    this.currentBaseUrl = "";
    this.currentAllowedChatIdsKey = "";
    momLog("weixin", "adapter_stopped", { botId: this.instanceId });
  }

  private async startBot(startId: number, allowed: Set<string>, baseUrl: string): Promise<void> {
    const bot = new WeixinBot({
      ...(baseUrl ? { baseUrl } : {}),
      onError: (error) => {
        momWarn("weixin", "sdk_error", {
          botId: this.instanceId,
          error: error instanceof Error ? error.message : String(error)
        });
      }
    });
    bot.onMessage((message) => {
      void this.handleIncomingMessage(startId, allowed, message);
    });

    this.bot = bot;

    try {
      momLog("weixin", "login_start", {
        botId: this.instanceId,
        workspaceDir: this.workspaceDir
      });
      await bot.login();
      if (this.stopped || startId !== this.startSequence || this.bot !== bot) {
        bot.stop();
        return;
      }

      momLog("weixin", "adapter_started", {
        botId: this.instanceId,
        allowedChatCount: allowed.size
      });

      await this.outbox.resume();
      await this.inboundTasks.resumeAll();

      await bot.run();
    } catch (error) {
      if (this.stopped || startId !== this.startSequence) {
        return;
      }
      momError("weixin", "adapter_start_failed", {
        botId: this.instanceId,
        error: error instanceof Error ? error.message : String(error)
      });
    } finally {
      if (this.bot === bot) {
        this.bot = undefined;
      }
      if (!this.stopped && startId === this.startSequence) {
        momWarn("weixin", "adapter_stopped_unexpectedly", { botId: this.instanceId });
      }
    }
  }

  private async handleIncomingMessage(startId: number, allowed: Set<string>, message: IncomingMessage): Promise<void> {
    if (this.stopped || startId !== this.startSequence || !this.bot) return;

    const chatId = String(message.userId ?? "").trim();
    const messageId = String(message.raw.message_id ?? "").trim();
    const ts = normalizeTimestamp(message.timestamp);
    const rawText = extractWeixinText(message);
    const text = normalizeText(rawText);
    const hasInlineAudioTranscript = hasWeixinInlineVoiceTranscript(message);

    if (!chatId || !messageId) {
      momWarn("weixin", "message_ignored_missing_identity", {
        botId: this.instanceId,
        chatId,
        messageId
      });
      return;
    }

    if (allowed.size > 0 && !allowed.has(chatId)) {
      momWarn("weixin", "message_blocked_chat", { botId: this.instanceId, chatId, messageId });
      return;
    }

    if (!this.markInboundMessageSeen(chatId, messageId)) {
      momWarn("weixin", "message_dedup_skipped_raw", { botId: this.instanceId, chatId, messageId });
      return;
    }
    this.sourceMessages.set(chatId, message);

    const { attachments, imageContents } = await extractWeixinAttachments({
      chatId,
      ts,
      store: this.store,
      message,
      onWarning: (warning) => {
        momWarn("weixin", "media_extract_failed", {
          botId: this.instanceId,
          chatId,
          messageId,
          warning
        });
      }
    });

    momLog("weixin", "message_received_raw", {
      botId: this.instanceId,
      chatId,
      messageId,
      type: message.type,
      textLength: text.length,
      attachmentCount: attachments.length,
      imageCount: imageContents.length
    });

    if (!text && attachments.length === 0 && imageContents.length === 0) {
      momLog("weixin", "message_ignored_empty", { botId: this.instanceId, chatId, messageId });
      return;
    }

    if (isSuperMomoEnabled(this.getSettings(), "weixin", this.instanceId) && (!text.trim().startsWith("/") || isEntryStop(text))) {
      try {
        const bot = this.bot;
        let typing: Promise<void> | undefined;
        const adapter: ChannelDeliveryAdapter = {
          channel: "weixin",
          showTyping: async () => {
            typing = bot?.sendTyping(chatId);
            await typing;
          },
          finishWorking: async () => {
            const pending = typing;
            typing = undefined;
            if (pending) await pending.then(() => bot?.stopTyping(chatId)).catch(() => {});
            else if (bot) await bot.stopTyping(chatId).catch(() => {});
          },
          sendText: async (input) => {
            // A slow typing ticket can arrive after the answer. Clear it in
            // order without holding up the outgoing message.
            void typing?.then(() => bot?.stopTyping(chatId)).catch(() => {});
            typing = undefined;
            const source = this.sourceMessages.get(input.chatId) ?? message;
            await this.sendText(input.chatId, source, input.text, false);
            return {};
          }
        };
        await getSuperMomoService().ingestChannelInbound({
          media: { workspaceDir: this.store.getWorkspaceDir(), attachments, imageContents },
          scope: {
            kind: "bot", channel: "weixin", instanceId: this.instanceId,
            chatId, senderId: chatId, isGroup: false
          },
          sourceMessageId: `weixin:${chatId}:${messageId}`,
          text: text || (attachments.some((item) => item.isAudio) ? "(voice message received; transcription unavailable)" : "(attachment)"),
          attachments: attachments.map((att, index): SuperMomoAttachmentRef => ({
            kind: "attachment", id: `${messageId}:${index}`, name: att.original,
            mediaType: att.mimeType ?? att.mediaType, sizeBytes: att.size
          })),
          adapter,
          operatorId: chatId
        });
      } catch (error) {
        momError("weixin", "super_momo_inbound_failed", {
          botId: this.instanceId, chatId, messageId,
          error: error instanceof Error ? error.message : String(error)
        });
      }
      return;
    }

    const lowered = text.toLowerCase();

    const commandText = lowered === "stop" ? "/stop" : text;
    const handled = await this.handleCommand(chatId, commandText, message);
    if (handled) {
      return;
    }

    const event: WeixinInboundEvent = {
      chatId,
      chatType: "private",
      messageId: Number(message.raw.message_id ?? Date.now()),
      userId: chatId,
      text: text || (attachments.some((item) => item.isAudio) ? "(voice message received; transcription unavailable)" : "(attachment)"),
      ts,
      attachments,
      imageContents,
      hasInlineAudioTranscript,
      sourceMessage: message
    };

    const runId = createRunId(chatId, event.messageId);
    (event as WeixinInboundEvent & { runId?: string }).runId = runId;

    const logged = this.store.logMessage(chatId, {
      date: new Date().toISOString(),
      ts: event.ts,
      messageId: event.messageId,
      user: event.userId,
      userName: event.userName,
      text: event.text,
      attachments: event.attachments,
      isBot: false
    });

    if (!logged) {
      momWarn("weixin", "message_dedup_skipped", { botId: this.instanceId, runId, chatId, messageId: event.messageId });
      return;
    }

    const queuedEvent: WeixinInboundEvent = {
      ...event,
      sessionId: this.store.getActiveSession(chatId),
      imageContents: []
    };

    const queueId = this.inboundTasks.enqueue(chatId, this.serializeQueuedEvent(queuedEvent), {
      preview: queuedEvent.text
    });
    const queueState = this.inboundTasks.peek(chatId, queueId);
    if (queueState.status === "pending") {
      momLog("weixin", "message_queued_while_busy", {
        botId: this.instanceId,
        runId,
        chatId,
        queueId
      });
      await this.replyCommand(chatId, message, this.buildQueuedBusyNotice(queueId));
    }
  }

  private async processEvent(event: WeixinInboundEvent, preferReplyInitial = true): Promise<void> {
    const chatId = event.chatId;
    let preferReply = preferReplyInitial;
    let hasVisibleNonErrorReply = false;
    let lastBufferedError = "";

    const settings = this.getSettings();
    const weixinInstance = settings.channels?.weixin?.instances?.find((item) => item.id === this.instanceId);
    const selectedProject = getProjectStore().getChannelBinding("weixin", this.instanceId, event.scopeId || chatId);
    const displayConfig = {
      toolProgress: selectedProject?.toolProgress ?? weixinInstance?.display?.toolProgress ?? settings.display?.toolProgress ?? "all",
      showReasoning: selectedProject?.showReasoning ?? weixinInstance?.display?.showReasoning ?? settings.display?.showReasoning ?? "off",
      gatewayNotifyInterval: weixinInstance?.display?.gatewayNotifyInterval ?? settings.display?.gatewayNotifyInterval ?? 0
    };

    const messagesBuffer: string[] = [];

    const sendRawText = async (text: string): Promise<void> => {
      await this.sendText(chatId, event.sourceMessage, text, preferReply);
      preferReply = false;
    };

    const flushBuffer = async (): Promise<void> => {
      if (messagesBuffer.length === 0) return;
      const combinedText = messagesBuffer.join("\n\n").trim();
      messagesBuffer.length = 0;
      if (combinedText) {
        await sendRawText(combinedText);
      }
    };

    const sendVisibleText = async (text: string, options?: { allowFinalError?: boolean }): Promise<void> => {
      if (!options?.allowFinalError && isTransientRunnerProgress(text)) {
        if (displayConfig.toolProgress === "off") {
          return;
        }
        const formatted = formatWeixinToolProgressText(text);
        messagesBuffer.push(formatted);
        return;
      }
      if (!options?.allowFinalError && bufferIfWeixinRunnerError(text)) {
        return;
      }
      if (!isRunnerErrorNotice(text)) {
        hasVisibleNonErrorReply = true;
      }
      messagesBuffer.push(text);
    };

    const bufferIfWeixinRunnerError = (text: string): boolean => {
      if (isTransientRunnerProgress(text)) {
        return false;
      }
      if (isRunnerErrorNotice(text)) {
        lastBufferedError = normalizeBufferedErrorText(text);
        return true;
      }
      return false;
    };

    await this.runSharedTextTask(chatId, event, {
      response: {
        sendText: async (text) => {
          await sendVisibleText(text);
          return null;
        },
        respondInThread: async (text) => {
          await sendVisibleText(text);
        },
        setTyping: async (isTyping) => {
          if (!this.bot) return;
          try {
            if (isTyping) {
              await this.bot.sendTyping(chatId);
            } else {
              await this.bot.stopTyping(chatId);
            }
          } catch (error) {
            momWarn("weixin", "typing_update_failed", {
              botId: this.instanceId,
              chatId,
              isTyping,
              error: error instanceof Error ? error.message : String(error)
            });
          }
        }
      },
      createBotMessageId: () => hashNumber(`${Date.now()}-${Math.random()}`),
      normalizeText,
      onSessionAppendWarning: (error) => {
        momWarn("weixin", "session_assistant_append_failed", {
          botId: this.instanceId,
          chatId,
          error: error instanceof Error ? error.message : String(error)
        });
      },
      onRunnerEvent: async (runnerEvent) => {
        if (runnerEvent.type !== "tool_execution_end" || !runnerEvent.hostBashApproval) return;
        await flushBuffer();
        await sendRawText(buildNonInteractiveHostBashApprovalText(runnerEvent.hostBashApproval));
      },
      onRunComplete: createRunArchiveNoticeOnComplete({
        scopeId: chatId,
        shouldSend: (scopeId) => this.commandService.shouldSendRunArchiveNotice(scopeId),
        sendVisibleText
      }),
      replaceWithoutEdit: async (text, state) => {
        if (isTransientRunnerProgress(text)) {
          await sendVisibleText(text);
          state.hasResponded = true;
          state.accumulatedText = text;
          return;
        }
        if (bufferIfWeixinRunnerError(text)) {
          state.hasResponded = true;
          state.accumulatedText = text;
          return;
        }
        if (text === state.accumulatedText.trim()) return;
        // 已送达的主回答就是可见回复：缓冲的运行错误兜底不能再追加在它后面
        hasVisibleNonErrorReply = true;
        if (state.accumulatedText) {
          const idx = messagesBuffer.indexOf(state.accumulatedText);
          if (idx !== -1) {
            messagesBuffer.splice(idx, 1);
          }
        }
        messagesBuffer.push(text);
        state.hasResponded = true;
        state.accumulatedText = text;
      },
      uploadWithoutHandle: async (filePath, title, text, fallbackCtx) => {
        await flushBuffer();
        try {
          await sendWeixinFile({
            filePath,
            toUserId: chatId,
            contextToken: event.sourceMessage._contextToken,
            caption: title,
            text,
            baseUrlOverride: this.currentBaseUrl || undefined
          });
          hasVisibleNonErrorReply = true;
          return;
        } catch (error) {
          momWarn("weixin", "upload_file_failed", {
            botId: this.instanceId,
            chatId,
            filePath,
            error: error instanceof Error ? error.message : String(error)
          });
          if (isInlineTextFile(filePath)) {
            try {
              const inlineText = readFileSync(filePath, "utf8").trim();
              if (inlineText) {
                await fallbackCtx.respond(inlineText);
                return;
              }
            } catch {
              // Fall through to plain failure notice.
            }
          }
          await fallbackCtx.respond(`微信这边回文件失败了：${filePath.split("/").pop() || "附件"}`);
          throw error;
        }
      }
    });

    if (!hasVisibleNonErrorReply && lastBufferedError) {
      messagesBuffer.push(lastBufferedError);
    }
    await flushBuffer();
  }

  private resolveEventDeliveryMode(task: MomEvent): EventDeliveryMode {
    return task.delivery === "text" ? "text" : "agent";
  }

  async triggerTask(event: unknown, _filename: string): Promise<void> {
    const task = event as MomEvent;
    if (!task || typeof task !== "object" || typeof task.chatId !== "string" || typeof task.text !== "string") {
      momWarn("weixin", "trigger_task_invalid_payload", { filename: _filename });
      throw new Error("Invalid task payload");
    }

    const delivery = this.resolveEventDeliveryMode(task);
    momLog("weixin", "trigger_task_start", {
      filename: _filename,
      chatId: task.chatId,
      eventType: task.type,
      delivery
    });

    try {
      const now = Date.now();
      const syntheticMessage: IncomingMessage = {
        userId: task.chatId,
        text: task.text,
        type: "text",
        raw: ({ message_id: now } as unknown) as IncomingMessage["raw"],
        _contextToken: "",
        timestamp: new Date(now)
      };

      if (isDirectEventDelivery(delivery)) {
        await this.sendText(task.chatId, syntheticMessage, task.text, false);
        this.persistDirectEventMessage(task, task.status?.runId);
        momLog("weixin", "trigger_task_text_done", { filename: _filename, chatId: task.chatId });
        return;
      }

      const syntheticEvent: WeixinInboundEvent = {
        chatId: task.chatId,
        chatType: "private",
        messageId: now,
        userId: task.chatId,
        userName: "EVENT",
        text: task.text,
        ts: normalizeTimestamp(new Date(now)),
        attachments: [],
        imageContents: [],
        sourceMessage: syntheticMessage,
        isEvent: true,
        taskId: task.taskId,
                agentId: task.agentId,
        sessionId: task.sessionId,
        sessionMode: resolveEventSessionMode(task)
      };
      (syntheticEvent as WeixinInboundEvent & { runId?: string }).runId = task.status?.runId;

      await this.processEvent(syntheticEvent, false);
      momLog("weixin", "trigger_task_agent_done", { filename: _filename, chatId: task.chatId });
    } catch (error) {
      momError("weixin", "trigger_task_failed", {
        filename: _filename,
        chatId: task.chatId,
        eventType: task.type,
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  private async sendText(chatId: string, sourceMessage: IncomingMessage, text: string, preferReply = false): Promise<void> {
    const rawText = normalizeText(String(text ?? ""));
    const normalized = normalizeText(filterWeixinMarkdown(rawText));
    if (!normalized && !hasWeixinImageReferenceText(rawText)) return;

    const payload: WeixinTextOutboxPayload = {
      chatId,
      text: normalized,
      rawText,
      preferReply,
      sourceMessageId: String(sourceMessage.raw.message_id ?? ""),
      contextToken: String(sourceMessage._contextToken ?? "")
    };
    await this.outbox.enqueue(chatId, payload);
  }

  async sendInternalNotice(
    chatId: string,
    text: string,
    metadata: { kind: string; filename: string }
  ): Promise<void> {
    const sourceMessage = this.sourceMessages.get(chatId) ?? {
      userId: chatId,
      text: "",
      type: "text",
      raw: { message_id: Date.now() } as unknown as IncomingMessage["raw"],
      _contextToken: this.bot?.getContextToken(chatId) ?? "",
      timestamp: new Date()
    };
    await this.sendText(chatId, sourceMessage, text, false);
    momLog("weixin", "internal_notice_sent", {
      botId: this.instanceId,
      chatId,
      kind: metadata.kind,
      filename: metadata.filename,
      textLength: text.length
    });
  }

  private async deliverTextNow(payload: WeixinTextOutboxPayload, queueId: number): Promise<void> {
    if (!this.bot) {
      throw new Error("Weixin bot is not running.");
    }

    const contextToken = payload.contextToken || this.bot.getContextToken(payload.chatId) || "";
    if (!contextToken) {
      throw new Error("Missing Weixin context token for outbound delivery.");
    }

    const deliveryId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const logPayload = {
      deliveryId,
      queueId,
      chatId: payload.chatId,
      preferReply: payload.preferReply,
      sourceMessageId: payload.sourceMessageId,
      textPreview: payload.text.slice(0, 200),
      contextTokenSource: payload.contextToken ? "payload" : "cache"
    };

    this.recordDelivery(payload.chatId, "attempt", logPayload);
    momLog("weixin", "outbound_text_attempt", logPayload);

    try {
      const imageSent = await sendWeixinImageReferenceText({
        text: payload.rawText || payload.text,
        toUserId: payload.chatId,
        contextToken,
        baseUrlOverride: this.currentBaseUrl || undefined
      });
      if (imageSent) {
        this.recordDelivery(payload.chatId, "success", { ...logPayload, mode: "image_reference" });
        momLog("weixin", "outbound_image_reference_success", { ...logPayload, mode: "image_reference" });
        return;
      }
      const safeText = isToolProgressBatchText(payload.text)
        ? formatWeixinToolProgressText(payload.text)
        : payload.text;
      await this.bot.sendText(payload.chatId, safeText, contextToken);
      this.recordDelivery(payload.chatId, "success", logPayload);
      momLog("weixin", "outbound_text_success", logPayload);
    } catch (error) {
      const failurePayload = {
        ...logPayload,
        error: error instanceof Error ? error.message : String(error)
      };
      if (
        isWeixinInvalidPayloadError(error) &&
        (isWeixinToolProgressDeliveryText(payload.rawText || "") || isWeixinToolProgressDeliveryText(payload.text))
      ) {
        this.recordDelivery(payload.chatId, "failure", { ...failurePayload, dropped: true, reason: "invalid_tool_progress_payload" });
        momWarn("weixin", "outbound_tool_progress_dropped", {
          ...failurePayload,
          reason: "invalid_tool_progress_payload"
        });
        return;
      }
      this.recordDelivery(payload.chatId, "failure", failurePayload);
      momError("weixin", "outbound_text_failure", failurePayload);
      throw error;
    }
  }

  private recordDelivery(chatId: string, stage: "attempt" | "success" | "failure", payload: Record<string, unknown>): void {
    const filePath = join(this.store.getChatDir(chatId), "delivery.jsonl");
    appendFileSync(filePath, `${JSON.stringify({
      ts: new Date().toISOString(),
      stage,
      ...payload
    })}\n`, "utf8");
  }

  private async replyCommand(chatId: string, sourceMessage: IncomingMessage, text: string): Promise<void> {
    await this.sendText(chatId, sourceMessage, text, true);
  }

  private async sendCommandFile(
    chatId: string,
    sourceMessage: IncomingMessage,
    filePath: string,
    title?: string,
    text?: string
  ): Promise<void> {
    if (!this.bot) {
      throw new Error("Weixin bot is not running.");
    }
    const contextToken = String(sourceMessage._contextToken ?? "") || this.bot.getContextToken(chatId) || "";
    if (!contextToken) {
      throw new Error("Missing Weixin context token for outbound file delivery.");
    }
    await sendWeixinFile({
      filePath,
      toUserId: chatId,
      contextToken,
      caption: title,
      text,
      baseUrlOverride: this.currentBaseUrl || undefined
    });
  }

  private serializeQueuedEvent(event: WeixinInboundEvent): WeixinQueuedTaskPayload {
    const {
      sourceMessage,
      imageContents: _imageContents,
      ...serializableEvent
    } = event;
    return {
      event: serializableEvent,
      sourceMessage: {
        userId: sourceMessage.userId,
        text: sourceMessage.text,
        type: sourceMessage.type,
        rawMessageId: Number(sourceMessage.raw.message_id ?? event.messageId),
        contextToken: String(sourceMessage._contextToken ?? ""),
        timestamp: sourceMessage.timestamp.toISOString()
      }
    };
  }

  private prepareQueuedAdmission(scopeId: string, payload: WeixinQueuedTaskPayload, retry: boolean): void {
    const event: ChannelInboundMessage = { ...payload.event, imageContents: [] };
    this.snapshotInboundThinkingPolicy(scopeId, event, retry);
    payload.event.runId = event.runId;
    payload.event.sessionId = event.sessionId;
  }

  private rehydrateQueuedEvent(payload: WeixinQueuedTaskPayload): WeixinInboundEvent {
    return {
      ...payload.event,
      imageContents: rebuildImageContentsFromAttachments(payload.event.attachments, this.workspaceDir, (attachment, error) => {
        momWarn("weixin", "queued_image_restore_failed", {
          botId: this.instanceId,
          chatId: payload.event.chatId,
          file: attachment.local,
          error: error instanceof Error ? error.message : String(error)
        });
      }),
      sourceMessage: this.rehydrateSourceMessage(payload.sourceMessage)
    };
  }

  private rehydrateSourceMessage(source: WeixinQueuedTaskPayload["sourceMessage"]): IncomingMessage {
    return {
      userId: source.userId,
      text: source.text,
      type: source.type,
      raw: ({ message_id: source.rawMessageId } as unknown) as IncomingMessage["raw"],
      _contextToken: source.contextToken,
      timestamp: new Date(source.timestamp)
    };
  }

  private async enqueueSyntheticTask(chatId: string, sourceMessage: IncomingMessage, text: string, front: boolean): Promise<number | null> {
    const normalized = normalizeText(text);
    if (!normalized) return null;
    return this.inboundTasks.enqueue(chatId, this.serializeQueuedEvent({
      chatId,
      scopeId: chatId,
      chatType: "private",
      messageId: Date.now(),
      userId: chatId,
      userName: "QUEUE",
      text: normalized,
      ts: normalizeTimestamp(new Date()),
      attachments: [],
      imageContents: [],
      sessionId: this.store.getActiveSession(chatId),
      sourceMessage,
      hasInlineAudioTranscript: false
    }), { front, preview: normalized });
  }

  private async handleCommand(chatId: string, text: string, sourceMessage: IncomingMessage): Promise<boolean> {
    const parts = text.split(/\s+/);
    const cmd = parts[0]?.toLowerCase() || "";

    if (cmd === "/chatid") {
      await this.replyCommand(chatId, sourceMessage, `chat_id: ${chatId}`);
      return true;
    }
    return this.commandService.handle({
      chatId,
      scopeId: chatId,
      text,
      target: sourceMessage
    });
  }

}
