import type { OutboxErrorDisposition } from "$lib/server/channels/shared/outbox.js";

function errorStatus(error: unknown): number | undefined {
  if (!error || typeof error !== "object") return undefined;
  const value = error as {
    status?: unknown;
    statusCode?: unknown;
    response?: { status?: unknown; statusCode?: unknown };
  };
  for (const candidate of [value.response?.status, value.status, value.response?.statusCode, value.statusCode]) {
    if (typeof candidate === "number" && Number.isFinite(candidate)) return candidate;
  }
  return undefined;
}

function errorCode(error: unknown): string | number | undefined {
  if (!error || typeof error !== "object") return undefined;
  const value = error as {
    code?: unknown;
    data?: { code?: unknown };
    response?: { data?: { code?: unknown } };
  };
  for (const candidate of [value.response?.data?.code, value.data?.code, value.code]) {
    if (typeof candidate === "number" || (typeof candidate === "string" && candidate.trim())) return candidate;
  }
  return undefined;
}

/**
 * Classify Feishu transport failures so the outbox can retry safely:
 * - retryable: rate limits, transient server errors, and explicit client hints
 * - permanent: auth/permission/chat/validation failures that will not heal with retry
 * - unknown: the request may have reached Feishu, so it must never be resent blindly
 */
export function classifyFeishuOutboxError(error: unknown): OutboxErrorDisposition {
  if (error && typeof error === "object" && (error as { uncertain?: unknown }).uncertain === true) return "unknown";
  const message = error instanceof Error ? error.message : String(error ?? "");
  const status = errorStatus(error);
  const code = errorCode(error);
  const codeText = typeof code === "number" ? String(code) : String(code ?? "");

  // Feishu OpenAPI frequency limit code 99991400 and HTTP 429.
  if (status === 429 || codeText === "99991400"
    || /too many requests|rate.?limit|frequency limit|请求过于频繁|频率限制|频控/i.test(message)) {
    return "retryable";
  }
  if (/Feishu client is not running|invalid\s+(?:access\s+)?token|unauthorized|forbidden|access denied|permission denied|chat.*not.*found|bot.*not.*in|not in (?:chat|group)|invalid.*chat|无权限|不在(?:群|会话)|会话不存在/i.test(message)) {
    return "permanent";
  }
  if (codeText === "99991663" || codeText === "99991668") return "permanent";
  if (status !== undefined) {
    if (status >= 400 && status < 500 && status !== 408) return "permanent";
    if (status >= 500) return "retryable";
  }
  if (/timeout|timed out|econnreset|econnaborted|socket hang up|fetch failed|network error|aborted|epipe|etimedout/i.test(message)) {
    return "unknown";
  }
  return "retryable";
}
