import { basename } from "node:path";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { AssistantMessage, Model } from "@earendil-works/pi-ai";
import { getCurrentSystemPrompt, getCurrentTools, normalizeContext } from "@earendil-works/pi-ai/utils/transcript";
import { isContextOverflow } from "@earendil-works/pi-ai";
import { assistantErrorFromText } from "$lib/server/agent/core/runnerRetryState.js";
import { DEFAULT_TRANSIENT_RETRY_WINDOW_MS } from "$lib/server/agent/core/runnerModelRetry.js";
import { type RuntimeSettings } from "$lib/server/settings/index.js";
import { effectiveMcpServers } from "$lib/server/settings/openConnector.js";
import { stripTransientRuntimeNoticesFromMessages } from "$lib/server/agent/core/runtimeNotices.js";
import { type HostBashApprovalPrompt } from "$lib/server/hostBash/index.js";
import {
  resolveModelSelection,
  getCustomProviderById,
  getCustomModelRoles
} from "$lib/server/agent/routing/modelRouting.js";
import { hasPiProviderAuth } from "$lib/server/providers/piRuntime.js";
import { imagePayloadLimitError, prepareImageForModel } from "$lib/server/agent/imageRecognition/modelImageInput.js";
import { sanitizeMiniAppResultCard, type MiniAppResultCard } from "$lib/shared/miniappCard.js";
import { sanitizeA2uiSurface, type A2uiSurface } from "$lib/shared/a2ui/index.js";
import type { PromptMiniApp } from "$lib/server/agent/prompts/prompt.js";

/** Total budget for transport retries inside one native model generation. */
export const MODEL_TRANSIENT_RETRY_WINDOW_MS = DEFAULT_TRANSIENT_RETRY_WINDOW_MS;

/**
 * Retry policy for one native model generation.
 *
 * A transport failure that happens before any content reaches the user is
 * recoverable in place: the request is resent unchanged, no tool runs twice, and
 * the user sees one answer instead of an "opencode.ai timed out" error. This
 * applies to every parent generation — with or without tool results in the
 * current window — because completed tool results are exactly what a fresh
 * attempt-level retry would otherwise discard. The desktop app path keeps its
 * own deadline-based recovery (`invokeAppModelWithRetry`).
 */
export function modelStreamRetryConfig(input: { appRetry: boolean; origin: string | undefined }): {
  maxRetries?: number;
  retryTransientBeforeOutput?: boolean;
  transientRetryWindowMs?: number;
} {
  if (input.appRetry) return {};
  return {
    maxRetries: 5,
    retryTransientBeforeOutput: input.origin === "parent",
    transientRetryWindowMs: MODEL_TRANSIENT_RETRY_WINDOW_MS
  };
}

export function envVarForProvider(provider: string): string | null {
  switch (provider) {
    case "anthropic":
      return "ANTHROPIC_API_KEY";
    case "openai":
    case "openai-codex":
      return "OPENAI_API_KEY";
    case "google":
    case "google-antigravity":
    case "google-gemini-cli":
      return "GOOGLE_API_KEY";
    case "xai":
      return "XAI_API_KEY";
    case "groq":
      return "GROQ_API_KEY";
    case "cerebras":
      return "CEREBRAS_API_KEY";
    case "openrouter":
      return "OPENROUTER_API_KEY";
    case "mistral":
      return "MISTRAL_API_KEY";
    case "zai":
      return "ZAI_API_KEY";
    case "minimax":
    case "minimax-cn":
      return "MINIMAX_API_KEY";
    case "huggingface":
      return "HUGGINGFACE_API_KEY";
    default:
      return null;
  }
}

export function rewritePromptUserMessage(
  messages: AgentMessage[],
  userMessageIndex: number,
  persistedText: string
): AgentMessage[] {
  const target = messages[userMessageIndex] as AgentMessage & {
    role?: string;
    content?: Array<{ type?: string; text?: string }>;
  };
  if (!target || target.role !== "user") return messages;

  const content = Array.isArray(target.content) ? target.content : [];
  let replaced = false;
  const nextContent = content.map((part) => {
    if (!replaced && part.type === "text") {
      replaced = true;
      return { ...part, text: persistedText };
    }
    return part;
  });
  if (!replaced) {
    nextContent.unshift({ type: "text", text: persistedText });
  }

  const nextMessages = [...messages];
  nextMessages[userMessageIndex] = {
    ...target,
    content: nextContent
  } as AgentMessage;
  return nextMessages;
}

export function getMessageText(message: AgentMessage): string {
  const content = (message as { content?: unknown }).content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((part): part is { type?: unknown; text?: unknown } =>
      Boolean(part && typeof part === "object" && !Array.isArray(part))
    )
    .filter((part) => part.type === "text" && typeof part.text === "string")
    .map((part) => part.text as string)
    .join("\n");
}

export function rewritePromptUserMessageForPersistence(
  message: AgentMessage,
  modelMessage: string,
  persistedText: string
): AgentMessage {
  const row = message as AgentMessage & {
    role?: string;
    content?: string | Array<{ type?: unknown; text?: unknown }>;
  };
  if (row.role !== "user") return message;
  if (getMessageText(message).trim() !== modelMessage.trim()) return message;

  if (typeof row.content === "string") {
    return { ...row, content: persistedText } as AgentMessage;
  }

  const content = Array.isArray(row.content) ? row.content : [];
  let replaced = false;
  const nextContent = content.map((part) => {
    if (!replaced && part?.type === "text") {
      replaced = true;
      return { ...part, text: persistedText };
    }
    return part;
  });
  if (!replaced) {
    nextContent.unshift({ type: "text", text: persistedText });
  }
  return { ...row, content: nextContent } as AgentMessage;
}

export function createPersistedUserMessage(content: string, timestamp?: string | number): AgentMessage {
  const numericTimestamp = typeof timestamp === "number"
    ? timestamp
    : typeof timestamp === "string" && /^-?\d+(?:\.\d+)?$/.test(timestamp.trim())
      ? Number(timestamp)
      : Date.parse(String(timestamp ?? ""));
  const ms = Number.isFinite(numericTimestamp)
    ? Math.abs(numericTimestamp) < 1e12
      ? numericTimestamp * 1000
      : numericTimestamp
    : Date.now();
  return {
    role: "user",
    content: [{ type: "text", text: content }],
    timestamp: ms
  } as AgentMessage;
}

/**
 * Usage block for an assistant message that never came from a provider.
 *
 * pi-ai sizes every request through `clampMaxTokensToContext` ->
 * `estimateContextTokens` -> `calculateContextTokens(assistant.usage)`, and
 * that last function reads `usage.totalTokens` with no null guard (the
 * pi-agent-core copy of the same function has one). A single runtime-authored
 * assistant message without `usage` therefore throws
 * `Cannot read properties of undefined (reading 'totalTokens')` *before* the
 * HTTP request, identically for every candidate model, so the whole fallback
 * chain fails with no request ever sent.
 */
export function zeroAssistantUsage(): {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  totalTokens: number;
} {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };
}

/**
 * Repair an assistant message that reached the model context without a usage
 * block. History persisted before {@link zeroAssistantUsage} was applied at the
 * write sites does not heal itself — the message is re-read on every later turn
 * of that Session — so the shared context funnel normalizes on the way in.
 */
export function withAssistantContextUsage(message: AgentMessage): AgentMessage {
  const row = message as AgentMessage & { role?: string; usage?: unknown };
  if (row.role !== "assistant") return message;
  if (row.usage && typeof row.usage === "object") return message;
  return { ...(message as object), usage: zeroAssistantUsage() } as AgentMessage;
}

export function createAssistantErrorMessage(options: {
  text?: string;
  errorMessage: string;
  model: Model<any>;
}): AgentMessage {
  return {
    role: "assistant",
    content: [{ type: "text", text: options.text ?? "" }],
    api: options.model.api,
    provider: options.model.provider,
    model: options.model.id,
    usage: zeroAssistantUsage(),
    stopReason: "error",
    errorMessage: options.errorMessage,
    timestamp: Date.now()
  } as AgentMessage;
}

export function shouldHideFromModelContext(message: AgentMessage): boolean {
  const row = message as AgentMessage & { role?: string; stopReason?: string };
  return row.role === "assistant" && row.stopReason === "error" && getMessageText(message).trim().length === 0;
}

export function prepareMessagesForModelContext(messages: AgentMessage[]): AgentMessage[] {
  return stripTransientRuntimeNoticesFromMessages(messages)
    .filter((message) => !shouldHideFromModelContext(message))
    .map(withAssistantContextUsage);
}

export function formatPayloadReasoningSummary(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "reasoning: unavailable";

  const raw = payload as Record<string, unknown>;
  const reasoningEffort = typeof raw.reasoning_effort === "string"
    ? raw.reasoning_effort
    : undefined;
  const reasoningObject = raw.reasoning && typeof raw.reasoning === "object"
    ? raw.reasoning as Record<string, unknown>
    : undefined;
  const openRouterEffort = typeof reasoningObject?.effort === "string"
    ? reasoningObject.effort
    : undefined;
  const enableThinking = typeof raw.enable_thinking === "boolean"
    ? raw.enable_thinking
    : undefined;
  const chatTemplateKwargs = raw.chat_template_kwargs && typeof raw.chat_template_kwargs === "object"
    ? raw.chat_template_kwargs as Record<string, unknown>
    : undefined;
  const chatTemplateEnableThinking = typeof chatTemplateKwargs?.enable_thinking === "boolean"
    ? chatTemplateKwargs.enable_thinking
    : undefined;
  const thinkingObject = raw.thinking && typeof raw.thinking === "object"
    ? raw.thinking as Record<string, unknown>
    : undefined;
  const thinkingType = typeof thinkingObject?.type === "string"
    ? thinkingObject.type
    : undefined;
  const thinkingEnabled = typeof thinkingObject?.enabled === "boolean"
    ? thinkingObject.enabled
    : undefined;
  const thinkingLevel = typeof thinkingObject?.level === "string"
    ? thinkingObject.level
    : undefined;
  const thinkingBudget = typeof thinkingObject?.budgetTokens === "number"
    ? thinkingObject.budgetTokens
    : typeof thinkingObject?.budget_tokens === "number"
      ? thinkingObject.budget_tokens
      : undefined;

  const parts = [
    reasoningEffort ? `reasoning_effort=${reasoningEffort}` : null,
    openRouterEffort ? `reasoning.effort=${openRouterEffort}` : null,
    enableThinking !== undefined ? `enable_thinking=${String(enableThinking)}` : null,
    chatTemplateEnableThinking !== undefined
      ? `chat_template_kwargs.enable_thinking=${String(chatTemplateEnableThinking)}`
      : null,
    thinkingType ? `thinking.type=${thinkingType}` : null,
    thinkingEnabled !== undefined ? `thinking.enabled=${String(thinkingEnabled)}` : null,
    thinkingLevel ? `thinking.level=${thinkingLevel}` : null,
    thinkingBudget !== undefined ? `thinking.budget=${thinkingBudget}` : null
  ].filter(Boolean);

  return parts.length > 0 ? parts.join(", ") : "reasoning: none";
}

export function removeOrphanToolResultsFromContext(context: any): any {
  if (!context || typeof context !== "object" || !Array.isArray(context.messages)) return context;

  const messages: unknown[] = [];
  let pendingToolCalls = new Map<string, string>();
  let changed = false;

  const flushDanglingToolCalls = () => {
    if (pendingToolCalls.size === 0) return;
    for (const [toolCallId, toolName] of pendingToolCalls.entries()) {
      messages.push({
        role: "toolResult",
        toolCallId,
        toolName,
        content: [{ type: "text", text: "[Tool execution was interrupted before returning a result.]" }],
        isError: true,
        timestamp: Date.now()
      });
      changed = true;
    }
    pendingToolCalls = new Map();
  };

  for (const message of context.messages) {
    if (!message || typeof message !== "object" || Array.isArray(message)) {
      flushDanglingToolCalls();
      messages.push(message);
      continue;
    }

    const row = message as { role?: unknown; toolCallId?: unknown; content?: unknown };
    if (row.role === "toolResult") {
      const toolCallId = String(row.toolCallId ?? "");
      if (toolCallId && pendingToolCalls.has(toolCallId)) {
        messages.push(message);
        pendingToolCalls.delete(toolCallId);
      } else {
        changed = true;
      }
      continue;
    }

    flushDanglingToolCalls();
    messages.push(message);

    if (row.role === "assistant" && Array.isArray(row.content)) {
      pendingToolCalls = new Map(
        row.content
          .filter((part): part is { type?: unknown; id?: unknown; name?: unknown } =>
            Boolean(part && typeof part === "object" && !Array.isArray(part))
          )
          .filter((part) => part.type === "toolCall")
          .map((part) => [String(part.id ?? ""), String(part.name ?? "tool")] as [string, string])
          .filter(([id]) => Boolean(id))
      );
    } else {
      pendingToolCalls = new Map();
    }
  }

  flushDanglingToolCalls();

  // Strip trailing failed/aborted assistant turn so providers that reject
  // "Requests ending with a model turn are not supported" accept the next request.
  while (messages.length > 0) {
    const tail = messages[messages.length - 1] as { role?: unknown; stopReason?: unknown } | undefined;
    if (tail && tail.role === "assistant" && (tail.stopReason === "error" || tail.stopReason === "aborted")) {
      messages.pop();
      changed = true;
    } else {
      break;
    }
  }

  return !changed
    ? context
    : { ...context, messages };
}

export const DEFAULT_MAX_REQUEST_PAYLOAD_BYTES = 4 * 1024 * 1024;

function messageContainsImage(message: unknown): boolean {
  if (!message || typeof message !== "object") return false;
  const content = (message as { content?: unknown }).content;
  return Array.isArray(content) && content.some(
    (part) => Boolean(part && typeof part === "object" && (part as { type?: unknown }).type === "image")
  );
}

export function assertProviderPayloadSize(payload: unknown, maxBytes = DEFAULT_MAX_REQUEST_PAYLOAD_BYTES): void {
  if (Buffer.byteLength(JSON.stringify(payload) ?? "", "utf8") > maxBytes) {
    throw new Error("413 Request Entity Too Large: serialized model payload exceeds the local byte limit.");
  }
}

function replaceImagesWithPlaceholder(message: unknown, placeholder: string): unknown {
  if (!message || typeof message !== "object") return message;
  const row = message as { content?: unknown };
  if (!Array.isArray(row.content)) return message;
  let replaced = false;
  const nextContent = row.content.map((part) => {
    if (part && typeof part === "object" && (part as { type?: unknown }).type === "image") {
      replaced = true;
      return { type: "text", text: placeholder };
    }
    return part;
  });
  return replaced ? { ...row, content: nextContent } : message;
}

type ModelImagePart = Parameters<typeof prepareImageForModel>[0];

function currentInputIndex(messages: AgentMessage[]): number {
  return messages.findLastIndex((message) =>
    message?.role === "user" && stripTransientRuntimeNoticesFromMessages([message]).length > 0);
}

export function prepareCurrentInputImages<T extends { messages: AgentMessage[] }>(
  context: T,
  estimatedBytes: number,
  maxImageBytes: number,
  maxRequestBytes = DEFAULT_MAX_REQUEST_PAYLOAD_BYTES
): T {
  const currentTurn = currentInputIndex(context.messages);
  const message = context.messages[currentTurn];
  if (message?.role !== "user" || !Array.isArray(message.content)) return context;

  const images = message.content.filter((part): part is ModelImagePart => part.type === "image");
  if (!images.length) return context;
  const encodedImageBytes = images.reduce((total, image) => total + image.data.length, 0);
  // Reserve space for provider-specific JSON fields, tool wrappers, and escaping.
  const remainingEncodedBytes = Math.max(0, maxRequestBytes - 128 * 1024 - (estimatedBytes - encodedImageBytes));
  const largestFirst = images.toSorted((a, b) => b.data.length - a.data.length);
  const prepared = new Map<ModelImagePart, ModelImagePart>();
  let bytesToRecover = Math.max(0, encodedImageBytes - remainingEncodedBytes);

  for (const image of largestFirst) {
    const preferredBytes = bytesToRecover
      ? Math.min(maxImageBytes, Math.floor(Math.max(0, image.data.length - bytesToRecover) / 4) * 3)
      : maxImageBytes;
    const next = prepareImageForModel(image, maxImageBytes, preferredBytes);
    if (next !== image) prepared.set(image, next);
    bytesToRecover = Math.max(0, bytesToRecover - (image.data.length - next.data.length));
  }
  if (bytesToRecover > 0) throw imagePayloadLimitError();
  if (!prepared.size) return context;

  const messages = [...context.messages];
  messages[currentTurn] = {
    ...message,
    content: message.content.map((part) => part.type === "image" ? prepared.get(part) ?? part : part)
  };
  return { ...context, messages };
}

/** Trim historical images in the provider copy and retain the current turn's input. */
export function enforceContextPayloadByteBudget(
  context: any,
  maxBytes = DEFAULT_MAX_REQUEST_PAYLOAD_BYTES
): { context: any; strippedImageMessages: number; estimatedBytes: number } {
  if (!context || typeof context !== "object" || !Array.isArray(context.messages)) {
    return { context, strippedImageMessages: 0, estimatedBytes: 0 };
  }

  let estimatedBytes = Buffer.byteLength(JSON.stringify(context), "utf8");
  if (estimatedBytes <= maxBytes) return { context, strippedImageMessages: 0, estimatedBytes };

  const currentTurn = currentInputIndex(context.messages);
  const nextMessages = [...context.messages];
  let strippedImageMessages = 0;
  for (let index = 0; index < currentTurn && estimatedBytes > maxBytes; index += 1) {
    const message = nextMessages[index];
    if (!messageContainsImage(message)) continue;
    const replacement = replaceImagesWithPlaceholder(message, "[Historical image omitted to reduce request size.]");
    estimatedBytes -= Buffer.byteLength(JSON.stringify(message), "utf8") - Buffer.byteLength(JSON.stringify(replacement), "utf8");
    nextMessages[index] = replacement;
    strippedImageMessages += 1;
  }
  return {
    context: strippedImageMessages ? { ...context, messages: nextMessages } : context,
    strippedImageMessages,
    estimatedBytes
  };
}

export function injectExplicitSkillInvocationContext(
  inputText: string,
  skills: Array<{ name: string; scope: string; filePath: string; baseDir?: string; aliases?: string[] }>
): string {
  if (skills.length === 0) return inputText;
  let rendered = inputText;
  const missingReferences: string[] = [];

  for (const skill of skills) {
    const reference = `[$${skill.name}](${skill.filePath})`;
    const selectors = [skill.name, ...(skill.aliases ?? [])]
      .map((value) => value.trim())
      .filter(Boolean)
      .map((value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/[-_]/g, "[-_]"));
    const selector = selectors.length > 0
      ? new RegExp(`(^|\\s)(?:\\/|\\$|skill:|技能:)(${selectors.join("|")})(?=\\s|$)`, "i")
      : null;
    if (selector?.test(rendered)) {
      rendered = rendered.replace(selector, (_match, prefix: string) => `${prefix}${reference}`);
    } else {
      missingReferences.push(reference);
    }
  }

  return missingReferences.length > 0
    ? `${missingReferences.join(" ")} ${rendered}`.trim()
    : rendered;
}

export interface PromptRefreshKeyExtras {
  discoverableSkillNames?: readonly string[];
  miniApps?: readonly PromptMiniApp[];
}

export function buildPromptRefreshKey(
  settings: RuntimeSettings,
  channel: string,
  workspaceDir: string,
  extras?: PromptRefreshKeyExtras
): string {
  const botId = basename(workspaceDir);
  const instances = settings.channels?.[channel]?.instances ?? [];
  const activeInstance = instances.find((instance) => instance.id === botId);
  const discoverableSkillNames = extras?.discoverableSkillNames
    ? [...extras.discoverableSkillNames].sort((a, b) => a.localeCompare(b))
    : [];
  const miniApps = extras?.miniApps
    ? [...extras.miniApps]
        .map((app) => [app.id, app.name, app.description ?? "", [...app.toolNames]] as const)
        .sort((a, b) => a[0].localeCompare(b[0]))
    : [];
  return JSON.stringify({
    channel,
    botId,
    botAgentId: String(activeInstance?.agentId ?? "").trim(),
    botInstanceEnabled: activeInstance?.enabled !== false,
    timezone: settings.timezone,
    systemPrompt: settings.systemPrompt,
    disabledSkillPaths: settings.disabledSkillPaths,
    mcpServers: effectiveMcpServers(settings),
    discoverableSkillNames,
    miniApps
  });
}

export async function validateRuntimeSettings(settings: RuntimeSettings): Promise<string | null> {
  const selection = resolveModelSelection(settings, "text");
  if (selection.source === "custom") {
    const selected = getCustomProviderById(settings, selection.providerId);
    if (!selected) {
      return `AI settings error: active custom model provider '${selection.providerId}' is missing from provider settings.`;
    }
    if (!selected.baseUrl?.trim() || !selected.apiKey?.trim() || !selection.modelId) {
      return "AI settings error: active custom model requires baseUrl, apiKey, and a valid model.";
    }
    return null;
  }

  const configuredBuiltInProvider = settings.customProviders.find((provider) => provider.id === selection.model.provider);
  if (!await hasPiProviderAuth(selection.model.provider, configuredBuiltInProvider?.apiKey)) {
    const envVar = envVarForProvider(selection.model.provider);
    const hint = envVar ? `${envVar} or auth.json` : "auth.json";
    return `AI settings error: missing credentials for provider '${selection.model.provider}'. Configure ${hint}.`;
  }
  return null;
}

/**
 * Whether a provider error string means "the context no longer fits".
 *
 * Delegates to pi's `isContextOverflow`, which carries per-provider wording for
 * ~25 endpoints (DashScope's "Range of input length should be [1, X]", Kimi's
 * "exceeded model token limit", Groq's "reduce the length of the messages",
 * Cerebras' bodiless 400/413, …) plus an exclusion list so Bedrock throttling
 * ("Too many tokens, please wait") is not mistaken for overflow. The previous
 * hand-rolled substring list matched neither the provider-specific wording nor
 * that exclusion, and custom OpenAI-compatible endpoints are exactly where the
 * unusual wording shows up.
 */
const PAYLOAD_OVERFLOW_FALLBACK_PATTERN =
  /\b413\b|request entity too large|total tokens of image and text exceed/i;

export function isContextOverflowError(message: string): boolean {
  if (PAYLOAD_OVERFLOW_FALLBACK_PATTERN.test(String(message ?? ""))) return true;
  return isContextOverflow(assistantErrorFromText(message));
}

/**
 * Whether a completed assistant response indicates a *silent* overflow.
 *
 * Some endpoints never report the error: z.ai answers normally with
 * `usage.input` above the context window, and Xiaomi MiMo truncates the input to
 * fill the window and returns `stopReason: "length"` with zero output tokens.
 * Both surface as "the model suddenly answered something unrelated" rather than
 * a failure, so they need the usage-based check pi provides.
 */
export function isContextOverflowResponse(
  message: AgentMessage | undefined,
  contextWindow: number | undefined
): boolean {
  if (!message || !contextWindow) return false;
  if ((message as { role?: unknown }).role !== "assistant") return false;
  if (!(message as { usage?: unknown }).usage) return false;
  return isContextOverflow(message as unknown as AssistantMessage, contextWindow);
}

export function extractTextFromResult(result: unknown): string {
  if (typeof result === "string") return result;
  if (!result || typeof result !== "object") return JSON.stringify(result);
  const obj = result as { content?: Array<{ type?: string; text?: string }> };
  if (!Array.isArray(obj.content)) return JSON.stringify(result);
  const parts = obj.content
    .filter((item) => item.type === "text" && typeof item.text === "string")
    .map((item) => item.text as string);
  return parts.join("\n") || JSON.stringify(result);
}

/**
 * Byte cap for a diff carried into the transcript. A patch is bounded by the
 * edit that produced it, but "bounded by something we do not control" is not a
 * bound (pitfall #27) — and unlike a tool summary this is persisted into every
 * later read of the session's metadata.
 */
const MAX_ACTIVITY_DIFF_BYTES = 64 * 1024;

/** Unified patch a file-mutating tool produced, if any, capped for the transcript. */
export function extractToolDiff(result: unknown): string | undefined {
  if (!result || typeof result !== "object") return undefined;
  const details = (result as { details?: unknown }).details;
  if (!details || typeof details !== "object") return undefined;
  const diff = (details as { unifiedDiff?: unknown }).unifiedDiff;
  if (typeof diff !== "string" || !diff.trim()) return undefined;
  return Buffer.byteLength(diff, "utf8") > MAX_ACTIVITY_DIFF_BYTES
    ? undefined
    : diff;
}

export function extractHostBashApprovalPrompt(result: unknown): HostBashApprovalPrompt | undefined {
  if (!result || typeof result !== "object") return undefined;
  const details = (result as { details?: unknown }).details;
  if (!details || typeof details !== "object") return undefined;
  const prompt = (details as { hostBashApproval?: unknown }).hostBashApproval;
  if (!prompt || typeof prompt !== "object") return undefined;
  return prompt as HostBashApprovalPrompt;
}

/**
 * Extracts a sanitized Mini App shortcut card from a successful Mini App tool
 * result, accepting both direct `details` and persisted `molibotExecution.details`.
 */
export function extractMiniAppResultCard(isError: boolean, result: unknown): MiniAppResultCard | undefined {
  if (isError || !result || typeof result !== "object") return undefined;
  const outer = (result as { details?: unknown }).details;
  if (!outer || typeof outer !== "object") return undefined;
  const record = outer as Record<string, unknown>;
  const nested = record.molibotExecution && typeof record.molibotExecution === "object"
    ? (record.molibotExecution as { details?: unknown }).details
    : undefined;
  const details = record.card !== undefined
    ? record
    : nested && typeof nested === "object"
      ? nested as Record<string, unknown>
      : record;
  const appId = typeof details.appId === "string" ? details.appId.trim() : "";
  if (!appId) return undefined;
  return sanitizeMiniAppResultCard(details.card, appId) ?? undefined;
}

/**
 * Extracts a sanitized A2UI surface from a successful `render_ui` tool result,
 * accepting both direct `details` and persisted `molibotExecution.details`.
 */
export function extractA2uiSurface(isError: boolean, result: unknown): A2uiSurface | undefined {
  if (isError || !result || typeof result !== "object") return undefined;
  const outer = (result as { details?: unknown }).details;
  if (!outer || typeof outer !== "object") return undefined;
  const record = outer as Record<string, unknown>;
  const nested = record.molibotExecution && typeof record.molibotExecution === "object"
    ? (record.molibotExecution as { details?: unknown }).details
    : undefined;
  const details = record.a2uiSurface !== undefined
    ? record
    : nested && typeof nested === "object"
      ? nested as Record<string, unknown>
      : record;
  return sanitizeA2uiSurface(details.a2uiSurface) ?? undefined;
}

export function mapUnsupportedDeveloperRole(
  settings: RuntimeSettings,
  context: any,
): any {
  const shouldCheckCustom = resolveModelSelection(settings, "text").source === "custom";
  if (!shouldCheckCustom) return context;
  const roles = getCustomModelRoles(settings);
  if (roles.includes("developer")) return context;

  if (
    !context ||
    typeof context !== "object" ||
    !Array.isArray(context.messages)
  )
    return context;
  const developerInstructions: string[] = [];
  const mappedMessages = context.messages.filter((msg: any) => {
    if (!msg || typeof msg !== "object" || msg.role !== "developer") return true;
    const instruction = extractPlainTextContent(msg.content);
    if (instruction) developerInstructions.push(instruction);
    return false;
  });
  if (developerInstructions.length === 0) return context;

  const systemPrompt = [
    typeof context.systemPrompt === "string" ? context.systemPrompt.trim() : "",
    ...developerInstructions
  ].filter(Boolean).join("\n\n");

  return { ...context, systemPrompt, messages: mappedMessages };
}

export function extractPlainTextContent(content: unknown): string {
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => {
      if (!part || typeof part !== "object") return "";
      const text = (part as { text?: unknown }).text;
      return typeof text === "string" ? text.trim() : "";
    })
    .filter(Boolean)
    .join("\n")
    .trim();
}

export function moveAnthropicSystemMessagesToTopLevel(context: any): any {
  if (
    !context ||
    typeof context !== "object" ||
    !Array.isArray(context.messages)
  )
    return context;

  // Provider-native transcript messages already carry prompt and tool changes.
  if (!context.systemPrompt && !context.messages.some((message: any) =>
    message?.role === "developer"
  )) return context;

  const transcript = normalizeContext(context);
  const systemPrompt = getCurrentSystemPrompt(transcript.messages);
  const tools = getCurrentTools(transcript.messages);
  const developerBlocks = context.messages
    .filter((message: any) => message?.role === "developer")
    .map((message: any) => extractPlainTextContent(message.content))
    .filter(Boolean);
  return {
    ...context,
    systemPrompt: [systemPrompt, ...developerBlocks].filter(Boolean).join("\n\n"),
    tools,
    messages: context.messages.filter((message: any) => message?.role !== "system" && message?.role !== "developer")
  };
}
