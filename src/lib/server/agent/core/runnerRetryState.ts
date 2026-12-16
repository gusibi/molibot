import type { AssistantMessage } from "@earendil-works/pi-ai";
import { isRetryableAssistantError } from "@earendil-works/pi-ai";

/**
 * Wrap a bare error string as the failed assistant message pi's classifiers
 * expect. Both `isRetryableAssistantError` and `isContextOverflow` only read
 * `stopReason`/`errorMessage`/`usage` on the error path, but the usage block is
 * filled in so the silent-overflow branch cannot read `undefined`.
 */
export function assistantErrorFromText(message: string): AssistantMessage {
  return {
    role: "assistant",
    content: [],
    stopReason: "error",
    errorMessage: message,
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }
  } as unknown as AssistantMessage;
}

/**
 * Account-level exhaustion, checked before anything else.
 *
 * These arrive as 429s and used to match the bare `quota` substring below, so a
 * drained subscription burned the whole retry budget (and, through
 * `generateSummaryWithRetry`, delayed compaction) before failing anyway. pi
 * carries the same exclusion list in `isRetryableAssistantError`, but it cannot
 * be reused directly: pi returns a plain `false` for both "not transient" and
 * "never retry", and only the latter must also suppress model fallback.
 */
const NON_RETRYABLE_PATTERN =
  /insufficient_quota|quota exceeded|out of budget|billing|usage limit reached|available balance|insufficient balance|model_not_found|unknown provider for model|unknown model|api_key_expired|auth_unavailable|authentication_error|permission_error|invalid.*(?:api.?key|token)|request entity too large|\b(?:401|402|403|413)\b/i;

/**
 * Transient signals pi's pattern list does not carry, kept from the original
 * hand-rolled matcher: `ECONNRESET`, bare "connection reset", the generic
 * "temporarily unavailable" wording, and any bare 5xx status in the text.
 */
const EXTRA_RETRYABLE_PATTERN = /econnreset|connection reset|temporarily unavailable|\b5\d\d\b/i;

const FIRST_TOKEN_TIMEOUT_PATTERN = /no response within \d+s before the first token|model stream timed out/i;

export function isFirstTokenTimeoutError(message: string): boolean {
  return Boolean(message) && FIRST_TOKEN_TIMEOUT_PATTERN.test(message);
}

/**
 * Classify a provider error string for retry.
 *
 * The transient half is delegated to pi's `isRetryableAssistantError`, which
 * tracks provider-specific transport wording (`upstream connect`, `fetch
 * failed`, `stream ended before message_stop`, WebSocket closes, gRPC
 * `ResourceExhausted`, …) that this project would otherwise have to chase on
 * its own.
 */
export function isRetryableModelError(message: string): boolean {
  if (!message) return false;
  if (NON_RETRYABLE_PATTERN.test(message)) return false;
  if (isRetryableAssistantError(assistantErrorFromText(message))) return true;
  return EXTRA_RETRYABLE_PATTERN.test(message);
}

export function isRetryableModelRequestError(error: string): boolean {
  if (/\b(?:400|401|402|403|404|413|422)\b|request entity too large|model_not_found|unknown provider for model|api_key_expired|auth_unavailable|unauthori[sz]ed|insufficient|quota exceeded|billing|usage limit|available balance|abort|cancel/i.test(error)) return false;
  return isRetryableModelError(error) || /terminated|econnrefused|enetunreach|ehostunreach|etimedout|eai_again|enotfound/i.test(error);
}

/**
 * Provider-wide capacity exhaustion (all credentials cooling down, an overloaded
 * cell). Retrying the same candidate a second later cannot succeed while the
 * cooldown window is open; fail over to another candidate when one exists.
 */
const CAPACITY_PATTERN = /prefill_cap_refused|model_cooldown|at capacity|overloaded|server (?:is )?busy|\b429\b/i;

export function isProviderCapacityError(message: string): boolean {
  return Boolean(message) && !NON_RETRYABLE_PATTERN.test(message) && CAPACITY_PATTERN.test(message);
}

/**
 * Retry cadence for one candidate: honor the provider's own hint
 * (`reset_seconds`, `retry after 30 s`, `Retry-After: 30`) instead of hammering
 * a cooling-down credential every second until the failure budget is spent.
 * The delay is clamped so one transient stall cannot freeze the run.
 */
const RETRY_HINT_PATTERNS = [
  /reset_seconds["']?\s*[:=]\s*(\d+(?:\.\d+)?)/i,
  /retry[-_ ]?after["']?\s*[:=]\s*(\d+(?:\.\d+)?)/i,
  /retry shortly\s*\(?after\s+(\d+(?:\.\d+)?)\s*s/i,
  /\(after\s+(\d+(?:\.\d+)?)\s*s\)/i
];

export function modelRetryDelayMs(message: string, fallbackMs = 1000, maxMs = 30_000): number {
  for (const pattern of RETRY_HINT_PATTERNS) {
    const match = String(message ?? "").match(pattern);
    const seconds = match ? Number(match[1]) : NaN;
    if (Number.isFinite(seconds) && seconds > 0) return Math.min(maxMs, Math.max(fallbackMs, Math.round(seconds * 1000)));
  }
  return fallbackMs;
}

export type PromptAttemptDecision =
  | { kind: "success" }
  | { kind: "aborted" }
  | { kind: "retryable_error"; message: string }
  | { kind: "terminal_error"; message: string }
  | { kind: "retry_empty" }
  | { kind: "terminal_empty" };

export function resolvePromptAttemptDecision(input: {
  stopReason?: "stop" | "aborted" | "error" | "waiting_for_approval";
  errorMessage?: string;
  finalText: string;
  attemptCount: number;
  maxEmptyRetries: number;
  maxModelRetries: number;
  /** A terminal tool produced the user-facing structured result (for example a Plan proposal). */
  completedWithoutText?: boolean;
  /**
   * Whether the failed attempt already executed tool steps. Retrying re-runs the
   * whole attempt from scratch, so if tools ran we must NOT retry — re-execution
   * would repeat non-idempotent side effects (sent messages, written files).
   * Such an error is treated as terminal even when otherwise retryable.
   */
  attemptExecutedTools?: boolean;
}): PromptAttemptDecision {
  if (input.stopReason === "aborted") {
    return { kind: "aborted" };
  }

  // A terminal tool already produced the user-facing structured result (for
  // example a Plan proposal): the attempt reads as done even when a later round
  // errored, so re-running it on another model cannot duplicate the receipt.
  if (input.completedWithoutText) {
    return { kind: "success" };
  }

  const normalizedError =
    input.stopReason === "error"
      ? (input.errorMessage?.trim() || "Model request failed without an explicit error message.")
      : "";

  // An error response is authoritative: whatever finalText is present is a
  // partial stream or a stale-window artifact, never a completed answer.
  // Classifying it as success used to end model failover on the first bad
  // candidate while delivering a previous turn's text to the user.
  if (normalizedError) {
    const canRetry =
      input.attemptCount < input.maxModelRetries &&
      isRetryableModelError(normalizedError) &&
      !input.attemptExecutedTools;
    return canRetry
      ? { kind: "retryable_error", message: normalizedError }
      : { kind: "terminal_error", message: normalizedError };
  }

  if (input.finalText.trim()) {
    return { kind: "success" };
  }

  return input.attemptCount < input.maxEmptyRetries
    ? { kind: "retry_empty" }
    : { kind: "terminal_empty" };
}

export function shouldEmitFinalRunnerError(errorMessage: string | undefined, finalText: string): boolean {
  return Boolean(errorMessage && !finalText.trim());
}

/**
 * Whether an errored tool result should count against the tool-failure budget.
 * A call the runtime deliberately blocked because the tool-CALL budget was hit
 * is a budget signal, not a tool failure — counting it would cascade into the
 * tool-FAILURE budget and trigger a hard abort, bypassing the graceful no-tool
 * continuation that returns the best partial answer.
 */
export function shouldCountToolResultAsFailure(isError: boolean, budgetBlocked: boolean): boolean {
  return isError && !budgetBlocked;
}

/**
 * Detects a Mini App completion receipt written as prose when the attempt ran
 * no tools. The runner uses this only under the zero-tool gate, so retrying can
 * never duplicate a file write or installation side effect.
 */
export function describesUnexecutedMiniAppChange(finalText: string): boolean {
  const text = String(finalText ?? "").replace(/\s+/g, " ").trim();
  if (!text) return false;
  const namesMiniApp = /mini\s*app|miniapp|小程序|miniapps[\\/]+apps|manifest\.json/i.test(text);
  const claimsCompletion =
    /(?:已(?:经)?|成功|完成).{0,24}(?:安装|更新|写入|替换|修改)/i.test(text) ||
    /(?:安装|更新|写入|替换|修改).{0,16}(?:完成|成功)/i.test(text) ||
    /我.{0,16}(?:安装|更新|写入|替换|修改)了/i.test(text);
  const reportsBlocker = /(?:没有|并未|未能|尚未|无法|不能).{0,16}(?:安装|更新|写入|替换|修改|完成)/i.test(text);
  return namesMiniApp && claimsCompletion && !reportsBlocker;
}

export interface FileMutationReceipt {
  rootKind: "project" | "scratch";
  action: "created" | "modified";
  relativePath: string;
}

export interface FileOutputReceipt {
  rootKind: "project" | "scratch";
  action: "created" | "modified" | "generated";
  relativePath: string;
}

/** Extract a successful file result emitted by any built-in producer. */
export function getFileOutputReceipt(isError: boolean, result: unknown): FileOutputReceipt | null {
  if (isError || !result || typeof result !== "object") return null;
  const details = (result as { details?: unknown }).details;
  if (!details || typeof details !== "object") return null;
  const receipt = details as Record<string, unknown>;
  const rootKind = receipt.rootKind;
  const action = receipt.action;
  const relativePath = typeof receipt.relativePath === "string" ? receipt.relativePath.trim() : "";
  if ((rootKind !== "project" && rootKind !== "scratch") ||
      (action !== "created" && action !== "modified" && action !== "generated") ||
      !relativePath) return null;
  return { rootKind, action, relativePath };
}

/** Extract the machine-owned receipt emitted by a successful write/edit call. */
export function getFileMutationReceipt(
  toolName: string,
  isError: boolean,
  result: unknown
): FileMutationReceipt | null {
  if (toolName !== "write" && toolName !== "edit") return null;
  const receipt = getFileOutputReceipt(isError, result);
  if (!receipt || receipt.action === "generated") return null;
  return {
    rootKind: receipt.rootKind,
    action: receipt.action,
    relativePath: receipt.relativePath
  };
}

export function isProjectFileMutationReceipt(toolName: string, isError: boolean, result: unknown): boolean {
  return getFileMutationReceipt(toolName, isError, result)?.rootKind === "project";
}

const temporaryPath = /(?:^|[\s`'"(到至])(?:\/private)?\/tmp\//m;

/**
 * Detect strong first-person/runtime completion claims, not suggestions or an
 * honest report that a file is still unchanged.
 */
function claimsFileChange(clause: string, hasTemporaryTarget: boolean): boolean {
  const text = clause.replace(/https?:\/\/\S+/gi, "").trim();
  if (/(?:此前|之前|上次|昨天|上一轮|先前|previously|yesterday)/i.test(text) && !/本轮|这次|刚刚|now\b/i.test(text)) return false;
  if (/(?:尚未|没有|并未|未能|无法|未曾|还没)(?:成功)?(?:修改|更新|写入|保存|创建|新增|生成|落盘)/.test(text)) return false;
  if ((temporaryPath.test(text) || /临时文件|临时目录/.test(text)) && !/项目|仓库|\bproject\b/i.test(text)) return false;
  // A format-only description can refer to the temporary copy named later.
  if (hasTemporaryTarget && /保存为\s*(?:markdown|md|txt|pdf)\s*文件$/i.test(text) && !/项目|仓库|目录|路径/.test(text)) return false;
  if (!/文件|目录|文档|路径|diff --git|\b(?:files?|directory|document|path)\b|[^\s`'"<>]\.[a-z][a-z0-9]{0,11}\b/i.test(text)) return false;
  return /(?:已(?:经)?|成功|完成).{0,24}(?:修改|更新|写入|保存|创建|新增|生成|落盘)/.test(text) ||
    /(?:修改|更新|写入|保存|创建|新增|生成|落盘).{0,16}(?:完成|成功)/.test(text) ||
    /\bI(?:'ve| have)?\s+(?:updated|modified|edited|saved|created|wrote|written)\b/i.test(text) ||
    /\b(?:files?|changes?|content)\s+(?:has|have|was|were)\s+(?:been\s+)?(?:updated|modified|edited|saved|created|written)\b/i.test(text);
}

function checkFileClaims(text: string, replacement: string): { text: string; corrected: boolean } {
  const temporary = temporaryPath.test(text);
  let corrected = false;
  // Match the action and its object locally. Keep adjacent explanations and decisions intact.
  const result = text.split(/(^```[^\n]*\n[\s\S]*?^```[ \t]*$|[，。！？；\n]|[.!?;,](?=\s|$))/mu).map(clause => {
    if (clause.startsWith("```")) return clause;
    if (!claimsFileChange(clause, temporary)) return clause;
    corrected = true;
    const target = clause.match(/([\w./@-]{1,256}\.[a-z][a-z0-9]{0,11})\b/i)?.[1];
    const note = target ? `${replacement} (\`${target}\`)` : replacement;
    return clause.replace(/\S.*$/u, () => note);
  }).join("");
  if (!corrected) return { text, corrected };
  // Suppress fabricated git output, while preserving ordinary code examples.
  const cleaned = result.replace(/^```diff[^\n]*\n[\s\S]*?^```[ \t]*$/gm,
    block => /^diff --git /m.test(block) ? "" : block);
  return { text: cleaned.trim(), corrected };
}

export function describesProjectFileMutationClaim(finalText: string): boolean {
  return checkFileClaims(finalText, "").corrected;
}

export function verifyProjectFileMutationClaim(input: {
  finalText: string;
  userMessage: string;
  successfulMutationCount: number;
}): { text: string; corrected: boolean } {
  if (input.successfulMutationCount > 0) return { text: input.finalText, corrected: false };
  return checkFileClaims(input.finalText, /[\u3400-\u9fff]/u.test(input.userMessage)
    ? "本轮没有成功的文件写入回执，无法确认这项文件改动"
    : "This file change could not be verified from this run’s write receipts");
}

/**
 * A successful install is the only tool result that proves the live Mini App
 * tree changed. File writes can target a scratch build and validate/inspect are
 * deliberately non-mutating, so merely observing "some tool" is not enough.
 */
export function isMiniAppInstallReceipt(
  toolName: string,
  isError: boolean,
  result: unknown
): boolean {
  if (toolName !== "miniAppManage" || isError || !result || typeof result !== "object") return false;
  const details = (result as { details?: unknown }).details;
  if (!details || typeof details !== "object") return false;
  const receipt = details as Record<string, unknown>;
  return receipt.action === "install" &&
    typeof receipt.appId === "string" && receipt.appId.length > 0 &&
    typeof receipt.version === "string" && receipt.version.length > 0 &&
    typeof receipt.manifestHash === "string" && receipt.manifestHash.length > 0;
}

/** How many identical failures in a row earn a corrective runtime notice. */
export const REPEATED_TOOL_FAILURE_NOTICE_THRESHOLD = 3;

/**
 * Signature for "the same tool failed the same way again".
 *
 * Error bodies carry the offending path, so an exact-string compare would treat
 * three `ls` calls on three different `~/...` paths as three unrelated
 * failures. Digits, quoted fragments and anything path-shaped are folded away
 * so the signature describes the *class* of failure, which is what the model
 * needs to be told about.
 */
export function toolFailureSignature(toolName: string, errorText: string): string {
  const normalized = String(errorText ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
    .replace(/[~$]?[\w.@%+-]*\/[\w./@%+-]*/g, "<path>")
    .replace(/\d+/g, "<n>")
    .slice(0, 160);
  return `${toolName}::${normalized}`;
}

/**
 * Track consecutive identical failures. Any success, or a failure of a
 * different class, resets the streak — we only want to interrupt a model that
 * is genuinely stuck in a loop, not one that is making progress with the odd
 * error along the way.
 */
export function trackRepeatedToolFailure(
  previous: { signature: string; count: number } | undefined,
  next: { signature: string } | undefined
): { signature: string; count: number } | undefined {
  if (!next) return undefined;
  if (previous?.signature === next.signature) {
    return { signature: next.signature, count: previous.count + 1 };
  }
  return { signature: next.signature, count: 1 };
}

export type FinalErrorActionKind = "none" | "preserve_partial" | "generic";

/**
 * Decide how to surface a run that ended with an error.
 * - `none`: no error, or a real final answer was already delivered — leave the message.
 * - `preserve_partial`: a streamed partial answer is visible — keep it, append a short
 *   error note instead of replacing it with a generic message (which loses the partial).
 * - `generic`: nothing was shown to the user — the generic fallback message is acceptable.
 */
export function resolveFinalErrorAction(input: {
  errorMessage: string | undefined;
  finalText: string;
  streamedPartial: string;
}): { kind: FinalErrorActionKind } {
  if (!input.errorMessage || input.finalText.trim()) {
    return { kind: "none" };
  }
  return { kind: input.streamedPartial.trim() ? "preserve_partial" : "generic" };
}

export function finalErrorUserMessage(input: { aborted: boolean; errorMessage?: string; userText: string }): string {
  const chinese = /[\u3400-\u9fff]/.test(input.userText);
  if (input.aborted) return chinese
    ? "本次回复已中止，尚未完成。可以重新发送消息重试。"
    : "This reply was interrupted before completion. Send the message again to retry.";
  return chinese ? `本次回复失败：${input.errorMessage || "未知错误"}`
    : `This reply failed: ${input.errorMessage || "Unknown error"}`;
}
