import type { Model } from "@earendil-works/pi-ai";
import { getPiCatalogModels } from "$lib/server/providers/piRuntime.js";
import {
  DEFAULT_THINKING_LEVEL_MAP,
  withDefaultThinkingLevels
} from "$lib/server/providers/modelThinking.js";
import { resolveModelOutputTokens } from "$lib/server/providers/modelRegistry.js";
import { modelFetch } from "$lib/server/providers/modelFetch.js";
import { isKnownProvider } from "$lib/server/settings/schema.js";
import type { ProviderModelConfig } from "$lib/server/settings/schema.js";
import type {
  DesktopDiscoveredModelItem,
  DesktopProviderModelTag
} from "$lib/shared/desktop.js";

export type BuiltinChatApi =
  | "anthropic-messages"
  | "google-generative-ai"
  | "openai-completions"
  | "openai-responses";

type OpencodeProviderId = "opencode" | "opencode-go";

const OPENCODE_LIVE_ENDPOINTS: Record<OpencodeProviderId, string> = {
  "opencode-go": "https://opencode.ai/inference/go/v1/models",
  opencode: "https://opencode.ai/inference/v1/models"
};

const OPENCODE_BASE_URLS: Record<OpencodeProviderId, Record<BuiltinChatApi, string>> = {
  "opencode-go": {
    "anthropic-messages": "https://opencode.ai/inference/go/anthropic",
    "google-generative-ai": "https://opencode.ai/inference/go/google/v1beta",
    "openai-completions": "https://opencode.ai/inference/go/openai/v1",
    "openai-responses": "https://opencode.ai/inference/go/openai/v1"
  },
  opencode: {
    "anthropic-messages": "https://opencode.ai/inference/anthropic",
    "google-generative-ai": "https://opencode.ai/inference/google/v1beta",
    "openai-completions": "https://opencode.ai/inference/openai/v1",
    "openai-responses": "https://opencode.ai/inference/openai/v1"
  }
};

const OPENCODE_LIVE_API_KIND: Record<string, BuiltinChatApi> = {
  "chat-completions": "openai-completions",
  messages: "anthropic-messages",
  responses: "openai-responses",
  "generate-content": "google-generative-ai",
  interactions: "google-generative-ai"
};

const OPENCODE_LIVE_TIMEOUT_MS = 15_000;

export interface BuiltinLiveModel {
  id: string;
  name?: string;
  contextWindow?: number;
  maxTokens?: number;
  vision: boolean;
  tool: boolean;
  reasoning: boolean;
  api: BuiltinChatApi;
  thinkingFormat?: "deepseek";
}

const liveCatalogCache = new Map<OpencodeProviderId, Map<string, BuiltinLiveModel>>();

export function isOpencodeProvider(providerId: string): providerId is OpencodeProviderId {
  return providerId === "opencode" || providerId === "opencode-go";
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function optionalPositiveNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

function parseLiveApi(raw: Record<string, unknown>): BuiltinChatApi {
  const apiMap = asRecord(raw.api);
  const recommended = optionalString(raw.recommended_api);
  if (recommended && apiMap) {
    const mapped = OPENCODE_LIVE_API_KIND[recommended] ?? OPENCODE_LIVE_API_KIND[recommended.toLowerCase()];
    if (mapped) return mapped;
  }
  if (apiMap) {
    for (const key of Object.keys(apiMap)) {
      const mapped = OPENCODE_LIVE_API_KIND[key];
      if (mapped) return mapped;
    }
  }
  return "openai-completions";
}

function parseOpencodeLiveModel(raw: unknown): BuiltinLiveModel | null {
  const row = asRecord(raw);
  if (!row) return null;
  const id = optionalString(row.id);
  if (!id || row.type !== "chat") return null;

  const modalities = asRecord(row.modalities);
  const inputModalities = Array.isArray(modalities?.input)
    ? modalities.input.filter((item): item is string => typeof item === "string")
    : [];
  const capabilities = asRecord(row.capabilities);
  const tools = asRecord(capabilities?.tools);
  const reasoning = asRecord(capabilities?.reasoning);
  const limit = asRecord(row.limit);
  const api = parseLiveApi(row);
  const recommended = optionalString(row.recommended_api);
  const apiMap = asRecord(row.api);
  const chosenApi = recommended ? asRecord(apiMap?.[recommended]) : undefined;
  const compatibility = asRecord(chosenApi?.compatibility);
  const reasoningField = optionalString(compatibility?.reasoning_field);

  return {
    id,
    name: optionalString(row.name),
    contextWindow: optionalPositiveNumber(limit?.context),
    maxTokens: optionalPositiveNumber(limit?.output),
    vision: inputModalities.some((item) => item.startsWith("image")),
    tool: tools?.supported === true,
    reasoning: reasoning?.supported === true,
    api,
    ...(reasoningField === "reasoning_content" ? { thinkingFormat: "deepseek" as const } : {})
  };
}

export function parseOpencodeLiveModels(_providerId: OpencodeProviderId, payload: unknown): BuiltinLiveModel[] {
  const data = asRecord(payload)?.data;
  if (!Array.isArray(data)) return [];
  const seen = new Set<string>();
  const models: BuiltinLiveModel[] = [];
  for (const raw of data) {
    const parsed = parseOpencodeLiveModel(raw);
    if (!parsed || seen.has(parsed.id)) continue;
    seen.add(parsed.id);
    models.push(parsed);
  }
  return models;
}

export function rememberOpencodeLiveModels(providerId: OpencodeProviderId, models: readonly BuiltinLiveModel[]): void {
  liveCatalogCache.set(providerId, new Map(models.map((model) => [model.id, model])));
}

export function getCachedOpencodeLiveModel(providerId: OpencodeProviderId, modelId: string): BuiltinLiveModel | undefined {
  return liveCatalogCache.get(providerId)?.get(modelId);
}

export function findCachedBuiltinLiveModel(modelId: string): { providerId: OpencodeProviderId; model: BuiltinLiveModel } | undefined {
  for (const providerId of Object.keys(OPENCODE_LIVE_ENDPOINTS) as OpencodeProviderId[]) {
    const model = getCachedOpencodeLiveModel(providerId, modelId);
    if (model) return { providerId, model };
  }
  return undefined;
}

export async function fetchOpencodeLiveModels(
  providerId: OpencodeProviderId,
  options: { fetchImpl?: typeof fetch; signal?: AbortSignal; timeoutMs?: number } = {}
): Promise<BuiltinLiveModel[]> {
  const timeout = AbortSignal.timeout(options.timeoutMs ?? OPENCODE_LIVE_TIMEOUT_MS);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  const fetchImpl = options.fetchImpl ?? modelFetch;
  const response = await fetchImpl(OPENCODE_LIVE_ENDPOINTS[providerId], {
    headers: { accept: "application/json" },
    signal
  });
  if (!response.ok) throw new Error(`OpenCode model list request failed: ${response.status}`);
  const payload: unknown = await response.json();
  const models = parseOpencodeLiveModels(providerId, payload);
  if (models.length === 0) {
    throw new Error("OpenCode model list response did not include chat models");
  }
  rememberOpencodeLiveModels(providerId, models);
  return models;
}

export function builtinLiveModelTags(model: BuiltinLiveModel): DesktopProviderModelTag[] {
  const tags: DesktopProviderModelTag[] = ["text"];
  if (model.vision) tags.push("vision");
  if (model.tool) tags.push("tool");
  return tags;
}

export function toDiscoveredItemFromLiveModel(
  model: BuiltinLiveModel,
  inferred?: { alias?: string; contextWindow?: number; reasoning?: boolean }
): DesktopDiscoveredModelItem {
  return {
    id: model.id,
    alias: model.name ?? inferred?.alias,
    tags: builtinLiveModelTags(model),
    contextWindow: model.contextWindow ?? inferred?.contextWindow,
    thinking: model.reasoning ?? inferred?.reasoning
  };
}

function inferOpencodeApi(modelId: string): BuiltinChatApi {
  const id = modelId.toLowerCase();
  if (id.startsWith("claude") || id.startsWith("qwen") || id.startsWith("minimax-m3")) {
    return "anthropic-messages";
  }
  if (id.startsWith("gemini")) return "google-generative-ai";
  if (/^(gpt-|chatgpt-|o[134]-|grok-|muse-|subq-)/.test(id)) return "openai-responses";
  return "openai-completions";
}

function opencodeCompat(model: Model<any>, live: BuiltinLiveModel | undefined, familyTemplate: Model<any> | undefined, apiTemplate: Model<any> | undefined): Model<any>["compat"] {
  if (model.api === "openai-completions") {
    const compat = {
      supportsStore: false,
      supportsStrictMode: true,
      maxTokensField: "max_tokens" as const
    };
    if (live?.thinkingFormat === "deepseek") {
      return {
        ...compat,
        requiresReasoningContentOnAssistantMessages: true,
        thinkingFormat: "deepseek"
      };
    }
    return compat;
  }
  if (model.api === "openai-responses") {
    return { sessionAffinityFormat: "openai-nosession" as const };
  }
  if (model.api === "anthropic-messages") {
    return familyTemplate?.compat ?? apiTemplate?.compat;
  }
  return familyTemplate?.compat ?? apiTemplate?.compat;
}

export interface BuiltinModelResolveOptions {
  configured?: Pick<ProviderModelConfig, "id" | "alias" | "tags" | "contextWindow" | "samplingParams"> | null;
  maxOutputTokens?: number;
}

/**
 * Resolves a model for a Pi built-in provider. Models in pi's bundled catalog
 * keep their exact definition; a model the user added manually (for example a
 * newly released OpenCode Go model not yet in the bundled catalog) is built
 * from live/provider metadata so Pi's credential and transport path still apply.
 */
export function resolveBuiltinProviderModel(
  providerId: string,
  modelId: string,
  options: BuiltinModelResolveOptions = {}
): Model<any> | null {
  const id = String(modelId ?? "").trim();
  if (!id) return null;
  const catalog = getPiCatalogModels(providerId);
  const found = catalog.find((model) => model.id === id);
  if (found) return withDefaultThinkingLevels(found);
  if (!isKnownProvider(providerId)) return null;

  const opencode = isOpencodeProvider(providerId);
  const live = opencode ? getCachedOpencodeLiveModel(providerId, id) : undefined;
  const api = live?.api
    ?? (opencode ? inferOpencodeApi(id) : (catalog[0]?.api as BuiltinChatApi | undefined));
  if (!api) return null;

  const apiTemplate = catalog.find((model) => model.api === api) ?? catalog[0];
  const family = id.toLowerCase().split(/[-.]/)[0] ?? "";
  const familyTemplate = catalog.find(
    (model) => model.api === api && (model.id.toLowerCase().split(/[-.]/)[0] ?? "") === family
  );
  const baseUrl = opencode
    ? OPENCODE_BASE_URLS[providerId][api]
    : (apiTemplate?.baseUrl ?? "");
  if (!baseUrl) return null;

  const model: Model<any> = {
    id,
    name: options.configured?.alias?.trim() || live?.name || id,
    provider: providerId,
    api,
    baseUrl,
    reasoning: live?.reasoning ?? true,
    thinkingLevelMap: DEFAULT_THINKING_LEVEL_MAP,
    input: options.configured?.tags?.includes("vision") || live?.vision ? ["text", "image"] : ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow:
      options.configured?.contextWindow
      || live?.contextWindow
      || familyTemplate?.contextWindow
      || apiTemplate?.contextWindow
      || 200_000,
    maxTokens: (() => {
      const requested = resolveModelOutputTokens(id, options.maxOutputTokens ?? 8192);
      return live?.maxTokens ? Math.min(requested, live.maxTokens) : requested;
    })(),
    ...(options.configured?.samplingParams ? { samplingParams: options.configured.samplingParams } : {})
  };

  const compat = opencode
    ? opencodeCompat(model, live, familyTemplate, apiTemplate)
    : (apiTemplate?.compat ?? undefined);
  if (compat) model.compat = compat;
  return withDefaultThinkingLevels(model);
}
