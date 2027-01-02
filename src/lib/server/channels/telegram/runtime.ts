import type { HookManager } from "$lib/server/agent/hooks/types.js";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { basename, extname, join } from "node:path";
import { Bot, InlineKeyboard, InputFile } from "grammy";
import type { RuntimeSettings } from "$lib/server/settings/index.js";
import type { HostBashApprovalPrompt } from "$lib/server/hostBash/index.js";
import {
  isDirectEventDelivery,
  resolveEventSessionMode,
  type MomEvent,
  type EventDeliveryMode
} from "$lib/server/agent/events.js";
import { createRunId, momError, momLog, momWarn } from "$lib/server/agent/common/log.js";
import { formatSubagentProgressLabel, formatSubagentProgressSummary } from "$lib/server/agent/subagentProgress.js";
import { SharedRuntimeCommandService } from "$lib/server/agent/commands/channelCommands.js";
import { SharedInteractionService } from "$lib/server/agent/interactions/service.js";
import { SqliteInteractionPromptStore } from "$lib/server/agent/interactions/promptStore.js";
import type { InteractionContext, InteractionOutcome, InteractionView } from "$lib/server/agent/interactions/types.js";
import { formatRunArchiveNotice } from "$lib/server/agent/session/runDetail.js";
import type { ChannelInboundMessage, MomContext } from "$lib/server/agent/core/types.js";
import { DisplayFormatter } from "$lib/server/agent/core/displayFormatter.js";
import type { SessionStore } from "$lib/server/sessions/store.js";
import type { MemoryGateway } from "$lib/server/memory/gateway.js";
import type { AiUsageTracker } from "$lib/server/usage/tracker.js";
import type { ModelErrorTracker } from "$lib/server/usage/modelErrorTracker.js";
import {
  buildTelegramLinkPreviewOptions,
  chunkTelegramText,
  describeTelegramError,
  editTelegramExpandableMessage,
  editTelegramMessage,
  editTelegramText,
  sendTelegramChatAction,
  sendTelegramDraft,
  sendTelegramExpandableMessage,
  sendTelegramText,
  sendTelegramTextSafely,
  setTelegramMessageReaction,
  summarizeTelegramToolProgressText,
  supportsTelegramDraft,
  syncTelegramTextMessages,
  type TelegramChatAction
} from "$lib/server/channels/telegram/formatting.js";
import { BaseChannelRuntime } from "$lib/server/channels/shared/baseRuntime.js";
import { isEntryStop, isSuperMomoEnabled } from "$lib/server/superMomo/config.js";
import { getSuperMomoService } from "$lib/server/superMomo/service.js";
import type { ChannelDeliveryAdapter } from "$lib/server/superMomo/channelAdapter.js";
import type { SuperMomoAttachmentRef } from "$lib/shared/superMomo.js";
import { imageContentFromSavedAttachment, rebuildImageContentsFromAttachments } from "$lib/server/channels/shared/attachmentImageContents.js";
import { sendVoiceWithFallback } from "$lib/server/channels/shared/audio.js";
import { InboundTaskCoordinator } from "$lib/server/channels/shared/inboundCoordinator.js";
import { SqliteOutbox, type OutboxErrorDisposition, type OutboxReceipt } from "$lib/server/channels/shared/outbox.js";
import type { ParsedRelativeReminder, StatusSession } from "$lib/server/channels/telegram/types.js";
import {
  TELEGRAM_GROUP_MENU_COMMANDS,
  TELEGRAM_MENU_COMMANDS,
  TELEGRAM_SHARED_COMMANDS
} from "$lib/server/channels/telegram/commands.js";
import { isChineseLocale } from "$lib/server/agent/commands/i18n.js";
import { isTelegramBotMention, stripTelegramBotMention, type TelegramMessageEntityLike } from "$lib/server/channels/telegram/mentions.js";
import { buildTelegramMemoryReviewKeyboard, parseTelegramMemoryReviewCallback } from "$lib/server/channels/telegram/memoryReview.js";
import {
  buildTelegramForceReplyMarkup,
  buildTelegramInteractionKeyboard,
  formatTelegramInputPrompt,
  formatTelegramInteractionView,
  summarizeTelegramCallbackToast
} from "$lib/server/channels/telegram/interaction.js";
import { TelegramMediaGroupBuffer, type TelegramMediaGroupEntry } from "$lib/server/channels/telegram/mediaGroup.js";
import {
  buildTelegramEnrichedInboundText,
  extractTelegramRichFallbackText
} from "$lib/server/channels/telegram/inboundContext.js";
import { formatMemoryReviewDecision, formatMemoryReviewItem, type MemoryCandidateReview, type MemoryReviewItem } from "$lib/server/memory/review.js";

export interface TelegramConfig {
  token: string;
  allowedChatIds: string[];
}

interface TelegramCommandTarget {
  chatId: string;
  scopeId: string;
  messageThreadId?: number;
}

interface TelegramOutboxPayload {
  chatId: string;
  text: string;
  kind?: string;
  filename?: string;
}

export function classifyTelegramOutboxError(error: unknown): OutboxErrorDisposition {
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (/Telegram bot is not running/i.test(message)) return "permanent";
  if (/\b(400|401|403|404)\b|Unauthorized|Forbidden|bot was blocked|chat not found|Bad Request|user is deactivated/i.test(message)) {
    return "permanent";
  }
  return "retryable";
}

// Orchestrates Telegram-specific command flow, event handling, and runner lifecycle.
// Leaf concerns like queueing and text formatting live in sibling files.
export class TelegramManager extends BaseChannelRuntime {
  private static readonly TELEGRAM_TEXT_SOFT_LIMIT = 3800;
  private static readonly STREAM_RENDER_INTERVAL_MS = 1000;
  private static readonly DRAFT_RENDER_INTERVAL_MS = 350;
  private static readonly TYPING_HEARTBEAT_INTERVAL_MS = 4000;
  private static readonly STREAM_EDIT_RETRY_AFTER_CAP_MS = 1500;
  private static readonly STREAM_EDIT_REQUEST_TIMEOUT_MS = 5000;
  private readonly commandService: SharedRuntimeCommandService<TelegramCommandTarget>;
  private readonly interactionService: SharedInteractionService<TelegramCommandTarget>;
  private readonly inboundTasks: InboundTaskCoordinator<ChannelInboundMessage, TelegramCommandTarget>;
  private readonly outbox: SqliteOutbox<TelegramOutboxPayload, { messageId: number }>;
  private readonly memoryReview: MemoryCandidateReview;
  private bot: Bot | undefined;
  private mediaGroupBuffer: TelegramMediaGroupBuffer<any> | null = null;
  private nextDraftId = 1;
  private currentToken = "";
  private currentAllowedChatIdsKey = "";
  private botUsername = "";
  private readonly hostBashApprovalActions = new Map<string, {
    scopeId: string;
    requestId: string;
    action: "approve" | "approve_once" | "approve_session" | "approve_persistent" | "reject";
  }>();
  private authDisabled = false;

  private allocateDraftId(): number {
    const id = this.nextDraftId;
    this.nextDraftId = this.nextDraftId >= 2_000_000_000 ? 1 : this.nextDraftId + 1;
    return id;
  }

  private resolveToolChatAction(toolName?: string | null): TelegramChatAction {
    const name = String(toolName ?? "").toLowerCase();
    if (!name) return "typing";
    if (name.includes("image") || name.includes("photo") || name.includes("screenshot") || name.includes("vision")) {
      return "upload_photo";
    }
    if (name.includes("voice") || name.includes("tts") || name.includes("audio") || name.includes("speech")) {
      return "record_voice";
    }
    if (name.includes("video")) {
      return "upload_video";
    }
    if (name.includes("write") || name.includes("document") || name.includes("export") || name.includes("pdf") || name.includes("xlsx") || name.includes("docx")) {
      return "upload_document";
    }
    return "typing";
  }

  private splitReasoningForExpandable(markdown: string): { header: string; body: string } {
    const normalized = String(markdown ?? "").replace(/\r\n?/g, "\n").trim();
    const lines = normalized.split("\n");
    const firstLine = (lines[0] ?? "").replace(/^\*+|\*+$/g, "").replace(/\*/g, "").trim();
    const restLines = lines.slice(1).map((line) => line.replace(/^>\s?/, ""));
    if (restLines.some((line) => line.trim())) {
      return {
        header: firstLine || "思考过程",
        body: restLines.join("\n").trim()
      };
    }
    return {
      header: "思考过程",
      body: normalized.replace(/^>\s?/gm, "").trim()
    };
  }

  private buildChatScopeId(chatId: string, messageThreadId?: number | null): string {
    return Number.isFinite(messageThreadId) && Number(messageThreadId) > 0
      ? `${chatId}__topic_${messageThreadId}`
      : chatId;
  }

  private parseChatScopeId(scopeId: string): { chatId: string; messageThreadId?: number } {
    const match = String(scopeId).match(/^(.*)__topic_(\d+)$/);
    if (!match) return { chatId: scopeId };
    return {
      chatId: match[1],
      messageThreadId: Number.parseInt(match[2], 10)
    };
  }

  private resolveEventScopeId(event: Pick<ChannelInboundMessage, "chatId" | "scopeId" | "messageThreadId">): string {
    return event.scopeId || this.buildChatScopeId(event.chatId, event.messageThreadId);
  }

  private buildTelegramSendOptions(messageThreadId?: number | null): Record<string, unknown> | undefined {
    return Number.isFinite(messageThreadId) && Number(messageThreadId) > 0
      ? { message_thread_id: messageThreadId }
      : undefined;
  }

  private mergeTelegramSendOptions(
    base: Record<string, unknown> | undefined,
    extra: Record<string, unknown> | undefined
  ): Record<string, unknown> | undefined {
    if (base && extra) return { ...base, ...extra };
    return extra ?? base;
  }

  private getScopeIdFromTelegramContext(ctx: { chat?: { id?: string | number }; msg?: { message_thread_id?: number } }): string {
    const chatId = String(ctx.chat?.id ?? "");
    const messageThreadId = Number.isFinite(ctx.msg?.message_thread_id) ? Number(ctx.msg?.message_thread_id) : undefined;
    return this.buildChatScopeId(chatId, messageThreadId);
  }

  private buildTelegramCommandTarget(ctx: { chat?: { id?: string | number }; msg?: { message_thread_id?: number } }): TelegramCommandTarget {
    const chatId = String(ctx.chat?.id ?? "");
    const messageThreadId = Number.isFinite(ctx.msg?.message_thread_id) ? Number(ctx.msg?.message_thread_id) : undefined;
    return {
      chatId,
      scopeId: this.buildChatScopeId(chatId, messageThreadId),
      messageThreadId
    };
  }


  constructor(
    getSettings: () => RuntimeSettings,
    updateSettings?: (patch: Partial<RuntimeSettings>) => RuntimeSettings,
    sessionStore?: SessionStore,
    options?: {
      workspaceDir?: string;
      instanceId?: string;
      queueDbFile?: string;
      outboxDbFile?: string;
      outboxRetryDelayMs?: number;
      memory: MemoryGateway;
      memoryReview: MemoryCandidateReview;
      usageTracker: AiUsageTracker;
      modelErrorTracker: ModelErrorTracker;
      hookManager: HookManager;
    }
  ) {
    super({
      channel: "telegram",
      defaultWorkspaceName: "channels/telegram",
      getSettings,
      updateSettings,
      sessionStore,
      options
    });
    if (!options?.memoryReview) throw new Error("Telegram runtime requires MemoryCandidateReview.");
    this.memoryReview = options.memoryReview;
    this.inboundTasks = new InboundTaskCoordinator<ChannelInboundMessage, TelegramCommandTarget>({
      channel: "telegram",
      instanceId: this.instanceId,
      dbFile: options?.queueDbFile,
      prepareAdmission: (scopeId, payload, retry) => this.snapshotInboundThinkingPolicy(scopeId, payload, retry),
      process: async (payload) => {
        if (!this.bot) {
          throw new Error("Telegram bot is not running.");
        }
        await this.processEvent(this.rehydrateQueuedTelegramEvent(payload), this.bot);
      },
      enqueueFrontFromCommand: async (input, text) => this.enqueueSyntheticTelegramTask(input, text, true)
    });
    this.outbox = new SqliteOutbox<TelegramOutboxPayload, { messageId: number }>({
      channel: "telegram",
      instanceId: this.instanceId,
      dbFile: options?.outboxDbFile,
      retryDelayMs: options?.outboxRetryDelayMs,
      classifyError: (error) => classifyTelegramOutboxError(error),
      deliver: async (payload) => {
        if (!this.bot) throw new Error("Telegram bot is not running.");
        const target = this.parseChatScopeId(payload.chatId);
        const sent = await sendTelegramText(
          this.bot,
          target.chatId,
          payload.text,
          this.buildTelegramSendOptions(target.messageThreadId)
        );
        return { messageId: sent.message_id };
      }
    });
    this.commandService = this.createSharedCommandService<TelegramCommandTarget>({
      authScopePrefix: "telegram",
      getAuthScopeKey: (input) => `telegram:${input.chatId}`,
      isRunning: (scopeId) => this.isScopeBusy(scopeId),
      stopRun: (scopeId) => this.stopChatWork(scopeId),
      steerRun: (scopeId, text) => this.steerChatWork(scopeId, text),
      followUpRun: (scopeId, text) => this.followUpChatWork(scopeId, text),
      sendText: (target, text) => this.sendTelegramCommandText(target, text),
      uploadFile: (target, filePath, title, text) => this.sendTelegramCommandFile(target, filePath, title, text),
      onSessionMutation: (scopeId) => {
        void this.writePromptPreview([this.parseChatScopeId(scopeId).chatId]);
      },
      ...this.inboundTasks.toCommandOptions(),
      getStatusExtras: (_scopeId, target) => this.getTelegramStatusExtras(target)
    });
    this.interactionService = new SharedInteractionService<TelegramCommandTarget>({
      channel: "telegram",
      instanceId: this.instanceId,
      commands: this.commandService,
      promptStore: new SqliteInteractionPromptStore({
        channel: "telegram",
        instanceId: this.instanceId,
        dbFile: join(this.workspaceDir, "interaction-prompts.sqlite")
      })
    });
  }

  private summarizeForTelegram(text: string, max = 280): string {
    const normalized = text.replace(/\s+/g, " ").trim();
    if (normalized.length <= max) return normalized;
    return `${normalized.slice(0, Math.max(0, max - 1))}…`;
  }

  private truncateTelegramBlock(text: string, max = 3200): string {
    const normalized = String(text ?? "").replace(/\r\n?/g, "\n").trim();
    if (normalized.length <= max) return normalized;
    return `${normalized.slice(0, Math.max(0, max - 48)).trim()}\n\n[truncated run details]`;
  }

  private summarizeToolProgressText(text: string, max = 20): string {
    return summarizeTelegramToolProgressText(text, max);
  }

  private async sendTelegramCommandText(target: TelegramCommandTarget, text: string): Promise<void> {
    if (!this.bot) return;
    const chunks = chunkTelegramText(text);
    const sendOptions = this.buildTelegramSendOptions(target.messageThreadId);
    for (const chunk of chunks) {
      await sendTelegramText(this.bot, target.chatId, chunk, sendOptions);
    }
  }

  private async sendTelegramCommandFile(
    target: TelegramCommandTarget,
    filePath: string,
    title?: string,
    text?: string
  ): Promise<void> {
    if (!this.bot) return;
    const name = this.resolveAttachmentUploadName(filePath, title);
    await this.bot.api.sendDocument(target.chatId, new InputFile(filePath, name), {
      ...(this.buildTelegramSendOptions(target.messageThreadId) ?? {}),
      caption: text || title || "runlog.txt"
    });
  }

  private getTelegramStatusExtras(target: TelegramCommandTarget): string[] {
    return [
      `Stream output: ${this.isStreamingOutputEnabled() ? "on" : "off"}`,
      `Reply mode: ${target.messageThreadId ? "topic" : "chat"}`
    ];
  }

  private buildTelegramInteractionContext(
    ctx: { chat: { id: string | number }; from?: { id?: string | number }; msg?: { message_thread_id?: number } }
  ): InteractionContext<TelegramCommandTarget> | null {
    const target = this.buildTelegramCommandTarget(ctx);
    const actorId = String(ctx.from?.id ?? "").trim();
    if (!target.chatId || !actorId) return null;
    return {
      chatId: target.chatId,
      scopeId: target.scopeId,
      actorId,
      target
    };
  }

  private async sendTelegramInteractionView(
    context: InteractionContext<TelegramCommandTarget>,
    view: InteractionView
  ): Promise<number | null> {
    if (!this.bot) return null;
    const sent = await sendTelegramText(
      this.bot,
      context.chatId,
      formatTelegramInteractionView(view),
      this.mergeTelegramSendOptions(
        this.buildTelegramSendOptions(context.target.messageThreadId),
        { reply_markup: buildTelegramInteractionKeyboard(view) }
      )
    );
    return sent.message_id;
  }

  private async editTelegramInteractionView(
    context: InteractionContext<TelegramCommandTarget>,
    messageId: number,
    view: InteractionView
  ): Promise<boolean> {
    if (!this.bot) return false;
    try {
      await editTelegramMessage(
        this.bot,
        context.chatId,
        messageId,
        formatTelegramInteractionView(view),
        this.mergeTelegramSendOptions(
          this.buildTelegramSendOptions(context.target.messageThreadId),
          { reply_markup: buildTelegramInteractionKeyboard(view) }
        )
      );
      return true;
    } catch (error) {
      momWarn("telegram", "interaction_edit_failed", {
        chatId: context.chatId,
        scopeId: context.scopeId,
        messageId,
        error: error instanceof Error ? error.message : String(error)
      });
      return false;
    }
  }

  private async sendTelegramInteractionInput(
    context: InteractionContext<TelegramCommandTarget>,
    input: Extract<InteractionOutcome, { kind: "input" }>["input"]
  ): Promise<void> {
    if (!this.bot) return;
    const sent = await sendTelegramText(
      this.bot,
      context.chatId,
      formatTelegramInputPrompt(input),
      this.mergeTelegramSendOptions(
        this.buildTelegramSendOptions(context.target.messageThreadId),
        { reply_markup: buildTelegramForceReplyMarkup(input) }
      )
    );
    this.interactionService.bindInputPrompt(input.requestId, sent.message_id);
  }

  private interactionViewWithNotice(view: InteractionView, message?: string): InteractionView {
    if (!message) return view;
    return {
      ...view,
      body: view.body ? `${message}\n\n${view.body}` : message
    };
  }

  private async handleTelegramSharedCommand(
    ctx: { chat: { id: string | number }; from?: { id?: string | number }; msg?: { text?: string; message_thread_id?: number } },
    allowed: Set<string>
  ): Promise<void> {
    const target = this.buildTelegramCommandTarget(ctx);
    if (allowed.size > 0 && !allowed.has(target.chatId)) return;
    const text = String(ctx.msg?.text ?? "");
    const surface = this.interactionService.commandSurface(text);
    const interactionContext = this.buildTelegramInteractionContext(ctx);
    if (surface && interactionContext) {
      await this.sendTelegramInteractionView(interactionContext, await this.interactionService.open(surface, interactionContext));
      return;
    }
    await this.commandService.handle({
      chatId: target.chatId,
      scopeId: target.scopeId,
      text,
      target
    });
  }

  private registerHostBashApprovalAction(
    scopeId: string,
    requestId: string,
    action: "approve" | "approve_once" | "approve_session" | "approve_persistent" | "reject"
  ): string {
    const token = randomUUID().replace(/-/g, "").slice(0, 24);
    this.hostBashApprovalActions.set(token, { scopeId, requestId, action });
    return `hta:${token}`;
  }

  private buildHostBashApprovalKeyboard(scopeId: string, prompt: HostBashApprovalPrompt): InlineKeyboard {
    const keyboard = new InlineKeyboard();
    const approveOptions = prompt.options.filter((option) => option.id !== "reject");
    for (const option of approveOptions) {
      keyboard.text(option.label, this.registerHostBashApprovalAction(scopeId, prompt.requestId, option.id));
    }
    keyboard.row();
    keyboard.text("拒绝", this.registerHostBashApprovalAction(scopeId, prompt.requestId, "reject"));
    return keyboard;
  }

  private async sendHostBashApprovalCard(
    bot: Bot,
    scopeId: string,
    prompt: HostBashApprovalPrompt,
    replyTo?: number | null
  ): Promise<void> {
    const target = this.parseChatScopeId(scopeId);
    const keyboard = this.buildHostBashApprovalKeyboard(scopeId, prompt);
    await sendTelegramText(
      bot,
      target.chatId,
      `*${prompt.title}*\n\n\`\`\`\n${prompt.body}\n\`\`\``,
      {
        reply_markup: keyboard,
        ...this.buildTelegramSendOptions(target.messageThreadId),
        ...(replyTo ? { reply_parameters: { message_id: replyTo } } : {})
      }
    );
  }

  apply(cfg: TelegramConfig): void {
    this.authDisabled = false;
    const token = cfg.token.trim();
    const allowedChatIds = cfg.allowedChatIds.map((v) => v.trim()).filter(Boolean);
    const allowedChatIdsKey = JSON.stringify([...allowedChatIds].sort());

    momLog("telegram", "apply", {
      botId: this.instanceId,
      hasToken: Boolean(token),
      allowedChatCount: allowedChatIds.length
    });

    if (!token) {
      this.stop();
      momWarn("telegram", "disabled_no_token", { botId: this.instanceId });
      return;
    }

    if (this.bot && this.currentToken === token && this.currentAllowedChatIdsKey === allowedChatIdsKey) {
      momLog("telegram", "apply_noop_same_token", { botId: this.instanceId });
      void this.writePromptPreview(allowedChatIds);
      return;
    }

    this.stop();

    const allowed = new Set(allowedChatIds);
    momLog("telegram", "allowed_chat_ids_loaded", {
      botId: this.instanceId,
      mode: allowed.size > 0 ? "whitelist" : "all_chats",
      allowedChatIds: Array.from(allowed)
    });
    const bot = new Bot(token);
    bot.api.config.use(async (prev, method, payload, signal) => {
      if (method !== "sendMessage") {
        return await prev(method, payload, signal);
      }

      const body = payload as Record<string, unknown>;
      const rawText = typeof body.text === "string" ? body.text : "";
      if (!rawText) {
        return await prev(method, payload, signal);
      }
      const chunks = chunkTelegramText(rawText);
      if (chunks.length <= 1) {
        return await prev(method, payload, signal);
      }

      let lastResult = await prev(method, { ...body, text: chunks[0] } as never, signal);
      for (let i = 1; i < chunks.length; i += 1) {
        const nextPayload = { ...body, text: chunks[i], reply_parameters: undefined };
        lastResult = await prev(method, nextPayload as never, signal);
      }
      return lastResult;
    });

    bot.command("chatid", async (ctx) => {
      const chatId = String(ctx.chat.id);
      const scopeId = this.getScopeIdFromTelegramContext(ctx);
      const messageThreadId = Number.isFinite(ctx.msg?.message_thread_id) ? Number(ctx.msg.message_thread_id) : null;
      const chatType = ctx.chat.type;
      const allowedNow = allowed.size === 0 || allowed.has(chatId);
      await ctx.reply(
        [
          `chat_id: ${chatId}`,
          `scope_id: ${scopeId}`,
          `message_thread_id: ${messageThreadId ?? "none"}`,
          `chat_type: ${chatType}`,
          `allowed: ${allowedNow ? "yes" : "no"}`,
          allowed.size > 0 ? `whitelist_count: ${allowed.size}` : "whitelist_count: 0 (all chats allowed)"
        ].join("\n")
      );
      momLog("telegram", "chatid_command", { chatId, scopeId, chatType, allowed: allowedNow });
    });

    for (const command of TELEGRAM_SHARED_COMMANDS) {
      bot.command(command, async (ctx) => {
        await this.handleTelegramSharedCommand(ctx, allowed);
      });
    }

    bot.callbackQuery(/^ix:/, async (ctx) => {
      const callbackMessage = ctx.callbackQuery.message;
      const chatId = String(callbackMessage?.chat.id ?? "");
      const messageThreadId =
        callbackMessage && "message_thread_id" in callbackMessage && Number.isFinite(callbackMessage.message_thread_id)
          ? Number(callbackMessage.message_thread_id)
          : undefined;
      const scopeId = this.buildChatScopeId(chatId, messageThreadId);
      const actorId = String(ctx.from?.id ?? "").trim();
      const target: TelegramCommandTarget = { chatId, scopeId, messageThreadId };
      const context: InteractionContext<TelegramCommandTarget> = { chatId, scopeId, actorId, target };
      if (!chatId || !actorId || (allowed.size > 0 && !allowed.has(chatId))) {
        try {
          await ctx.answerCallbackQuery({ text: "Not allowed." });
        } catch {
          // ignore
        }
        return;
      }
      const outcome = await this.interactionService.handleToken(ctx.callbackQuery.data.slice(3), {
        actorId,
        chatId,
        scopeId,
        target
      });
      try {
        await ctx.answerCallbackQuery({ text: summarizeTelegramCallbackToast(outcome) });
      } catch {
        // Telegram may reject an already-answered/expired callback; the action
        // still has server-side token validation above.
      }
      if (outcome.kind === "input") {
        await this.sendTelegramInteractionInput(context, outcome.input);
        return;
      }
      if (outcome.kind === "notice" && !outcome.view) {
        await sendTelegramText(this.bot!, chatId, outcome.message, this.buildTelegramSendOptions(messageThreadId));
        return;
      }
      const view = outcome.kind === "view"
        ? outcome.view
        : this.interactionViewWithNotice(outcome.view!, outcome.message);
      const messageId = callbackMessage?.message_id;
      if (!messageId || !(await this.editTelegramInteractionView(context, messageId, view))) {
        await this.sendTelegramInteractionView(context, view);
      }
    });

    bot.callbackQuery(/^hta:/, async (ctx) => {
      const callbackMessage = ctx.callbackQuery.message;
      const chatId = String(callbackMessage?.chat.id ?? "");
      const messageThreadId =
        callbackMessage && "message_thread_id" in callbackMessage && Number.isFinite(callbackMessage.message_thread_id)
          ? Number(callbackMessage.message_thread_id)
          : undefined;
      const scopeId = this.buildChatScopeId(chatId, messageThreadId);
      const answerCallbackSafely = async (text: string): Promise<void> => {
        try {
          await ctx.answerCallbackQuery({ text });
        } catch (error) {
          momWarn("telegram", "host_bash_callback_answer_failed", {
            chatId,
            scopeId,
            error: error instanceof Error ? error.message : String(error)
          });
        }
      };
      const editApprovalMessageSafely = async (messageId: number, text: string): Promise<boolean> => {
        try {
          await editTelegramMessage(
            bot,
            chatId,
            messageId,
            text,
            { ...this.buildTelegramSendOptions(messageThreadId), reply_markup: undefined }
          );
          return true;
        } catch (error) {
          momWarn("telegram", "host_bash_approval_edit_failed", {
            chatId,
            scopeId,
            messageId,
            error: error instanceof Error ? error.message : String(error)
          });
          return false;
        }
      };
      if (!chatId) {
        await answerCallbackSafely("Chat context is unavailable.");
        return;
      }
      if (allowed.size > 0 && !allowed.has(chatId)) {
        await answerCallbackSafely("Chat not allowed.");
        return;
      }

      const token = ctx.callbackQuery.data.slice(4);
      const action = this.hostBashApprovalActions.get(token);
      if (!action || action.scopeId !== scopeId) {
        await answerCallbackSafely("This host approval request is no longer available.");
        return;
      }

      const messageId = callbackMessage?.message_id;
      const acceptedText = action.action === "reject"
        ? "Rejecting host request..."
        : action.action === "approve_session"
          ? "Approved for this session. Executing..."
          : action.action === "approve_persistent"
            ? "Approved persistently. Executing..."
            : "Approved (one-time). Executing...";
      this.hostBashApprovalActions.delete(token);
      await answerCallbackSafely(acceptedText);
      if (messageId) {
        const edited = await editApprovalMessageSafely(messageId, `${acceptedText}\n\nRequest ID: ${action.requestId}`);
        if (!edited) {
          await sendTelegramText(bot, chatId, acceptedText, this.buildTelegramSendOptions(messageThreadId));
        }
      } else {
        await sendTelegramText(bot, chatId, acceptedText, this.buildTelegramSendOptions(messageThreadId));
      }

      const input = {
        chatId,
        scopeId,
        text: "",
        target: this.buildTelegramCommandTarget({ chat: { id: chatId }, msg: { message_thread_id: messageThreadId } })
      };
      const result = action.action === "approve" || action.action === "approve_once"
        ? await this.commandService.approveHostTool(input, action.requestId, "once")
        : action.action === "approve_persistent"
          ? await this.commandService.approveHostTool(input, action.requestId, "persistent")
          : action.action === "approve_session"
            ? await this.commandService.approveHostToolForSession(input, action.requestId)
            : await this.commandService.rejectHostTool(input, action.requestId);
      let finalResultSent = false;
      if (messageId) {
        const edited = await editApprovalMessageSafely(messageId, result.message);
        if (!edited) {
          await sendTelegramText(bot, chatId, result.message, this.buildTelegramSendOptions(messageThreadId));
          finalResultSent = true;
        }
      } else {
        await sendTelegramText(bot, chatId, result.message, this.buildTelegramSendOptions(messageThreadId));
        finalResultSent = true;
      }
      if (action.action === "reject" && !finalResultSent) {
        await sendTelegramText(
          bot,
          chatId,
          result.message,
          this.buildTelegramSendOptions(messageThreadId)
        );
      }
    });

    bot.callbackQuery(/^mrv:/, async (ctx) => {
      const parsed = parseTelegramMemoryReviewCallback(ctx.callbackQuery.data);
      const callbackMessage = ctx.callbackQuery.message;
      const chatId = String(callbackMessage?.chat.id ?? "");
      const messageId = callbackMessage?.message_id;
      const isPrivate = callbackMessage?.chat.type === "private";
      const answer = async (text: string): Promise<void> => {
        try {
          await ctx.answerCallbackQuery({ text });
        } catch (error) {
          momWarn("telegram", "memory_review_callback_answer_failed", {
            chatId,
            error: error instanceof Error ? error.message : String(error)
          });
        }
      };
      if (!parsed || !chatId || !messageId || !isPrivate || (allowed.size > 0 && !allowed.has(chatId))) {
        await answer("这条记忆审核操作无效。");
        return;
      }
      await answer("正在处理…");
      try {
        const decision = await this.memoryReview.decide({
          channel: "telegram",
          botId: this.instanceId,
          chatId,
          messageId: String(messageId),
          candidateId: parsed.candidateId,
          action: parsed.action
        });
        await editTelegramMessage(
          bot,
          chatId,
          messageId,
          formatMemoryReviewDecision(decision),
          { reply_markup: undefined }
        );
      } catch (error) {
        momWarn("telegram", "memory_review_action_failed", {
          botId: this.instanceId,
          chatId,
          messageId,
          candidateId: parsed.candidateId,
          error: error instanceof Error ? error.message : String(error)
        });
        await sendTelegramText(bot, chatId, "记忆处理失败，请稍后重试。");
      }
    });

    const mediaGroupBuffer = new TelegramMediaGroupBuffer<any>(450, async (entries) => {
      await this.handleInboundTelegramBatch(entries, bot, token, allowed);
    });
    this.mediaGroupBuffer = mediaGroupBuffer;

    bot.on("message", async (ctx) => {
      const chatId = String(ctx.chat.id);
      const messageThreadId = Number.isFinite(ctx.msg?.message_thread_id) ? Number(ctx.msg.message_thread_id) : undefined;
      const scopeId = this.buildChatScopeId(chatId, messageThreadId);
      const userId = String(ctx.msg?.from?.id ?? "unknown");
      const messageId = Number(ctx.msg?.message_id ?? Date.now());
      const mediaGroupId = typeof (ctx.msg as { media_group_id?: unknown } | undefined)?.media_group_id === "string"
        ? String((ctx.msg as { media_group_id?: string }).media_group_id)
        : "";

      if (allowed.size > 0 && !allowed.has(chatId)) {
        momWarn("telegram", "message_blocked_chat", { chatId, userId, messageId });
        return;
      }

      if (mediaGroupId) {
        mediaGroupBuffer.add(`${scopeId}:${mediaGroupId}`, { ctx, messageId });
        return;
      }

      await this.handleInboundTelegramBatch([{ ctx, messageId }], bot, token, allowed);
    });

    bot.catch((err) => {
      const e = err as { error?: unknown };
      const raw = e.error;
      const message = raw instanceof Error ? raw.message : String(raw);
      momError("telegram", "bot_error", {
        error: message,
        errorDetails: describeTelegramError(raw)
      });
    });

    void (async () => {
      try {
        const me = await bot.api.getMe();
        if (this.bot !== bot) return;
        this.botUsername = me.username || "";
        if (this.botUsername) {
          writeFileSync(join(this.workspaceDir, "BOT_USERNAME.txt"), this.botUsername, "utf8");
        }
        momLog("telegram", "adapter_started", { botUsername: this.botUsername || "unknown" });
        try {
          const useChinese = isChineseLocale(this.getSettings().locale);
          const privateCommands = TELEGRAM_MENU_COMMANDS.map(({ command, en, zh }) => ({
            command,
            description: useChinese ? zh : en
          }));
          const groupCommands = TELEGRAM_GROUP_MENU_COMMANDS.map(({ command, en, zh }) => ({
            command,
            description: useChinese ? zh : en
          }));
          await bot.api.setMyCommands(privateCommands, { scope: { type: "all_private_chats" } });
          await bot.api.setMyCommands(groupCommands, { scope: { type: "all_group_chats" } });
          if (typeof bot.api.setChatMenuButton === "function") {
            await bot.api.setChatMenuButton({ menu_button: { type: "commands" } });
          }
        } catch (error) {
          momWarn("telegram", "set_my_commands_failed", {
            botId: this.instanceId,
            error: error instanceof Error ? error.message : String(error)
          });
        }
        await bot.start();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        momError("telegram", "adapter_start_failed", {
          botId: this.instanceId,
          error: message
        });
        this.disableInstanceOnAuthFailure(message);
      }
    })();

    this.bot = bot;
    this.currentToken = token;
    this.currentAllowedChatIdsKey = allowedChatIdsKey;
    void this.inboundTasks.resumeAll();
    void this.outbox.resume();
    void this.writePromptPreview(Array.from(allowed));
  }

  private disableInstanceOnAuthFailure(errorMessage: string): void {
    if (this.authDisabled) return;
    if (!this.updateSettings) return;
    if (!/401/i.test(errorMessage) || !/unauthorized/i.test(errorMessage)) return;

    const settings = this.getSettings();
    const telegram = settings.channels?.telegram;
    if (!telegram || !Array.isArray(telegram.instances)) return;

    const nextInstances = telegram.instances.map((instance) => {
      if (instance.id !== this.instanceId) return instance;
      if (instance.enabled === false) return instance;
      return { ...instance, enabled: false };
    });

    const changed = nextInstances.some(
      (instance, index) => instance.enabled !== telegram.instances[index]?.enabled
    );
    if (!changed) return;

    this.authDisabled = true;
    this.updateSettings({
      channels: {
        ...settings.channels,
        telegram: {
          instances: nextInstances
        }
      }
    });

    momWarn("telegram", "instance_disabled_auth_failed", {
      botId: this.instanceId,
      reason: "telegram_api_401_unauthorized"
    });
  }

  stop(): void {
    if (this.mediaGroupBuffer) {
      this.mediaGroupBuffer.dispose();
      this.mediaGroupBuffer = null;
    }

    if (this.bot) {
      this.bot.stop();
      this.bot = undefined;
      this.currentToken = "";
      this.currentAllowedChatIdsKey = "";
      this.botUsername = "";
      momLog("telegram", "adapter_stopped");
    }
  }

  private async handleInboundTelegramBatch(
    entries: TelegramMediaGroupEntry<any>[],
    bot: Bot,
    token: string,
    allowed: Set<string>
  ): Promise<void> {
    if (entries.length === 0) return;
    const primaryEntry = entries.find((entry) => Boolean(entry.ctx?.msg?.text || entry.ctx?.msg?.caption)) ?? entries[0];
    const ctx = primaryEntry.ctx;
    const chatId = String(ctx.chat.id);
    const messageThreadId = Number.isFinite(ctx.msg?.message_thread_id) ? Number(ctx.msg.message_thread_id) : undefined;
    const scopeId = this.buildChatScopeId(chatId, messageThreadId);
    const userId = String(ctx.msg?.from?.id ?? "unknown");
    const messageId = Number(ctx.msg?.message_id ?? Date.now());
    const rawText = typeof ctx.msg?.text === "string" ? ctx.msg.text.trim() : "";

    momLog("telegram", "message_received", {
      chatId,
      scopeId,
      userId,
      messageId,
      messageThreadId: messageThreadId ?? null,
      chatType: ctx.chat.type,
      batchSize: entries.length,
      hasText: Boolean(ctx.msg?.text || ctx.msg?.caption),
      hasDocument: Boolean(ctx.msg?.document),
      hasPhoto: Array.isArray(ctx.msg?.photo) && ctx.msg.photo.length > 0
    });

    if (allowed.size > 0 && !allowed.has(chatId)) {
      momWarn("telegram", "message_blocked_chat", { chatId, userId, messageId });
      return;
    }

    let interactionAgentText: string | null = null;
    if (rawText && entries.length === 1) {
      const interactionContext = this.buildTelegramInteractionContext(ctx);
      const replyToMessageId = ctx.msg?.reply_to_message?.message_id;
      if (interactionContext && replyToMessageId) {
        const inputResult = await this.interactionService.consumeInputReply(
          interactionContext,
          replyToMessageId,
          rawText
        );
        if (inputResult.handled) {
          if (inputResult.terminal) {
            const settledText = inputResult.message
              || this.commandService.interactionText("Input completed.", "输入已处理。");
            try {
              await editTelegramMessage(bot, chatId, replyToMessageId, settledText, {
                ...this.buildTelegramSendOptions(messageThreadId),
                reply_markup: undefined
              });
            } catch (error) {
              momWarn("telegram", "interaction_input_prompt_settle_failed", {
                chatId,
                scopeId,
                promptMessageId: replyToMessageId,
                error: error instanceof Error ? error.message : String(error)
              });
              await sendTelegramText(bot, chatId, settledText, this.buildTelegramSendOptions(messageThreadId));
            }
          } else if (inputResult.message) {
            await sendTelegramText(bot, chatId, inputResult.message, this.buildTelegramSendOptions(messageThreadId));
          }
          if (inputResult.agentText) {
            interactionAgentText = inputResult.agentText;
          } else {
            return;
          }
        }
      }
      if (!interactionAgentText) {
        const approvalHandled = await this.commandService.handle({
          chatId,
          scopeId,
          text: rawText,
          target: this.buildTelegramCommandTarget(ctx)
        });
        if (approvalHandled) return;
      }
    }

    const threadSendOptions = this.buildTelegramSendOptions(messageThreadId);
    const hasRichMedia = entries.some((entry) => this.hasInboundImage(entry.ctx?.msg) || this.hasInboundAudio(entry.ctx?.msg));
    if (hasRichMedia) {
      void sendTelegramChatAction(bot, chatId, this.resolveInboundRecognitionAction(ctx.msg), threadSendOptions).catch(() => {});
    }

    const event = entries.length === 1
      ? await this.toInboundEvent(ctx as any, token)
      : await this.toInboundBatchEvent(entries, primaryEntry, token);
    if (event && interactionAgentText) {
      event.text = interactionAgentText;
    }
    if (!event) {
      momLog("telegram", "message_ignored_after_parse", { chatId, userId, messageId });
      return;
    }

    // Super-entry shunt: after channel auth/dedupe and event construction,
    // before any ordinary log/session/queue mutation. Disabled instances never
    // touch the super-momo store.
    if (
      event.chatType === "private" &&
      isSuperMomoEnabled(this.getSettings(), "telegram", this.instanceId) &&
      (!event.text.trim().startsWith("/") || isEntryStop(event.text))
    ) {
      try {
        const adapter: ChannelDeliveryAdapter = {
          channel: "telegram",
          canEdit: true,
          showTyping: () => sendTelegramChatAction(bot, chatId, "typing", this.buildTelegramSendOptions(messageThreadId)),
          sendText: async (input) => {
            const sent = await sendTelegramText(bot, input.chatId, input.text, {
              ...(this.buildTelegramSendOptions(messageThreadId) ?? {}),
              ...(input.replyToMessageId ? { reply_parameters: { message_id: Number(input.replyToMessageId) } } : {})
            });
            return { messageId: String(sent.message_id) };
          },
          editText: async (input) => {
            await editTelegramMessage(
              bot,
              input.chatId,
              Number(input.messageId),
              input.text,
              this.buildTelegramSendOptions(messageThreadId) ?? undefined
            );
            return { messageId: input.messageId };
          }
        };
        await getSuperMomoService().ingestChannelInbound({
          media: { workspaceDir: this.store.getWorkspaceDir(), attachments: event.attachments, imageContents: event.imageContents },
          scope: {
            kind: "bot", channel: "telegram", instanceId: this.instanceId,
            chatId, threadId: messageThreadId ? String(messageThreadId) : undefined,
            senderId: userId, isGroup: false
          },
          sourceMessageId: `telegram:${chatId}:${event.messageId}`,
          text: event.text,
          attachments: event.attachments.map((att, index): SuperMomoAttachmentRef => ({
            kind: "attachment", id: `${event.messageId}:${index}`, name: att.original,
            mediaType: att.mimeType ?? att.mediaType, sizeBytes: att.size
          })),
          adapter,
          operatorId: userId
        });
      } catch (error) {
        momError("telegram", "super_momo_inbound_failed", {
          chatId, messageId, error: error instanceof Error ? error.message : String(error)
        });
      }
      return;
    }

    const eventScopeId = this.resolveEventScopeId(event);
    const runId = createRunId(eventScopeId, event.messageId);
    (event as ChannelInboundMessage & { runId?: string }).runId = runId;

    const logged = this.store.logMessage(eventScopeId, {
      date: new Date((ctx.msg?.date ?? Math.floor(Date.now() / 1000)) * 1000).toISOString(),
      ts: event.ts,
      messageId: event.messageId,
      user: event.userId,
      userName: event.userName,
      text: event.text,
      attachments: event.attachments,
      isBot: false
    });

    momLog("telegram", "message_logged", {
      runId,
      chatId,
      scopeId: eventScopeId,
      messageId: event.messageId,
      dedupeAccepted: logged,
      textLength: event.text.length,
      attachmentCount: event.attachments.length,
      imageCount: event.imageContents.length
    });

    if (!logged && !event.isEvent) {
      momWarn("telegram", "message_dedup_skipped", { runId, chatId, scopeId: eventScopeId, messageId: event.messageId });
      return;
    }

    try {
      const activeSessionId = this.store.getActiveSession(eventScopeId);
      const conv = this.sessions.getOrCreateConversation(
        "telegram",
        this.getSessionConversationKey(eventScopeId, activeSessionId)
      );
      this.sessions.appendMessage(conv.id, event.isEvent ? "system" : "user", event.text, { platformMessageId: event.platformMessageId });
      momLog("telegram", "session_user_appended", {
        runId,
        chatId,
        scopeId: eventScopeId,
        sessionId: activeSessionId,
        conversationId: conv.id,
        role: event.isEvent ? "system" : "user"
      });
    } catch (error) {
      momWarn("telegram", "session_user_append_failed", {
        runId,
        chatId,
        scopeId: eventScopeId,
        error: error instanceof Error ? error.message : String(error)
      });
    }

    const lowered = event.text.trim().toLowerCase();
    if (lowered === "stop" || lowered === "/stop") {
      const result = this.stopChatWork(eventScopeId);
      const cancelledQueued = this.inboundTasks.cancelPending(eventScopeId).cleared;
      momLog("telegram", "stop_text_requested", { runId, chatId, scopeId: eventScopeId, aborted: result.aborted });
      if (result.aborted) {
        await ctx.reply(
          cancelledQueued > 0
            ? `Stopping... Cleared ${cancelledQueued} queued task(s).`
            : "Stopping..."
        );
      } else if (cancelledQueued > 0) {
        await ctx.reply(`No active task. Cleared ${cancelledQueued} queued task(s).`);
      } else {
        await ctx.reply("Nothing running.");
      }
      return;
    }

    const queueBefore = this.inboundTasks.size(eventScopeId);
    momLog("telegram", "queue_enqueue", { runId, chatId, scopeId: eventScopeId, queueBefore });
    const queueId = this.inboundTasks.enqueue(eventScopeId, {
      ...event,
      sessionId: this.store.getActiveSession(eventScopeId),
      imageContents: []
    }, { preview: event.text });
    const queueState = this.inboundTasks.peek(eventScopeId, queueId);
    if (!event.isEvent) {
      if (queueState.status === "pending") {
        void setTelegramMessageReaction(bot, chatId, event.messageId, "⏳");
        momLog("telegram", "message_queued_while_busy", {
          runId,
          chatId,
          scopeId: eventScopeId,
          queueId
        });
        const interactionContext = this.buildTelegramInteractionContext(ctx);
        if (interactionContext) {
          const view = this.interactionService.queuedControlView(interactionContext, queueId);
          await ctx.reply(formatTelegramInteractionView(view), {
            reply_markup: buildTelegramInteractionKeyboard(view),
            disable_notification: true
          });
        } else {
          await ctx.reply(this.buildQueuedBusyNotice(queueId), { disable_notification: true });
        }
      } else {
        void setTelegramMessageReaction(bot, chatId, event.messageId, "👀");
      }
    }
  }

  private rehydrateQueuedTelegramEvent(event: ChannelInboundMessage): ChannelInboundMessage {
    return {
      ...event,
      imageContents: rebuildImageContentsFromAttachments(event.attachments, this.workspaceDir, (attachment, error) => {
        momWarn("telegram", "queued_image_restore_failed", {
          chatId: event.chatId,
          scopeId: this.resolveEventScopeId(event),
          file: attachment.local,
          error: error instanceof Error ? error.message : String(error)
        });
      })
    };
  }

  private async enqueueSyntheticTelegramTask(
    target: TelegramCommandTarget,
    text: string,
    front: boolean
  ): Promise<number | null> {
    const normalized = String(text ?? "").trim();
    if (!normalized) return null;
    return this.inboundTasks.enqueue(target.scopeId, {
      chatId: target.chatId,
      scopeId: target.scopeId,
      chatType: "private",
      messageId: Date.now(),
      messageThreadId: target.messageThreadId,
      userId: "QUEUE",
      userName: "QUEUE",
      text: normalized,
      ts: (Date.now() / 1000).toFixed(6),
      attachments: [],
      imageContents: [],
      sessionId: this.store.getActiveSession(target.scopeId)
    }, { front, preview: normalized });
  }

  private getSessionConversationKey(chatId: string, sessionId: string): string {
    return `bot:${this.instanceId}:chat:${chatId}:${sessionId}`;
  }

  private getEventConversationKey(chatId: string): string {
    return `bot:${this.instanceId}:chat:${chatId}`;
  }

  private resolveEventDeliveryMode(event: MomEvent): EventDeliveryMode {
    const raw = String((event as { delivery?: unknown }).delivery ?? "")
      .trim()
      .toLowerCase();
    if (raw === "text" || raw === "direct" || raw === "raw") return "text";
    if (raw === "agent" || raw === "task" || raw === "ai") return "agent";
    if (event.type === "periodic") return "agent";
    // Default upgraded to agent for one-shot/immediate unless explicitly marked as text.
    return "agent";
  }

  private isStreamingOutputEnabled(): boolean {
    const instance = this.getSettings().channels?.telegram?.instances?.find((item) => item.id === this.instanceId);
    const raw = String(instance?.credentials?.streamOutput ?? "").trim().toLowerCase();
    if (!raw) return true;
    return !(raw === "false" || raw === "0" || raw === "off" || raw === "no");
  }

  private buildEventSyntheticText(event: MomEvent, filename: string): string {
    const timePart = event.type === "one-shot"
      ? event.at
      : (event.type === "periodic" ? event.schedule : "immediate");
    return `[EVENT:${filename}:${event.type}:${timePart}] ${event.text}`;
  }

  private handleSyntheticEvent(event: MomEvent, filename: string): Promise<void> {
    if (!this.bot) return Promise.reject(new Error("Telegram bot is not running; reminder was not delivered."));

    const queue = this.getQueue(event.chatId);
    if (queue.size() >= 5) {
      momWarn("telegram", "event_dropped_queue_full", {
        chatId: event.chatId,
        filename,
        queueSize: queue.size()
      });
      return Promise.reject(new Error("Event dropped: queue full"));
    }

    const syntheticMessageId = Date.now();
    const runId = event.status?.runId ?? createRunId(event.chatId, syntheticMessageId);
    const delivery = this.resolveEventDeliveryMode(event);

    momLog("telegram", "event_enqueued", {
      runId,
      chatId: event.chatId,
      filename,
      eventType: event.type,
      delivery
    });

    return new Promise<void>((resolve, reject) => {
      queue.enqueue(async () => {
        momLog("telegram", "event_job_start", { runId, chatId: event.chatId, filename, delivery });
        try {
          if (isDirectEventDelivery(delivery)) {
            await this.deliverDirectEventMessage(event, runId, filename);
          } else {
            const synthetic: ChannelInboundMessage = {
              chatId: event.chatId,
              chatType: "private",
              messageId: syntheticMessageId,
              userId: "EVENT",
              userName: "EVENT",
              text: this.buildEventSyntheticText(event, filename),
              ts: (Date.now() / 1000).toFixed(6),
              attachments: [],
              imageContents: [],
              isEvent: true,
              taskId: event.taskId,
        agentId: event.agentId,
              sessionId: event.sessionId,
              sessionMode: resolveEventSessionMode(event)
            };
            (synthetic as ChannelInboundMessage & { runId?: string }).runId = runId;
            await this.processEvent(synthetic, this.bot!);
          }
          resolve();
        } catch (error) {
          momError("telegram", "event_job_uncaught", {
            runId,
            chatId: event.chatId,
            filename,
            delivery,
            error: error instanceof Error ? error.message : String(error),
            stack: error instanceof Error ? error.stack : undefined
          });
          reject(error);
        } finally {
          momLog("telegram", "event_job_end", { runId, chatId: event.chatId, filename, delivery });
        }
      });
    });
  }

  async triggerTask(event: unknown, filename: string): Promise<void> {
    const task = event as MomEvent;
    if (!task || typeof task !== "object" || typeof task.chatId !== "string" || typeof task.text !== "string") {
      throw new Error("Invalid task payload");
    }
    return this.handleSyntheticEvent(task, filename);
  }

  getOutboxReceipt(deliveryKey: string): OutboxReceipt<{ messageId: number }> | null {
    return this.outbox.getReceipt(deliveryKey);
  }

  async sendInternalNotice(
    chatId: string,
    text: string,
    metadata: { kind: string; filename: string; deliveryKey?: string; expiresAt?: number }
  ): Promise<void> {
    if (!this.bot) throw new Error("Telegram bot is not running.");
    const sent = await this.outbox.enqueue(
      chatId,
      { chatId, text, kind: metadata.kind, filename: metadata.filename },
      { deliveryKey: metadata.deliveryKey, expiresAt: metadata.expiresAt }
    );
    momLog("telegram", "internal_notice_sent", {
      botId: this.instanceId,
      chatId,
      kind: metadata.kind,
      filename: metadata.filename,
      messageId: sent.messageId,
      textLength: text.length
    });
  }

  async sendMemoryReviewItem(chatId: string, item: MemoryReviewItem): Promise<{ messageId: string } | null> {
    if (!this.bot) throw new Error("Telegram bot is not running.");
    const target = this.parseChatScopeId(chatId);
    try {
      const chat = await this.bot.api.getChat(target.chatId);
      if (chat.type !== "private") {
        momWarn("telegram", "memory_review_skipped_non_private_chat", { botId: this.instanceId, chatId });
        return null;
      }
    } catch (error) {
      momWarn("telegram", "memory_review_chat_type_failed", {
        botId: this.instanceId,
        chatId,
        error: error instanceof Error ? error.message : String(error)
      });
      return null;
    }
    const sent = await sendTelegramText(this.bot, target.chatId, formatMemoryReviewItem(item), {
      reply_markup: buildTelegramMemoryReviewKeyboard(item.candidateId)
    });
    return { messageId: String(sent.message_id) };
  }

  private async deliverDirectEventMessage(event: MomEvent, runId: string, filename: string): Promise<void> {
    if (!this.bot) throw new Error("Telegram bot is not running; reminder was not delivered.");
    const target = this.parseChatScopeId(event.chatId);
    const sent = await sendTelegramText(
      this.bot,
      target.chatId,
      event.text,
      this.buildTelegramSendOptions(target.messageThreadId)
    );
    this.store.logBotResponse(event.chatId, event.text, sent.message_id);
    this.persistDirectEventMessage(event, runId);

    momLog("telegram", "event_direct_sent", {
      runId,
      chatId: event.chatId,
      filename,
      eventType: event.type,
      messageId: sent.message_id,
      textLength: event.text.length
    });

    try {
      const conv = this.sessions.getOrCreateConversation("telegram", this.getEventConversationKey(event.chatId));
      this.sessions.appendMessage(conv.id, "assistant", event.text);
      momLog("telegram", "session_event_direct_appended", {
        runId,
        chatId: event.chatId,
        conversationId: conv.id,
        textLength: event.text.length
      });
    } catch (error) {
      momWarn("telegram", "session_event_direct_append_failed", {
        runId,
        chatId: event.chatId,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  private async processEvent(event: ChannelInboundMessage, bot: Bot): Promise<void> {
    const scopeId = this.resolveEventScopeId(event);
    const parsedScope = this.parseChatScopeId(scopeId);
    const chatId = parsedScope.chatId;
    const messageThreadId = event.messageThreadId ?? parsedScope.messageThreadId;
    const sendOptions = this.buildTelegramSendOptions(messageThreadId);
    const silentSendOptions = this.mergeTelegramSendOptions(sendOptions, {
      disable_notification: true
    });
    const shouldReplyToTrigger = !event.isEvent && (
      event.chatType === "group" ||
      event.chatType === "supergroup" ||
      this.inboundTasks.size(scopeId) > 0
    );
    const answerSendOptions = shouldReplyToTrigger
      ? this.mergeTelegramSendOptions(sendOptions, {
        reply_parameters: { message_id: event.messageId }
      })
      : sendOptions;
    const sessionId = event.sessionId || this.resolveInboundSessionId(scopeId, event);
    const sessionThinkingLevelOverride = this.store.getSessionThinkingLevelOverride(scopeId, sessionId);
    const selectedProject = this.runners.resolveTarget(scopeId, sessionId).project;
    const runner = this.runners.get(scopeId, sessionId);
    const runId = (event as ChannelInboundMessage & { runId?: string }).runId ?? createRunId(scopeId, event.messageId);
    const streamOutputEnabled = this.isStreamingOutputEnabled();
    const settings = this.getSettings();
    const telegramInstance = settings.channels?.telegram?.instances?.find((item) => item.id === this.instanceId);
    const displayConfig = {
      toolProgress: this.runners.resolveTarget(scopeId, sessionId).project?.toolProgress ?? telegramInstance?.display?.toolProgress ?? settings.display?.toolProgress ?? "all",
      showReasoning: this.runners.resolveTarget(scopeId, sessionId).project?.showReasoning ?? telegramInstance?.display?.showReasoning ?? settings.display?.showReasoning ?? "off",
      gatewayNotifyInterval: telegramInstance?.display?.gatewayNotifyInterval ?? settings.display?.gatewayNotifyInterval ?? 0
    };

    const formatter = new DisplayFormatter();
    this.running.add(scopeId);

    momLog("telegram", "process_start", {
      runId,
      chatId,
      scopeId,
      messageThreadId: messageThreadId ?? null,
      sessionId,
      sessionThinkingLevelOverride: sessionThinkingLevelOverride ?? "default",
      messageId: event.messageId,
      userId: event.userId,
      isEvent: Boolean(event.isEvent),
      streamOutputEnabled,
      displayConfig
    });

    const status: StatusSession = {
      statusMessageId: displayConfig.toolProgress === "off" ? null : (event.initialStatusMessageId ?? null),
      answerMessageId: null,
      answerMessageIds: [],
      reasoningMessageId: null,
      detailsMessageId: null,
      threadMessageIds: [],
      accumulatedText: "",
      reasoningText: "",
      progressText: displayConfig.toolProgress === "off" ? "" : (event.initialStatusText ?? ""),
      detailsText: "",
      toolProgressEntries: [],
      isWorking: true
    };
    let plainProgressText = event.initialStatusText ?? "";
    let detailEventCount = 0;
    const seededStatusText = event.initialStatusText?.trim() || "";
    let hasAssistantDelta = false;
    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    // Streaming re-renders are fired from timers with nobody awaiting them, so a
    // transient Telegram network failure inside one became an unhandled
    // rejection and took the whole service process down mid-run — which is how a
    // scheduled task ended up stranded at "running". Progress rendering is
    // best-effort by nature: log the failure and let the run continue.
    const detachRender = (label: string, promise: Promise<unknown>): void => {
      void promise.catch((error) => {
        momWarn("telegram", "stream_render_failed", {
          chatId,
          render: label,
          error: error instanceof Error ? error.message : String(error)
        });
      });
    };
    const isTelegramRateLimitError = (error: unknown): boolean => {
      const message = error instanceof Error ? error.message : String(error ?? "");
      return message.includes("Too Many Requests") || message.includes("(429:");
    };
    const isTelegramMissingEditTargetError = (error: unknown): boolean => {
      const message = error instanceof Error ? error.message : String(error ?? "");
      return (
        message.includes("message to edit not found") ||
        message.includes("message identifier is not specified")
      );
    };
    let lastRenderAt = 0;
    let renderTimer: ReturnType<typeof setTimeout> | null = null;
    let renderPending = false;
    let forceNextRender = false;
    let renderInFlight: Promise<void> | null = null;
    let lastAnswerRenderAt = 0;
    let answerRenderTimer: ReturnType<typeof setTimeout> | null = null;
    let answerRenderPending = false;
    let answerForceNextRender = false;
    let answerRenderInFlight: Promise<void> | null = null;
    let lastReasoningRenderAt = 0;
    let reasoningRenderTimer: ReturnType<typeof setTimeout> | null = null;
    let reasoningRenderPending = false;
    let reasoningForceNextRender = false;
    let reasoningRenderInFlight: Promise<void> | null = null;
    let useNativeDraft = Boolean(
      streamOutputEnabled &&
      event.chatType === "private" &&
      !event.isEvent &&
      supportsTelegramDraft(bot)
    );
    const draftId = useNativeDraft ? this.allocateDraftId() : 0;
    let currentChatAction: TelegramChatAction = "typing";
    let typingHeartbeatTimer: ReturnType<typeof setInterval> | null = null;
    const stopTypingHeartbeat = (): void => {
      if (!typingHeartbeatTimer) return;
      clearInterval(typingHeartbeatTimer);
      typingHeartbeatTimer = null;
    };
    const startTypingHeartbeat = (): void => {
      if (typingHeartbeatTimer) return;
      typingHeartbeatTimer = setInterval(() => {
        if (!status.isWorking && !hasAssistantDelta) return;
        const runningTool = formatter.tools.find((t) => t.status === "running");
        currentChatAction = this.resolveToolChatAction(runningTool?.toolName);
        void sendTelegramChatAction(bot, chatId, currentChatAction, sendOptions).catch(() => {});
      }, TelegramManager.TYPING_HEARTBEAT_INTERVAL_MS);
    };
    startTypingHeartbeat();

    const performProgressRender = async (text: string): Promise<void> => {
      const display = (status.isWorking ? `${text} ...` : text).trim();
      if (!display) {
        if (status.statusMessageId) {
          try {
            await bot.api.deleteMessage(chatId, status.statusMessageId);
          } catch {
            // ignore
          }
          status.statusMessageId = null;
        }
        return;
      }
      if (status.statusMessageId) {
        try {
          await editTelegramText(bot, chatId, status.statusMessageId, display, {
            maxRetryAfterMs: TelegramManager.STREAM_EDIT_RETRY_AFTER_CAP_MS,
            requestTimeoutMs: TelegramManager.STREAM_EDIT_REQUEST_TIMEOUT_MS
          }, silentSendOptions);
          lastRenderAt = Date.now();
          momLog("telegram", "status_edited", {
            runId,
            chatId,
            statusMessageId: status.statusMessageId,
            displayLength: display.length
          });
          return;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (isTelegramRateLimitError(error)) {
            momWarn("telegram", "status_edit_skipped_rate_limited", {
              runId,
              chatId,
              statusMessageId: status.statusMessageId,
              error: message,
              errorDetails: describeTelegramError(error)
            });
            return;
          }
          if (message.includes("message is not modified")) {
            momLog("telegram", "status_edit_ignored_not_modified", {
              runId,
              chatId,
              statusMessageId: status.statusMessageId
            });
            return;
          }
          momWarn("telegram", "status_edit_failed_fallback_send", {
            runId,
            chatId,
            statusMessageId: status.statusMessageId,
            error: message,
            errorDetails: describeTelegramError(error)
          });
          if (isTelegramMissingEditTargetError(error)) {
            status.statusMessageId = null;
          } else {
            return;
          }
        }
      }

      const sent = await sendTelegramText(bot, chatId, display, silentSendOptions);
      status.statusMessageId = sent.message_id;
      lastRenderAt = Date.now();
      momLog("telegram", "status_sent", {
        runId,
        chatId,
        statusMessageId: status.statusMessageId,
        displayLength: display.length
      });
    };

    const clearRenderTimer = () => {
      if (!renderTimer) return;
      clearTimeout(renderTimer);
      renderTimer = null;
    };

    const flushQueuedRender = async (): Promise<void> => {
      clearRenderTimer();
      if (renderInFlight || !renderPending) return;
      renderPending = false;
      const forceRender = forceNextRender;
      forceNextRender = false;

      renderInFlight = (async () => {
        if (!forceRender && status.statusMessageId && lastRenderAt > 0) {
          const waitMs = Math.max(0, TelegramManager.STREAM_RENDER_INTERVAL_MS - (Date.now() - lastRenderAt));
          if (waitMs > 0) {
            await sleep(waitMs);
          }
        }
        await performProgressRender(status.progressText ?? "");
      })().finally(() => {
        renderInFlight = null;
        if (renderPending) {
          scheduleRender(forceNextRender);
        }
      });

      await renderInFlight;
    };

    const scheduleRender = (force = false): void => {
      renderPending = true;
      forceNextRender = forceNextRender || force;
      if (force) {
        clearRenderTimer();
      }
      if (renderInFlight || renderTimer) return;

      const delayMs = forceNextRender || !status.statusMessageId || lastRenderAt === 0
        ? 0
        : Math.max(0, TelegramManager.STREAM_RENDER_INTERVAL_MS - (Date.now() - lastRenderAt));

      renderTimer = setTimeout(() => {
        renderTimer = null;
        detachRender("flushQueuedRender", flushQueuedRender());
      }, delayMs);
    };

    const forceRenderNow = async (): Promise<void> => {
      renderPending = true;
      forceNextRender = true;
      clearRenderTimer();
      if (renderInFlight) {
        await renderInFlight;
      }
      if (renderPending) {
        await flushQueuedRender();
      }
    };

    const performAnswerRender = async (text: string): Promise<void> => {
      const normalized = text.trim();
      if (!normalized) return;

      // In private chats, stream via Telegram native draft bubbles while working
      // so there is no edit flicker; fall back automatically if text exceeds a
      // single draft or if the endpoint does not accept drafts.
      if (useNativeDraft && status.isWorking && !status.answerMessageId) {
        const drafted = await sendTelegramDraft(
          bot,
          chatId,
          draftId,
          normalized,
          sendOptions,
          {
            maxRetryAfterMs: TelegramManager.STREAM_EDIT_RETRY_AFTER_CAP_MS,
            requestTimeoutMs: TelegramManager.STREAM_EDIT_REQUEST_TIMEOUT_MS
          }
        );
        if (drafted) {
          lastAnswerRenderAt = Date.now();
          return;
        }
        useNativeDraft = false;
      }

      const display = status.isWorking ? `${normalized} ...` : normalized;
      const finalSendOptions = status.isWorking
        ? answerSendOptions
        : this.mergeTelegramSendOptions(answerSendOptions, buildTelegramLinkPreviewOptions(display));
      try {
        const synced = await syncTelegramTextMessages(
          bot,
          chatId,
          status.answerMessageIds ?? (status.answerMessageId ? [status.answerMessageId] : []),
          display,
          {
            maxRetryAfterMs: TelegramManager.STREAM_EDIT_RETRY_AFTER_CAP_MS,
            requestTimeoutMs: TelegramManager.STREAM_EDIT_REQUEST_TIMEOUT_MS
          },
          finalSendOptions
        );
        status.answerMessageIds = synced.message_ids;
        status.answerMessageId = synced.message_ids[0] ?? null;
        lastAnswerRenderAt = Date.now();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (isTelegramRateLimitError(error) || message.includes("message is not modified")) {
          return;
        }
        momWarn("telegram", "answer_edit_failed", {
          runId,
          chatId,
          answerMessageId: status.answerMessageId,
          error: message,
          errorDetails: describeTelegramError(error)
        });
        if (isTelegramMissingEditTargetError(error)) {
          status.answerMessageId = null;
          status.answerMessageIds = [];
          const resent = await syncTelegramTextMessages(
            bot,
            chatId,
            status.answerMessageIds,
            display,
            {
              maxRetryAfterMs: TelegramManager.STREAM_EDIT_RETRY_AFTER_CAP_MS,
              requestTimeoutMs: TelegramManager.STREAM_EDIT_REQUEST_TIMEOUT_MS
            },
            finalSendOptions
          );
          status.answerMessageIds = resent.message_ids;
          status.answerMessageId = resent.message_ids[0] ?? null;
          lastAnswerRenderAt = Date.now();
        }
      }
    };

    const clearAnswerRenderTimer = () => {
      if (!answerRenderTimer) return;
      clearTimeout(answerRenderTimer);
      answerRenderTimer = null;
    };

    const getAnswerRenderIntervalMs = (): number => (
      useNativeDraft && status.isWorking && !status.answerMessageId
        ? TelegramManager.DRAFT_RENDER_INTERVAL_MS
        : TelegramManager.STREAM_RENDER_INTERVAL_MS
    );

    const flushQueuedAnswerRender = async (): Promise<void> => {
      clearAnswerRenderTimer();
      if (answerRenderInFlight || !answerRenderPending) return;
      answerRenderPending = false;
      const forceRender = answerForceNextRender;
      answerForceNextRender = false;

      answerRenderInFlight = (async () => {
        if (!forceRender && (status.answerMessageId || useNativeDraft) && lastAnswerRenderAt > 0) {
          const waitMs = Math.max(0, getAnswerRenderIntervalMs() - (Date.now() - lastAnswerRenderAt));
          if (waitMs > 0) {
            await sleep(waitMs);
          }
        }
        await performAnswerRender(status.accumulatedText);
      })().finally(() => {
        answerRenderInFlight = null;
        if (answerRenderPending) {
          scheduleAnswerRender(answerForceNextRender);
        }
      });

      await answerRenderInFlight;
    };

    const scheduleAnswerRender = (force = false): void => {
      answerRenderPending = true;
      answerForceNextRender = answerForceNextRender || force;
      if (force) {
        clearAnswerRenderTimer();
      }
      if (answerRenderInFlight || answerRenderTimer) return;

      const delayMs = answerForceNextRender || (!status.answerMessageId && !useNativeDraft) || lastAnswerRenderAt === 0
        ? 0
        : Math.max(0, getAnswerRenderIntervalMs() - (Date.now() - lastAnswerRenderAt));

      answerRenderTimer = setTimeout(() => {
        answerRenderTimer = null;
        detachRender("flushQueuedAnswerRender", flushQueuedAnswerRender());
      }, delayMs);
    };

    const forceAnswerRenderNow = async (): Promise<void> => {
      answerRenderPending = true;
      answerForceNextRender = true;
      clearAnswerRenderTimer();
      if (answerRenderInFlight) {
        await answerRenderInFlight;
      }
      if (answerRenderPending) {
        await flushQueuedAnswerRender();
      }
    };

    const performReasoningRender = async (text: string): Promise<void> => {
      const normalized = text.trim();
      if (!normalized) return;
      const { header, body } = this.splitReasoningForExpandable(normalized);
      if (status.reasoningMessageId) {
        try {
          await editTelegramExpandableMessage(bot, chatId, status.reasoningMessageId, header, body, silentSendOptions, {
            maxRetryAfterMs: TelegramManager.STREAM_EDIT_RETRY_AFTER_CAP_MS,
            requestTimeoutMs: TelegramManager.STREAM_EDIT_REQUEST_TIMEOUT_MS
          });
          lastReasoningRenderAt = Date.now();
          return;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (isTelegramRateLimitError(error) || message.includes("message is not modified")) {
            return;
          }
          momWarn("telegram", "reasoning_edit_failed", {
            runId,
            chatId,
            reasoningMessageId: status.reasoningMessageId,
            error: message,
            errorDetails: describeTelegramError(error)
          });
          if (isTelegramMissingEditTargetError(error)) {
            status.reasoningMessageId = null;
          } else {
            return;
          }
        }
      }

      const sent = await sendTelegramExpandableMessage(bot, chatId, header, body, silentSendOptions);
      status.reasoningMessageId = sent.message_id;
      lastReasoningRenderAt = Date.now();
    };

    const clearReasoningRenderTimer = () => {
      if (!reasoningRenderTimer) return;
      clearTimeout(reasoningRenderTimer);
      reasoningRenderTimer = null;
    };

    const flushQueuedReasoningRender = async (): Promise<void> => {
      clearReasoningRenderTimer();
      if (reasoningRenderInFlight || !reasoningRenderPending) return;
      reasoningRenderPending = false;
      const forceRender = reasoningForceNextRender;
      reasoningForceNextRender = false;

      reasoningRenderInFlight = (async () => {
        if (!forceRender && status.reasoningMessageId && lastReasoningRenderAt > 0) {
          const waitMs = Math.max(0, TelegramManager.STREAM_RENDER_INTERVAL_MS - (Date.now() - lastReasoningRenderAt));
          if (waitMs > 0) {
            await sleep(waitMs);
          }
        }
        await performReasoningRender(status.reasoningText ?? "");
      })().finally(() => {
        reasoningRenderInFlight = null;
        if (reasoningRenderPending) {
          scheduleReasoningRender(reasoningForceNextRender);
        }
      });

      await reasoningRenderInFlight;
    };

    const scheduleReasoningRender = (force = false): void => {
      reasoningRenderPending = true;
      reasoningForceNextRender = reasoningForceNextRender || force;
      if (force) {
        clearReasoningRenderTimer();
      }
      if (reasoningRenderInFlight || reasoningRenderTimer) return;

      const delayMs = reasoningForceNextRender || !status.reasoningMessageId || lastReasoningRenderAt === 0
        ? 0
        : Math.max(0, TelegramManager.STREAM_RENDER_INTERVAL_MS - (Date.now() - lastReasoningRenderAt));

      reasoningRenderTimer = setTimeout(() => {
        reasoningRenderTimer = null;
        detachRender("flushQueuedReasoningRender", flushQueuedReasoningRender());
      }, delayMs);
    };

    const forceReasoningRenderNow = async (): Promise<void> => {
      reasoningRenderPending = true;
      reasoningForceNextRender = true;
      clearReasoningRenderTimer();
      if (reasoningRenderInFlight) {
        await reasoningRenderInFlight;
      }
      if (reasoningRenderPending) {
        await flushQueuedReasoningRender();
      }
    };

    const deleteReasoningMessage = async (): Promise<void> => {
      clearReasoningRenderTimer();
      reasoningRenderPending = false;
      reasoningForceNextRender = false;
      if (reasoningRenderInFlight) {
        await reasoningRenderInFlight;
      }
      if (!status.reasoningMessageId) return;
      try {
        await bot.api.deleteMessage(chatId, status.reasoningMessageId);
      } catch {
        // ignore
      }
      status.reasoningMessageId = null;
    };

    let mainAnswerCommitted = false;
    let committedMainAnswerText = "";
    const sendAnswerSupplement = async (text: string): Promise<void> => {
      const normalized = text.trim();
      if (!normalized) return;
      if (normalized === committedMainAnswerText.trim()) return;
      const sent = await sendTelegramText(
        bot,
        chatId,
        normalized,
        status.answerMessageId
          ? this.mergeTelegramSendOptions(answerSendOptions, {
            reply_parameters: { message_id: status.answerMessageId }
          })
          : answerSendOptions
      );
      status.threadMessageIds.push(sent.message_id);
      this.store.logBotResponse(scopeId, normalized, sent.message_id);
    };

    const ctx: MomContext = {
      channel: "telegram",
      message: event,
      workspaceDir: this.workspaceDir,
      chatDir: this.store.getChatDir(scopeId),
      thinkingLevelOverride: sessionThinkingLevelOverride ?? selectedProject?.thinkingLevel,
      respond: async (text, shouldLog = true) => {
        if (shouldLog) {
          formatter.feedTextDelta(text);
          status.accumulatedText = formatter.renderAnswerMarkdown();
        } else {
          const normalizedProgress = text.trim();
          if (/^_?→\s+/.test(normalizedProgress) || /^_?Error:/.test(normalizedProgress)) {
            return;
          }
          plainProgressText = plainProgressText ? `${plainProgressText}\n${text}` : text;
          status.progressText = formatter.formatToolProgressText(displayConfig, plainProgressText);
        }
        momLog("telegram", "ctx_respond", {
          runId,
          chatId,
          deltaLength: text.length,
          accumulatedLength: shouldLog ? status.accumulatedText.length : (status.progressText ?? "").length,
          shouldLog
        });
        if (streamOutputEnabled && !shouldLog && displayConfig.toolProgress !== "off") {
          scheduleRender();
        }
      },
      replaceMessage: async (text) => {
        if (mainAnswerCommitted) {
          await sendAnswerSupplement(text);
          return;
        }
        let display = text;
        if (text !== status.accumulatedText) {
          formatter.answerText = text;
          display = formatter.renderAnswerMarkdown();
          status.accumulatedText = display;
        }
        momLog("telegram", "ctx_replace", { runId, chatId, textLength: text.length });
        clearAnswerRenderTimer();
        if (answerRenderInFlight) {
          await answerRenderInFlight;
        }
        clearAnswerRenderTimer();
        answerRenderPending = false;
        answerForceNextRender = false;
        const sent = await syncTelegramTextMessages(
          bot,
          chatId,
          status.answerMessageIds ?? (status.answerMessageId ? [status.answerMessageId] : []),
          display,
          undefined,
          answerSendOptions
        );
        status.answerMessageIds = sent.message_ids;
        status.answerMessageId = sent.message_ids[0] ?? null;
        lastAnswerRenderAt = Date.now();
        this.store.logBotResponse(scopeId, display, status.answerMessageId);
      },
      commitMainAnswer: async (text) => {
        const normalized = text.trim();
        if (!normalized) return;
        if (mainAnswerCommitted) {
          await sendAnswerSupplement(normalized);
          return;
        }
        await ctx.replaceMessage(normalized);
        mainAnswerCommitted = true;
        committedMainAnswerText = normalized;
      },
      sendSupplement: sendAnswerSupplement,
      beginContinuationResponse: async (partialText, notice) => {
        const finalized = [partialText.trim(), notice.trim()].filter(Boolean).join("\n\n");
        momLog("telegram", "ctx_begin_continuation_response", {
          runId,
          chatId,
          partialLength: partialText.length,
          noticeLength: notice.length
        });
        clearAnswerRenderTimer();
        if (answerRenderInFlight) {
          await answerRenderInFlight;
        }
        answerRenderPending = false;
        answerForceNextRender = false;
        if (finalized) {
          formatter.answerText = finalized;
          const display = formatter.renderAnswerMarkdown();
          status.accumulatedText = display;
          status.isWorking = false;
          await performAnswerRender(display);
          if (status.answerMessageId) {
            this.store.logBotResponse(scopeId, display, status.answerMessageId);
          }
          mainAnswerCommitted = true;
          committedMainAnswerText = finalized;
        }
        status.isWorking = true;
        hasAssistantDelta = false;
        lastAnswerRenderAt = 0;
        answerRenderPending = false;
        answerForceNextRender = false;
      },
      respondInThread: async (text) => {
        detailEventCount += 1;
        status.detailsText = status.detailsText ? `${status.detailsText}\n\n${text}` : text;
        const detailsTitle = "运行详情";
        const body = this.truncateTelegramBlock(status.detailsText);
        if (status.detailsMessageId) {
          await editTelegramExpandableMessage(bot, chatId, status.detailsMessageId, detailsTitle, body, silentSendOptions);
        } else {
          const replyTo = status.statusMessageId ?? status.answerMessageId ?? null;
          const sent = replyTo
            ? await sendTelegramExpandableMessage(
              bot,
              chatId,
              detailsTitle,
              body,
              this.mergeTelegramSendOptions(silentSendOptions, {
                reply_parameters: { message_id: replyTo }
              })
            )
            : await sendTelegramExpandableMessage(bot, chatId, detailsTitle, body, silentSendOptions);
          status.detailsMessageId = sent.message_id;
          status.threadMessageIds.push(sent.message_id);
        }
        momLog("telegram", "ctx_thread_reply", {
          runId,
          chatId,
          replyTo: status.statusMessageId ?? status.answerMessageId ?? null,
          threadMessageId: status.detailsMessageId,
          textLength: status.detailsText.length
        });
      },
      setTyping: async (isTyping) => {
        momLog("telegram", "ctx_set_typing", { runId, chatId, isTyping });
        if (!isTyping) return;
        try {
          await sendTelegramChatAction(bot, chatId, "typing", sendOptions);
        } catch (error) {
          momWarn("telegram", "ctx_set_typing_failed_non_blocking", {
            runId,
            chatId,
            error: error instanceof Error ? error.message : String(error),
            errorDetails: describeTelegramError(error)
          });
        }
        if (
          streamOutputEnabled &&
          seededStatusText &&
          (!status.statusMessageId || (status.progressText ?? "").trim() === seededStatusText)
        ) {
          status.progressText = event.isEvent ? "Starting event" : "Thinking";
          await forceRenderNow();
        }
      },
      setWorking: async (isWorking) => {
        status.isWorking = isWorking;
        momLog("telegram", "ctx_set_working", { runId, chatId, isWorking });
        if (streamOutputEnabled && status.statusMessageId) {
          await forceRenderNow();
        }
      },
      deleteMessage: async () => {
        momLog("telegram", "ctx_delete_message", {
          runId,
          chatId,
          statusMessageId: status.statusMessageId,
          threadCount: status.threadMessageIds.length
        });
        for (let i = status.threadMessageIds.length - 1; i >= 0; i--) {
          try {
            await bot.api.deleteMessage(chatId, status.threadMessageIds[i]);
          } catch {
            // ignore
          }
        }
        if (status.statusMessageId) {
          try {
            await bot.api.deleteMessage(chatId, status.statusMessageId);
          } catch {
            // ignore
          }
        }
        await deleteReasoningMessage();
      },
      uploadFile: async (filePath, title) => {
        const rawName = title || filePath.split("/").pop() || "file";
        const bytes = readFileSync(filePath);
        const isText = this.isLikelyTextBuffer(bytes);
        if (isText) {
          const text = bytes.toString("utf8");
          if (this.canSendAsTelegramText(text)) {
            momLog("telegram", "ctx_upload_file_as_text", {
              runId,
              chatId,
              filePath,
              rawName,
              textLength: Array.from(text).length
            });
            await sendTelegramText(bot, chatId, text, sendOptions);
            return;
          }
        }

        const name = isText ? this.normalizeTextAttachmentName(rawName) : this.resolveAttachmentUploadName(filePath, title);
        const imageMime = this.detectImageMime(name, bytes);
        const videoMime = this.detectVideoMime(name, bytes);
        const audioMime = this.detectAudioMime(name, bytes);
        momLog("telegram", "ctx_upload_file", {
          runId,
          chatId,
          filePath,
          rawName,
          finalName: name,
          isText,
          imageMime: imageMime ?? null,
          videoMime: videoMime ?? null,
          audioMime: audioMime ?? null
        });
        if (imageMime) {
          try {
            await bot.api.sendPhoto(chatId, new InputFile(bytes, name), {
              ...(sendOptions ?? {}),
              caption: name
            });
            return;
          } catch (error) {
            momWarn("telegram", "ctx_upload_image_as_photo_failed_fallback_document", {
              runId,
              chatId,
              filePath,
              name,
              imageMime,
              error: error instanceof Error ? error.message : String(error)
            });
          }
        }

        if (videoMime) {
          try {
            await bot.api.sendVideo(chatId, new InputFile(bytes, name), {
              ...(sendOptions ?? {}),
              caption: name,
              supports_streaming: true
            });
            return;
          } catch (error) {
            momWarn("telegram", "ctx_upload_video_failed_fallback_document", {
              runId,
              chatId,
              filePath,
              name,
              videoMime,
              error: error instanceof Error ? error.message : String(error)
            });
          }
        }

        if (audioMime) {
          try {
            await sendVoiceWithFallback({
              filePath,
              name,
              mimeType: audioMime,
              isVoiceReady: (mime) => mime === "audio/ogg" || mime === "audio/mpeg" || mime === "audio/mp4",
              transcodeArgs: ["-c:a", "libopus", "-b:a", "32k", "-ar", "48000", "-ac", "1"],
              outputExt: ".ogg",
              outputMime: "audio/ogg",
              sendVoice: async (path, sendName) => {
                const fileBytes = readFileSync(path);
                await bot.api.sendVoice(chatId, new InputFile(fileBytes, sendName), {
                  ...(sendOptions ?? {}),
                  caption: sendName
                });
              },
              sendFile: async (path, sendName) => {
                const fileBytes = readFileSync(path);
                await bot.api.sendAudio(chatId, new InputFile(fileBytes, sendName), {
                  ...(sendOptions ?? {}),
                  caption: sendName,
                  title: sendName
                });
              }
            });
            return;
          } catch (error) {
            momWarn("telegram", "ctx_upload_audio_failed_fallback_document", {
              runId,
              chatId,
              filePath,
              name,
              audioMime,
              error: error instanceof Error ? error.message : String(error)
            });
          }
        }

        await bot.api.sendDocument(chatId, new InputFile(bytes, name), {
          ...(sendOptions ?? {}),
          caption: name
        });
      },
      onRunnerEvent: async (runnerEvent) => {
        formatter.feedEvent(runnerEvent);

        if (runnerEvent.type === "thinking_config") {
          momLog("telegram", "runner_thinking_config", {
            runId,
            chatId,
            scopeId,
            provider: runnerEvent.provider,
            model: runnerEvent.model,
            requestedThinkingLevel: runnerEvent.requestedThinkingLevel,
            effectiveThinkingLevel: runnerEvent.effectiveThinkingLevel,
            thinkingStrategy: runnerEvent.thinkingStrategy,
            adaptiveFallbackReason: runnerEvent.adaptiveFallbackReason,
            reasoningSupported: runnerEvent.reasoningSupported
          });
          return;
        }

        if (runnerEvent.type === "payload") {
          momLog("telegram", "runner_payload_reasoning", {
            runId,
            chatId,
            scopeId,
            provider: runnerEvent.provider,
            model: runnerEvent.model,
            requestedThinkingLevel: runnerEvent.requestedThinkingLevel,
            effectiveThinkingLevel: runnerEvent.effectiveThinkingLevel,
            thinkingStrategy: runnerEvent.thinkingStrategy,
            adaptiveFallbackReason: runnerEvent.adaptiveFallbackReason,
            summary: runnerEvent.summary
          });
          return;
        }

        if (runnerEvent.type === "tool_execution_end" && runnerEvent.hostBashApproval) {
          await this.sendHostBashApprovalCard(bot, scopeId, runnerEvent.hostBashApproval);
        }

        // Synchronize display texts
        status.isWorking = formatter.isWorking;
        status.progressText = formatter.formatToolProgressText(displayConfig, plainProgressText);
        status.reasoningText = formatter.renderReasoningMarkdown(displayConfig);
        if (!mainAnswerCommitted) {
          status.accumulatedText = formatter.renderAnswerMarkdown();
        }

        if (streamOutputEnabled) {
          if (displayConfig.toolProgress !== "off" && (status.progressText ?? "").trim()) {
            scheduleRender();
          }
          if (!mainAnswerCommitted && runnerEvent.type === "assistant_message_event") {
            const ae = runnerEvent.event;
            if (ae.type === "text_delta") {
              hasAssistantDelta = true;
              scheduleAnswerRender();
            } else if ((ae.type === "thinking_delta" || ae.type === "thinking_end") && (status.reasoningText ?? "").trim()) {
              scheduleReasoningRender();
            }
          }
        }
      }
    };

    try {
      const result = await runner.run(ctx);
      status.isWorking = false;
      stopTypingHeartbeat();
      clearAnswerRenderTimer();
      clearReasoningRenderTimer();
      status.reasoningText = formatter.renderReasoningMarkdown(displayConfig);
      if (streamOutputEnabled && status.accumulatedText.trim()) {
        await forceAnswerRenderNow();
      }
      if (displayConfig.showReasoning === "new") {
        await deleteReasoningMessage();
      } else if ((status.reasoningText ?? "").trim()) {
        await forceReasoningRenderNow();
      }
      if (displayConfig.toolProgress === "new" && status.statusMessageId) {
        try {
          await bot.api.deleteMessage(chatId, status.statusMessageId);
        } catch {
          // ignore
        }
        status.statusMessageId = null;
      } else if (streamOutputEnabled && (status.progressText ?? "").trim()) {
        await forceRenderNow();
      }
      if (!streamOutputEnabled && status.accumulatedText.trim()) {
        await ctx.replaceMessage(status.accumulatedText.trim());
      }
      if (status.answerMessageId) ctx.recordDeliveredMessage?.(String(status.answerMessageId));
      if (!event.isEvent) {
        if (result.stopReason === "error") {
          void setTelegramMessageReaction(bot, chatId, event.messageId, "👎");
        } else if (result.stopReason === "stop") {
          void setTelegramMessageReaction(bot, chatId, event.messageId, status.accumulatedText.trim() ? null : "👍");
        } else if (result.stopReason === "aborted") {
          void setTelegramMessageReaction(bot, chatId, event.messageId, null);
        }
      }
      momLog("telegram", "process_runner_done", {
        runId,
        chatId,
        stopReason: result.stopReason,
        hasError: Boolean(result.errorMessage)
      });

      const finalAssistantText = status.accumulatedText.trim();
      if (finalAssistantText && result.stopReason !== "waiting_for_approval") {
        try {
          const conv = this.sessions.getOrCreateConversation(
            "telegram",
            this.getSessionConversationKey(scopeId, sessionId)
          );
          this.sessions.appendMessage(conv.id, "assistant", finalAssistantText);
          momLog("telegram", "session_assistant_appended", {
            runId,
            chatId,
            sessionId,
            conversationId: conv.id,
            textLength: finalAssistantText.length
          });
        } catch (error) {
          momWarn("telegram", "session_assistant_append_failed", {
            runId,
            chatId,
            error: error instanceof Error ? error.message : String(error)
          });
        }
      } else if (result.stopReason === "waiting_for_approval") {
        momLog("telegram", "session_assistant_append_skipped_waiting_for_approval", {
          runId,
          chatId,
          scopeId
        });
      } else {
        momWarn("telegram", "session_assistant_skipped_empty", { runId, chatId });
      }

      if (result.stopReason === "aborted") {
        await sendTelegramTextSafely(bot, chatId, "Stopped.", sendOptions, {
          runId,
          scopeId,
          source: "process_aborted"
        });
      } else if (result.stopReason === "waiting_for_approval") {
        momLog("telegram", "process_waiting_for_approval", {
          runId,
          chatId,
          scopeId
        });
      } else if (result.stopReason === "stop" && detailEventCount > 0 && result.runId && this.commandService.shouldSendRunArchiveNotice(scopeId)) {
        const archiveNotice = formatRunArchiveNotice(result.runId);
        if (status.detailsMessageId) {
          await editTelegramText(bot, chatId, status.detailsMessageId, archiveNotice, undefined, sendOptions);
        } else {
          await sendTelegramTextSafely(bot, chatId, archiveNotice, answerSendOptions, {
            runId,
            scopeId,
            source: "process_archive_notice"
          });
        }
      }
    } catch (error) {
      if (!event.isEvent) {
        void setTelegramMessageReaction(bot, chatId, event.messageId, "👎");
      }
      momError("telegram", "process_failed", {
        runId,
        chatId,
        error: error instanceof Error ? error.message : String(error),
        errorDetails: describeTelegramError(error)
      });
      await sendTelegramTextSafely(bot, chatId, "Internal error.", sendOptions, {
        runId,
        scopeId,
        source: "process_failed"
      });
    } finally {
      stopTypingHeartbeat();
      clearRenderTimer();
      clearAnswerRenderTimer();
      clearReasoningRenderTimer();
      this.running.delete(scopeId);
      momLog("telegram", "process_end", { runId, chatId, scopeId });
    }
  }

  private isLikelyTextBuffer(data: Buffer): boolean {
    if (data.length === 0) return true;
    const sample = data.subarray(0, Math.min(data.length, 4096));
    let controlCount = 0;

    for (const byte of sample) {
      if (byte === 0) return false;
      if (byte < 32 && byte !== 9 && byte !== 10 && byte !== 13) {
        controlCount += 1;
      }
    }

    return controlCount / sample.length < 0.1;
  }

  private normalizeTextAttachmentName(name: string): string {
    const ext = extname(name).toLowerCase();
    if (ext === ".txt" || ext === ".md" || ext === ".html" || ext === ".htm") {
      return name;
    }

    const safeBase = basename(name, ext).replace(/[^\w.-]/g, "_") || "attachment";
    return `${safeBase}.txt`;
  }

  private resolveAttachmentUploadName(filePath: string, title?: string): string {
    const fallbackName = filePath.split("/").pop() || "file";
    const sourceExt = extname(fallbackName);
    const requestedName = title?.trim() || fallbackName;
    if (extname(requestedName) || !sourceExt) {
      return requestedName;
    }
    return `${requestedName}${sourceExt}`;
  }

  private canSendAsTelegramText(text: string): boolean {
    const normalized = text.replace(/\u0000/g, "");
    if (!normalized.trim()) return false;
    return Array.from(normalized).length <= TelegramManager.TELEGRAM_TEXT_SOFT_LIMIT;
  }

  private shouldTriggerGroupMessage(text: string, entities: TelegramMessageEntityLike[], replyToBot: boolean, messageThreadId?: number): boolean {
    if (Number.isFinite(messageThreadId) && Number(messageThreadId) > 0) return true;
    if (replyToBot) return true;
    return isTelegramBotMention(text, entities, this.botUsername);
  }

  private stripMention(text: string, entities: TelegramMessageEntityLike[]): string {
    return stripTelegramBotMention(text, entities, this.botUsername);
  }

  private mimeFromFilename(filename: string): string | undefined {
    const lower = filename.toLowerCase();
    if (lower.endsWith(".ogg") || lower.endsWith(".oga")) return "audio/ogg";
    if (lower.endsWith(".mp3")) return "audio/mpeg";
    if (lower.endsWith(".wav")) return "audio/wav";
    if (lower.endsWith(".m4a")) return "audio/mp4";
    if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
    if (lower.endsWith(".png")) return "image/png";
    if (lower.endsWith(".gif")) return "image/gif";
    if (lower.endsWith(".webp")) return "image/webp";
    if (lower.endsWith(".mp4")) return "video/mp4";
    if (lower.endsWith(".webm")) return "video/webm";
    if (lower.endsWith(".mov")) return "video/quicktime";
    return undefined;
  }

  private detectImageMime(filename: string, data: Buffer): string | undefined {
    const fromExt = this.mimeFromFilename(filename);
    if (fromExt?.startsWith("image/")) {
      return fromExt;
    }

    if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
      return "image/jpeg";
    }
    if (
      data.length >= 8 &&
      data[0] === 0x89 &&
      data[1] === 0x50 &&
      data[2] === 0x4e &&
      data[3] === 0x47 &&
      data[4] === 0x0d &&
      data[5] === 0x0a &&
      data[6] === 0x1a &&
      data[7] === 0x0a
    ) {
      return "image/png";
    }
    if (
      data.length >= 6 &&
      data[0] === 0x47 &&
      data[1] === 0x49 &&
      data[2] === 0x46 &&
      data[3] === 0x38 &&
      (data[4] === 0x37 || data[4] === 0x39) &&
      data[5] === 0x61
    ) {
      return "image/gif";
    }
    if (
      data.length >= 12 &&
      data[0] === 0x52 &&
      data[1] === 0x49 &&
      data[2] === 0x46 &&
      data[3] === 0x46 &&
      data[8] === 0x57 &&
      data[9] === 0x45 &&
      data[10] === 0x42 &&
      data[11] === 0x50
    ) {
      return "image/webp";
    }

    return undefined;
  }

  private detectAudioMime(filename: string, data: Buffer): string | undefined {
    const fromExt = this.mimeFromFilename(filename);
    if (fromExt?.startsWith("audio/")) {
      return fromExt;
    }

    // OGG container ("OggS"), used by Telegram voice notes.
    if (
      data.length >= 4 &&
      data[0] === 0x4f &&
      data[1] === 0x67 &&
      data[2] === 0x67 &&
      data[3] === 0x53
    ) {
      return "audio/ogg";
    }

    // ID3-tagged MP3.
    if (
      data.length >= 3 &&
      data[0] === 0x49 &&
      data[1] === 0x44 &&
      data[2] === 0x33
    ) {
      return "audio/mpeg";
    }

    // MP3 frame sync without ID3.
    if (data.length >= 2 && data[0] === 0xff && (data[1] & 0xe0) === 0xe0) {
      return "audio/mpeg";
    }

    // RIFF/WAVE.
    if (
      data.length >= 12 &&
      data[0] === 0x52 &&
      data[1] === 0x49 &&
      data[2] === 0x46 &&
      data[3] === 0x46 &&
      data[8] === 0x57 &&
      data[9] === 0x41 &&
      data[10] === 0x56 &&
      data[11] === 0x45
    ) {
      return "audio/wav";
    }

    // MP4/M4A family.
    if (
      data.length >= 12 &&
      data[4] === 0x66 &&
      data[5] === 0x74 &&
      data[6] === 0x79 &&
      data[7] === 0x70
    ) {
      const lower = filename.toLowerCase();
      if (lower.endsWith(".mp4") || lower.endsWith(".webm") || lower.endsWith(".mov")) {
        return undefined;
      }
      return "audio/mp4";
    }

    return undefined;
  }

  private detectVideoMime(filename: string, data: Buffer): string | undefined {
    const fromExt = this.mimeFromFilename(filename);
    if (fromExt?.startsWith("video/")) {
      return fromExt;
    }

    if (
      data.length >= 12 &&
      data[4] === 0x66 &&
      data[5] === 0x74 &&
      data[6] === 0x79 &&
      data[7] === 0x70
    ) {
      const lower = filename.toLowerCase();
      if (lower.endsWith(".m4a") || lower.endsWith(".aac")) {
        return undefined;
      }
      return "video/mp4";
    }

    return undefined;
  }

  private resolveAudioExt(mimeType?: string): string {
    const lower = String(mimeType || "").toLowerCase();
    if (lower.includes("ogg")) return ".ogg";
    if (lower.includes("mpeg") || lower.includes("mp3")) return ".mp3";
    if (lower.includes("wav")) return ".wav";
    if (lower.includes("mp4") || lower.includes("m4a")) return ".m4a";
    return ".ogg";
  }


  private async downloadTelegramFile(token: string, fileId: string): Promise<Buffer | null> {
    if (!this.bot) return null;
    try {
      const info = await this.bot.api.getFile(fileId);
      const filePath = info.file_path;
      if (!filePath) return null;

      const url = `https://api.telegram.org/file/bot${token}/${filePath}`;
      const resp = await fetch(url);
      if (!resp.ok) {
        momWarn("telegram", "file_download_http_error", { fileId, status: resp.status, statusText: resp.statusText });
        return null;
      }
      const arr = await resp.arrayBuffer();
      return Buffer.from(arr);
    } catch (error) {
      momWarn("telegram", "file_download_failed", { fileId, error: error instanceof Error ? error.message : String(error) });
      return null;
    }
  }

  private async collectAttachmentsFromMessage(
    msg: any,
    scopeId: string,
    ts: string,
    token: string,
    attachments: ChannelInboundMessage["attachments"],
    imageContents: ChannelInboundMessage["imageContents"]
  ): Promise<void> {
    if (msg.document?.file_id) {
      const filename = msg.document.file_name || `${msg.document.file_id}.bin`;
      const data = await this.downloadTelegramFile(token, msg.document.file_id);
      if (data) {
        const mime = msg.document.mime_type || this.mimeFromFilename(filename);
        const saved = this.store.saveAttachment(scopeId, filename, ts, data, {
          mediaType: mime?.startsWith("image/")
            ? "image"
            : mime?.startsWith("audio/")
              ? "audio"
              : "file",
          mimeType: mime
        });
        attachments.push(saved);
        const imageContent = imageContentFromSavedAttachment(saved, data);
        if (imageContent) imageContents.push(imageContent);
      }
    }

    if (Array.isArray(msg.photo) && msg.photo.length > 0) {
      const largest = msg.photo[msg.photo.length - 1];
      if (largest?.file_id) {
        const filename = `${largest.file_id}.jpg`;
        const data = await this.downloadTelegramFile(token, largest.file_id);
        if (data) {
          const saved = this.store.saveAttachment(scopeId, filename, ts, data, {
            mediaType: "image",
            mimeType: "image/jpeg"
          });
          attachments.push(saved);
          const imageContent = imageContentFromSavedAttachment(saved, data);
          if (imageContent) imageContents.push(imageContent);
        }
      }
    }

    if (msg.voice?.file_id) {
      const ext = this.resolveAudioExt(msg.voice.mime_type);
      const filename = `${msg.voice.file_id}${ext}`;
      const data = await this.downloadTelegramFile(token, msg.voice.file_id);
      if (data) {
        const saved = this.store.saveAttachment(scopeId, filename, ts, data, {
          mediaType: "audio",
          mimeType: this.detectAudioMime(filename, data) || msg.voice.mime_type || "audio/ogg"
        });
        attachments.push(saved);
      }
    }

    if (msg.audio?.file_id) {
      const ext = this.resolveAudioExt(msg.audio.mime_type);
      const filename = msg.audio.file_name || `${msg.audio.file_id}${ext}`;
      const data = await this.downloadTelegramFile(token, msg.audio.file_id);
      if (data) {
        const saved = this.store.saveAttachment(scopeId, filename, ts, data, {
          mediaType: "audio",
          mimeType: this.detectAudioMime(filename, data) || msg.audio.mime_type || this.mimeFromFilename(filename)
        });
        attachments.push(saved);
      }
    }

    if (msg.video?.file_id) {
      const filename = msg.video.file_name || `${msg.video.file_id}.mp4`;
      const data = await this.downloadTelegramFile(token, msg.video.file_id);
      if (data) {
        const saved = this.store.saveAttachment(scopeId, filename, ts, data, {
          mediaType: "file",
          mimeType: msg.video.mime_type || "video/mp4"
        });
        attachments.push(saved);
      }
    }

    if (msg.video_note?.file_id) {
      const filename = `${msg.video_note.file_id}.mp4`;
      const data = await this.downloadTelegramFile(token, msg.video_note.file_id);
      if (data) {
        const saved = this.store.saveAttachment(scopeId, filename, ts, data, {
          mediaType: "file",
          mimeType: "video/mp4"
        });
        attachments.push(saved);
      }
    }
  }

  private async toInboundBatchEvent(
    entries: TelegramMediaGroupEntry<any>[],
    primaryEntry: TelegramMediaGroupEntry<any>,
    token: string
  ): Promise<ChannelInboundMessage | null> {
    const base = await this.toInboundEvent(primaryEntry.ctx, token);
    if (!base) return null;

    for (const entry of entries) {
      if (entry === primaryEntry) continue;
      const msg = entry.ctx?.msg;
      if (!msg) continue;
      const ts = `${msg.date}.${String(msg.message_id).padStart(6, "0")}`;
      await this.collectAttachmentsFromMessage(
        msg,
        base.scopeId || base.chatId,
        ts,
        token,
        base.attachments,
        base.imageContents
      );
    }
    return base;
  }

  private async toInboundEvent(ctx: any, token: string): Promise<ChannelInboundMessage | null> {
    const msg = ctx.msg;
    if (!msg) return null;

    const chatId = String(ctx.chat.id);
    const chatType = (ctx.chat.type || "private") as ChannelInboundMessage["chatType"];
    const messageThreadId = Number.isFinite(msg.message_thread_id) ? Number(msg.message_thread_id) : undefined;
    const scopeId = this.buildChatScopeId(chatId, messageThreadId);
    const rawText = String(msg.text || msg.caption || "");
    const textEntities = Array.isArray(msg.text ? msg.entities : msg.caption_entities)
      ? (msg.text ? msg.entities : msg.caption_entities) as TelegramMessageEntityLike[]
      : [];

    const replyToBot = Boolean(msg.reply_to_message?.from?.is_bot);
    if ((chatType === "group" || chatType === "supergroup") && !this.shouldTriggerGroupMessage(rawText, textEntities, replyToBot, messageThreadId)) {
      momLog("telegram", "group_message_ignored_no_mention", { chatId, messageId: msg.message_id });
      return null;
    }

    const hasMedia = Boolean(
      msg.document || msg.photo || msg.voice || msg.audio || msg.video || msg.video_note || msg.sticker || msg.location
    );
    let cleaned = (chatType === "group" || chatType === "supergroup") ? this.stripMention(rawText, textEntities) : rawText.trim();
    if (!cleaned && !hasMedia) {
      momLog("telegram", "message_ignored_empty", { chatId, messageId: msg.message_id });
      return null;
    }

    const ts = `${msg.date}.${String(msg.message_id).padStart(6, "0")}`;
    const attachments: ChannelInboundMessage["attachments"] = [];
    const imageContents: ChannelInboundMessage["imageContents"] = [];

    await this.collectAttachmentsFromMessage(msg, scopeId, ts, token, attachments, imageContents);

    if (!cleaned) {
      cleaned = extractTelegramRichFallbackText(msg) || "(attachment)";
    }

    const enrichedText = buildTelegramEnrichedInboundText(cleaned, msg);

    return {
      chatId,
      scopeId,
      chatType,
      messageId: msg.message_id,
      platformParentMessageId: msg.reply_to_message ? String(msg.reply_to_message.message_id) : undefined,
      messageThreadId,
      userId: String(msg.from?.id ?? "unknown"),
      userName: msg.from?.username || msg.from?.first_name,
      text: enrichedText,
      ts,
      attachments,
      imageContents
    };
  }

  private buildInboundRecognitionStatus(msg: any): string | null {
    const hasImage = this.hasInboundImage(msg);
    const hasAudio = this.hasInboundAudio(msg);
    if (hasImage && hasAudio) return "Processing image and audio";
    if (hasImage) return "Processing image";
    if (hasAudio) return "Recognizing audio";
    return null;
  }

  private resolveInboundRecognitionAction(msg: any): "typing" | "upload_photo" | "record_voice" {
    const hasImage = this.hasInboundImage(msg);
    const hasAudio = this.hasInboundAudio(msg);
    if (hasImage && !hasAudio) return "upload_photo";
    if (hasAudio && !hasImage) return "record_voice";
    return "typing";
  }

  private hasInboundImage(msg: any): boolean {
    if (Array.isArray(msg?.photo) && msg.photo.length > 0) return true;
    if (!msg?.document?.file_id) return false;
    const mime = String(msg.document.mime_type || "");
    const filename = String(msg.document.file_name || "");
    return mime.startsWith("image/") || Boolean(this.detectImageMime(filename, Buffer.alloc(0)));
  }

  private hasInboundAudio(msg: any): boolean {
    if (msg?.voice?.file_id || msg?.audio?.file_id) return true;
    if (!msg?.document?.file_id) return false;
    const mime = String(msg.document.mime_type || "");
    const filename = String(msg.document.file_name || "");
    return mime.startsWith("audio/") || Boolean(this.detectAudioMime(filename, Buffer.alloc(0)));
  }
}
