import type { Bot } from "grammy";
import type { InputRichMessage } from "grammy/types";
import { momWarn } from "$lib/server/agent/common/log.js";

const SEND_RETRY_DELAYS_MS = [0, 500, 1500, 3000, 5000, 8000, 12000] as const;
const TELEGRAM_TEXT_SOFT_LIMIT = 3500;
const TELEGRAM_API_ATTEMPT_TIMEOUT_MS = 12000;
const URL_PATTERN = /https?:\/\/[^\s<>()]+/gi;

export type TelegramChatAction =
  | "typing"
  | "upload_photo"
  | "record_video"
  | "upload_video"
  | "record_voice"
  | "upload_voice"
  | "upload_document";

export type TelegramReactionEmoji = "👀" | "🤔" | "⏳" | "👍" | "👎" | "⚡" | "🔥" | "🎉";

interface TelegramRetryPolicy {
  failOnRateLimit?: boolean;
  maxRetryAfterMs?: number | null;
  requestTimeoutMs?: number | null;
}

interface TelegramTextChunk {
  rawText: string;
  payload: { text: string; richMessage: InputRichMessage };
}

export interface TelegramTextMessages {
  message_id: number;
  message_ids: number[];
}

interface FenceState {
  marker: string;
  opener: string;
}

function updateFenceState(state: FenceState | null, line: string): FenceState | null {
  const match = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
  if (!match) return state;
  const marker = match[1];
  if (!state) {
    return { marker, opener: line.trimEnd() };
  }
  if (marker[0] === state.marker[0] && marker.length >= state.marker.length && match[2].trim() === "") {
    return null;
  }
  return state;
}

export function chunkTelegramText(text: string, chunkSize = TELEGRAM_TEXT_SOFT_LIMIT): string[] {
  const normalized = String(text ?? "").replace(/\r\n?/g, "\n").trim();
  if (!normalized) return [];
  if (normalized.length <= chunkSize) return [normalized];

  const chunks: string[] = [];
  const lines = normalized.split("\n");
  let currentLines: string[] = [];
  let currentLength = 0;
  let openFence: FenceState | null = null;

  const flushCurrent = (reopenFence: FenceState | null): void => {
    if (currentLines.length === 0) return;
    let block = currentLines.join("\n");
    if (reopenFence) {
      block = `${block}\n${reopenFence.marker}`;
    }
    const trimmed = block.trim();
    if (trimmed) chunks.push(trimmed);
    currentLines = reopenFence ? [reopenFence.opener] : [];
    currentLength = reopenFence ? reopenFence.opener.length : 0;
  };

  for (const line of lines) {
    const reserveForClose = openFence ? openFence.marker.length + 1 : 0;
    const maxLineSpace = Math.max(64, chunkSize - reserveForClose);

    if (line.length > maxLineSpace) {
      if (currentLines.length > 0 && !(openFence && currentLines.length === 1 && currentLines[0] === openFence.opener)) {
        flushCurrent(openFence);
      }
      let remaining = line;
      while (remaining.length > maxLineSpace) {
        const piece = remaining.slice(0, maxLineSpace);
        currentLines.push(piece);
        currentLength += (currentLines.length > 1 ? 1 : 0) + piece.length;
        flushCurrent(openFence);
        remaining = remaining.slice(maxLineSpace);
      }
      if (remaining) {
        currentLines.push(remaining);
        currentLength += (currentLines.length > 1 ? 1 : 0) + remaining.length;
      }
      openFence = updateFenceState(openFence, line);
      continue;
    }

    const addedLength = currentLines.length > 0 ? line.length + 1 : line.length;
    if (currentLines.length > 0 && currentLength + addedLength + reserveForClose > chunkSize) {
      flushCurrent(openFence);
    }

    currentLines.push(line);
    currentLength += (currentLines.length > 1 ? 1 : 0) + line.length;
    openFence = updateFenceState(openFence, line);
  }

  flushCurrent(null);
  return chunks;
}

function buildTelegramTextChunks(text: string): TelegramTextChunk[] {
  const rawChunks = chunkTelegramText(text);
  const chunks = rawChunks.length > 0 ? rawChunks : [String(text ?? "").trim()];
  return chunks.map((rawText) => ({
    rawText,
    payload: formatTelegramText(rawText)
  }));
}

function buildTelegramTextChunk(text: string): TelegramTextChunk {
  const rawText = String(text ?? "").trim();
  return {
    rawText,
    payload: formatTelegramText(rawText)
  };
}

export function summarizeTelegramToolProgressText(text: string, max = 20): string {
  const normalized = String(text ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/\s+/g, " "))
    .replace(/\s+/g, " ")
    .replace(/^["'`]+|["'`]+$/g, "")
    .trim();
  if (!normalized) return "";
  if (normalized.length <= max) return normalized;
  if (max <= 1) return "…".slice(0, max);
  return `${normalized.slice(0, Math.max(0, max - 1)).trim()}…`;
}

export function formatTelegramText(text: string): TelegramTextChunk["payload"] {
  const normalized = text.replace(/\r\n?/g, "\n");
  return {
    text: normalized,
    richMessage: { markdown: normalized }
  };
}

function supportsTelegramRichMessages(bot: Bot): boolean {
  const api = bot.api as unknown as Record<string, unknown>;
  return typeof api.sendRichMessage === "function";
}

function isTelegramMessageTooLongError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  const fields = error && typeof error === "object" ? error as Record<string, unknown> : undefined;
  const description = String(fields?.description ?? "");
  return message.includes("MESSAGE_TOO_LONG") || description.includes("MESSAGE_TOO_LONG");
}

async function sendTelegramChunk(
  bot: Bot,
  chatId: string,
  chunk: TelegramTextChunk,
  options?: Record<string, unknown>
): Promise<{ message_id: number }> {
  if (supportsTelegramRichMessages(bot)) {
    try {
      return await sendTelegramRichWithRetry(bot, chatId, chunk.payload.richMessage, { ...(options ?? {}) });
    } catch (error) {
      momWarn("telegram", "send_message_rich_fallback_plain", {
        chatId,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  return await sendTelegramWithRetry(bot, chatId, chunk.payload.text, { ...(options ?? {}) }, "plain");
}

async function editTelegramChunk(
  bot: Bot,
  chatId: string,
  messageId: number,
  chunk: TelegramTextChunk,
  options?: Record<string, unknown>,
  retryPolicy?: TelegramRetryPolicy
): Promise<void> {
  if (supportsTelegramRichMessages(bot)) {
    try {
      await editTelegramRichWithRetry(bot, chatId, messageId, chunk.payload.richMessage, { ...(options ?? {}) }, retryPolicy);
      return;
    } catch (error) {
      if (isTelegramRateLimitError(error) && (retryPolicy?.failOnRateLimit || Number.isFinite(retryPolicy?.maxRetryAfterMs))) {
        throw error;
      }
      if (isTelegramMessageTooLongError(error)) throw error;
      momWarn("telegram", "edit_message_rich_fallback_plain", {
        chatId,
        messageId,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  await retryTelegramApiCall(
    "edit_message_retry_scheduled",
    { chatId, messageId, mode: "plain" },
    async () => {
      await bot.api.editMessageText(chatId, messageId, chunk.payload.text, options as never);
    },
    retryPolicy
  );
}

async function continueTelegramEditAsChunkedMessages(
  bot: Bot,
  chatId: string,
  messageId: number,
  text: string,
  options?: Record<string, unknown>,
  retryPolicy?: TelegramRetryPolicy
): Promise<void> {
  const chunks = buildTelegramTextChunks(text);
  if (chunks.length <= 1) {
    throw new Error("Chunked Telegram edit fallback requires more than one chunk");
  }

  await editTelegramChunk(bot, chatId, messageId, chunks[0], options, retryPolicy);
  for (const chunk of chunks.slice(1)) {
    await sendTelegramChunk(bot, chatId, chunk, options);
  }
}

export async function sendTelegramText(
  bot: Bot,
  chatId: string,
  text: string,
  options?: Record<string, unknown>
): Promise<TelegramTextMessages> {
  const chunks = buildTelegramTextChunks(text);
  const messageIds: number[] = [];
  let lastMessageId = 0;

  for (const [index, chunk] of chunks.entries()) {
    const chunkOptions = index === 0 ? { ...(options ?? {}) } : {};
    const sent = await sendTelegramChunk(bot, chatId, chunk, chunkOptions);
    lastMessageId = sent.message_id;
    messageIds.push(sent.message_id);
  }

  return { message_id: lastMessageId, message_ids: messageIds };
}

export async function syncTelegramTextMessages(
  bot: Bot,
  chatId: string,
  messageIds: number[],
  text: string,
  retryPolicy?: TelegramRetryPolicy,
  sendOptions?: Record<string, unknown>
): Promise<TelegramTextMessages> {
  const chunks = buildTelegramTextChunks(text);
  const nextMessageIds: number[] = [];

  for (const [index, chunk] of chunks.entries()) {
    const existingMessageId = messageIds[index];
    if (existingMessageId) {
      await editTelegramChunk(bot, chatId, existingMessageId, chunk, undefined, retryPolicy);
      nextMessageIds.push(existingMessageId);
      continue;
    }

    const sent = await sendTelegramChunk(bot, chatId, chunk, sendOptions);
    messageIds[index] = sent.message_id;
    nextMessageIds.push(sent.message_id);
  }

  for (const obsoleteMessageId of messageIds.slice(chunks.length)) {
    try {
      await bot.api.deleteMessage(chatId, obsoleteMessageId);
    } catch (error) {
      momWarn("telegram", "delete_obsolete_chunk_failed", {
        chatId,
        messageId: obsoleteMessageId,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  return {
    message_id: nextMessageIds.at(-1) ?? 0,
    message_ids: nextMessageIds
  };
}

export async function sendTelegramTextSafely(
  bot: Bot,
  chatId: string,
  text: string,
  options?: Record<string, unknown>,
  metadata?: Record<string, unknown>
): Promise<boolean> {
  try {
    await sendTelegramText(bot, chatId, text, options);
    return true;
  } catch (error) {
    momWarn("telegram", "send_message_suppressed_after_failure", {
      chatId,
      textPreview: String(text ?? "").slice(0, 120),
      error: error instanceof Error ? error.message : String(error),
      errorDetails: extractTelegramErrorDetails(error),
      ...(metadata ?? {})
    });
    return false;
  }
}

async function sendTelegramWithRetry(
  bot: Bot,
  chatId: string,
  text: string,
  options: Record<string, unknown>,
  mode: "plain"
): Promise<{ message_id: number }> {
  return retryTelegramApiCall(
    "send_message_retry_scheduled",
    { chatId, mode },
    async () => (await bot.api.sendMessage(chatId, text, options as never)) as { message_id: number }
  );
}

async function sendTelegramRichWithRetry(
  bot: Bot,
  chatId: string,
  richMessage: InputRichMessage,
  options: Record<string, unknown>
): Promise<{ message_id: number }> {
  return retryTelegramApiCall(
    "send_message_retry_scheduled",
    { chatId, mode: "rich" },
    async () => (await bot.api.sendRichMessage(chatId, richMessage, options as never)) as { message_id: number }
  );
}

async function editTelegramRichWithRetry(
  bot: Bot,
  chatId: string,
  messageId: number,
  richMessage: InputRichMessage,
  options: Record<string, unknown>,
  retryPolicy?: TelegramRetryPolicy
): Promise<void> {
  await retryTelegramApiCall(
    "edit_message_retry_scheduled",
    { chatId, messageId, mode: "rich" },
    async () => {
      await bot.api.editMessageText(chatId, messageId, richMessage, options as never);
    },
    retryPolicy
  );
}

function isRetryableTelegramSendError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  const name = error instanceof Error ? error.name : "";
  const fields = error && typeof error === "object" ? error as Record<string, unknown> : undefined;
  const errorCode = Number(fields?.error_code ?? fields?.status ?? 0);
  if (errorCode === 429 || message.includes("Too Many Requests")) {
    return true;
  }
  return (
    message.includes("Network request for") ||
    message.includes("fetch failed") ||
    message.includes("ETIMEDOUT") ||
    message.includes("ECONNRESET") ||
    message.includes("socket hang up") ||
    message.toLowerCase().includes("timeout") ||
    name === "AbortError" ||
    name === "TimeoutError" ||
    message.includes("network")
  );
}

function isTelegramRateLimitError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  const fields = error && typeof error === "object" ? error as Record<string, unknown> : undefined;
  const errorCode = Number(fields?.error_code ?? fields?.status ?? 0);
  return errorCode === 429 || message.includes("Too Many Requests");
}

function getRetryAfterMs(error: unknown): number | null {
  if (!error || typeof error !== "object") return null;
  const fields = error as Record<string, unknown>;
  const parameters = fields.parameters && typeof fields.parameters === "object"
    ? fields.parameters as Record<string, unknown>
    : undefined;
  const retryAfterRaw = Number(parameters?.retry_after ?? 0);
  if (Number.isFinite(retryAfterRaw) && retryAfterRaw > 0) {
    return retryAfterRaw * 1000;
  }
  const description = String(fields.description ?? fields.message ?? "");
  const match = description.match(/retry after\s+(\d+)/i);
  if (!match) return null;
  const retryAfter = Number.parseInt(match[1], 10);
  return Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : null;
}

function isIgnorableTelegramEditError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return message.includes("message is not modified");
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createTimeoutError(timeoutMs: number): Error {
  const error = new Error(`Telegram API call timed out after ${timeoutMs}ms`);
  error.name = "TimeoutError";
  (error as Error & { code?: string }).code = "ETIMEDOUT";
  return error;
}

async function withAttemptTimeout<T>(fn: () => Promise<T>, timeoutMs: number): Promise<T> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return await fn();
  }
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race<T>([
      fn(),
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => reject(createTimeoutError(timeoutMs)), timeoutMs);
      })
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function extractTelegramErrorDetails(error: unknown): Record<string, unknown> {
  const base = error instanceof Error
    ? {
      name: error.name,
      message: error.message,
      stack: error.stack
    }
    : {
      message: String(error ?? "")
    };

  const withFields = error && typeof error === "object"
    ? error as Record<string, unknown>
    : undefined;
  const nested = withFields?.error;
  const nestedFields = nested && typeof nested === "object"
    ? nested as Record<string, unknown>
    : undefined;
  const cause = (error instanceof Error ? error.cause : undefined) ?? nestedFields?.cause;
  const causeFields = cause && typeof cause === "object"
    ? cause as Record<string, unknown>
    : undefined;

  return {
    ...base,
    code: withFields?.code ?? nestedFields?.code ?? causeFields?.code ?? null,
    errno: withFields?.errno ?? nestedFields?.errno ?? causeFields?.errno ?? null,
    type: withFields?.type ?? nestedFields?.type ?? causeFields?.type ?? null,
    method: withFields?.method ?? nestedFields?.method ?? null,
    status: withFields?.status ?? nestedFields?.status ?? null,
    statusText: withFields?.statusText ?? nestedFields?.statusText ?? null,
    address: withFields?.address ?? nestedFields?.address ?? causeFields?.address ?? null,
    port: withFields?.port ?? nestedFields?.port ?? causeFields?.port ?? null,
    syscall: withFields?.syscall ?? nestedFields?.syscall ?? causeFields?.syscall ?? null,
    causeMessage: cause instanceof Error ? cause.message : (cause != null ? String(cause) : null),
    nestedErrorMessage: nested instanceof Error ? nested.message : (nestedFields?.message ?? null)
  };
}

export function describeTelegramError(error: unknown): Record<string, unknown> {
  return extractTelegramErrorDetails(error);
}

async function retryTelegramApiCall<T>(
  logEvent: string,
  metadata: Record<string, unknown>,
  fn: () => Promise<T>,
  policy?: TelegramRetryPolicy
): Promise<T> {
  let lastError: unknown;
  const timeoutMs =
    Number.isFinite(policy?.requestTimeoutMs) && Number(policy?.requestTimeoutMs) > 0
      ? Number(policy?.requestTimeoutMs)
      : TELEGRAM_API_ATTEMPT_TIMEOUT_MS;

  for (let attempt = 0; attempt < SEND_RETRY_DELAYS_MS.length; attempt += 1) {
    const delayMs = attempt === 0 ? 0 : SEND_RETRY_DELAYS_MS[attempt];
    if (delayMs > 0) {
      await wait(delayMs);
    }

    try {
      return await withAttemptTimeout(fn, timeoutMs);
    } catch (error) {
      lastError = error;
      if (isIgnorableTelegramEditError(error)) {
        return undefined as T;
      }
      if (!isRetryableTelegramSendError(error) || attempt === SEND_RETRY_DELAYS_MS.length - 1) {
        throw error;
      }
      const retryAfterMs = getRetryAfterMs(error);
      if (
        isTelegramRateLimitError(error) &&
        (
          policy?.failOnRateLimit ||
          (
            Number.isFinite(policy?.maxRetryAfterMs) &&
            retryAfterMs != null &&
            retryAfterMs > Number(policy?.maxRetryAfterMs)
          )
        )
      ) {
        throw error;
      }
      momWarn("telegram", logEvent, {
        ...metadata,
        attempt: attempt + 1,
        requestTimeoutMs: timeoutMs,
        nextDelayMs: retryAfterMs ?? SEND_RETRY_DELAYS_MS[attempt + 1],
        error: error instanceof Error ? error.message : String(error),
        errorDetails: extractTelegramErrorDetails(error)
      });
      if (retryAfterMs && retryAfterMs > 0) {
        await wait(retryAfterMs);
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError ?? "Telegram API call failed"));
}

export async function editTelegramText(
  bot: Bot,
  chatId: string,
  messageId: number,
  text: string,
  retryPolicy?: TelegramRetryPolicy,
  followupOptions?: Record<string, unknown>
): Promise<void> {
  const fullChunk = buildTelegramTextChunk(text);
  try {
    await editTelegramChunk(bot, chatId, messageId, fullChunk, undefined, retryPolicy);
  } catch (error) {
    if (!isTelegramMessageTooLongError(error)) throw error;
    const chunks = buildTelegramTextChunks(text);
    if (chunks.length <= 1) throw error;
    momWarn("telegram", "edit_message_too_long_split_followup", {
      chatId,
      messageId,
      chunkCount: chunks.length,
      error: error instanceof Error ? error.message : String(error)
    });
    await continueTelegramEditAsChunkedMessages(bot, chatId, messageId, text, followupOptions, retryPolicy);
  }
}

export async function editTelegramMessage(
  bot: Bot,
  chatId: string,
  messageId: number,
  text: string,
  options?: Record<string, unknown>
): Promise<void> {
  const fullChunk = buildTelegramTextChunk(text);

  try {
    await editTelegramChunk(bot, chatId, messageId, fullChunk, options);
  } catch (error) {
    if (!isTelegramMessageTooLongError(error)) throw error;
    const chunks = buildTelegramTextChunks(text);
    if (chunks.length <= 1) throw error;
    momWarn("telegram", "edit_message_too_long_split_followup", {
      chatId,
      messageId,
      chunkCount: chunks.length,
      error: error instanceof Error ? error.message : String(error)
    });
    await continueTelegramEditAsChunkedMessages(bot, chatId, messageId, text, options);
  }
}

export async function sendTelegramChatAction(
  bot: Bot,
  chatId: string,
  action: TelegramChatAction,
  options?: Record<string, unknown>
): Promise<void> {
  await retryTelegramApiCall(
    "send_chat_action_retry_scheduled",
    { chatId, action },
    async () => {
      await bot.api.sendChatAction(chatId, action, options as never);
    }
  );
}

export function supportsTelegramDraft(bot: Bot): boolean {
  const api = bot.api as unknown as Record<string, unknown>;
  return typeof api.sendRichMessageDraft === "function" || typeof api.sendMessageDraft === "function";
}

export async function sendTelegramDraft(
  bot: Bot,
  chatId: string,
  draftId: number,
  text: string,
  options?: Record<string, unknown>,
  retryPolicy?: TelegramRetryPolicy
): Promise<boolean> {
  const numericChatId = Number(chatId);
  const normalized = String(text ?? "").replace(/\r\n?/g, "\n").trim();
  if (!Number.isSafeInteger(numericChatId) || !Number.isInteger(draftId) || draftId <= 0 || !normalized) {
    return false;
  }
  if (normalized.length > TELEGRAM_TEXT_SOFT_LIMIT) {
    return false;
  }

  const api = bot.api as unknown as Record<string, unknown>;
  const draftOptions = options?.message_thread_id
    ? { message_thread_id: options.message_thread_id }
    : undefined;

  if (typeof api.sendRichMessageDraft === "function") {
    try {
      await retryTelegramApiCall(
        "send_rich_draft_retry_scheduled",
        { chatId, draftId, mode: "rich_draft" },
        async () => {
          await (api.sendRichMessageDraft as (
            chat_id: number,
            draft_id: number,
            rich_message: { markdown: string },
            other?: Record<string, unknown>
          ) => Promise<unknown>)(numericChatId, draftId, { markdown: normalized }, draftOptions);
        },
        retryPolicy
      );
      return true;
    } catch (error) {
      if (isTelegramRateLimitError(error)) {
        return true;
      }
      momWarn("telegram", "send_rich_draft_fallback_plain_draft", {
        chatId,
        draftId,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  if (typeof api.sendMessageDraft === "function") {
    try {
      await retryTelegramApiCall(
        "send_draft_retry_scheduled",
        { chatId, draftId, mode: "plain_draft" },
        async () => {
          await (api.sendMessageDraft as (
            chat_id: number,
            draft_id: number,
            text: string,
            other?: Record<string, unknown>
          ) => Promise<unknown>)(numericChatId, draftId, normalized, draftOptions);
        },
        retryPolicy
      );
      return true;
    } catch (error) {
      if (isTelegramRateLimitError(error)) {
        return true;
      }
      momWarn("telegram", "send_message_draft_failed", {
        chatId,
        draftId,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  return false;
}

export async function setTelegramMessageReaction(
  bot: Bot,
  chatId: string,
  messageId: number,
  emoji: TelegramReactionEmoji | null
): Promise<boolean> {
  if (!Number.isInteger(messageId) || messageId <= 0) return false;
  const api = bot.api as unknown as Record<string, unknown>;
  if (typeof api.setMessageReaction !== "function") return false;
  try {
    await (api.setMessageReaction as (
      chat_id: string,
      message_id: number,
      reaction: Array<{ type: "emoji"; emoji: string }>
    ) => Promise<unknown>)(chatId, messageId, emoji ? [{ type: "emoji", emoji }] : []);
    return true;
  } catch (error) {
    momWarn("telegram", "set_message_reaction_failed", {
      chatId,
      messageId,
      emoji,
      error: error instanceof Error ? error.message : String(error)
    });
    return false;
  }
}

function escapeTelegramHtml(text: string): string {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function formatTelegramExpandableBlockquoteHtml(
  header: string,
  body: string,
  maxBodyLen = 3200
): string {
  const normalizedBody = String(body ?? "").replace(/\r\n?/g, "\n").trim();
  const clippedBody = normalizedBody.length <= maxBodyLen
    ? normalizedBody
    : `${normalizedBody.slice(0, Math.max(0, maxBodyLen - 1)).trimEnd()}…`;
  const escapedHeader = escapeTelegramHtml(header.trim());
  const escapedBody = escapeTelegramHtml(clippedBody);
  return escapedHeader
    ? `<b>${escapedHeader}</b>\n<blockquote expandable>${escapedBody}</blockquote>`
    : `<blockquote expandable>${escapedBody}</blockquote>`;
}

export async function sendTelegramExpandableMessage(
  bot: Bot,
  chatId: string,
  header: string,
  body: string,
  options?: Record<string, unknown>
): Promise<{ message_id: number }> {
  const html = formatTelegramExpandableBlockquoteHtml(header, body);
  try {
    return await retryTelegramApiCall(
      "send_expandable_retry_scheduled",
      { chatId, mode: "html_expandable" },
      async () => (await bot.api.sendMessage(chatId, html, {
        ...(options ?? {}),
        parse_mode: "HTML"
      } as never)) as { message_id: number }
    );
  } catch (error) {
    momWarn("telegram", "send_expandable_fallback_text", {
      chatId,
      error: error instanceof Error ? error.message : String(error)
    });
    const fallback = header ? `${header}\n\n${body}` : body;
    return await sendTelegramText(bot, chatId, fallback, options);
  }
}

export async function editTelegramExpandableMessage(
  bot: Bot,
  chatId: string,
  messageId: number,
  header: string,
  body: string,
  options?: Record<string, unknown>,
  retryPolicy?: TelegramRetryPolicy
): Promise<void> {
  const html = formatTelegramExpandableBlockquoteHtml(header, body);
  try {
    await retryTelegramApiCall(
      "edit_expandable_retry_scheduled",
      { chatId, messageId, mode: "html_expandable" },
      async () => {
        await bot.api.editMessageText(chatId, messageId, html, {
          ...(options ?? {}),
          parse_mode: "HTML"
        } as never);
      },
      retryPolicy
    );
  } catch (error) {
    if (isTelegramRateLimitError(error) && (retryPolicy?.failOnRateLimit || Number.isFinite(retryPolicy?.maxRetryAfterMs))) {
      throw error;
    }
    momWarn("telegram", "edit_expandable_fallback_text", {
      chatId,
      messageId,
      error: error instanceof Error ? error.message : String(error)
    });
    const fallback = header ? `${header}\n\n${body}` : body;
    await editTelegramText(bot, chatId, messageId, fallback, retryPolicy, options);
  }
}

export function buildTelegramLinkPreviewOptions(text: string): Record<string, unknown> | undefined {
  const matches = String(text ?? "").match(URL_PATTERN);
  if (matches && matches.length >= 2) {
    return { link_preview_options: { is_disabled: true } };
  }
  return undefined;
}
