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
  /** Optional transport delivery telemetry (outbox queue wait, retries, send duration). */
  delivery?: {
    attemptCount?: number;
    totalMs?: number;
    queuedMs?: number;
    sendMs?: number;
  };
}

export interface ChannelEditTextInput {
  chatId: string;
  threadId?: string;
  messageId: string;
  text: string;
  idempotencyKey: string;
}

export interface ChannelWorkContext {
  requestId: string;
  /** Source message id in super-momo form, e.g. `feishu:<chatId>:<omId>`. */
  sourceMessageId?: string;
  elapsedMs?: number;
}

export type ChannelWorkOutcome = "success" | "error" | "aborted" | "cleared";

/**
 * Cross-channel receipt contract. Channel layers only translate formats and
 * send; routing, dedupe, receipts, clarification binding and recovery stay in
 * the shared super-momo service.
 */
export interface ChannelDeliveryAdapter {
  channel: string;
  /** Transient platform indicator only. Never send a text fallback. */
  showTyping?(): Promise<void>;
  /** Immediate platform-level "working" indicator, e.g. a reaction on the source message. */
  showWorking?(context: ChannelWorkContext): Promise<void>;
  /** Clear working indicators and mark the terminal outcome. Best-effort. */
  finishWorking?(context: ChannelWorkContext & { outcome: ChannelWorkOutcome }): Promise<void>;
  /** True only when the platform adapter can edit an already-sent message in place. */
  readonly canEdit?: boolean;
  sendText(input: ChannelSendTextInput): Promise<ChannelSendResult | void>;
  editText?(input: ChannelEditTextInput): Promise<ChannelSendResult | void>;
  sendClarification?(input: ChannelSendTextInput & { clarification: SuperMomoClarification }): Promise<ChannelSendResult | void>;
}

/** Extract the platform message id from a super-momo inbound source id. */
export function sourcePlatformMessageId(sourceMessageId?: string): string | undefined {
  const parts = String(sourceMessageId ?? "").trim().split(":");
  const last = parts.at(-1)?.trim();
  return last || undefined;
}

const TOOL_STEP_LABELS: Record<string, string> = {
  web_search: "搜索资料",
  web_fetch: "读取网页",
  search: "搜索资料",
  fetch: "读取资料",
  lookup: "查询资料",
  conversation_search: "检索历史对话",
  memory_search: "检索记忆",
  read: "读取文件",
  write: "写入文件",
  edit: "修改文件"
};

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
  readonly workStarted: ChannelWorkContext[] = [];
  readonly workFinished: Array<ChannelWorkContext & { outcome: ChannelWorkOutcome }> = [];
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

  async showWorking(context: ChannelWorkContext): Promise<void> {
    this.workStarted.push(context);
  }

  async finishWorking(context: ChannelWorkContext & { outcome: ChannelWorkOutcome }): Promise<void> {
    this.workFinished.push(context);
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

const PROGRESS_ACTION_PATTERN = /^(?:查询|核对|对比|比较|检查|搜索|查阅|读取|查看|查找|定位|验证|整理|分析|比对|测试|排查|检索|安装|运行|构建|编译|打包|启动|重启|停止|部署|下载|上传|更新|升级|清理|修改|写入|创建|生成|编写|修复|调试|准备|配置|连接|请求|截图|点击|打开|关闭|录制|统计|计算|转换|解析|同步|备份|恢复|监控|追踪|梳理|汇总)[\p{Script=Han}A-Za-z0-9 .+-]{1,38}$/u;
const PROGRESS_ACTION_BLOCKED = /[/\\~$`"'=<>|&;{}[\]()!*?@#%\n\r\t:：]|\b(?:token|secret|password|bearer|cookie|api[_-]?key)\b|密码|密钥|凭据|隐私|令牌|口令|验证码|\d{7,}/i;
const PROGRESS_ACTION_VAGUE = /^(?:执行|运行|调用|使用)?(?:命令|工具|工具调用|操作|操作命令|任务|处理中?|执行中|进行中|工作中?)$/;

/** Tool labels can contain arguments. Use only short, concrete action descriptions. */
export function publicStep(name: string, label: string): string {
  // Accept only a brief, public action describing what is being checked or done.
  // Never forward raw arguments, paths, credentials or hidden reasoning.
  const raw = String(label ?? "").split(/:\s+/).at(-1)?.trim() ?? "";
  const action = raw.replace(/^正在\s*/, "").replace(/[\s。.!！?？…]+$/g, "").replace(/\s+/g, " ").trim();
  if (name !== "thinking" && action
      && PROGRESS_ACTION_PATTERN.test(action)
      && !PROGRESS_ACTION_BLOCKED.test(action)
      && !PROGRESS_ACTION_VAGUE.test(action)) return action;
  const key = name.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase();
  return Object.hasOwn(TOOL_STEP_LABELS, key) ? TOOL_STEP_LABELS[key] : "";
}

/** Empty means there is nothing worth showing yet; callers must skip the update. */
export function progressSentence(_text: string, step: string, completed: number): string {
  const previous = completed ? `已完成 ${completed} 次查询，` : "";
  if (step) return `${previous}正在${step}。`;
  if (completed) return `${previous}正在核对返回的信息。`;
  return "";
}

const REPLY_HEADING_LABELS = "核心结论|先说结论|一句话总结|最终结论|结论|总结";
const REPLY_BOLD_LABEL = `(?:\\*\\*|__)[ \\t]*(?:${REPLY_HEADING_LABELS})[ \\t]*(?:[：:，,][ \\t]*(?:\\*\\*|__)|(?:\\*\\*|__)[ \\t]*(?:[：:，,]|\\r?\\n))`;
const REPLY_LABEL = `(?:${REPLY_HEADING_LABELS})[ \\t]*(?:[：:，,]|\\r?\\n)`;
const REPLY_HEADING = `(?:${REPLY_BOLD_LABEL}|${REPLY_LABEL})`;

/** Strip editorial labels at reply/paragraph starts, leaving fences and quotes untouched. */
function stripReplyHeadings(text: string): string {
  if (!text.trim()) return text;
  // A label opening the reply (optionally after blank lines or a Markdown heading).
  let body = text.replace(
    new RegExp(`^\\s*(?:#{1,6}[ \\t]+)?${REPLY_HEADING}\\s*(?=\\S)`, "u"),
    ""
  );
  // A label opening any later paragraph (after a blank line), e.g. "可以。\n\n结论：不用换。".
  body = body.replace(
    new RegExp(`(\\n[ \\t]*\\n[ \\t]{0,3})(?:#{1,6}[ \\t]+)?${REPLY_HEADING}\\s*(?=\\S)`, "gu"),
    "$1"
  );
  // A Markdown heading line even without a preceding blank line.
  body = body.replace(
    new RegExp(`(^|\\n)#{1,6}[ \\t]+${REPLY_HEADING}\\s*(?=\\S)`, "gu"),
    "$1"
  );
  return body;
}

/** Keep quoted material, explicit formatting and headings inside reports intact. */
export function naturalReply(text: string, request: string): string {
  const negative = /(?:不要|别|不用|无需|不需要|禁止|避免|不得|勿)[^，,。.；;\n]{0,12}(?:结论|总结|标题)/i.test(request);
  const explicitFormat = /格式|原文|逐字|翻译|照抄|转录|verbatim|translate|format|标题|加粗|markdown|模板|大纲|分点|编号|(?:包含|保留|以|用|加上|写上|带上|加个|加一个|按).{0,8}(?:结论|总结)/i.test(request);
  if (explicitFormat && !negative) return text;
  // Fenced blocks keep their contents; quoted lines never match the heading anchors.
  const parts = text.split(/(```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$))/g);
  const body = parts.map((part, index) => index % 2 === 1 ? part : stripReplyHeadings(part)).join("");
  return body && body.trim() && body !== "**" ? body : text;
}
