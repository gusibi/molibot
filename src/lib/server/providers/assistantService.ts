import { Agent } from "@earendil-works/pi-agent-core";
import { getPiCatalogModels as getModels, streamWithPiRuntime } from "$lib/server/providers/piRuntime.js";
import { resolveApiKeyForModel, resolveModelSelection } from "$lib/server/agent/routing/modelRouting.js";
import { isKnownProvider, type CustomProviderConfig, type RuntimeSettings } from "$lib/server/settings/index.js";
import type { ConversationMessage } from "$lib/shared/types/message.js";
import type { AiUsageTracker } from "$lib/server/usage/tracker.js";
import type { ModelErrorTracker } from "$lib/server/usage/modelErrorTracker.js";
import {
  DEFAULT_AGENT_MAX_RETRY_DELAY_MS,
  resolvePreferredTransport
} from "$lib/server/agent/core/runtimeOptions.js";
import {
  callDirectCustomProvider
} from "$lib/server/providers/customProtocol.js";

interface ProviderReply {
  text: string;
  usage?: {
    input?: number;
    output?: number;
    cacheRead?: number;
    cacheWrite?: number;
    totalTokens?: number;
  };
  provider: string;
  model: string;
  api: string;
}

interface ProviderAttemptFailure {
  provider: string;
  providerName: string;
  model: string;
  status?: number;
  message: string;
  baseUrl?: string;
}

function redactBaseUrl(baseUrl: string): string {
  if (!baseUrl) return baseUrl;
  return baseUrl.replace(/\/\/([^/@]+)@/, "//***@");
}

function stringifyHistory(history: ConversationMessage[]): string {
  return history.map((m) => `${m.role.toUpperCase()}: ${m.content}`).join("\n");
}

function extractText(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object") return null;

  const v = value as Record<string, unknown>;
  if (typeof v.text === "string") return v.text;
  if (typeof v.content === "string") return v.content;

  if (Array.isArray(v.content)) {
    const parts = v.content
      .map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item === "object" && typeof (item as { text?: unknown }).text === "string") {
          return String((item as { text: unknown }).text);
        }
        return "";
      })
      .filter(Boolean);

    return parts.length > 0 ? parts.join("\n") : null;
  }

  return null;
}

function getProviderModel(provider: CustomProviderConfig): string {
  const modelIds = provider.models
    .filter((m) => Array.isArray(m.tags) ? m.tags.includes("text") : true)
    .map((m) => m.id)
    .filter(Boolean);
  const selected = provider.defaultModel?.trim();
  if (selected && modelIds.includes(selected)) return selected;
  return modelIds[0]?.trim() || "";
}

function buildProviderFailure(
  provider: CustomProviderConfig,
  model: string,
  message: string,
  status?: number
): ProviderAttemptFailure {
  return {
    provider: provider.id,
    providerName: provider.name || provider.id,
    model,
    status,
    message,
    baseUrl: provider.baseUrl?.trim() || undefined
  };
}

function formatProviderFailure(failure: ProviderAttemptFailure): string {
  const parts = [
    `provider=${failure.providerName} (${failure.provider})`,
    `model=${failure.model}`,
    failure.status ? `status=${failure.status}` : null,
    failure.baseUrl ? `baseUrl=${failure.baseUrl}` : null,
    `error=${failure.message}`
  ].filter(Boolean);
  return parts.join(", ");
}

function buildCustomProviderCandidates(settings: RuntimeSettings): CustomProviderConfig[] {
  const enabled = settings.customProviders.filter((provider) =>
    provider.enabled !== false &&
    !isKnownProvider(provider.id) &&
    provider.models.some((model) => Array.isArray(model.tags) ? model.tags.includes("text") : true)
  );
  const selected = enabled.find((provider) => provider.id === settings.defaultCustomProviderId);
  const primary = selected ?? enabled[0];
  if (!primary) return [];

  return [
    primary,
    ...enabled.filter((provider) => provider.id !== primary.id),
  ];
}

async function callCustomProviderTarget(
  provider: CustomProviderConfig,
  history: ConversationMessage[],
  settings: RuntimeSettings,
  memoryContext: string,
  sessionId?: string
): Promise<ProviderReply> {
  const model = getProviderModel(provider);
  if (!provider.baseUrl || !provider.apiKey || !model) {
    const message = `Custom provider '${provider.name}' requires baseUrl, apiKey and at least one model`;
    throw Object.assign(new Error(message), {
      providerFailure: buildProviderFailure(provider, model || "(missing)", message)
    });
  }

  try {
    return await callDirectCustomProvider(provider, model, history, settings, memoryContext, sessionId);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw Object.assign(new Error(message), {
      providerFailure: buildProviderFailure(
        provider,
        model,
        message,
        typeof (error as { status?: unknown }).status === "number" ? (error as { status: number }).status : undefined
      )
    });
  }
}

async function callCustomProvider(
  history: ConversationMessage[],
  settings: RuntimeSettings,
  memoryContext: string,
  sessionId?: string
): Promise<ProviderReply> {
  const providers = buildCustomProviderCandidates(settings);
  if (providers.length === 0) {
    throw new Error("No custom provider configured");
  }

  const failures: ProviderAttemptFailure[] = [];
  for (const provider of providers) {
    try {
      return await callCustomProviderTarget(provider, history, settings, memoryContext, sessionId);
    } catch (error) {
      const failure = (error as { providerFailure?: ProviderAttemptFailure }).providerFailure;
      failures.push(
        failure ??
          buildProviderFailure(
            provider,
            getProviderModel(provider) || "(unknown)",
            error instanceof Error ? error.message : String(error)
          )
      );
    }
  }

  throw new Error(
    `All custom provider attempts failed. ${failures.map(formatProviderFailure).join(" | ")}`
  );
}

function pickDefaultCustomProvider(settings: RuntimeSettings): CustomProviderConfig | null {
  if (settings.customProviders.length === 0) return null;
  const selected = settings.customProviders.find((p) => p.id === settings.defaultCustomProviderId);
  return selected ?? settings.customProviders[0] ?? null;
}

async function callPiMono(
  history: ConversationMessage[],
  input: string,
  settings: RuntimeSettings,
  memoryContext: string,
  sessionId?: string,
  piStreamFn: typeof streamWithPiRuntime = streamWithPiRuntime
): Promise<ProviderReply> {
  const selection = resolveModelSelection(settings, "text");
  const model = selection.source === "pi"
    ? selection.model
    : (getModels(settings.piModelProvider).find((m) => m.id === settings.piModelName)
      ?? getModels(settings.piModelProvider)[0]);
  if (!model) {
    throw new Error(`No models available for provider '${settings.piModelProvider}'`);
  }

  const agent = new Agent({
    sessionId,
    initialState: {
      systemPrompt: settings.systemPrompt,
      model
    },
    transport: resolvePreferredTransport(model),
    maxRetryDelayMs: DEFAULT_AGENT_MAX_RETRY_DELAY_MS,
    getApiKey: async () => await resolveApiKeyForModel(model, settings),
    // See runner.ts: pi 0.82 renamed this option to `streamFn`; the old name is
    // silently ignored and falls back to pi's built-in stream.
    streamFn: piStreamFn
  });

  let streamed = "";
  agent.subscribe((event: unknown) => {
    if (!event || typeof event !== "object") return;
    const obj = event as Record<string, unknown>;
    if (obj.type !== "message_update") return;

    const maybeAssistant = obj.assistantMessageEvent;
    if (!maybeAssistant || typeof maybeAssistant !== "object") return;
    const delta = (maybeAssistant as { delta?: unknown }).delta;
    if (typeof delta === "string") streamed += delta;
  });

  const transcript = stringifyHistory(history);
  const prompt = [
    memoryContext.trim() ? `Relevant memory:\n${memoryContext.trim()}\n` : "",
    "Conversation history:",
    transcript || "(empty)",
    "",
    "Latest user message:",
    input
  ].join("\n");

  const result = await agent.prompt(prompt);
  const stateMessages = agent.state.messages as Array<{
    role?: string;
    api?: string;
    provider?: string;
    model?: string;
    stopReason?: string;
    errorMessage?: string;
    usage?: {
      input?: number;
      output?: number;
      cacheRead?: number;
      cacheWrite?: number;
      totalTokens?: number;
    };
    content?: Array<{ type?: string; text?: string }>;
  }>;
  const lastAssistant = [...stateMessages].reverse().find((msg) => msg.role === "assistant");

  const direct = extractText(result) ?? extractText(lastAssistant);
  if (direct && direct.trim().length > 0) {
    return {
      text: direct.trim(),
      provider: lastAssistant?.provider ?? model.provider,
      model: lastAssistant?.model ?? model.id,
      api: lastAssistant?.api ?? model.api,
      usage: lastAssistant?.usage
    };
  }

  if (streamed.trim().length > 0) {
    return {
      text: streamed.trim(),
      provider: lastAssistant?.provider ?? model.provider,
      model: lastAssistant?.model ?? model.id,
      api: lastAssistant?.api ?? model.api,
      usage: lastAssistant?.usage
    };
  }

  if (lastAssistant?.stopReason === "error" && lastAssistant.errorMessage?.trim()) {
    throw new Error(lastAssistant.errorMessage.trim());
  }

  throw new Error("pi-mono returned empty assistant response");
}

// Derive a settings snapshot that forces one reply onto a specific model, given
// a `pi|provider|model` or `custom|id|model` key (the format used by
// modelRouting / buildModelOptions). Empty/unknown key = use the main model.
export function overrideSettingsForModelKey(settings: RuntimeSettings, modelKey?: string): RuntimeSettings {
  const key = String(modelKey ?? "").trim();
  if (!key) return settings;
  const separator = key.indexOf("|");
  const kind = key.slice(0, separator);
  const rest = key.slice(separator + 1);
  const providerSep = rest.indexOf("|");
  if (separator < 0 || providerSep < 0) return settings;
  const provider = rest.slice(0, providerSep);
  const model = rest.slice(providerSep + 1);
  if (!provider || !model) return settings;
  if (kind === "pi") {
    return {
      ...settings,
      providerMode: "pi",
      piModelProvider: provider as RuntimeSettings["piModelProvider"],
      piModelName: model,
      modelRouting: { ...settings.modelRouting, textModelKey: key }
    };
  }
  if (kind === "custom") {
    return {
      ...settings,
      providerMode: "custom",
      defaultCustomProviderId: provider,
      customProviders: settings.customProviders.map((entry) => entry.id === provider ? { ...entry, defaultModel: model } : entry),
      modelRouting: { ...settings.modelRouting, textModelKey: key }
    };
  }
  return settings;
}

export interface AssistantReplyMeta {
  provider: string;
  model: string;
  api: string;
  usage?: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    totalTokens: number;
  };
}

export interface AssistantReplyResult extends AssistantReplyMeta {
  text: string;
}

export class AssistantService {
  private readonly piStreamFn: typeof streamWithPiRuntime;

  constructor(
    private readonly getSettings: () => RuntimeSettings,
    private readonly usageTracker?: AiUsageTracker,
    private readonly modelErrorTracker?: ModelErrorTracker,
    options?: { piStreamFn?: typeof streamWithPiRuntime }
  ) {
    this.piStreamFn = options?.piStreamFn ?? streamWithPiRuntime;
  }

  async replyWithMeta(
    history: ConversationMessage[],
    input: string,
    memoryContext = "",
    options: { modelKey?: string; sessionId?: string } = {}
  ): Promise<AssistantReplyResult> {
    let capturedMeta: AssistantReplyMeta | undefined;
    const text = await this.reply(history, input, memoryContext, {
      ...options,
      onReplyMeta: (meta) => {
        capturedMeta = meta;
      }
    });
    return {
      text,
      provider: capturedMeta?.provider ?? "",
      model: capturedMeta?.model ?? "",
      api: capturedMeta?.api ?? "",
      ...(capturedMeta?.usage ? { usage: capturedMeta.usage } : {})
    };
  }

  async reply(
    history: ConversationMessage[],
    input: string,
    memoryContext = "",
    options: { modelKey?: string; sessionId?: string; onReplyMeta?: (meta: AssistantReplyMeta) => void } = {}
  ): Promise<string> {
    const baseSettings = this.getSettings();
    const effectiveModelKey = options.modelKey?.trim() || baseSettings.modelRouting?.textModelKey?.trim() || undefined;
    const settings = overrideSettingsForModelKey(baseSettings, effectiveModelKey);
    let reply: ProviderReply;
    try {
      if (settings.providerMode === "custom") {
        reply = await callCustomProvider(history, settings, memoryContext, options.sessionId);
      } else {
        reply = await callPiMono(history, input, settings, memoryContext, options.sessionId, this.piStreamFn);
      }
    } catch (error) {
      const failure = (error as { providerFailure?: ProviderAttemptFailure }).providerFailure;
      this.modelErrorTracker?.record({
        source: "assistant",
        channel: "web",
        botId: "web",
        chatId: "web",
        provider: failure?.provider ?? (settings.providerMode === "custom" ? "custom" : settings.piModelProvider),
        model: failure?.model ?? (settings.providerMode === "custom" ? "(unknown)" : settings.piModelName),
        api: settings.providerMode === "custom" ? "openai-completions" : "pi-mono",
        route: "text",
        kind: "request_error",
        message: error instanceof Error ? error.message : String(error),
        baseUrl: failure?.baseUrl ? redactBaseUrl(failure.baseUrl) : undefined,
        recovered: false,
        fallbackUsed: false
      });
      throw error;
    }

    if (this.usageTracker && reply.usage) {
      this.usageTracker.record({
        channel: "web",
        botId: "web",
        provider: reply.provider,
        model: reply.model,
        api: reply.api,
        inputTokens: reply.usage.input,
        outputTokens: reply.usage.output,
        cacheReadTokens: reply.usage.cacheRead,
        cacheWriteTokens: reply.usage.cacheWrite,
        totalTokens: reply.usage.totalTokens
      });
    }

    const inputTokens = reply.usage?.input ?? 0;
    const outputTokens = reply.usage?.output ?? 0;
    const cacheReadTokens = reply.usage?.cacheRead ?? 0;
    const cacheWriteTokens = reply.usage?.cacheWrite ?? 0;
    const totalTokens = reply.usage?.totalTokens ?? (inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens);
    options.onReplyMeta?.({
      provider: reply.provider,
      model: reply.model,
      api: reply.api,
      ...(reply.usage ? {
        usage: { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, totalTokens }
      } : {})
    });

    return reply.text;
  }
}
