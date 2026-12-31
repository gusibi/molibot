import type { SuperMomoClarification } from "$lib/shared/superMomo.js";

export interface ChannelSendTextInput {
  chatId: string;
  threadId?: string;
  replyToMessageId?: string;
  text: string;
  idempotencyKey: string;
}

export interface ChannelSendResult {
  messageId?: string;
  /** The platform accepted the request but the outcome is uncertain (timeout/network). */
  uncertain?: boolean;
}

export interface ChannelEditTextInput {
  chatId: string;
  threadId?: string;
  messageId: string;
  text: string;
  idempotencyKey: string;
}

/**
 * Cross-channel receipt contract. Channel layers only translate formats and
 * send; routing, dedupe, receipts, clarification binding and recovery stay in
 * the shared super-momo service.
 */
export interface ChannelDeliveryAdapter {
  channel: string;
  /** Transient platform indicator only. Never send a text fallback. */
  showTyping?(): Promise<void>;
  /** True only when the platform adapter can edit an already-sent message in place. */
  readonly canEdit?: boolean;
  sendText(input: ChannelSendTextInput): Promise<ChannelSendResult | void>;
  editText?(input: ChannelEditTextInput): Promise<ChannelSendResult | void>;
  sendClarification?(input: ChannelSendTextInput & { clarification: SuperMomoClarification }): Promise<ChannelSendResult | void>;
}

/** Plain-text clarification fallback shared by all channels (2–3 options + cancel). */
export function formatClarificationText(clarification: Pick<SuperMomoClarification, "prompt" | "options">): string {
  const lines = [clarification.prompt];
  clarification.options.forEach((option, index) => {
    const suffix = option.description ? ` — ${option.description}` : "";
    lines.push(`${index + 1}. ${option.label}${suffix}`);
  });
  lines.push("回复序号选择，或回复「取消」。");
  return lines.join("\n");
}

export interface RecordedDelivery {
  chatId: string;
  threadId?: string;
  replyToMessageId?: string;
  idempotencyKey: string;
  text: string;
  kind: "answer" | "notice" | "clarification";
}

export interface RecordedEdit {
  chatId: string;
  threadId?: string;
  messageId: string;
  idempotencyKey: string;
  text: string;
}

/** Deterministic fixture adapter used in tests and contract simulations. */
export class MemoryDeliveryAdapter implements ChannelDeliveryAdapter {
  readonly sent: RecordedDelivery[] = [];
  readonly edits: RecordedEdit[] = [];
  readonly visible = new Map<string, string>();
  readonly messageAt = new Map<string, { chatId: string; threadId?: string }>();
  readonly deletedMessageIds = new Set<string>();
  failNext = false;
  uncertainNext = false;
  editFailNext = false;
  editUncertainNext = false;
  editRateLimitNext = 0;
  editRateLimitRetryAfterMs = 20;
  editGate?: Promise<void>;
  readonly canEdit: boolean;
  private readonly seen = new Map<string, string>();
  private counter = 0;

  constructor(
    readonly channel = "test",
    private readonly expectations?: Record<string, "fail" | "uncertain" | "rate_limit">,
    options: { canEdit?: boolean } = {}
  ) {
    this.canEdit = options.canEdit ?? true;
  }

  async sendText(input: ChannelSendTextInput): Promise<ChannelSendResult> {
    return this.deliver({ ...input, kind: "answer" });
  }

  async editText(input: ChannelEditTextInput): Promise<ChannelSendResult> {
    if (!this.canEdit) throw new Error("edit_not_supported");
    if (this.editGate) await this.editGate;
    const expected = this.expectations?.[input.idempotencyKey];
    if (expected === "rate_limit" || this.editRateLimitNext > 0) {
      if (expected !== "rate_limit") this.editRateLimitNext -= 1;
      const error = new Error("429 Too Many Requests") as Error & { code?: string; retryAfterMs?: number };
      error.code = "rate_limited";
      error.retryAfterMs = this.editRateLimitRetryAfterMs;
      throw error;
    }
    if (this.deletedMessageIds.has(input.messageId) || !this.visible.has(input.messageId)) {
      throw new Error("message_not_found");
    }
    if (this.editFailNext || expected === "fail") {
      this.editFailNext = false;
      throw new Error("simulated channel edit failure");
    }
    if (this.editUncertainNext || expected === "uncertain") {
      this.editUncertainNext = false;
      this.edits.push({ chatId: input.chatId, threadId: input.threadId, messageId: input.messageId, idempotencyKey: input.idempotencyKey, text: input.text });
      return { messageId: input.messageId, uncertain: true };
    }
    this.edits.push({ chatId: input.chatId, threadId: input.threadId, messageId: input.messageId, idempotencyKey: input.idempotencyKey, text: input.text });
    this.visible.set(input.messageId, input.text);
    return { messageId: input.messageId };
  }

  private deliver(input: ChannelSendTextInput & { kind: RecordedDelivery["kind"] }): ChannelSendResult {
    const existing = this.seen.get(input.idempotencyKey);
    if (existing) return { messageId: existing };
    const expected = this.expectations?.[input.idempotencyKey];
    if (this.failNext || expected === "fail") {
      this.failNext = false;
      throw new Error("simulated channel send failure");
    }
    if (this.uncertainNext || expected === "uncertain") {
      this.uncertainNext = false;
      const id = `uncertain-${++this.counter}`;
      this.seen.set(input.idempotencyKey, id);
      this.sent.push({ chatId: input.chatId, threadId: input.threadId, replyToMessageId: input.replyToMessageId, idempotencyKey: input.idempotencyKey, text: input.text, kind: input.kind });
      return { messageId: id, uncertain: true };
    }
    const messageId = `msg-${++this.counter}`;
    this.seen.set(input.idempotencyKey, messageId);
    this.sent.push({ chatId: input.chatId, threadId: input.threadId, replyToMessageId: input.replyToMessageId, idempotencyKey: input.idempotencyKey, text: input.text, kind: input.kind });
    this.visible.set(messageId, input.text);
    this.messageAt.set(messageId, { chatId: input.chatId, threadId: input.threadId });
    return { messageId };
  }
}
