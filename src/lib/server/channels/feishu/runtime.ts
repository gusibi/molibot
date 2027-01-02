import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import * as lark from "@larksuiteoapi/node-sdk";
import type { RuntimeSettings } from "$lib/server/settings/index.js";
import { getApprovalBroker } from "$lib/server/approval/approvalBroker.js";
import { buildHostBashApprovalPrompt, getHostBashStore, type HostBashApprovalPrompt } from "$lib/server/hostBash/index.js";
import { isDirectEventDelivery, resolveEventSessionMode, type MomEvent, type EventDeliveryMode } from "$lib/server/agent/events.js";
import { createRunId, momError, momLog, momWarn } from "$lib/server/agent/common/log.js";
import { SharedRuntimeCommandService } from "$lib/server/agent/commands/channelCommands.js";
import { SharedInteractionService } from "$lib/server/agent/interactions/service.js";
import { SqliteInteractionPromptStore } from "$lib/server/agent/interactions/promptStore.js";
import type { InteractionAction, InteractionContext, InteractionOutcome, InteractionView } from "$lib/server/agent/interactions/types.js";
import { getTurnOrchestrator } from "$lib/server/agent/core/turnOrchestrator.js";
import { formatRunArchiveNotice } from "$lib/server/agent/session/runDetail.js";
import type { ChannelInboundMessage, MomContext, RunResult } from "$lib/server/agent/core/types.js";
import type { SessionStore } from "$lib/server/sessions/store.js";
import type { MemoryGateway } from "$lib/server/memory/gateway.js";
import type { AiUsageTracker } from "$lib/server/usage/tracker.js";
import type { ModelErrorTracker } from "$lib/server/usage/modelErrorTracker.js";
import type { HookManager } from "$lib/server/agent/hooks/index.js";
import {
    buildFeishuHostToolApprovalCard,
    buildFeishuHostToolApprovalProcessingCard,
    buildFeishuHostToolApprovalResultCard,
    buildFeishuMemoryReviewCard,
    buildFeishuMemoryReviewProcessingCard,
    buildFeishuMemoryReviewResultCard,
    addFeishuReaction,
    deleteFeishuMessage,
    editFeishuCard,
    editFeishuText,
    FEISHU_STATUS_EMOJI,
    removeFeishuReaction,
    sendFeishuCard,
    sendFeishuFile,
    sendFeishuText
} from "$lib/server/channels/feishu/messaging.js";
import { isFeishuGroupMessageTriggered, parseFeishuThreadScopeId, toFeishuInboundEvent } from "$lib/server/channels/feishu/message-intake.js";
import { FeishuThreadRegistry } from "$lib/server/channels/feishu/threadRegistry.js";
import { BaseChannelRuntime } from "$lib/server/channels/shared/baseRuntime.js";
import { isEntryStop, isSuperMomoEnabled } from "$lib/server/superMomo/config.js";
import { getSuperMomoService } from "$lib/server/superMomo/service.js";
import { sourcePlatformMessageId, type ChannelDeliveryAdapter } from "$lib/server/superMomo/channelAdapter.js";
import type { SuperMomoAttachmentRef } from "$lib/shared/superMomo.js";
import { rebuildImageContentsFromAttachments } from "$lib/server/channels/shared/attachmentImageContents.js";
import { FeishuCardActionCoordinator, normalizeFeishuWsCardActionEvent } from "$lib/server/channels/feishu/cardAction.js";
import {
    buildFeishuInteractionCard,
    buildFeishuInteractionInputCard
} from "$lib/server/channels/feishu/interaction.js";
import { FeishuStreamingSession } from "$lib/server/channels/feishu/streamingSession.js";
import { InboundTaskCoordinator } from "$lib/server/channels/shared/inboundCoordinator.js";
import { SqliteOutbox, type OutboxDeliveryMeta, type OutboxEnqueueOptions, type OutboxTelemetryEvent } from "$lib/server/channels/shared/outbox.js";
import { classifyFeishuOutboxError } from "./outboxErrors.js";
import type { MemoryCandidateReview, MemoryReviewAction, MemoryReviewItem } from "$lib/server/memory/review.js";

const FEISHU_OUTBOX_SLOW_QUEUE_MS = 2000;

export interface FeishuConfig {
    appId: string;
    appSecret: string;
    verificationToken?: string;
    encryptKey?: string;
    allowedChatIds: string[];
}

interface FeishuCardToast {
    type: "info" | "success" | "error" | "warning";
    content: string;
}

interface FeishuCardActionOutcome {
    chatId: string;
    message: string;
    card?: lark.InteractiveCard;
    toast?: FeishuCardToast;
}

/**
 * Response body for the new card callback (`card.action.trigger`), which is the
 * event Feishu delivers over the WebSocket long connection. Unlike the legacy
 * callback it does not accept a bare card: the card must be nested under
 * `card: { type: "raw", data }`, otherwise Feishu rejects the response body and
 * the click appears to do nothing.
 */
interface FeishuCardActionResponse {
    toast?: FeishuCardToast;
    card?: { type: "raw"; data: lark.InteractiveCard };
}

interface FeishuApprovalActionResult {
    ok: boolean;
    message: string;
}

const FEISHU_CARD_ACTION_BACKGROUND_DELAY_MS = 1000;
const FEISHU_CARD_DISMISS_DELAY_MS = 300;
const FEISHU_MENU_CLOSE_TOKEN_TTL_MS = 10 * 60 * 1000;

function isFeishuSlowInteractionAction(action: InteractionAction): boolean {
    return action.type === "session.compact";
}

function isFeishuDismissibleAction(action: InteractionAction | null, outcome: InteractionOutcome): boolean {
    if (outcome.kind === "input") return true;
    if (!action) return false;
    if (action.type === "input.cancel") return true;
    if (outcome.kind !== "notice") return false;
    switch (action.type) {
        case "model.select":
        case "model.reset":
        case "session.new":
        case "session.switch":
        case "session.delete.confirm":
        case "project.select":
        case "project.exit":
        case "thinking.select":
        case "queued.steer":
        case "run.stop":
        case "run.stop.current":
        case "run.stop.confirm":
        case "queue.clear.confirm":
        case "session.compact":
            return true;
        default:
            return false;
    }
}

function waitForFeishuCardCallbackResponse(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, FEISHU_CARD_ACTION_BACKGROUND_DELAY_MS));
}

// Resolve the filename used when uploading an attachment to Feishu. The optional
// `title` is a human-facing label and may lack an extension (e.g. "T台走秀视频");
// the real file type must always come from the actual file path so Feishu can
// pick the correct message type (mp4 → video, opus → voice, etc.). If the title
// has no extension, borrow the one from the file path.
export function resolveFeishuUploadFilename(filePath: string, title?: string, fallback = "file"): string {
    const base = basename(filePath) || fallback;
    if (!title) return base;
    return extname(title) ? title : `${title}${extname(base)}`;
}

// Orchestrates Feishu-specific inbound handling, command flow, and runner lifecycle.
// Leaf concerns like queueing, message send/edit, and intake parsing live in sibling files.
export class FeishuManager extends BaseChannelRuntime {
    private readonly commandService: SharedRuntimeCommandService<string>;
    private readonly interactionService: SharedInteractionService<string>;
    private readonly outbox: SqliteOutbox<{ chatId: string; text: string }, { messageId: string | null }>;
    private readonly inboundTasks: InboundTaskCoordinator<ChannelInboundMessage, string>;
    private readonly memoryReview: MemoryCandidateReview;
    private readonly cardActions = new FeishuCardActionCoordinator<FeishuCardActionOutcome | undefined>();
    private readonly threadRegistry: FeishuThreadRegistry;
    private readonly queuedNoticeMessages = new Map<number, { messageId: string; chatId: string; scopeId: string }>();
    private readonly activeMenuMessages = new Map<string, { messageId: string; chatId: string }>();
    private readonly menuCloseTokens = new Map<string, { actorId: string; chatId: string; scopeId: string; expiresAt: number }>();
    private readonly inFlightCallbackMessageIds = new Set<string>();
    private readonly pendingDismissTimers = new Set<ReturnType<typeof setTimeout>>();
    private readonly momoWorkReactions = new Map<string, { messageId: string; reactionId: string | null }>();

    private client: lark.Client | undefined;
    private wsClient: lark.WSClient | undefined;
    private cardActionHandler: lark.CardActionHandler | undefined;

    private currentAppId = "";
    private currentAppSecret = "";
    private currentVerificationToken = "";
    private currentEncryptKey = "";
    private currentAllowedChatIdsKey = "";
    private currentBotOpenId = "";
    private botIdentityReady: Promise<void> = Promise.resolve();
    private botIdentityResolved = false;

    constructor(
        getSettings: () => RuntimeSettings,
        updateSettings?: (patch: Partial<RuntimeSettings>) => RuntimeSettings,
        sessionStore?: SessionStore,
        options?: {
            workspaceDir?: string;
            instanceId?: string;
            queueDbFile?: string;
            outboxDbFile?: string;
            memory: MemoryGateway;
            memoryReview: MemoryCandidateReview;
            usageTracker: AiUsageTracker;
            modelErrorTracker: ModelErrorTracker;
            hookManager: HookManager;
        }
    ) {
        super({
            channel: "feishu",
            defaultWorkspaceName: "channels/feishu",
            getSettings,
            updateSettings,
            sessionStore,
            options
        });
        if (!options?.memoryReview) throw new Error("Feishu runtime requires MemoryCandidateReview.");
        this.memoryReview = options.memoryReview;
        this.threadRegistry = new FeishuThreadRegistry(this.workspaceDir);
        this.inboundTasks = new InboundTaskCoordinator<ChannelInboundMessage, string>({
            channel: "feishu",
            instanceId: this.instanceId,
            dbFile: options?.queueDbFile,
            prepareAdmission: (scopeId, payload, retry) => this.snapshotInboundThinkingPolicy(scopeId, payload, retry),
            onTasksRemoved: (_scopeId, ids) => {
                for (const id of ids) {
                    void this.dismissQueuedNotice(id);
                }
            },
            process: async (payload, record) => {
                void this.dismissQueuedNotice(record.id);
                momLog("feishu", "queue_job_starting", { payload });
                try {
                    const event = this.rehydrateQueuedEvent(payload);
                    momLog("feishu", "queue_job_event_rehydrated", { event });
                    await this.processEvent(event);
                    momLog("feishu", "queue_job_completed");
                } catch (error) {
                    const errorMessage = error instanceof Error ? error.message : String(error);

                    if (errorMessage.includes("Another run is currently active")) {
                        momWarn("feishu", "queue_job_busy_not_duplicated", {
                            chatId: payload.chatId,
                            queueId: payload.messageId
                        });
                        throw error;
                    }

                    momError("feishu", "queue_job_uncaught", {
                        chatId: payload.chatId,
                        queueId: payload.messageId,
                        error: errorMessage,
                        stack: error instanceof Error ? error.stack : undefined
                    });
                    try {
                        momLog("feishu", "queue_job_sending_error_message");
                        // Don't use replyOptions when sending error message, just send to chat
                        await sendFeishuText(this.client, payload.chatId, "Internal error.");
                        momLog("feishu", "queue_job_error_message_sent");
                    } catch (_sendError) {
                        momError("feishu", "queue_job_error_message_send_failed", {
                            error: _sendError instanceof Error ? _sendError.message : String(_sendError)
                        });
                        // Ignore send failures during error recovery.
                    }
                    // Do not rethrow — the error is already logged and the user notified.
                }
            },
            enqueueFrontFromCommand: async (input, text) => this.enqueueSyntheticTask({
                chatId: input.chatId,
                scopeId: input.scopeId,
                platformMessageId: input.platformMessageId,
                platformThreadId: input.platformThreadId
            }, text, true)
        });
        this.commandService = this.createSharedCommandService<string>({
            authScopePrefix: "feishu",
            isRunning: (scopeId) => this.isScopeBusy(scopeId),
            stopRun: (scopeId) => this.stopChatWork(scopeId),
            steerRun: (scopeId, text) => this.steerChatWork(scopeId, text),
            followUpRun: (scopeId, text) => this.followUpChatWork(scopeId, text),
            sendText: async (chatId, text) => {
                await this.sendText(chatId, text);
            },
            uploadFile: async (chatId, filePath, title) => {
                if (!this.client) {
                    throw new Error("Feishu client is not running.");
                }
                const filename = resolveFeishuUploadFilename(filePath, title, "runlog.txt");
                const bytes = readFileSync(filePath);
                await sendFeishuFile(this.client, chatId, bytes, filename);
            },
            onSessionMutation: (scopeId) => {
                void this.writePromptPreview([scopeId]);
            },
            ...this.inboundTasks.toCommandOptions()
        });
        this.interactionService = new SharedInteractionService<string>({
            channel: "feishu",
            instanceId: this.instanceId,
            commands: this.commandService,
            promptStore: new SqliteInteractionPromptStore({
                channel: "feishu",
                instanceId: this.instanceId,
                dbFile: join(this.workspaceDir, "interaction-prompts.sqlite")
            })
        });
        this.outbox = new SqliteOutbox<{ chatId: string; text: string }, { messageId: string | null }>({
            channel: "feishu",
            instanceId: this.instanceId,
            dbFile: options?.outboxDbFile,
            classifyError: (error) => classifyFeishuOutboxError(error),
            deliver: async (payload) => {
                if (!this.client) throw new Error("Feishu client is not running.");
                const result = await sendFeishuText(this.client, payload.chatId, payload.text, { propagateErrors: true });
                if (!result) {
                    throw new Error("Feishu text delivery failed.");
                }
                return { messageId: result?.message_id ?? null };
            },
            onTelemetry: (event) => this.logOutboxTelemetry(event)
        });
    }

    apply(cfg: FeishuConfig): void {
        momLog("feishu", "apply_called", { cfg });

        const appId = cfg.appId.trim();
        const appSecret = cfg.appSecret.trim();
        const verificationToken = String(cfg.verificationToken ?? "").trim();
        const encryptKey = String(cfg.encryptKey ?? "").trim();
        const allowedChatIds = cfg.allowedChatIds.map((v) => v.trim()).filter(Boolean);
        const allowedChatIdsKey = JSON.stringify([...allowedChatIds].sort());

        momLog("feishu", "apply", {
            botId: this.instanceId,
            hasAppId: Boolean(appId),
            hasAppSecret: Boolean(appSecret),
            hasVerificationToken: Boolean(verificationToken),
            hasEncryptKey: Boolean(encryptKey),
            allowedChatCount: allowedChatIds.length
        });

        if (!appId || !appSecret) {
            this.stop();
            momWarn("feishu", "disabled_no_credentials", { botId: this.instanceId });
            return;
        }

        if (
            this.client &&
            this.currentAppId === appId &&
            this.currentAppSecret === appSecret &&
            this.currentVerificationToken === verificationToken &&
            this.currentEncryptKey === encryptKey &&
            this.currentAllowedChatIdsKey === allowedChatIdsKey
        ) {
            momLog("feishu", "apply_noop_same_credentials", { botId: this.instanceId });
            void this.writePromptPreview(allowedChatIds);
            return;
        }

        this.stop();

        const allowed = new Set(allowedChatIds);
        momLog("feishu", "allowed_chat_ids_loaded", {
            mode: allowed.size > 0 ? "whitelist" : "all_chats",
            allowedChatIds: Array.from(allowed)
        });

        this.client = new lark.Client({
            appId,
            appSecret,
            appType: lark.AppType.SelfBuild,
        });
        this.currentBotOpenId = "";
        this.botIdentityResolved = false;
        this.botIdentityReady = this.resolveBotOpenId(appId);

        momLog("feishu", "setting_up_event_dispatcher");

        const handler = new lark.EventDispatcher({}).register({
            "im.message.receive_v1": async (data: any) => {
                momLog("feishu_ws", "im.message.receive_v1_received", { data });
                await this.handleIncomingMessage(data.message, data.sender, allowed);
            },
            "card.action.trigger": async (data: any) => {
                momLog("feishu_ws", "card.action.trigger_received", { data });
                return this.handleWsCardAction(data, allowed);
            }
        });

        momLog("feishu", "setting_up_ws_client");

        this.wsClient = new lark.WSClient({
            appId,
            appSecret,
            logger: {
                trace: (msg) => momLog("feishu_ws", "trace", { msg }),
                debug: (msg) => momLog("feishu_ws", "debug", { msg }),
                info: (msg) => momLog("feishu_ws", "info", { msg }),
                warn: (msg) => momWarn("feishu_ws", "warn", { msg }),
                error: (msg) => momError("feishu_ws", "error", { msg })
            }
        });

        // Start WS immediately so no messages are missed.
        // handleIncomingMessage awaits botIdentityReady before the mention check,
        // so by the time it evaluates isFeishuBotMention, currentBotOpenId is set.
        momLog("feishu", "starting_ws_client");
        this.wsClient.start({ eventDispatcher: handler });
        momLog("feishu", "ws_client_start_called");

        this.cardActionHandler = new lark.CardActionHandler(
            {
                verificationToken,
                encryptKey,
                loggerLevel: lark.LoggerLevel.info
            },
            async (event: lark.InteractiveCardActionEvent) => this.handleCardActionEvent(event)
        );

        momLog("feishu", "adapter_started", {
            allowedChatCount: allowed.size
        });

        void this.outbox.resume();
        void this.inboundTasks.resumeAll();

        this.currentAppId = appId;
        this.currentAppSecret = appSecret;
        this.currentVerificationToken = verificationToken;
        this.currentEncryptKey = encryptKey;
        this.currentAllowedChatIdsKey = allowedChatIdsKey;

        void this.writePromptPreview(Array.from(allowed));
    }

    stop(): void {
        if (this.wsClient) {
            try {
                this.wsClient.close({ force: true });
            } catch (error) {
                momWarn("feishu", "adapter_stop_close_failed", {
                    error: error instanceof Error ? error.message : String(error)
                });
            }
            momLog("feishu", "adapter_stopped");
        }

        this.client = undefined;
        this.wsClient = undefined;
        this.cardActionHandler = undefined;
        this.currentAppId = "";
        this.currentAppSecret = "";
        this.currentVerificationToken = "";
        this.currentEncryptKey = "";
        this.currentAllowedChatIdsKey = "";
        this.currentBotOpenId = "";
        this.botIdentityResolved = false;
        this.botIdentityReady = Promise.resolve();
        for (const timer of this.pendingDismissTimers) {
            clearTimeout(timer);
        }
        this.pendingDismissTimers.clear();
        this.queuedNoticeMessages.clear();
        this.activeMenuMessages.clear();
        this.menuCloseTokens.clear();
        this.inFlightCallbackMessageIds.clear();
    }

    private async resolveBotOpenId(appId: string): Promise<void> {
        if (!this.client) {
            momWarn("feishu", "bot_identity_probe_skipped_no_client", { appId });
            this.botIdentityResolved = true;
            return;
        }
        momLog("feishu", "bot_identity_probe_start", { appId });
        try {
            const client = this.client as unknown as { request: (input: unknown) => Promise<any> };
            const response = await client.request({
                method: "POST",
                url: "/open-apis/bot/v1/openclaw_bot/ping",
                data: { needBotInfo: true }
            });
            momLog("feishu", "bot_identity_probe_response", {
                appId,
                endpoint: "bot/v1/openclaw_bot/ping",
                code: response?.code,
                hasData: !!response?.data,
                botOpenId: response?.data?.pingBotInfo?.botID,
                botName: response?.data?.pingBotInfo?.botName,
                data: JSON.stringify(response?.data)
            });
            if (response?.code !== 0) {
                momWarn("feishu", "bot_identity_probe_failed", {
                    appId,
                    endpoint: "bot/v1/openclaw_bot/ping",
                    code: response?.code,
                    msg: response?.msg
                });
            }

            function readString(value: unknown): string {
                return String(value ?? "").trim();
            }
            const pingBotInfo = response?.data?.pingBotInfo && typeof response.data.pingBotInfo === "object"
                ? response.data.pingBotInfo as Record<string, any>
                : {};
            let botOpenId = readString(pingBotInfo.botID);
            let botName = readString(pingBotInfo.botName);

            if (!botOpenId) {
                const fallback = await client.request({
                    method: "GET",
                    url: "/open-apis/bot/v3/info"
                });
                momLog("feishu", "bot_identity_probe_response", {
                    appId,
                    endpoint: "bot/v3/info",
                    code: fallback?.code,
                    hasData: !!fallback?.data,
                    rawOpenId: fallback?.data?.open_id,
                    botOpenId: fallback?.data?.bot?.open_id,
                    rawBotId: fallback?.data?.bot_id,
                    botBotId: fallback?.data?.bot?.bot_id,
                    data: JSON.stringify(fallback?.data)
                });
                if (fallback?.code !== 0) {
                    momWarn("feishu", "bot_identity_probe_failed", {
                        appId,
                        endpoint: "bot/v3/info",
                        code: fallback?.code,
                        msg: fallback?.msg
                    });
                    return;
                }
                const data = fallback?.data;
                const bot = data?.bot && typeof data.bot === "object" ? data.bot as Record<string, any> : {};
                botOpenId = readString(data?.open_id || bot.open_id || data?.bot_id || bot.bot_id);
                botName = readString(data?.name || bot.name || data?.bot_name || bot.bot_name);
            }

            if (!botOpenId) {
                momWarn("feishu", "bot_identity_probe_empty_identity", { appId, botName });
                return;
            }

            this.currentBotOpenId = botOpenId;
            momLog("feishu", "bot_identity_probe_ok", {
                appId,
                botOpenId,
                botName
            });
        } catch (error) {
            momWarn("feishu", "bot_identity_probe_failed", {
                appId,
                error: error instanceof Error ? error.message : String(error)
            });
        } finally {
            this.botIdentityResolved = true;
        }
    }

    private async sendHostToolApprovalCard(
        event: ChannelInboundMessage,
        prompt: HostBashApprovalPrompt
    ): Promise<void> {
        const sent = await sendFeishuCard(this.client, event.chatId, buildFeishuHostToolApprovalCard(prompt, {
            botId: this.instanceId,
            chatId: event.chatId,
            scopeId: event.scopeId || event.chatId
        }), this.replyOptionsForEvent(event));
        this.recordFeishuBotMessage(event, sent?.message_id);
    }

    private buildFeishuInteractionContext(
        event: Pick<ChannelInboundMessage, "chatId" | "scopeId" | "platformMessageId" | "platformThreadId">,
        actorId: string
    ): InteractionContext<string> {
        const scopeId = event.scopeId || event.chatId;
        return {
            chatId: event.chatId,
            scopeId,
            actorId,
            target: event.chatId,
            platformMessageId: event.platformMessageId,
            platformThreadId: event.platformThreadId
        };
    }

    private interactionViewWithNotice(view: InteractionView, message?: string): InteractionView {
        if (!message) return view;
        return {
            ...view,
            body: view.body ? `${message}\n\n${view.body}` : message
        };
    }

    private menuKey(scopeId: string, actorId: string): string {
        return `${scopeId}:${actorId}`;
    }

    private registerMenuCloseToken(context: Pick<InteractionContext<string>, "actorId" | "chatId" | "scopeId">): string {
        const now = Date.now();
        for (const [token, entry] of this.menuCloseTokens) {
            if (entry.expiresAt <= now) this.menuCloseTokens.delete(token);
        }
        const token = randomBytes(12).toString("base64url");
        this.menuCloseTokens.set(token, {
            actorId: context.actorId,
            chatId: context.chatId,
            scopeId: context.scopeId,
            expiresAt: now + FEISHU_MENU_CLOSE_TOKEN_TTL_MS
        });
        while (this.menuCloseTokens.size > 512) {
            const oldest = this.menuCloseTokens.keys().next().value;
            if (!oldest) break;
            this.menuCloseTokens.delete(oldest);
        }
        return token;
    }

    private buildFeishuMenuCard(
        context: Pick<InteractionContext<string>, "actorId" | "chatId" | "scopeId">,
        view: InteractionView
    ): lark.InteractiveCard {
        const closeToken = this.registerMenuCloseToken(context);
        return buildFeishuInteractionCard(view, {
            closeButton: {
                label: this.commandService.interactionText("Close", "关闭"),
                token: closeToken
            }
        });
    }

    private untrackCardMessage(messageId: string): void {
        for (const [queueId, entry] of this.queuedNoticeMessages) {
            if (entry.messageId === messageId) this.queuedNoticeMessages.delete(queueId);
        }
        for (const [key, entry] of this.activeMenuMessages) {
            if (entry.messageId === messageId) this.activeMenuMessages.delete(key);
        }
    }

    private async dismissCardNow(
        messageId: string | null | undefined,
        fallbackCard?: lark.InteractiveCard
    ): Promise<"deleted" | "edited" | "failed"> {
        const normalized = String(messageId ?? "").trim();
        if (!normalized) return "failed";
        this.untrackCardMessage(normalized);
        const deleted = await deleteFeishuMessage(this.client, normalized);
        if (deleted) return "deleted";
        if (fallbackCard) {
            const edited = await editFeishuCard(this.client, normalized, fallbackCard);
            if (edited) return "edited";
        }
        return "failed";
    }

    private scheduleCardDismiss(messageId: string | null | undefined, fallbackCard?: lark.InteractiveCard): void {
        const normalized = String(messageId ?? "").trim();
        if (!normalized) return;
        this.untrackCardMessage(normalized);
        const timer = setTimeout(() => {
            this.pendingDismissTimers.delete(timer);
            void this.dismissCardNow(normalized, fallbackCard);
        }, FEISHU_CARD_DISMISS_DELAY_MS);
        timer.unref?.();
        this.pendingDismissTimers.add(timer);
    }

    private async dismissQueuedNotice(queueId: number): Promise<void> {
        const entry = this.queuedNoticeMessages.get(queueId);
        if (!entry) return;
        this.queuedNoticeMessages.delete(queueId);
        if (this.inFlightCallbackMessageIds.has(entry.messageId)) return;
        await deleteFeishuMessage(this.client, entry.messageId);
    }

    private async dismissActiveMenu(scopeId: string, actorId: string, exceptMessageId?: string): Promise<void> {
        const key = this.menuKey(scopeId, actorId);
        const entry = this.activeMenuMessages.get(key);
        if (!entry) return;
        if (exceptMessageId && entry.messageId === exceptMessageId) return;
        this.activeMenuMessages.delete(key);
        await deleteFeishuMessage(this.client, entry.messageId);
    }

    private async sendFeishuInteractionView(
        context: InteractionContext<string>,
        view: InteractionView,
        event?: ChannelInboundMessage
    ): Promise<string | null> {
        await this.dismissActiveMenu(context.scopeId, context.actorId);
        const sent = await sendFeishuCard(
            this.client,
            context.chatId,
            this.buildFeishuMenuCard(context, view),
            event ? this.replyOptionsForEvent(event) : {}
        );
        if (sent?.message_id) {
            this.activeMenuMessages.set(this.menuKey(context.scopeId, context.actorId), {
                messageId: sent.message_id,
                chatId: context.chatId
            });
        }
        return sent?.message_id ?? null;
    }

    private async sendFeishuInteractionInput(
        context: InteractionContext<string>,
        input: Extract<InteractionOutcome, { kind: "input" }>["input"],
        sourceMessageId?: string
    ): Promise<string | null> {
        const sent = await sendFeishuCard(
            this.client,
            context.chatId,
            buildFeishuInteractionInputCard(input),
            sourceMessageId
                ? {
                    replyToMessageId: sourceMessageId,
                    replyInThread: context.scopeId !== context.chatId
                }
                : {}
        );
        if (sent?.message_id) {
            this.threadRegistry.recordBotMessage({
                messageId: sent.message_id,
                chatId: context.chatId,
                threadId: context.platformThreadId
            });
            this.interactionService.bindInputPrompt(input.requestId, sent.message_id);
            return sent.message_id;
        }
        return null;
    }

    private async materializeFeishuInteractionOutcome(
        context: InteractionContext<string>,
        outcome: InteractionOutcome,
        action: InteractionAction | null,
        sourceMessageId?: string
    ): Promise<FeishuCardActionOutcome> {
        if (outcome.kind === "input") {
            const messageId = await this.sendFeishuInteractionInput(context, outcome.input, sourceMessageId);
            const message = messageId
                ? this.commandService.interactionText("Input requested. Reply directly to the new prompt.", "已发送输入提示，请直接回复新提示消息。")
                : this.commandService.interactionText("Could not send the input prompt. Try again.", "未能发送输入提示，请重试。");
            const fallbackCard = buildFeishuInteractionCard({
                surface: "result",
                title: this.commandService.interactionText("Input requested", "等待输入"),
                body: message
            });
            if (messageId && sourceMessageId) {
                this.scheduleCardDismiss(sourceMessageId, fallbackCard);
                return {
                    chatId: context.chatId,
                    message,
                    toast: { type: "info", content: message }
                };
            }
            return {
                chatId: context.chatId,
                message,
                card: fallbackCard,
                toast: { type: messageId ? "info" : "error", content: message }
            };
        }

        if (isFeishuDismissibleAction(action, outcome)) {
            const message = outcome.kind === "notice"
                ? outcome.message
                : outcome.view.body || outcome.view.title;
            const fallbackCard = buildFeishuInteractionCard({
                surface: "result",
                title: this.commandService.interactionText("Done", "已完成"),
                body: message
            });
            if (sourceMessageId) {
                this.scheduleCardDismiss(sourceMessageId, fallbackCard);
                return {
                    chatId: context.chatId,
                    message,
                    toast: { type: "success", content: message }
                };
            }
            return {
                chatId: context.chatId,
                message,
                card: fallbackCard,
                toast: { type: "success", content: message }
            };
        }

        if (outcome.kind === "notice" && !outcome.view) {
            return {
                chatId: context.chatId,
                message: outcome.message,
                card: buildFeishuInteractionCard({
                    surface: "result",
                    title: this.commandService.interactionText("Result", "操作结果"),
                    body: outcome.message
                }),
                toast: { type: "info", content: outcome.message }
            };
        }
        const view = outcome.kind === "view"
            ? outcome.view
            : this.interactionViewWithNotice(outcome.view!, outcome.message);
        if (sourceMessageId) {
            for (const [queueId, entry] of this.queuedNoticeMessages) {
                if (entry.messageId === sourceMessageId) {
                    this.queuedNoticeMessages.delete(queueId);
                    this.activeMenuMessages.set(this.menuKey(context.scopeId, context.actorId), {
                        messageId: sourceMessageId,
                        chatId: context.chatId
                    });
                    break;
                }
            }
        }
        return {
            chatId: context.chatId,
            message: outcome.kind === "notice" ? outcome.message : view.title,
            card: this.buildFeishuMenuCard(context, view),
            ...(outcome.kind === "notice" ? { toast: { type: "info", content: outcome.message } } : {})
        };
    }

    private async sendText(
        chatId: string,
        text: string,
        options?: OutboxEnqueueOptions
    ): Promise<{ message_id: string } | null> {
        const sent = await this.sendTextWithMeta(chatId, text, options);
        return sent?.message_id ? { message_id: sent.message_id } : null;
    }

    private async sendTextWithMeta(
        chatId: string,
        text: string,
        options?: OutboxEnqueueOptions
    ): Promise<{ message_id: string; meta: OutboxDeliveryMeta } | null> {
        const normalized = String(text ?? "").trim();
        if (!normalized) return null;
        const { result, meta } = await this.outbox.enqueueWithMeta(chatId, { chatId, text: normalized }, options);
        return result.messageId ? { message_id: result.messageId, meta } : null;
    }

    private logOutboxTelemetry(event: OutboxTelemetryEvent): void {
        if (event.type === "retry_scheduled") {
            momWarn("feishu", "outbox_retry_scheduled", {
                chatId: event.chatId,
                deliveryKey: event.deliveryKey,
                attemptCount: event.attemptCount,
                delayMs: event.delayMs,
                pendingCount: event.pendingCount
            });
            return;
        }
        if (event.type === "terminal_failure") {
            momWarn("feishu", "outbox_delivery_failed", {
                chatId: event.chatId,
                deliveryKey: event.deliveryKey,
                status: event.status,
                attemptCount: event.attemptCount,
                pendingCount: event.pendingCount
            });
            return;
        }
        if (event.queuedMs >= FEISHU_OUTBOX_SLOW_QUEUE_MS || event.attemptCount > 1) {
            momWarn("feishu", "outbox_delivery_slow", {
                chatId: event.chatId,
                deliveryKey: event.deliveryKey,
                attemptCount: event.attemptCount,
                totalMs: event.totalMs,
                queuedMs: event.queuedMs,
                sendMs: event.sendMs,
                pendingCount: event.pendingCount
            });
        }
    }

    private recordFeishuBotMessage(event: ChannelInboundMessage, messageId: string | null | undefined): void {
        this.threadRegistry.recordBotMessage({
            messageId,
            chatId: event.chatId,
            threadId: event.platformThreadId
        });
    }

    public async handleCardCallbackRequest(payload: unknown): Promise<lark.InteractiveCard | undefined> {
        if (!this.cardActionHandler) return undefined;
        const result = await this.cardActionHandler.invoke(payload);
        if (result && typeof result === "object") {
            return result as lark.InteractiveCard;
        }
        return undefined;
    }

    private async handleCardActionEvent(event: lark.InteractiveCardActionEvent): Promise<lark.InteractiveCard | undefined> {
        momLog("feishu", "card_action_received", { transport: "http" });
        const outcome = await this.resolveCardAction(event);
        return outcome?.card;
    }

    private async handleWsCardAction(raw: unknown, allowed: Set<string>): Promise<FeishuCardActionResponse | undefined> {
        momLog("feishu", "card_action_received", { transport: "websocket" });
        const normalized = normalizeFeishuWsCardActionEvent(raw);
        if (!normalized) {
            momWarn("feishu", "card_action_ignored_invalid_payload");
            return undefined;
        }
        if (allowed.size > 0 && !allowed.has(normalized.chatId)) {
            momWarn("feishu", "card_action_blocked_chat", { chatId: normalized.chatId, messageId: normalized.messageId });
            return undefined;
        }

        const outcome = await this.resolveCardAction(normalized.event, normalized.chatId);
        if (!outcome) return undefined;
        const response: FeishuCardActionResponse = {};
        if (outcome.toast) response.toast = outcome.toast;
        if (outcome.card) response.card = { type: "raw", data: outcome.card };
        return Object.keys(response).length > 0 ? response : undefined;
    }

    private resolveGenericApprovalAction(requestId: string, action: string): FeishuApprovalActionResult {
        const broker = getApprovalBroker();
        if (action === "approve" || action === "approve_once" || action === "approve_session" || action === "approve_persistent") {
            const selectedScope = action === "approve_session" ? "session" : action === "approve_persistent" ? "persistent" : "once";
            const result = broker.resolveRequest({
                requestId,
                status: "approved",
                selectedScope
            });
            if (!result.request) {
                return { ok: false, message: "No matching pending approval found." };
            }
            const toolName = result.request.action.toolName || result.request.action.command || result.request.capability;
            return {
                ok: true,
                message: [
                    action === "approve_session"
                        ? "Approved for current session."
                        : action === "approve_persistent"
                            ? "Approved persistently."
                            : "Approved one-time tool request.",
                    `Request ID: ${result.request.id}`,
                    `Tool: ${toolName}`,
                    `Scope: ${selectedScope}`
                ].join("\n")
            };
        }

        if (action === "reject") {
            const result = broker.resolveRequest({
                requestId,
                status: "rejected"
            });
            if (!result.request) {
                return { ok: false, message: "No matching pending approval found." };
            }
            const toolName = result.request.action.toolName || result.request.action.command || result.request.capability;
            return {
                ok: true,
                message: [
                    "Rejected tool approval.",
                    `Request ID: ${result.request.id}`,
                    `Tool: ${toolName}`
                ].join("\n")
            };
        }

        return { ok: false, message: `Unsupported action: ${action}` };
    }

    private async resolveApprovalAction(
        input: { chatId: string; scopeId: string; text: string; target: string },
        requestId: string,
        action: string
    ): Promise<FeishuApprovalActionResult> {
        if (action === "approve" || action === "approve_once") {
            const hostResult = await this.commandService.approveHostTool(input, requestId, "once");
            return hostResult.ok ? hostResult : this.resolveGenericApprovalAction(requestId, action);
        }
        if (action === "approve_persistent") {
            const hostResult = await this.commandService.approveHostTool(input, requestId, "persistent");
            return hostResult.ok ? hostResult : this.resolveGenericApprovalAction(requestId, action);
        }
        if (action === "approve_session") {
            const hostResult = await this.commandService.approveHostToolForSession(input, requestId);
            return hostResult.ok ? hostResult : this.resolveGenericApprovalAction(requestId, action);
        }
        if (action === "reject") {
            const hostResult = await this.commandService.rejectHostTool(input, requestId);
            return hostResult.ok ? hostResult : this.resolveGenericApprovalAction(requestId, action);
        }
        return { ok: false, message: `Unsupported action: ${action}` };
    }

    private async resolveCardAction(event: lark.InteractiveCardActionEvent, verifiedChatId?: string): Promise<FeishuCardActionOutcome | undefined> {
        const rawValue = event.action?.value;
        const value = rawValue && typeof rawValue === "object" ? rawValue as Record<string, unknown> : {};
        if (String(value.kind ?? "").trim() === "interaction_close") {
            const token = String(value.token ?? "").trim();
            const actorId = String(event.open_id ?? "").trim();
            const sourceMessageId = String(event.open_message_id ?? "").trim();
            const record = this.menuCloseTokens.get(token);
            if (!record || record.expiresAt <= Date.now()) {
                this.menuCloseTokens.delete(token);
                const message = this.commandService.interactionText("Menu closed.", "菜单已关闭。");
                if (sourceMessageId) this.scheduleCardDismiss(sourceMessageId);
                return {
                    chatId: verifiedChatId ?? "",
                    message,
                    toast: { type: "info", content: message }
                };
            }
            if (record.actorId !== actorId) {
                const message = this.commandService.interactionText("This panel belongs to another user.", "这个面板属于其他用户。");
                return {
                    chatId: verifiedChatId ?? record.chatId,
                    message,
                    toast: { type: "warning", content: message }
                };
            }
            if (verifiedChatId && record.chatId !== verifiedChatId) return undefined;
            this.menuCloseTokens.delete(token);
            const message = this.commandService.interactionText("Menu closed.", "菜单已关闭。");
            if (sourceMessageId) this.scheduleCardDismiss(sourceMessageId);
            return {
                chatId: record.chatId,
                message,
                toast: { type: "info", content: message }
            };
        }
        if (String(value.kind ?? "").trim() === "interaction") {
            const token = String(value.token ?? "").trim();
            const actorId = String(event.open_id ?? "").trim();
            const sourceMessageId = String(event.open_message_id ?? "").trim();
            if (!token || !actorId) return undefined;
            const tokenContext = this.interactionService.resolveTokenContext(token, actorId);
            const oneShot = this.interactionService.tokenIsOneShot(token, actorId);
            const action = this.interactionService.resolveTokenAction(token, actorId);
            if (!tokenContext || oneShot === null) {
                const expiredMessage = this.commandService.interactionText(
                    "This button is no longer available. Open /menu again.",
                    "这个按钮已失效，请重新打开 /menu。"
                );
                const expiredCard = buildFeishuInteractionCard({
                    surface: "result",
                    title: this.commandService.interactionText("Interaction expired", "操作已失效"),
                    body: expiredMessage
                });
                if (sourceMessageId) {
                    this.scheduleCardDismiss(sourceMessageId, expiredCard);
                    return {
                        chatId: verifiedChatId ?? "",
                        message: expiredMessage,
                        toast: { type: "warning", content: expiredMessage }
                    };
                }
                return {
                    chatId: verifiedChatId ?? "",
                    message: expiredMessage,
                    card: expiredCard,
                    toast: { type: "warning", content: expiredMessage }
                };
            }
            if (verifiedChatId && tokenContext.chatId !== verifiedChatId) return undefined;

            const execute = async (): Promise<FeishuCardActionOutcome> => {
                if (sourceMessageId) this.inFlightCallbackMessageIds.add(sourceMessageId);
                try {
                    const outcome = await this.interactionService.handleToken(token, {
                        actorId,
                        chatId: verifiedChatId,
                        target: verifiedChatId || undefined
                    });
                    return await this.materializeFeishuInteractionOutcome(
                        tokenContext,
                        outcome,
                        action,
                        sourceMessageId || undefined
                    );
                } finally {
                    if (sourceMessageId) this.inFlightCallbackMessageIds.delete(sourceMessageId);
                }
            };

            // Fast navigation and local state mutations finish well within
            // Feishu's callback window, so settle them inline with toast/card
            // and avoid the jarring "Processing" flash. Only slow actions like
            // LLM session compaction acknowledge first and finish in background.
            if (!oneShot || !action || !isFeishuSlowInteractionAction(action)) {
                return execute();
            }

            const key = `interaction:${sourceMessageId || tokenContext.chatId}:${token}`;
            const state = this.cardActions.start(key, async () => {
                const outcome = await execute();
                await waitForFeishuCardCallbackResponse();
                if (sourceMessageId) {
                    if (outcome.card) {
                        const edited = await editFeishuCard(this.client, sourceMessageId, outcome.card);
                        if (!edited) {
                            await sendFeishuCard(this.client, tokenContext.chatId, outcome.card);
                        }
                    } else {
                        await this.sendText(tokenContext.chatId, outcome.message);
                    }
                } else if (outcome.card) {
                    await sendFeishuCard(this.client, tokenContext.chatId, outcome.card);
                } else {
                    await this.sendText(tokenContext.chatId, outcome.message);
                }
                return outcome;
            });
            if (state.status === "completed") return state.value;
            void state.promise.catch((error) => {
                momWarn("feishu", "interaction_action_background_failed", {
                    botId: this.instanceId,
                    chatId: tokenContext.chatId,
                    scopeId: tokenContext.scopeId,
                    sourceMessageId,
                    error: error instanceof Error ? error.message : String(error)
                });
            });
            return {
                chatId: tokenContext.chatId,
                message: "processing",
                card: buildFeishuInteractionCard({
                    surface: "result",
                    title: this.commandService.interactionText("Processing", "处理中"),
                    body: this.commandService.interactionText("The action was received and is being processed.", "已收到操作，正在处理。")
                })
            };
        }
        if (String(value.kind ?? "").trim() === "memory_review") {
            const candidateId = String(value.candidateId ?? "").trim();
            const rawAction = String(value.action ?? "").trim();
            const action: MemoryReviewAction | null = rawAction === "keep" || rawAction === "ignore" ? rawAction : null;
            const messageId = String(event.open_message_id ?? "").trim();
            if (!candidateId || !action || !messageId) return undefined;
            const key = `memory-review:${messageId}:${candidateId}:${action}`;
            const state = this.cardActions.start(key, async () => {
                await waitForFeishuCardCallbackResponse();
                try {
                    const decision = await this.memoryReview.decide({
                        channel: "feishu",
                        botId: this.instanceId,
                        chatId: verifiedChatId,
                        messageId,
                        candidateId,
                        action
                    });
                    const card = buildFeishuMemoryReviewResultCard(decision);
                    await editFeishuCard(this.client, messageId, card);
                    return { chatId: verifiedChatId ?? "", message: decision.status, card };
                } catch (error) {
                    const item = this.memoryReview.getDeliveredItem({
                        channel: "feishu",
                        botId: this.instanceId,
                        chatId: verifiedChatId,
                        messageId,
                        candidateId
                    });
                    const card = item
                        ? buildFeishuMemoryReviewCard(item)
                        : buildFeishuMemoryReviewResultCard({ status: "stale" });
                    await editFeishuCard(this.client, messageId, card);
                    momWarn("feishu", "memory_review_action_failed", {
                        botId: this.instanceId,
                        chatId: verifiedChatId,
                        messageId,
                        candidateId,
                        error: error instanceof Error ? error.message : String(error)
                    });
                    return { chatId: verifiedChatId ?? "", message: "failed", card };
                }
            });
            if (state.status === "completed") return state.value;
            void state.promise.catch((error) => {
                momWarn("feishu", "memory_review_background_failed", {
                    botId: this.instanceId,
                    messageId,
                    candidateId,
                    error: error instanceof Error ? error.message : String(error)
                });
            });
            return {
                chatId: verifiedChatId ?? "",
                message: "processing",
                card: buildFeishuMemoryReviewProcessingCard()
            };
        }
        if (String(value.kind ?? "").trim() === "host_bash_approval") {
            if (String(value.botId ?? "").trim() !== this.instanceId) return undefined;
            const chatId = String(value.chatId ?? "").trim();
            const scopeId = String(value.scopeId ?? chatId).trim() || chatId;
            const requestId = String(value.requestId ?? "").trim();
            const action = String(value.action ?? "").trim();
            if (!chatId || !requestId || !action) return undefined;
            const input = { chatId, scopeId, text: "", target: chatId };
            const request = getHostBashStore().getApprovalRecord(requestId);
            const prompt: HostBashApprovalPrompt = request ? buildHostBashApprovalPrompt(request) : {
                type: "host_bash_approval" as const,
                requestId,
                title: "Host Bash approval",
                body: "Request no longer available.",
                options: [],
                request: {
                    toolId: "",
                    displayName: "",
                    command: "",
                    args: [],
                    approvalMode: "persistent",
                    reason: "",
                    permissions: { envAllowlist: [], filesystem: "scratch-only", network: "none" },
                    requestedAt: new Date().toISOString()
                }
            };
            const state = this.cardActions.start(requestId, async () => {
                await waitForFeishuCardCallbackResponse();
                let outcome: FeishuCardActionOutcome;
                try {
                    const result = await this.resolveApprovalAction(input, requestId, action);
                    const card = buildFeishuHostToolApprovalResultCard(prompt, result.message, result.ok ? "green" : "red");
                    outcome = {
                        chatId,
                        message: result.message,
                        card
                    };
                } catch (error) {
                    const message = error instanceof Error ? error.message : String(error);
                    const card = buildFeishuHostToolApprovalResultCard(prompt, message, "red");
                    outcome = {
                        chatId,
                        message,
                        card
                    };
                }
                if (event.open_message_id && outcome.card) {
                    const edited = await editFeishuCard(this.client, event.open_message_id, outcome.card);
                    if (edited) {
                        momLog("feishu", "approval_card_updated", { chatId, messageId: edited, requestId });
                    } else {
                        await this.sendText(chatId, outcome.message);
                    }
                }
                return outcome;
            });
            if (state.status === "completed") return state.value;
            void state.promise.catch((error) => {
                momWarn("feishu", "approval_card_action_failed", {
                    chatId,
                    requestId,
                    error: error instanceof Error ? error.message : String(error)
                });
            });
            return {
                chatId,
                message: "Approval is being processed.",
                card: buildFeishuHostToolApprovalProcessingCard(prompt)
            };
        }
        return undefined;
    }

    private async handleIncomingMessage(message: Record<string, any>, sender: Record<string, any>, allowed: Set<string>): Promise<void> {
        if (!this.client || !this.wsClient) {
            momLog("feishu", "handleIncomingMessage_skip_no_client", { hasClient: !!this.client, hasWsClient: !!this.wsClient });
            return;
        }

        const chatId = String(message.chat_id || "");
        const userId = String(sender.sender_id?.open_id || "unknown");
        const messageId = String(message.message_id || "");
        const chatType = String(message.chat_type || "");
        const mentions = Array.isArray(message.mentions) ? message.mentions : [];

        // Wait for bot identity to be resolved before checking mentions.
        // This ensures currentBotOpenId is set so we can accurately match
        // @mentions in multi-bot groups.
        if (!this.botIdentityResolved) {
            momLog("feishu", "handleIncomingMessage_waiting_for_identity", { chatId, messageId });
            await this.botIdentityReady;
        }

        momLog("feishu", "handleIncomingMessage_enter", {
            chatId, userId, messageId, chatType,
            mentionCount: mentions.length,
            mentions: mentions.map((m: any) => ({
                key: m?.key,
                name: m?.name,
                id: m?.id
            })),
            botOpenId: this.currentBotOpenId || "(empty)"
        });

        if (allowed.size > 0 && !allowed.has(chatId)) {
            momWarn("feishu", "message_blocked_chat", { chatId, userId, messageId });
            return;
        }

        if (!messageId) {
            momWarn("feishu", "message_ignored_missing_id", { chatId, userId });
            return;
        }

        if (!this.markInboundMessageSeen(chatId, messageId)) {
            momWarn("feishu", "message_dedup_skipped_raw", { chatId, userId, messageId });
            return;
        }

        const triggered = isFeishuGroupMessageTriggered(message, {
            botOpenId: this.currentBotOpenId,
            isKnownBotThread: (input) => this.threadRegistry.match(input).allowed
        });

        momLog("feishu", "handleIncomingMessage_trigger_result", {
            chatId, messageId, chatType, triggered,
            botOpenId: this.currentBotOpenId || "(empty)",
            mentions: mentions.map((m: any) => ({
                key: m?.key,
                name: m?.name,
                id: m?.id
            })),
            threadId: message.thread_id || "(none)",
            parentId: message.parent_id || "(none)"
        });

        if (!triggered) {
            momLog("feishu", "group_message_ignored_no_mention", { chatId, messageId });
            return;
        }

        const event = await toFeishuInboundEvent({
            client: this.client,
            store: this.store,
            message,
            sender
        });
        if (!event) {
            momLog("feishu", "message_ignored_empty", { chatId, messageId });
            return;
        }

        if (
            event.chatType === "private" &&
            isSuperMomoEnabled(this.getSettings(), "feishu", this.instanceId) &&
            (!event.text.trim().startsWith("/") || isEntryStop(event.text))
        ) {
            try {
                const adapter: ChannelDeliveryAdapter = {
                    channel: "feishu",
                    canEdit: true,
                    showWorking: async (ctx) => {
                        const sourceId = sourcePlatformMessageId(ctx.sourceMessageId);
                        if (!sourceId || this.momoWorkReactions.has(ctx.requestId)) return;
                        const entry = { messageId: sourceId, reactionId: null as string | null };
                        this.momoWorkReactions.set(ctx.requestId, entry);
                        entry.reactionId = await addFeishuReaction(this.client, sourceId, FEISHU_STATUS_EMOJI.processing);
                    },
                    finishWorking: async (ctx) => {
                        const entry = this.momoWorkReactions.get(ctx.requestId);
                        this.momoWorkReactions.delete(ctx.requestId);
                        if (!entry) return;
                        if (entry.reactionId) {
                            await removeFeishuReaction(this.client, entry.messageId, entry.reactionId).catch(() => {});
                        }
                        if (ctx.outcome === "success" || ctx.outcome === "error" || ctx.outcome === "aborted") {
                            await addFeishuReaction(this.client, entry.messageId, FEISHU_STATUS_EMOJI[ctx.outcome]);
                        }
                    },
                    sendText: async (input) => {
                        const sent = await this.sendTextWithMeta(input.chatId, input.text, { deliveryKey: input.idempotencyKey });
                        return sent?.message_id
                            ? { messageId: sent.message_id, delivery: sent.meta }
                            : {};
                    },
                    editText: async (input) => {
                        const edited = await editFeishuText(this.client, input.messageId, input.text);
                        if (!edited) throw new Error("feishu_edit_failed");
                        return { messageId: edited };
                    }
                };
                await getSuperMomoService().ingestChannelInbound({
                    media: { workspaceDir: this.store.getWorkspaceDir(), attachments: event.attachments, imageContents: event.imageContents },
                    scope: {
                        kind: "bot", channel: "feishu", instanceId: this.instanceId,
                        chatId, threadId: typeof message.thread_id === "string" ? message.thread_id : undefined,
                        senderId: userId, isGroup: false
                    },
                    sourceMessageId: `feishu:${chatId}:${messageId}`,
                    text: event.text,
                    attachments: event.attachments.map((att, index): SuperMomoAttachmentRef => ({
                        kind: "attachment", id: `${messageId}:${index}`, name: att.original,
                        mediaType: att.mimeType ?? att.mediaType, sizeBytes: att.size
                    })),
                    adapter,
                    operatorId: userId
                });
            } catch (error) {
                momError("feishu", "super_momo_inbound_failed", {
                    chatId, messageId, error: error instanceof Error ? error.message : String(error)
                });
            }
            return;
        }

        const scopeId = event.scopeId || chatId;
        const interactionContext = this.buildFeishuInteractionContext(event, userId);
        const inputResult = await this.interactionService.consumeInputReply(
            interactionContext,
            message.parent_id,
            event.text
        );
        if (inputResult.handled) {
            if (inputResult.terminal) {
                const settledText = inputResult.message
                    || this.commandService.interactionText("Input completed.", "输入已处理。");
                const promptMessageId = String(message.parent_id ?? "").trim();
                const settledCard = buildFeishuInteractionCard({
                    surface: "result",
                    title: this.commandService.interactionText("Input completed", "输入已处理"),
                    body: settledText
                });
                const settled = promptMessageId
                    ? await this.dismissCardNow(promptMessageId, settledCard)
                    : "failed";
                if (settled === "deleted") {
                    if (!inputResult.agentText) {
                        await this.sendText(chatId, settledText);
                    }
                } else if (settled === "failed") {
                    await this.sendText(chatId, settledText);
                }
            } else if (inputResult.message) {
                await this.sendText(chatId, inputResult.message);
            }

            if (inputResult.agentText) {
                event.text = inputResult.agentText;
            } else {
                return;
            }
        }

        const lowered = event.text.trim().toLowerCase();
        const commandText = lowered === "stop" ? "/stop" : event.text;
        const surface = this.interactionService.commandSurface(commandText);
        if (surface) {
            const view = await this.interactionService.open(surface, interactionContext);
            await this.sendFeishuInteractionView(interactionContext, view, event);
            return;
        }

        void this.dismissActiveMenu(scopeId, userId);

        const isCommand = await this.handleCommand(scopeId, chatId, commandText);
        if (isCommand) {
            return;
        }

        const runId = createRunId(scopeId, event.messageId);
        (event as ChannelInboundMessage & { runId?: string }).runId = runId;

        const logged = this.store.logMessage(scopeId, {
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
            momWarn("feishu", "message_dedup_skipped", { runId, chatId, scopeId, messageId: event.messageId });
            return;
        }

        const queuedEvent: ChannelInboundMessage = {
            ...event,
            sessionId: this.store.getActiveSession(scopeId),
            imageContents: []
        };

        const queueId = this.inboundTasks.enqueue(scopeId, queuedEvent, { preview: queuedEvent.text });
        const queueState = this.inboundTasks.peek(scopeId, queueId);
        if (queueState.status === "pending") {
            momLog("feishu", "message_queued_while_busy", { runId, chatId, scopeId, queueId });
            const interactionContext: InteractionContext<string> = {
                chatId,
                scopeId,
                actorId: event.userId,
                target: chatId
            };
            const view = this.interactionService.queuedControlView(interactionContext, queueId);
            const sent = await sendFeishuCard(
                this.client,
                chatId,
                buildFeishuInteractionCard(view),
                this.replyOptionsForEvent(event)
            );
            if (sent?.message_id) {
                if (this.inboundTasks.peek(scopeId, queueId).status === "pending") {
                    this.queuedNoticeMessages.set(queueId, {
                        messageId: sent.message_id,
                        chatId,
                        scopeId
                    });
                } else {
                    void deleteFeishuMessage(this.client, sent.message_id);
                }
            }
        }
    }

    private replyOptionsForEvent(event: ChannelInboundMessage): { replyToMessageId?: string; replyInThread?: boolean } {
        if (!event.platformMessageId) return {};
        // Always quote the triggering message so the reply clearly points at the
        // user's question (helps locate answers when several messages are sent
        // in a row). Thread mode only applies when the source was a thread.
        return {
            replyToMessageId: event.platformMessageId,
            replyInThread: Boolean(event.platformThreadId)
        };
    }

    private async processEvent(event: ChannelInboundMessage): Promise<void> {
        if (!this.client) return;
        if (!this.isStreamingOutputEnabled()) {
            await this.runSharedFeishuTextTask(event);
            return;
        }

        const chatId = event.chatId;
        const scopeId = event.scopeId || chatId;
        event.workspaceId = event.workspaceId || this.workspaceId;
        const activeSessionId = event.sessionId || this.resolveInboundSessionId(scopeId, event);
        const turn = getTurnOrchestrator().prepareTurn({
            chatId: scopeId,
            sessionId: activeSessionId,
            message: event
        });
        const runId = turn.runId;

        this.running.add(scopeId);

        let streaming: FeishuStreamingSession | null = null;
        let threadEventCount = 0;
        let result: RunResult | null = null;
        let target!: ReturnType<typeof this.runners.resolveTarget>;
        let projectConversation: { projectId: string; conversationId: string } | undefined;
        let ctx: MomContext | undefined;

        try {
            target = this.runners.resolveTarget(scopeId, activeSessionId);
            const selectedProject = target.project;
            const sessionThinkingOverride = target.store.getSessionThinkingLevelOverride(target.chatId, target.sessionId);
            projectConversation = selectedProject && target.conversationId
                ? { projectId: selectedProject.id, conversationId: target.conversationId }
                : undefined;

            this.appendConversationMessage(
                this.channelName,
                target.conversationKey,
                event.isEvent ? "system" : "user",
                event.text,
                "session_user_append_failed",
                { chatId: scopeId, scopeId },
                undefined,
                event.platformMessageId,
                projectConversation
            );

            const runner = target.pool.get(target.chatId, target.sessionId);
            const settings = this.getSettings();
            const feishuInstance = settings.channels?.feishu?.instances?.find((item) => item.id === this.instanceId);
            const displayConfig = {
                toolProgress: selectedProject?.toolProgress ?? feishuInstance?.display?.toolProgress ?? settings.display?.toolProgress ?? "all",
                showReasoning: selectedProject?.showReasoning ?? feishuInstance?.display?.showReasoning ?? settings.display?.showReasoning ?? "off",
                gatewayNotifyInterval: feishuInstance?.display?.gatewayNotifyInterval ?? settings.display?.gatewayNotifyInterval ?? 0
            };
            streaming = new FeishuStreamingSession({
                client: this.client,
                chatId,
                runId,
                displayConfig,
                ...this.replyOptionsForEvent(event),
                onMessageSent: (messageId) => this.recordFeishuBotMessage(event, messageId)
            });
            const activeStreaming = streaming;
            // Show the "processing" emoji on the user's message right away, before
            // any model output arrives.
            void activeStreaming.startStatusIndicator();

            ctx = {
                channel: "feishu",
                message: event,
                workspaceDir: this.workspaceDir,
                chatDir: target.store.getChatDir(target.chatId),
                project: selectedProject ? {
                    id: selectedProject.id,
                    name: selectedProject.name,
                    rootPath: selectedProject.rootPath,
                    instructions: selectedProject.instructions,
                    scratchDir: target.store.getScratchDir(target.chatId)
                } : undefined,
                modelKeyOverride: selectedProject?.modelKey,
                thinkingLevelOverride: sessionThinkingOverride ?? selectedProject?.thinkingLevel,
                respond: async (text, shouldLog = true) => {
                    await activeStreaming.respond(text, shouldLog);
                },
                replaceMessage: async (text) => {
                    await activeStreaming.replaceAnswer(text);
                },
                commitMainAnswer: async (text) => {
                    await activeStreaming.commitMainAnswer(text);
                },
                sendSupplement: async (text) => {
                    await activeStreaming.sendSupplement(text);
                },
                beginContinuationResponse: async (partialText, notice) => {
                    await activeStreaming.beginContinuationResponse(partialText, notice);
                },
                respondInThread: async (text) => {
                    threadEventCount += 1;
                    await activeStreaming.respondInThread(text);
                },
                setTyping: async () => {},
                setWorking: async () => {},
                deleteMessage: async () => {},
                uploadFile: async (filePath, title) => {
                    const filename = resolveFeishuUploadFilename(filePath, title);
                    const bytes = readFileSync(filePath);
                    const sent = await sendFeishuFile(this.client, chatId, bytes, filename, this.replyOptionsForEvent(event));
                    this.recordFeishuBotMessage(event, sent?.message_id);
                },
                onRunnerEvent: async (runnerEvent) => {
                    if (runnerEvent.type === "tool_execution_end" && runnerEvent.hostBashApproval) {
                        await this.sendHostToolApprovalCard(event, runnerEvent.hostBashApproval);
                    }
                    await activeStreaming.handleRunnerEvent(runnerEvent);
                }
            };

            result = await runner.run(ctx);
        } catch (error) {
            try {
                getTurnOrchestrator().failRunIfRunning(
                    runId,
                    error instanceof Error ? error.message : String(error)
                );
            } catch {
                // Best-effort lock release.
            }
            throw error;
        } finally {
            this.running.delete(scopeId);
            if (result?.stopReason !== "waiting_for_approval") {
                try {
                    getTurnOrchestrator().failRunIfRunning(runId, "Run did not complete.");
                } catch {
                    // Best-effort lock release.
                }
            }
            if (streaming) {
                try {
                    await streaming.finalize(result ?? { runId, stopReason: "error", errorMessage: "Run did not complete." });
                } catch {
                    // Do not mask the primary error or leave cleanup incomplete.
                }
            }
        }
        if (streaming?.sentMessageId) ctx?.recordDeliveredMessage?.(String(streaming.sentMessageId));

        const finalText = streaming?.finalText;
        if (finalText) {
            const numericMessageId = Number(streaming.sentMessageId || Date.now());
            this.store.logBotResponse(scopeId, finalText, Number.isFinite(numericMessageId) ? numericMessageId : Date.now());
            this.appendConversationMessage(
                this.channelName,
                target.conversationKey,
                "assistant",
                finalText,
                "session_assistant_append_failed",
                { chatId: scopeId, scopeId },
                undefined,
                undefined,
                projectConversation
            );
        }

        if (result?.stopReason === "stop" && threadEventCount > 0 && result.runId && this.commandService.shouldSendRunArchiveNotice(scopeId, activeSessionId)) {
            await this.sendRunArchiveNotice(event, result.runId);
        }
    }

    private async sendRunArchiveNotice(event: ChannelInboundMessage, runId: string): Promise<void> {
        if (!this.client) return;
        const sent = await sendFeishuText(
            this.client,
            event.chatId,
            formatRunArchiveNotice(runId),
            this.replyOptionsForEvent(event)
        );
        this.recordFeishuBotMessage(event, sent?.message_id);
    }

    private async runSharedFeishuTextTask(event: ChannelInboundMessage): Promise<void> {
        if (!this.client) return;
        const chatId = event.chatId;
        const scopeId = event.scopeId || chatId;
        const replyOptions = this.replyOptionsForEvent(event);
        const scopedEvent: ChannelInboundMessage = { ...event, chatId: scopeId, scopeId };
        await this.runSharedTextTask(scopeId, scopedEvent, {
            response: {
                sendText: async (text) => {
                    const resp = Object.keys(replyOptions).length > 0
                        ? await sendFeishuText(this.client, chatId, text, replyOptions)
                        : await this.sendText(chatId, text);
                    this.recordFeishuBotMessage(event, resp?.message_id);
                    return resp?.message_id ? { messageId: resp.message_id } : null;
                },
                respondInThread: async (text) => {
                    const resp = await sendFeishuText(this.client, chatId, text, replyOptions);
                    this.recordFeishuBotMessage(event, resp?.message_id);
                },
                editText: async (message, text) => {
                    await editFeishuText(this.client, String(message.messageId), text);
                    return true;
                },
                deleteMessage: async (message) => {
                    await deleteFeishuMessage(this.client, String(message.messageId));
                    return true;
                },
                uploadFile: async (filePath, title) => {
                    const filename = resolveFeishuUploadFilename(filePath, title);
                    const bytes = readFileSync(filePath);
                    const sent = await sendFeishuFile(this.client, chatId, bytes, filename, replyOptions);
                    this.recordFeishuBotMessage(event, sent?.message_id);
                }
            },
            onRunnerEvent: async (runnerEvent) => {
                if (runnerEvent.type === "tool_execution_end" && runnerEvent.hostBashApproval) {
                    await this.sendHostToolApprovalCard(event, runnerEvent.hostBashApproval);
                }
            },
            onRunComplete: async (result, meta) => {
                if (result.stopReason === "stop" && meta.threadEventCount > 0 && result.runId && this.commandService.shouldSendRunArchiveNotice(scopeId, meta.activeSessionId)) {
                    await this.sendRunArchiveNotice(event, result.runId);
                }
            },
            createBotMessageId: () => Date.now(),
            onSessionAppendWarning: (error) => {
                momWarn("feishu", "session_assistant_append_failed", {
                    chatId: scopeId,
                    error: error instanceof Error ? error.message : String(error)
                });
            },
            role: event.isEvent ? "system" : "user"
        });
    }

    private isStreamingOutputEnabled(): boolean {
        const instance = this.getSettings().channels?.feishu?.instances?.find((item) => item.id === this.instanceId);
        const raw = String(instance?.credentials?.streamOutput ?? "").trim().toLowerCase();
        if (!raw) return true;
        return !(raw === "false" || raw === "0" || raw === "off" || raw === "no");
    }

    private async handleCommand(scopeId: string, chatId: string, text: string): Promise<boolean> {
        const parts = text.split(/\s+/);
        const cmd = parts[0]?.toLowerCase() || "";

        if (cmd === "/chatid") {
            await this.sendText(chatId, `chat_id: ${chatId}`);
            return true;
        }
        return this.commandService.handle({
            chatId,
            scopeId,
            text,
            target: chatId
        });
    }

    private rehydrateQueuedEvent(event: ChannelInboundMessage): ChannelInboundMessage {
        return {
            ...event,
            imageContents: rebuildImageContentsFromAttachments(event.attachments, this.workspaceDir, (attachment, error) => {
                momWarn("feishu", "queued_image_restore_failed", {
                    chatId: event.chatId,
                    file: attachment.local,
                    error: error instanceof Error ? error.message : String(error)
                });
            })
        };
    }

    private async enqueueSyntheticTask(
        route: {
            chatId: string;
            scopeId: string;
            platformMessageId?: string;
            platformThreadId?: string;
        },
        text: string,
        front: boolean
    ): Promise<number | null> {
        const normalized = String(text ?? "").trim();
        if (!normalized) return null;
        const chatId = String(route.chatId ?? "").trim();
        const scopeId = String(route.scopeId ?? "").trim() || chatId;
        if (!chatId) return null;
        const platformThreadId = String(
            route.platformThreadId ?? parseFeishuThreadScopeId(chatId, scopeId) ?? ""
        ).trim() || undefined;
        const now = Date.now();
        return this.inboundTasks.enqueue(scopeId, {
            chatId,
            scopeId,
            chatType: scopeId === chatId ? "private" : "group",
            messageId: now,
            platformMessageId: String(route.platformMessageId ?? "").trim() || undefined,
            platformThreadId,
            userId: "QUEUE",
            userName: "QUEUE",
            text: normalized,
            ts: `${Math.floor(now / 1000)}.${String(now % 1000).padStart(3, "0")}`,
            attachments: [],
            imageContents: [],
            sessionId: this.store.getActiveSession(scopeId)
        }, { front, preview: normalized });
    }

    private resolveEventDeliveryMode(task: MomEvent): EventDeliveryMode {
        return task.delivery === "text" ? "text" : "agent";
    }

    async triggerTask(event: unknown, _filename: string): Promise<void> {
        const task = event as MomEvent;
        if (!task || typeof task !== "object" || typeof task.chatId !== "string" || typeof task.text !== "string") {
            momWarn("feishu", "trigger_task_invalid_payload", { filename: _filename });
            throw new Error("Invalid task payload");
        }
        if (!this.client) {
            momWarn("feishu", "trigger_task_bot_not_running", {
                filename: _filename,
                chatId: task.chatId,
                eventType: task.type
            });
            throw new Error("Feishu bot is not running.");
        }

        const delivery = this.resolveEventDeliveryMode(task);
        momLog("feishu", "trigger_task_start", {
            filename: _filename,
            chatId: task.chatId,
            eventType: task.type,
            delivery
        });

        try {
            if (isDirectEventDelivery(delivery)) {
                await this.sendText(task.chatId, task.text);
                this.persistDirectEventMessage(task, task.status?.runId);
                momLog("feishu", "trigger_task_text_done", { filename: _filename, chatId: task.chatId });
                return;
            }

            const now = Date.now();
            const synthetic: ChannelInboundMessage = {
                chatId: task.chatId,
                chatType: "private",
                messageId: now,
                userId: "EVENT",
                userName: "EVENT",
                text: task.text,
                ts: `${Math.floor(now / 1000)}.${String(now % 1000).padStart(3, "0")}`,
                attachments: [],
                imageContents: [],
                isEvent: true,
                taskId: task.taskId,
                agentId: task.agentId,
                sessionId: task.sessionId,
                sessionMode: resolveEventSessionMode(task)
            };
            (synthetic as ChannelInboundMessage & { runId?: string }).runId = task.status?.runId;
            await this.processEvent(synthetic);
            momLog("feishu", "trigger_task_agent_done", { filename: _filename, chatId: task.chatId });
        } catch (error) {
            momError("feishu", "trigger_task_failed", {
                filename: _filename,
                chatId: task.chatId,
                eventType: task.type,
                error: error instanceof Error ? error.message : String(error)
            });
            throw error;
        }
    }

    async sendInternalNotice(
        chatId: string,
        text: string,
        metadata: { kind: string; filename: string; deliveryKey?: string; expiresAt?: number }
    ): Promise<void> {
        if (!this.client) throw new Error("Feishu bot is not running.");
        const sent = await this.sendText(chatId, text, {
            deliveryKey: metadata.deliveryKey,
            expiresAt: metadata.expiresAt
        });
        momLog("feishu", "internal_notice_sent", {
            botId: this.instanceId,
            chatId,
            kind: metadata.kind,
            filename: metadata.filename,
            messageId: sent?.message_id,
            textLength: text.length
        });
    }

    async sendMemoryReviewItem(chatId: string, item: MemoryReviewItem): Promise<{ messageId: string } | null> {
        if (!this.client) throw new Error("Feishu bot is not running.");
        try {
            const response = await this.client.im.chat.get({ path: { chat_id: chatId } });
            if ((!response.code || response.code === 0) && response.data?.chat_type !== "p2p") {
                momWarn("feishu", "memory_review_skipped_non_private_chat", { botId: this.instanceId, chatId });
                return null;
            }
        } catch (error) {
            momWarn("feishu", "memory_review_chat_type_unverifiable", {
                botId: this.instanceId,
                chatId,
                error: error instanceof Error ? error.message : String(error)
            });
            return null;
        }
        const sent = await sendFeishuCard(this.client, chatId, buildFeishuMemoryReviewCard(item));
        return sent?.message_id ? { messageId: sent.message_id } : null;
    }

}
