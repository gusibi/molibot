import type { SuperEntryClarification } from "$lib/shared/superEntry.js";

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

/**
 * Cross-channel receipt contract. Channel layers only translate formats and
 * send; routing, dedupe, receipts, clarification binding and recovery stay in
 * the shared super-entry service.
 */
export interface ChannelDeliveryAdapter {
  channel: string;
  sendText(input: ChannelSendTextInput): Promise<ChannelSendResult | void>;
  sendClarification?(input: ChannelSendTextInput & { clarification: SuperEntryClarification }): Promise<ChannelSendResult | void>;
}

/** Plain-text clarification fallback shared by all channels (2–3 options + cancel). */
export function formatClarificationText(clarification: Pick<SuperEntryClarification, "prompt" | "options">): string {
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

/** Deterministic fixture adapter used in tests and contract simulations. */
export class MemoryDeliveryAdapter implements ChannelDeliveryAdapter {
  readonly sent: RecordedDelivery[] = [];
  failNext = false;
  uncertainNext = false;
  private readonly seen = new Map<string, string>();
  private counter = 0;

  constructor(readonly channel = "test", private readonly expectations?: Record<string, "fail" | "uncertain">) {}

  async sendText(input: ChannelSendTextInput): Promise<ChannelSendResult> {
    return this.deliver({ ...input, kind: "answer" });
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
    return { messageId };
  }
}
