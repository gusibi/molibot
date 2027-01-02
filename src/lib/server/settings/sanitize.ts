import { DEFAULT_MODEL_IMAGE_SIZE_KIB, isModelImageSizeKiB } from "$lib/shared/imageInputLimits.js";
import {
  type AgentSettings,
  DEFAULT_AGENT_ID,
  DEFAULT_MEMORY_IDLE_EXTRACTION_MINUTES,
  MIN_CHANNEL_IDLE_COMPACTION_MINUTES,
  normalizeChannelAgentId,
  defaultAgentSettings,
  normalizeDefaultAgentSettings,
  defaultRuntimeSettings,
  isKnownProvider,
  normalizePiProviderId,
  sanitizeAgentModelRouting,
  resolveCustomProviderThinkingFormat,
  sanitizeRuntimeThinkingLevel,
  RUNTIME_THINKING_LEVELS,
  type ProviderModelConfig,
  type ModelRole,
  type ModelCapabilityTag,
  type ChannelSettingsMap,
  type ChannelInstanceIdleCompactionSettings,
  type CustomProviderConfig,
  type EmbeddingModelConfig,
  type CustomProviderProtocol,
  type TelegramBotConfig,
  type FeishuBotConfig,
  type QQBotConfig,
  type ProviderMode,
  type McpServerConfig,
  type MiniAppEntrySettings,
  type PluginEntrySettings,
  type RuntimeSettings,
  type WebSearchEngineId,
  type WebSearchEngineSelectionStrategy,
  type WebSearchRoute,
  type ImageGenerateEngineId,
  type ImageGenerateEngineSettings,
  type ImageGenerateProtocol,
  type ImageGenerateSettings,
  type ImageRecognitionEngineSettings,
  type VideoGenerateEngineId,
  type VideoGenerateSettings,
  type TtsGenerateAudioFormat,
  type TtsGenerateProviderId,
  type TtsGenerateSettings,
  type ChannelInstanceSettings,
  type CompactionSettings,
  type ModelFallbackSettings,
  type ModelRoutingConfig,
  type AdaptiveThinkingSettings,
  type SessionAutoArchiveBotPolicy,
  type SessionAutoArchiveSettings,
  sanitizeHostToolSettings,
  sanitizeToolSandboxSettings
} from "$lib/server/settings/index.js";
import { isAbsolute } from "node:path";
import { normalizeProviderConfigRows, selectDefaultCustomProvider } from "./providerIdentity.js";
import { expandLegacyDisabledToolNames } from "$lib/shared/agentToolNames.js";
import { deriveToolFailureBudget } from "$lib/server/agent/core/runtimeBudget.js";
import { resolveMcpAuthConfig } from "$lib/server/settings/mcpAuth.js";
import { DEFAULT_PERMISSION_MODE, PERMISSION_MODES, type PermissionMode } from "$lib/server/agent/permissions/decidePermission.js";

/**
 * Keys of `settings.plugins` that have a dedicated sanitizer. Everything else
 * on that object is a feature plugin's own settings blob (keyed by its
 * settingsKey) and must round-trip untouched.
 */
export const RESERVED_PLUGIN_KEYS = ["entries", "memory", "cloudflareHtml", "hooks", "piExtensions", "miniApps"];

const ROLE_SET: ReadonlySet<string> = new Set(["system", "user", "assistant", "tool", "developer"]);
const CAPABILITY_SET: ReadonlySet<string> = new Set(["text", "vision", "audio_input", "stt", "tts", "tool"]);
const DEFAULT_MODEL_TAGS: ModelCapabilityTag[] = ["text"];
const WEB_SEARCH_ENGINES: WebSearchEngineId[] = [
  "duckduckgo",
  "anysearch",
  "brave",
  "tavily",
  "exa",
  "serper",
  "baidu",
  "baidu_fast",
  "baidu_web",
  "ark",
  "grok",
  "bocha"
];
const WEB_SEARCH_ROUTES: WebSearchRoute[] = ["auto", "china", "global", "official_docs", "research"];
const WEB_SEARCH_ENGINE_SELECTION_STRATEGIES: WebSearchEngineSelectionStrategy[] = ["priority", "random", "round_robin"];
const IMAGE_GENERATE_ENGINES: ImageGenerateEngineId[] = ["pi", "agnes", "openai", "openai-chat", "modelscope", "google", "volcengine"];
const BUILTIN_IMAGE_GENERATE_PROTOCOLS: Record<string, ImageGenerateProtocol> = {
  pi: "images-generations",
  agnes: "images-generations",
  openai: "images-generations",
  "openai-chat": "chat-completions",
  modelscope: "images-generations",
  google: "images-generations",
  volcengine: "images-generations"
};
const VALID_IMAGE_GENERATE_ENGINE_ID = /^[a-z][a-z0-9_-]{0,63}$/;
const VALID_IMAGE_RECOGNITION_ENGINE_ID = /^[a-z][a-z0-9_-]{0,63}$/;
const VALID_ROUTED_MODEL_KEY = /^(?:pi|custom)\|[^|]+\|.+$/;
const VIDEO_GENERATE_ENGINES: VideoGenerateEngineId[] = ["agnes", "volcengine"];
const TTS_GENERATE_PROVIDERS: TtsGenerateProviderId[] = ["macos", "xiaomi"];
const TTS_GENERATE_FORMATS: TtsGenerateAudioFormat[] = ["wav", "mp3", "aiff", "m4a", "caf"];
const AUTO_THINKING_LEVELS = ["low", "medium", "high"] as const;
const LEGACY_WEB_SEARCH_ROUTE_MAP: Record<string, WebSearchRoute> = {
  domestic_news: "china",
  chinese_general: "china",
  international_news: "global",
  global_general: "global"
};

function clampNumber(value: unknown, fallback: number, min: number, max?: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  const lowerBound = Math.max(min, parsed);
  if (max === undefined) return lowerBound;
  return Math.min(max, lowerBound);
}

function thinkingLevelRank(level: string): number {
  return RUNTIME_THINKING_LEVELS.indexOf(level as (typeof RUNTIME_THINKING_LEVELS)[number]);
}

function sanitizeAdaptiveBaseUrl(value: unknown, fallback: string): string {
  const raw = String(value ?? fallback).trim();
  try {
    const parsed = new URL(raw);
    if ((parsed.protocol !== "http:" && parsed.protocol !== "https:")
      || parsed.username
      || parsed.password
      || parsed.search
      || parsed.hash
      || !parsed.hostname) {
      return fallback;
    }
    let pathname = parsed.pathname.replace(/\/+$/, "");
    if (pathname.endsWith("/v1/systemone")) pathname = pathname.slice(0, -"/v1/systemone".length).replace(/\/+$/, "");
    return `${parsed.protocol}//${parsed.host}${pathname}`;
  } catch {
    return fallback;
  }
}

export function sanitizeAdaptiveThinkingSettings(
  input: unknown,
  fallback: AdaptiveThinkingSettings = defaultRuntimeSettings.adaptiveThinking
): AdaptiveThinkingSettings {
  const source = input && typeof input === "object" ? input as Record<string, unknown> : {};
  const rawMax = sanitizeRuntimeThinkingLevel(source.maxThinkingLevel, fallback.maxThinkingLevel);
  const maxThinkingLevel = AUTO_THINKING_LEVELS.includes(rawMax as (typeof AUTO_THINKING_LEVELS)[number])
    ? rawMax
    : fallback.maxThinkingLevel;
  const rawFallback = sanitizeRuntimeThinkingLevel(source.fallbackThinkingLevel, fallback.fallbackThinkingLevel);
  const fallbackCandidate = AUTO_THINKING_LEVELS.includes(rawFallback as (typeof AUTO_THINKING_LEVELS)[number])
    ? rawFallback
    : fallback.fallbackThinkingLevel;
  const fallbackThinkingLevel = thinkingLevelRank(fallbackCandidate) <= thinkingLevelRank(maxThinkingLevel)
    ? fallbackCandidate
    : maxThinkingLevel;
  const thresholdRaw = Number(source.confidenceThreshold);
  const timeoutRaw = Number(source.timeoutMs);
  const rawDecisionModels = Array.isArray(source.decisionModels) ? source.decisionModels : fallback.decisionModels;
  const fallbackModels = new Map(fallback.decisionModels.map((model) => [model.id, model]));
  const seenProviders = new Set<string>();
  const decisionModels: AdaptiveThinkingSettings["decisionModels"] = [];
  for (const rawModel of rawDecisionModels) {
    if (!rawModel || typeof rawModel !== "object") continue;
    const model = rawModel as Record<string, unknown>;
    if (model.provider === "jev" && !seenProviders.has("jev")) {
      const saved = fallbackModels.get("jev");
      const savedJev = saved?.provider === "jev" ? saved : undefined;
      decisionModels.push({
        id: "jev",
        provider: "jev",
        enabled: model.enabled === undefined ? true : Boolean(model.enabled),
        baseUrl: sanitizeAdaptiveBaseUrl(model.baseUrl, savedJev?.baseUrl ?? "https://api.typesafe.ai"),
        apiKey: String(model.apiKey ?? savedJev?.apiKey ?? "").trim()
      });
      seenProviders.add("jev");
    } else if (model.provider === "llm" && !seenProviders.has("llm")) {
      const saved = fallbackModels.get("llm");
      const savedLlm = saved?.provider === "llm" ? saved : undefined;
      decisionModels.push({
        id: "llm",
        provider: "llm",
        enabled: model.enabled === undefined ? true : Boolean(model.enabled),
        llmModelKey: String(model.llmModelKey ?? savedLlm?.llmModelKey ?? "").trim()
      });
      seenProviders.add("llm");
    } else if (model.provider === "cloudflare" && !seenProviders.has("cloudflare")) {
      const saved = fallbackModels.get("cloudflare-jev");
      const savedCloudflare = saved?.provider === "cloudflare" ? saved : undefined;
      decisionModels.push({
        id: "cloudflare-jev",
        provider: "cloudflare",
        enabled: model.enabled === undefined ? true : Boolean(model.enabled),
        accountId: String(model.accountId ?? savedCloudflare?.accountId ?? "").trim(),
        apiToken: String(model.apiToken ?? savedCloudflare?.apiToken ?? "").trim()
      });
      seenProviders.add("cloudflare");
    } else if (model.provider === "siliconflow") {
      const id = String(model.id ?? "").trim();
      if (!/^siliconflow(?:-[1-9]\d*)?$/.test(id) || seenProviders.has(id)) continue;
      const saved = fallbackModels.get(id);
      const savedSiliconFlow = saved?.provider === "siliconflow" ? saved : undefined;
      const baseUrl = sanitizeAdaptiveBaseUrl(
        model.baseUrl,
        savedSiliconFlow?.baseUrl ?? "https://api.siliconflow.cn"
      ).replace(/\/v1$/, "");
      decisionModels.push({
        id,
        provider: "siliconflow",
        enabled: model.enabled === undefined ? true : Boolean(model.enabled),
        baseUrl,
        modelId: String(model.modelId ?? savedSiliconFlow?.modelId ?? "").trim(),
        apiKey: String(model.apiKey ?? savedSiliconFlow?.apiKey ?? "").trim()
      });
      seenProviders.add(id);
    } else if (model.provider === "custom-jev") {
      const id = String(model.id ?? "").trim();
      if (!/^custom-jev-[1-9]\d*$/.test(id) || seenProviders.has(id)) continue;
      const saved = fallbackModels.get(id);
      const savedCustom = saved?.provider === "custom-jev" ? saved : undefined;
      decisionModels.push({
        id,
        provider: "custom-jev",
        enabled: model.enabled === undefined ? true : Boolean(model.enabled),
        name: String(model.name ?? savedCustom?.name ?? "").trim(),
        baseUrl: sanitizeAdaptiveBaseUrl(model.baseUrl, savedCustom?.baseUrl ?? "").replace(/\/v1$/, ""),
        modelId: String(model.modelId ?? savedCustom?.modelId ?? "").trim(),
        apiKey: String(model.apiKey ?? savedCustom?.apiKey ?? "").trim()
      });
      seenProviders.add(id);
    }
  }
  const siliconFlowEntries = decisionModels.filter((model) => model.provider === "siliconflow");
  const canonicalSiliconFlow = siliconFlowEntries.find((model) => model.id === "siliconflow");
  const savedFirstSiliconFlow = siliconFlowEntries.find((model) => model.id === "siliconflow-1");
  const builtInSiliconFlow = canonicalSiliconFlow && (canonicalSiliconFlow.modelId || canonicalSiliconFlow.apiKey)
    ? canonicalSiliconFlow
    : savedFirstSiliconFlow && (savedFirstSiliconFlow.modelId || savedFirstSiliconFlow.apiKey)
      ? savedFirstSiliconFlow
      : canonicalSiliconFlow ?? savedFirstSiliconFlow ?? siliconFlowEntries[0]
    ?? { id: "siliconflow", provider: "siliconflow" as const, enabled: false, baseUrl: "https://api.siliconflow.cn", modelId: "", apiKey: "" };
  const builtIns: AdaptiveThinkingSettings["decisionModels"] = [
    decisionModels.find((model) => model.id === "jev") ?? { id: "jev", provider: "jev", enabled: false, baseUrl: "https://api.typesafe.ai", apiKey: "" },
    decisionModels.find((model) => model.id === "llm") ?? { id: "llm", provider: "llm", enabled: false, llmModelKey: "" },
    builtInSiliconFlow
  ];
  const orderedModels = [...builtIns, ...decisionModels.filter((model) =>
    !["jev", "llm", builtInSiliconFlow.id].includes(model.id)
    && !(model.id === "siliconflow" && builtInSiliconFlow.id !== "siliconflow" && model.provider === "siliconflow" && !model.modelId && !model.apiKey)
  )];
  const selectedDecisionModelId = String(source.selectedDecisionModelId ?? fallback.selectedDecisionModelId).trim();
  return {
    enabled: source.enabled === undefined ? fallback.enabled : Boolean(source.enabled),
    decisionModels: orderedModels,
    selectedDecisionModelId: orderedModels.some((model) => model.id === selectedDecisionModelId)
      ? selectedDecisionModelId
      : selectedDecisionModelId === "siliconflow" && builtInSiliconFlow.id !== "siliconflow" ? builtInSiliconFlow.id
      : "",
    defaultStrategy: String(source.defaultStrategy ?? fallback.defaultStrategy).trim().toLowerCase() === "auto" ? "auto" : "fixed",
    maxThinkingLevel,
    fallbackThinkingLevel,
    confidenceThreshold: Number.isFinite(thresholdRaw) ? Math.max(0, Math.min(1, thresholdRaw)) : fallback.confidenceThreshold,
    timeoutMs: Number.isFinite(timeoutRaw) ? Math.max(100, Math.min(5000, Math.round(timeoutRaw))) : fallback.timeoutMs
  };
}

function sanitizeSearchTarget(
  input: unknown,
  fallback: RuntimeSettings["searchRouting"]["skills"]
): RuntimeSettings["searchRouting"]["skills"] {
  const source = input && typeof input === "object"
    ? input as Record<string, unknown>
    : {};
  return {
    localEnabled: source.localEnabled === undefined ? fallback.localEnabled : Boolean(source.localEnabled),
    decisionEnabled: source.decisionEnabled === undefined ? fallback.decisionEnabled : Boolean(source.decisionEnabled)
  };
}

/**
 * Search routing settings for skills, deferred tools, and loaded MCP tools.
 *
 * Older files stored one `skillSearch` block (`local.enabled` +
 * `decision.{enabled,decisionModelId,timeoutMs,minConfidence}`, or even older
 * `api.*` credentials). That block migrates into `skills` and the shared
 * decision tuning; retired endpoint credentials are dropped. The three
 * surfaces share one decision model, one timeout and one confidence floor.
 */
export function sanitizeSearchRoutingSettings(
  input: unknown,
  fallback: RuntimeSettings["searchRouting"]
): RuntimeSettings["searchRouting"] {
  const source = input && typeof input === "object"
    ? input as Record<string, unknown>
    : {};
  const legacy = !("skills" in source || "tools" in source || "mcp" in source)
    && ("local" in source || "decision" in source || "api" in source);
  const decisionSource = legacy
    ? (source.decision && typeof source.decision === "object"
      ? source.decision as Record<string, unknown>
      : source.api && typeof source.api === "object"
        ? source.api as Record<string, unknown>
        : {})
    : source;
  const legacyLocal = source.local && typeof source.local === "object"
    ? source.local as Record<string, unknown>
    : {};
  const skills = legacy
    ? {
      localEnabled: legacyLocal.enabled === undefined ? fallback.skills.localEnabled : Boolean(legacyLocal.enabled),
      decisionEnabled: decisionSource.enabled === undefined
        ? fallback.skills.decisionEnabled
        : Boolean(decisionSource.enabled)
    }
    : sanitizeSearchTarget(source.skills, fallback.skills);
  return {
    decisionModelId: String(decisionSource.decisionModelId ?? fallback.decisionModelId).trim(),
    timeoutMs: clampNumber(decisionSource.timeoutMs, fallback.timeoutMs, 1000, 60000),
    minConfidence: clampNumber(decisionSource.minConfidence, fallback.minConfidence, 0, 1),
    skills,
    tools: sanitizeSearchTarget(source.tools, fallback.tools),
    mcp: sanitizeSearchTarget(source.mcp, fallback.mcp)
  };
}

export function sanitizeSkillDraftSettings(
  input: unknown,
  fallback: RuntimeSettings["skillDrafts"]
): RuntimeSettings["skillDrafts"] {
  const source = input && typeof input === "object"
    ? input as Record<string, unknown>
    : {};
  const autoSave = source.autoSave && typeof source.autoSave === "object"
    ? source.autoSave as Record<string, unknown>
    : {};
  const template = source.template && typeof source.template === "object"
    ? source.template as Record<string, unknown>
    : {};
  return {
    autoSave: {
      enabled: autoSave.enabled === undefined ? fallback.autoSave.enabled : Boolean(autoSave.enabled),
      minToolCalls: clampNumber(autoSave.minToolCalls, fallback.autoSave.minToolCalls, 1, 200),
      allowRecoveredToolFailures: autoSave.allowRecoveredToolFailures === undefined
        ? fallback.autoSave.allowRecoveredToolFailures
        : Boolean(autoSave.allowRecoveredToolFailures),
      allowModelRetries: autoSave.allowModelRetries === undefined
        ? fallback.autoSave.allowModelRetries
        : Boolean(autoSave.allowModelRetries)
    },
    template: {
      skillPath: String(template.skillPath ?? fallback.template.skillPath).trim()
    }
  };
}

export function sanitizeWebSearchSettings(
  input: unknown,
  fallback: RuntimeSettings["webSearch"]
): RuntimeSettings["webSearch"] {
  const source = input && typeof input === "object"
    ? input as Record<string, unknown>
    : {};
  const enginesSource = source.engines && typeof source.engines === "object"
    ? source.engines as Record<string, unknown>
    : {};
  const engines = Object.fromEntries(WEB_SEARCH_ENGINES.map((engine) => {
    const fallbackEngine = fallback.engines?.[engine] ?? defaultRuntimeSettings.webSearch.engines[engine];
    const raw = enginesSource[engine] && typeof enginesSource[engine] === "object"
      ? enginesSource[engine] as Record<string, unknown>
      : {};
    return [engine, {
      enabled: raw.enabled === undefined ? fallbackEngine.enabled : Boolean(raw.enabled),
      apiKey: String(raw.apiKey ?? fallbackEngine.apiKey ?? "").trim(),
      baseUrl: String(raw.baseUrl ?? fallbackEngine.baseUrl ?? "").trim() || undefined
    }];
  })) as RuntimeSettings["webSearch"]["engines"];
  const rawRoute = String(source.defaultRoute ?? fallback.defaultRoute).trim();
  const route = (LEGACY_WEB_SEARCH_ROUTE_MAP[rawRoute] ?? rawRoute) as WebSearchRoute;
  const engine = String(source.defaultEngine ?? fallback.defaultEngine).trim() as WebSearchEngineId | "auto";
  const engineSelectionStrategy = String(
    source.engineSelectionStrategy ?? fallback.engineSelectionStrategy
  ).trim() as WebSearchEngineSelectionStrategy;
  return {
    enabled: source.enabled === undefined ? fallback.enabled : Boolean(source.enabled),
    defaultRoute: WEB_SEARCH_ROUTES.includes(route) ? route : fallback.defaultRoute,
    defaultEngine: engine === "auto" || WEB_SEARCH_ENGINES.includes(engine) ? engine : fallback.defaultEngine,
    engineSelectionStrategy: WEB_SEARCH_ENGINE_SELECTION_STRATEGIES.includes(engineSelectionStrategy)
      ? engineSelectionStrategy
      : fallback.engineSelectionStrategy,
    maxResults: clampNumber(source.maxResults, fallback.maxResults, 1, 20),
    timeoutMs: clampNumber(source.timeoutMs, fallback.timeoutMs, 1000, 120000),
    retryTimeoutMs: clampNumber(source.retryTimeoutMs, fallback.retryTimeoutMs, 1000, 180000),
    engines
  };
}

function sanitizeImageGenerateProtocol(
  engineId: string,
  raw: unknown,
  fallbackProtocol?: ImageGenerateProtocol
): ImageGenerateProtocol {
  const builtin = BUILTIN_IMAGE_GENERATE_PROTOCOLS[engineId];
  if (builtin) return builtin;
  // A custom engine's protocol is part of its identity. Once it exists, only
  // the original value may be carried forward; the add flow is the only place
  // that may choose it.
  if (fallbackProtocol) return fallbackProtocol;
  const value = String(raw ?? fallbackProtocol ?? "images-generations").trim();
  return value === "chat-completions" ? "chat-completions" : "images-generations";
}

export function sanitizeImageGenerateSettings(
  input: unknown,
  fallback: RuntimeSettings["imageGenerate"]
): RuntimeSettings["imageGenerate"] {
  const fallbackSettings = fallback ?? defaultRuntimeSettings.imageGenerate;
  const source = input && typeof input === "object"
    ? input as Record<string, unknown>
    : {};
  const enginesSource = source.engines && typeof source.engines === "object"
    ? source.engines as Record<string, unknown>
    : {};
  const hasEngineMap = source.engines !== undefined
    && source.engines !== null
    && typeof source.engines === "object"
    && !Array.isArray(source.engines);
  const requestedDefaultEngine = String(source.defaultEngine ?? fallbackSettings.defaultEngine).trim();

  const engineIds = new Set<string>([
    ...IMAGE_GENERATE_ENGINES,
    ...(hasEngineMap ? [] : Object.keys(fallbackSettings.engines ?? {})),
    ...Object.keys(enginesSource)
  ]);

  const engines: Record<string, ImageGenerateEngineSettings> = {};
  for (const engineId of engineIds) {
    if (!engineId) continue;
    if (engineId === "auto") continue;
    const isBuiltin = IMAGE_GENERATE_ENGINES.includes(engineId);
    if (!isBuiltin && !VALID_IMAGE_GENERATE_ENGINE_ID.test(engineId)) continue;

    const fallbackEngine = fallbackSettings.engines?.[engineId] ?? {
      enabled: false,
      apiKey: "",
      model: "",
      baseUrl: ""
    };
    const raw = enginesSource[engineId] && typeof enginesSource[engineId] === "object"
      ? enginesSource[engineId] as Record<string, unknown>
      : {};
    const apiKey = String(raw.apiKey ?? fallbackEngine.apiKey ?? "").trim();
    const enabled = raw.enabled === undefined
      ? fallbackEngine.enabled || Boolean(apiKey)
      : Boolean(raw.enabled) || (requestedDefaultEngine === engineId && Boolean(apiKey));

    if (defaultRuntimeSettings.imageGenerate.engines[engineId]?.credentialSource === "provider") {
      engines[engineId] = { enabled, credentialSource: "provider",
        model: String(raw.model ?? fallbackEngine.model ?? "").trim() || undefined,
        name: String(raw.name ?? fallbackEngine.name ?? "").trim() || undefined };
      continue;
    }
    engines[engineId] = {
      enabled,
      apiKey,
      model: String(raw.model ?? fallbackEngine.model ?? "").trim() || undefined,
      baseUrl: String(raw.baseUrl ?? fallbackEngine.baseUrl ?? "").trim() || undefined,
      name: String(raw.name ?? (fallbackEngine as { name?: string }).name ?? "").trim() || undefined,
      protocol: sanitizeImageGenerateProtocol(engineId, raw.protocol, fallbackEngine.protocol)
    };
  }

  const fallbackDefaultEngine = fallbackSettings.defaultEngine === "auto"
    || engines[fallbackSettings.defaultEngine]
    ? fallbackSettings.defaultEngine
    : "auto";

  return {
    enabled: source.enabled === undefined ? fallbackSettings.enabled : Boolean(source.enabled),
    defaultEngine: requestedDefaultEngine === "auto" || engines[requestedDefaultEngine]
      ? requestedDefaultEngine
      : fallbackDefaultEngine,
    engines
  };
}

export function sanitizeImageRecognitionSettings(
  input: unknown,
  fallback: RuntimeSettings["imageRecognition"]
): RuntimeSettings["imageRecognition"] {
  const fallbackSettings = fallback ?? defaultRuntimeSettings.imageRecognition;
  const source = input && typeof input === "object" && !Array.isArray(input)
    ? input as Record<string, unknown>
    : {};
  const hasEngineMap = source.engines !== undefined
    && source.engines !== null
    && typeof source.engines === "object"
    && !Array.isArray(source.engines);
  const enginesSource = hasEngineMap
    ? source.engines as Record<string, unknown>
    : fallbackSettings.engines;

  const engines: Record<string, ImageRecognitionEngineSettings> = {};
  for (const [rawId, rawValue] of Object.entries(enginesSource ?? {})) {
    const id = String(rawId ?? "").trim();
    if (id === "auto" || !VALID_IMAGE_RECOGNITION_ENGINE_ID.test(id)) continue;
    if (!rawValue || typeof rawValue !== "object" || Array.isArray(rawValue)) continue;
    const raw = rawValue as Record<string, unknown>;
    const fallbackEngine = fallbackSettings.engines?.[id];
    const modelKey = String(raw.modelKey ?? fallbackEngine?.modelKey ?? "").trim();
    if (!VALID_ROUTED_MODEL_KEY.test(modelKey)) continue;
    const name = String(raw.name ?? fallbackEngine?.name ?? "").trim().slice(0, 80);
    engines[id] = {
      enabled: raw.enabled === undefined ? (fallbackEngine?.enabled ?? true) : Boolean(raw.enabled),
      ...(name ? { name } : {}),
      modelKey
    };
  }

  const requestedOrder = Array.isArray(source.engineOrder)
    ? source.engineOrder.map((value) => String(value ?? "").trim())
    : fallbackSettings.engineOrder;
  const engineOrder = Array.from(new Set([
    ...requestedOrder.filter((id) => Boolean(engines[id])),
    ...Object.keys(engines)
  ]));
  const requestedDefault = String(source.defaultEngine ?? fallbackSettings.defaultEngine).trim();

  return {
    enabled: source.enabled === undefined ? fallbackSettings.enabled : Boolean(source.enabled),
    maxImageSizeKiB: isModelImageSizeKiB(source.maxImageSizeKiB)
      ? source.maxImageSizeKiB
      : fallbackSettings.maxImageSizeKiB ?? DEFAULT_MODEL_IMAGE_SIZE_KIB,
    defaultEngine: requestedDefault === "auto" || Boolean(engines[requestedDefault])
      ? requestedDefault
      : "auto",
    engineOrder,
    engines
  };
}

export function sanitizeVideoGenerateSettings(
  input: unknown,
  fallback: RuntimeSettings["videoGenerate"]
): RuntimeSettings["videoGenerate"] {
  const fallbackSettings = fallback ?? defaultRuntimeSettings.videoGenerate;
  const source = input && typeof input === "object"
    ? input as Record<string, unknown>
    : {};
  const enginesSource = source.engines && typeof source.engines === "object"
    ? source.engines as Record<string, unknown>
    : {};
  const requestedDefaultEngine = String(source.defaultEngine ?? fallbackSettings.defaultEngine).trim() as VideoGenerateEngineId | "auto";
  const engines = Object.fromEntries(VIDEO_GENERATE_ENGINES.map((engine) => {
    const fallbackEngine = fallbackSettings.engines[engine];
    const raw = enginesSource[engine] && typeof enginesSource[engine] === "object"
      ? enginesSource[engine] as Record<string, unknown>
      : {};
    const apiKey = String(raw.apiKey ?? fallbackEngine.apiKey ?? "").trim();
    const enabled = raw.enabled === undefined
      ? fallbackEngine.enabled
      : Boolean(raw.enabled) || (requestedDefaultEngine === engine && Boolean(apiKey));
    const model = String(raw.model ?? fallbackEngine.model ?? "").trim();
    return [engine, {
      enabled,
      apiKey,
      model,
      baseUrl: String(raw.baseUrl ?? fallbackEngine.baseUrl ?? "").trim() || undefined
    }];
  })) as RuntimeSettings["videoGenerate"]["engines"];
  return {
    enabled: source.enabled === undefined ? fallbackSettings.enabled : Boolean(source.enabled),
    defaultEngine: requestedDefaultEngine === "auto" || VIDEO_GENERATE_ENGINES.includes(requestedDefaultEngine) ? requestedDefaultEngine : fallbackSettings.defaultEngine,
    engines
  };
}

function sanitizeTtsFormat(value: unknown, fallback: TtsGenerateAudioFormat): TtsGenerateAudioFormat {
  const format = String(value ?? fallback).trim().toLowerCase() as TtsGenerateAudioFormat;
  return TTS_GENERATE_FORMATS.includes(format) ? format : fallback;
}

function sanitizeTtsBaseUrl(value: unknown, fallback: string): string {
  const raw = String(value ?? fallback).trim();
  const cleaned = raw.replace(/\/+$/, "");
  return cleaned || fallback;
}

export function sanitizeTtsGenerateSettings(
  input: unknown,
  fallback: TtsGenerateSettings = defaultRuntimeSettings.ttsGenerate
): TtsGenerateSettings {
  const fallbackSettings = fallback ?? defaultRuntimeSettings.ttsGenerate;
  const source = input && typeof input === "object"
    ? input as Record<string, unknown>
    : {};
  const providersSource = source.providers && typeof source.providers === "object"
    ? source.providers as Record<string, unknown>
    : {};
  const requestedDefaultProvider = String(
    source.defaultProvider ?? fallbackSettings.defaultProvider
  ).trim() as TtsGenerateProviderId;

  const macosRaw = providersSource.macos && typeof providersSource.macos === "object"
    ? providersSource.macos as Record<string, unknown>
    : {};
  const xiaomiRaw = providersSource.xiaomi && typeof providersSource.xiaomi === "object"
    ? providersSource.xiaomi as Record<string, unknown>
    : {};

  return {
    enabled: source.enabled === undefined ? fallbackSettings.enabled : Boolean(source.enabled),
    defaultProvider: TTS_GENERATE_PROVIDERS.includes(requestedDefaultProvider)
      ? requestedDefaultProvider
      : fallbackSettings.defaultProvider,
    providers: {
      macos: {
        enabled: macosRaw.enabled === undefined ? fallbackSettings.providers.macos.enabled : Boolean(macosRaw.enabled),
        voice: String(macosRaw.voice ?? fallbackSettings.providers.macos.voice ?? "").trim(),
        format: sanitizeTtsFormat(macosRaw.format, fallbackSettings.providers.macos.format)
      },
      xiaomi: {
        enabled: xiaomiRaw.enabled === undefined ? fallbackSettings.providers.xiaomi.enabled : Boolean(xiaomiRaw.enabled),
        apiKey: String(xiaomiRaw.apiKey ?? fallbackSettings.providers.xiaomi.apiKey ?? "").trim(),
        baseUrl: sanitizeTtsBaseUrl(xiaomiRaw.baseUrl, fallbackSettings.providers.xiaomi.baseUrl),
        model: String(xiaomiRaw.model ?? fallbackSettings.providers.xiaomi.model ?? "mimo-v2-tts").trim() || "mimo-v2-tts",
        voice: String(xiaomiRaw.voice ?? fallbackSettings.providers.xiaomi.voice ?? "mimo_default").trim() || "mimo_default",
        format: sanitizeTtsFormat(xiaomiRaw.format, fallbackSettings.providers.xiaomi.format)
      }
    }
  };
}


export function sanitizeHookPluginEntries(input: unknown): RuntimeSettings["plugins"]["hooks"] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const entries: RuntimeSettings["plugins"]["hooks"] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== "object") continue;
    const source = raw as Record<string, unknown>;
    const id = typeof source.id === "string" ? source.id.trim() : "";
    if (!id || seen.has(id)) continue;
    seen.add(id);
    entries.push({
      id,
      enabled: Boolean(source.enabled),
      options: source.options && typeof source.options === "object" && !Array.isArray(source.options)
        ? source.options as Record<string, unknown>
        : undefined
    });
  }
  return entries;
}

/**
 * Sanitizes the plugins.piExtensions block (master switch + per-extension
 * enable / per-bot exclusions / flag values). Shared by sanitizeSettings and
 * the SettingsStore load path so installed extensions survive a restart.
 */
export function sanitizePiExtensionSettings(
  input: unknown,
  current: RuntimeSettings["plugins"]["piExtensions"]
): RuntimeSettings["plugins"]["piExtensions"] {
  const source = input && typeof input === "object" && !Array.isArray(input)
    ? input as Record<string, unknown>
    : {};
  const enabled = source.enabled === undefined ? current.enabled : Boolean(source.enabled);

  const rawEntries = source.entries && typeof source.entries === "object" && !Array.isArray(source.entries)
    ? source.entries as Record<string, unknown>
    : {};
  const entries: RuntimeSettings["plugins"]["piExtensions"]["entries"] = {};

  for (const [rawId, rawEntry] of Object.entries(rawEntries)) {
    const id = rawId.trim();
    if (!id || !rawEntry || typeof rawEntry !== "object" || Array.isArray(rawEntry)) continue;
    const entry = rawEntry as Record<string, unknown>;

    const disabledBots = Array.isArray(entry.disabledBots)
      ? Array.from(new Set(
          entry.disabledBots
            .map((bot) => String(bot ?? "").trim())
            .filter((bot) => bot.length > 0)
        ))
      : [];

    const flagSource = entry.flags && typeof entry.flags === "object" && !Array.isArray(entry.flags)
      ? entry.flags as Record<string, unknown>
      : undefined;
    const flags = flagSource
      ? Object.fromEntries(
          Object.entries(flagSource)
            .filter(([, value]) => typeof value === "boolean" || typeof value === "string")
            .map(([key, value]) => [key, value as boolean | string])
        )
      : undefined;

    entries[id] = {
      enabled: entry.enabled === undefined ? true : Boolean(entry.enabled),
      disabledBots,
      ...(flags && Object.keys(flags).length > 0 ? { flags } : {})
    };
  }

  return { enabled, entries, mode: source.mode === "native" || source.mode === "server" ? source.mode : current.mode ?? "server" };
}

/** App ids are also directory names; the pattern is the host's, kept in sync. */
const MINI_APP_ID_PATTERN = /^[a-z][a-z0-9-]{1,62}$/;

/** Provenance is free-form-ish display data, so each shape is rebuilt field by field. */
function sanitizeMiniAppSource(input: unknown): NonNullable<MiniAppEntrySettings["source"]> | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;
  const source = input as Record<string, unknown>;
  const text = (value: unknown, max = 200): string => String(value ?? "").trim().slice(0, max);
  if (source.kind === "directory" || source.kind === "zip") {
    return { kind: source.kind, label: text(source.label) };
  }
  if (source.kind === "github") {
    const repo = text(source.repo);
    if (!repo) return undefined;
    return { kind: "github", repo, ref: text(source.ref) || "HEAD" };
  }
  return undefined;
}

/**
 * Sanitizes the plugins.miniApps block (per-app enable + built-in uninstall
 * tombstones). Shared by sanitizeSettings and the SettingsStore load path.
 *
 * A recorded entry is kept even when no matching directory exists right now:
 * uninstalling a built-in leaves a tombstone precisely so a later boot with no
 * app directory still knows not to reinstall it.
 */
export function sanitizeMiniAppSettings(
  input: unknown,
  current: RuntimeSettings["plugins"]["miniApps"]
): RuntimeSettings["plugins"]["miniApps"] {
  const source = input && typeof input === "object" && !Array.isArray(input)
    ? input as Record<string, unknown>
    : {};
  const rawEntries = source.entries && typeof source.entries === "object" && !Array.isArray(source.entries)
    ? source.entries as Record<string, unknown>
    : (current?.entries ?? {});

  const entries: RuntimeSettings["plugins"]["miniApps"]["entries"] = {};
  for (const [rawId, rawEntry] of Object.entries(rawEntries)) {
    const id = String(rawId ?? "").trim();
    if (!MINI_APP_ID_PATTERN.test(id)) continue;
    if (!rawEntry || typeof rawEntry !== "object" || Array.isArray(rawEntry)) continue;
    const entry = rawEntry as Record<string, unknown>;
    const removedBuiltin = entry.removedBuiltin === true;
    entries[id] = {
      enabled: entry.enabled === undefined ? true : Boolean(entry.enabled),
      ...(removedBuiltin ? { removedBuiltin: true } : {}),
      ...(sanitizeMiniAppSource(entry.source) ? { source: sanitizeMiniAppSource(entry.source)! } : {})
    };
  }

  const rawAi = source.ai && typeof source.ai === "object" && !Array.isArray(source.ai)
    ? source.ai as Record<string, unknown>
    : {};
  return {
    entries,
    ai: {
      textModelKey: String(rawAi.textModelKey ?? current?.ai?.textModelKey ?? "").trim(),
      transcriptionModelKey: String(rawAi.transcriptionModelKey ?? current?.ai?.transcriptionModelKey ?? "").trim()
    }
  };
}

/**
 * Sanitizes the full plugins.memory block (backend, embedding, reflection, and
 * daily-materials). Shared by sanitizeSettings and the SettingsStore load path
 * so every field survives a save → restart round-trip.
 */
export function sanitizeEmbeddingModels(
  input: unknown,
  current: EmbeddingModelConfig[]
): EmbeddingModelConfig[] {
  if (input === undefined) return current;
  if (!Array.isArray(input)) return current;
  const out: EmbeddingModelConfig[] = [];
  const seen = new Set<string>();
  for (const [index, raw] of input.entries()) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const id = String(item.id ?? "").trim() || `embedding-${Math.random().toString(36).slice(2, 10)}`;
    if (seen.has(id)) continue;
    const baseUrl = String(item.baseUrl ?? "").trim().replace(/\/+$/, "");
    if (!baseUrl) continue;
    let parsed: URL;
    try {
      parsed = new URL(baseUrl);
    } catch {
      continue;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") continue;
    seen.add(id);
    out.push({
      id,
      name: String(item.name ?? "").trim() || `Embedding ${index + 1}`,
      enabled: item.enabled === undefined ? true : Boolean(item.enabled),
      baseUrl,
      apiKey: String(item.apiKey ?? "").trim(),
      model: String(item.model ?? "").trim()
    });
  }
  return out;
}

/**
 * One-time data migration from the old provider-level `embeddingModel` field to
 * the decoupled embedding model lanes. The provider field is removed after the
 * seed so it cannot become a second source of truth.
 */
export function migrateLegacyEmbeddingModels(settings: RuntimeSettings): RuntimeSettings {
  const memory = settings.plugins.memory;
  if ((memory.embeddingModels ?? []).length === 0) {
    const legacyModels = (settings.customProviders ?? []).flatMap((provider) => {
      const model = String(provider.embeddingModel ?? "").trim();
      if (!model) return [];
      return [{
        id: `embedding-${provider.id}`,
        name: provider.name || provider.id,
        enabled: true,
        baseUrl: provider.baseUrl,
        apiKey: provider.apiKey,
        model
      } satisfies EmbeddingModelConfig];
    });
    if (legacyModels.length > 0) {
      memory.embeddingModels = legacyModels;
      memory.activeEmbeddingModelId = memory.activeEmbeddingModelId || legacyModels[0]?.id || "";
    }
  }
  settings.customProviders = (settings.customProviders ?? []).map((provider) => {
    const { embeddingModel: _legacyEmbeddingModel, ...rest } = provider;
    return rest;
  });
  return settings;
}

export function sanitizeMemoryIdleExtractionMinutes(
  value: unknown,
  fallback = DEFAULT_MEMORY_IDLE_EXTRACTION_MINUTES
): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  const clamped = Math.min(120, Math.max(0.5, n));
  return Math.round(clamped * 10) / 10;
}

export function sanitizeMemoryPluginSettings(
  input: unknown,
  current: RuntimeSettings["plugins"]["memory"]
): RuntimeSettings["plugins"]["memory"] {
  const source = input && typeof input === "object" ? input as Record<string, unknown> : {};
  const dailyInput = source.dailyMaterials && typeof source.dailyMaterials === "object"
    ? source.dailyMaterials as Record<string, unknown>
    : current.dailyMaterials as unknown as Record<string, unknown> | undefined;
  const autoConfirmInput = source.autoConfirm && typeof source.autoConfirm === "object"
    ? source.autoConfirm as Record<string, unknown>
    : current.autoConfirm as unknown as Record<string, unknown> | undefined;
  const safeRelativePath = (value: unknown, fallback: string): string => {
    const normalized = String(value ?? "").trim();
    if (!normalized || isAbsolute(normalized) || normalized.split(/[\\/]+/).includes("..")) return fallback;
    return normalized;
  };
  const validTime = (value: unknown): value is string => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value ?? ""));
  const notificationTarget = (() => {
    if (source.reflectionNotificationTarget === undefined) return current.reflectionNotificationTarget ?? null;
    if (!source.reflectionNotificationTarget || typeof source.reflectionNotificationTarget !== "object") return null;
    const candidate = source.reflectionNotificationTarget as Record<string, unknown>;
    const channel = String(candidate.channel ?? "").trim();
    const botId = String(candidate.botId ?? "").trim();
    const chatId = String(candidate.chatId ?? "").trim();
    if ((channel !== "telegram" && channel !== "feishu") || !botId || !chatId) return null;
    return { channel, botId, chatId } as RuntimeSettings["plugins"]["memory"]["reflectionNotificationTarget"];
  })();
  const embeddingModels = sanitizeEmbeddingModels(
    source.embeddingModels,
    current.embeddingModels ?? []
  );
  const requestedActiveId = source.activeEmbeddingModelId === undefined
    ? current.activeEmbeddingModelId
    : String(source.activeEmbeddingModelId ?? "").trim();
  const activeEmbeddingModelId = embeddingModels.some((item) => (
    item.id === requestedActiveId && item.enabled && item.model.trim()
  ))
    ? requestedActiveId
    : (embeddingModels.find((item) => item.enabled && item.model.trim())?.id ?? "");
  return {
    enabled: source.enabled === undefined ? current.enabled : Boolean(source.enabled),
    backend: String((source as { backend?: string; core?: string }).backend ?? (source as { backend?: string; core?: string }).core ?? "").trim()
      || current.backend
      || defaultRuntimeSettings.plugins.memory.backend,
    embeddingModels,
    activeEmbeddingModelId,
    idleExtractionMinutes: sanitizeMemoryIdleExtractionMinutes(
      source.idleExtractionMinutes,
      current.idleExtractionMinutes ?? DEFAULT_MEMORY_IDLE_EXTRACTION_MINUTES
    ),
    reflectionTime: validTime(source.reflectionTime)
      ? String(source.reflectionTime)
      : (current.reflectionTime || "03:00"),
    reflectionModelKey: typeof source.reflectionModelKey === "string"
      ? source.reflectionModelKey.trim()
      : (current.reflectionModelKey ?? ""),
    reflectionNotifications: source.reflectionNotifications === undefined
      ? (current.reflectionNotifications ?? true)
      : Boolean(source.reflectionNotifications),
    reflectionNotificationTarget: notificationTarget,
    autoConfirm: {
      enabled: autoConfirmInput?.enabled === undefined ? false : Boolean(autoConfirmInput.enabled),
      occurrenceThreshold: Math.max(2, Math.min(20, Math.round(Number(autoConfirmInput?.occurrenceThreshold) || 3))),
      confidenceThreshold: Math.max(0.5, Math.min(0.99, Number(autoConfirmInput?.confidenceThreshold) || 0.85)),
      allowProjectTasks: Boolean(autoConfirmInput?.allowProjectTasks)
    },
    dailyMaterials: {
      enabled: dailyInput?.enabled === undefined ? false : Boolean(dailyInput.enabled),
      time: validTime(dailyInput?.time) ? String(dailyInput?.time) : "23:30",
      projectId: String(dailyInput?.projectId ?? "").trim(),
      dir: safeRelativePath(dailyInput?.dir, "content/daily-materials"),
      promptPath: safeRelativePath(dailyInput?.promptPath, "templates/daily-material-prompt.md"),
      notifications: dailyInput?.notifications === undefined ? true : Boolean(dailyInput.notifications),
      scanTokenBudget: (() => {
        const n = Number(dailyInput?.scanTokenBudget);
        if (!Number.isFinite(n) || n <= 0) return 120000;
        return Math.min(900000, Math.max(8000, Math.round(n)));
      })(),
      scanModelKey: String(dailyInput?.scanModelKey ?? "").trim()
    }
  };
}

export function sanitizeCloudflareHtmlPluginSettings(
  input: unknown,
  fallback: RuntimeSettings["plugins"]["cloudflareHtml"]
): RuntimeSettings["plugins"]["cloudflareHtml"] {
  const source = input && typeof input === "object"
    ? input as Record<string, unknown>
    : {};
  return {
    enabled: source.enabled === undefined ? fallback.enabled : Boolean(source.enabled),
    accessMode: String(source.accessMode ?? fallback.accessMode).trim() === "direct" ? "direct" : "worker",
    workerBaseHost: String(source.workerBaseHost ?? source.publicBaseUrl ?? fallback.workerBaseHost).trim(),
    publicBaseHost: String(source.publicBaseHost ?? fallback.publicBaseHost).trim(),
    routePrefix: String(source.routePrefix ?? fallback.routePrefix).trim() || fallback.routePrefix,
    bucketName: String(source.bucketName ?? fallback.bucketName).trim(),
    accountId: String(source.accountId ?? fallback.accountId).trim(),
    accessKeyId: String(source.accessKeyId ?? fallback.accessKeyId).trim(),
    secretAccessKey: String(source.secretAccessKey ?? fallback.secretAccessKey).trim(),
    objectPrefix: String(source.objectPrefix ?? fallback.objectPrefix).trim() || fallback.objectPrefix
  };
}

export function sanitizePluginEntries(
  input: unknown,
  fallback: Record<string, PluginEntrySettings> = {}
): Record<string, PluginEntrySettings> {
  const source = input && typeof input === "object" && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : fallback;
  const out: Record<string, PluginEntrySettings> = {};
  for (const [key, value] of Object.entries(source)) {
    // Only accept safe plugin ids: single path segment, no traversal.
    if (!/^[a-z][a-z0-9-]{1,62}$/.test(key)) continue;
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const item = value as Record<string, unknown>;
    const fallbackItem = fallback[key];
    const enabled = item.enabled === undefined
      ? (fallbackItem?.enabled ?? false)
      : Boolean(item.enabled);

    let sourceVal: PluginEntrySettings["source"] | undefined;
    if (item.source && typeof item.source === "object" && !Array.isArray(item.source)) {
      const s = item.source as Record<string, unknown>;
      if (s.kind === "builtin") {
        sourceVal = { kind: "builtin" };
      } else if (s.kind === "directory" && typeof s.label === "string") {
        sourceVal = { kind: "directory", label: s.label.trim() };
      } else if (s.kind === "npm" && typeof s.package === "string" && typeof s.version === "string") {
        sourceVal = { kind: "npm", package: s.package.trim(), version: s.version.trim() };
      } else if (s.kind === "git" && typeof s.repo === "string" && typeof s.ref === "string") {
        sourceVal = { kind: "git", repo: s.repo.trim(), ref: s.ref.trim() };
      }
    }

    out[key] = {
      enabled,
      ...(sourceVal ? { source: sourceVal } : {})
    };
  }
  return out;
}

export function sanitizeRoles(input: unknown): ModelRole[] {
  if (!Array.isArray(input)) return ["system", "user", "assistant", "tool"];
  const out: ModelRole[] = [];
  const dedup = new Set<string>();
  for (const row of input) {
    const role = String(row ?? "").trim();
    if (!ROLE_SET.has(role) || dedup.has(role)) continue;
    dedup.add(role);
    out.push(role as ModelRole);
  }
  return out.length > 0 ? out : ["system", "user", "assistant", "tool"];
}

export function sanitizeModelTags(input: unknown): ModelCapabilityTag[] {
  if (!Array.isArray(input)) return [...DEFAULT_MODEL_TAGS];
  const out: ModelCapabilityTag[] = [];
  const dedup = new Set<string>();
  for (const row of input) {
    const value = String(row ?? "").trim();
    if (!CAPABILITY_SET.has(value) || dedup.has(value)) continue;
    dedup.add(value);
    out.push(value as ModelCapabilityTag);
  }
  return out.length > 0 ? out : [...DEFAULT_MODEL_TAGS];
}

function sanitizeSamplingParams(input: unknown): Record<string, unknown> | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;
  try {
    const value = JSON.parse(JSON.stringify(input)) as unknown;
    return value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length > 0
      ? value as Record<string, unknown>
      : undefined;
  } catch {
    return undefined;
  }
}

export function sanitizeTelegramBots(input: unknown): TelegramBotConfig[] {
  if (!Array.isArray(input)) return [];

  const out: TelegramBotConfig[] = [];
  const dedup = new Set<string>();
  for (const row of input) {
    if (!row || typeof row !== "object") continue;
    const item = row as Record<string, unknown>;
    const token = String(item.token ?? "").trim();
    if (!token) continue;
    const idRaw = String(item.id ?? "").trim();
    const id = idRaw || `bot-${Math.random().toString(36).slice(2, 8)}`;
    if (dedup.has(id)) continue;
    dedup.add(id);
    out.push({
      id,
      name: String(item.name ?? "").trim() || id,
      token,
      allowedChatIds: Array.isArray(item.allowedChatIds)
        ? item.allowedChatIds.map((v) => String(v).trim()).filter(Boolean)
        : []
    });
  }
  return out;
}

export function sanitizeFeishuBots(input: unknown): FeishuBotConfig[] {
  if (!Array.isArray(input)) return [];

  const out: FeishuBotConfig[] = [];
  const dedup = new Set<string>();
  for (const row of input) {
    if (!row || typeof row !== "object") continue;
    const item = row as Record<string, unknown>;
    const appId = String(item.appId ?? "").trim();
    const appSecret = String(item.appSecret ?? "").trim();
    if (!appId || !appSecret) continue;
    const idRaw = String(item.id ?? "").trim();
    const id = idRaw || `feishu-${Math.random().toString(36).slice(2, 8)}`;
    if (dedup.has(id)) continue;
    dedup.add(id);
    out.push({
      id,
      name: String(item.name ?? "").trim() || id,
      appId,
      appSecret,
      allowedChatIds: Array.isArray(item.allowedChatIds)
        ? item.allowedChatIds.map((v) => String(v).trim()).filter(Boolean)
        : []
    });
  }
  return out;
}

export function sanitizeSingleAgent(input: unknown): AgentSettings {
  if (!input || typeof input !== "object") throw new Error("agent is required");
  const item = input as Record<string, unknown>;
  const id = String(item.id ?? "").trim();
  if (!id) throw new Error("agent.id is required");
  return normalizeDefaultAgentSettings({
    id,
    name: String(item.name ?? "").trim() || id,
    description: String(item.description ?? "").trim(),
    enabled: item.enabled === undefined ? true : Boolean(item.enabled),
    ...(item.visible === undefined ? {} : { visible: item.visible !== false }),
    ...(item.avatar === undefined ? {} : { avatar: String(item.avatar).trim() }),
    ...(item.shareOwnerMemory === undefined ? {} : { shareOwnerMemory: item.shareOwnerMemory !== false }),
    ...(item.disabledSkillPaths === undefined ? {} : { disabledSkillPaths: Array.isArray(item.disabledSkillPaths) ? [...new Set(item.disabledSkillPaths.map(String).map(value => value.trim()).filter(Boolean))] : [] }),
    ...(item.disabledTools === undefined ? {} : { disabledTools: [...expandLegacyDisabledToolNames(Array.isArray(item.disabledTools) ? item.disabledTools.map(String).map(value => value.trim()).filter(Boolean) : [])] }),
    permissionMode: PERMISSION_MODES.includes(item.permissionMode as PermissionMode) ? (item.permissionMode as PermissionMode) : undefined,
    modelRouting: sanitizeAgentModelRouting(item.modelRouting)
  });
}

export function sanitizeDesktopNavigation(input: unknown): RuntimeSettings["desktopNavigation"] {
  const value = input && typeof input === "object" ? input as Record<string, unknown> : {};
  const lastAcknowledgedAt = String(value.lastAcknowledgedAt ?? "").trim();
  const previousHandover = sanitizeHandoverSnapshot(value.previousHandover);
  return {
    expandedAgentIds: Array.isArray(value.expandedAgentIds) ? [...new Set(value.expandedAgentIds.map(String).filter(Boolean))] : [],
    page: String(value.page ?? "agent"),
    ...(value.projectId ? { projectId: String(value.projectId) } : {}),
    ...(value.roomId ? { roomId: String(value.roomId) } : {}),
    agentId: String(value.agentId ?? ""),
    sessionId: String(value.sessionId ?? ""),
    ...(Number.isFinite(Date.parse(lastAcknowledgedAt)) ? { lastAcknowledgedAt } : {}),
    ...(previousHandover ? { previousHandover } : {})
  };
}

function sanitizeHandoverSnapshot(input: unknown) {
  if (!input || typeof input !== "object") return undefined;
  const value = input as Record<string, unknown>;
  const capturedAt = String(value.capturedAt ?? "").trim();
  if (!Number.isFinite(Date.parse(capturedAt))) return undefined;
  const items = Array.isArray(value.items)
    ? value.items.flatMap((raw) => {
        if (!raw || typeof raw !== "object") return [];
        const item = raw as Record<string, unknown>;
        const id = String(item.id ?? "").trim();
        const occurredAt = String(item.occurredAt ?? "").trim();
        if (!id || !Number.isFinite(Date.parse(occurredAt))) return [];
        const kind = String(item.kind ?? "").trim();
        if (!["task-completed", "task-recovered", "task-failed", "run-completed", "run-failed"].includes(kind)) return [];
        return [{
          id,
          kind: kind as import("$lib/shared/desktop.js").DesktopHandoverItemKind,
          occurredAt,
          agentId: String(item.agentId ?? ""),
          ...(item.sessionId ? { sessionId: String(item.sessionId) } : {}),
          ...(item.channel ? { channel: String(item.channel) } : {}),
          ...(item.runId ? { runId: String(item.runId) } : {}),
          ...(item.taskId ? { taskId: String(item.taskId) } : {}),
          ...(item.executionId ? { executionId: String(item.executionId) } : {}),
          title: String(item.title ?? ""),
          ...(Number.isFinite(Number(item.durationMs)) ? { durationMs: Number(item.durationMs) } : {}),
          ...(Number.isFinite(Number(item.attempts)) ? { attempts: Number(item.attempts) } : {})
        }];
      }).slice(0, 20)
    : [];
  return {
    capturedAt,
    itemCount: Math.max(0, Number(value.itemCount) || items.length),
    pendingCount: Math.max(0, Number(value.pendingCount) || 0),
    counts: {
      completed: Math.max(0, Number((value.counts as Record<string, unknown> | undefined)?.completed) || 0),
      failed: Math.max(0, Number((value.counts as Record<string, unknown> | undefined)?.failed) || 0),
      pending: Math.max(0, Number((value.counts as Record<string, unknown> | undefined)?.pending) || 0),
      recovered: Math.max(0, Number((value.counts as Record<string, unknown> | undefined)?.recovered) || 0)
    },
    items
  };
}

/**
 * The Handover window and its frozen generation are written by the ack endpoint
 * and by nothing else. Every other settings path — client navigation saves,
 * legacy partial patches — may replace the rest of `desktopNavigation`, so the
 * two fields are inherited unless the incoming value explicitly carries them.
 */
function withHandoverState(
  next: RuntimeSettings["desktopNavigation"],
  current: RuntimeSettings["desktopNavigation"] | undefined
): RuntimeSettings["desktopNavigation"] {
  return {
    ...next,
    ...(!next.lastAcknowledgedAt && current?.lastAcknowledgedAt ? { lastAcknowledgedAt: current.lastAcknowledgedAt } : {}),
    ...(!next.previousHandover && current?.previousHandover ? { previousHandover: current.previousHandover } : {})
  };
}

export function sanitizeAgents(input: unknown): AgentSettings[] {
  if (!Array.isArray(input)) return [];
  const out: AgentSettings[] = [];
  const dedup = new Set<string>();
  for (const row of input) {
    let agent: AgentSettings;
    try {
      agent = sanitizeSingleAgent(row);
    } catch {
      continue;
    }
    if (dedup.has(agent.id)) continue;
    dedup.add(agent.id);
    out.push(agent);
  }
  return out;
}


export function sanitizeQQBots(input: unknown): QQBotConfig[] {
  if (!Array.isArray(input)) return [];

  const out: QQBotConfig[] = [];
  const dedup = new Set<string>();
  for (const row of input) {
    if (!row || typeof row !== "object") continue;
    const item = row as Record<string, unknown>;
    const appId = String(item.appId ?? "").trim();
    const clientSecret = String(item.clientSecret ?? "").trim();
    if (!appId || !clientSecret) continue;
    const idRaw = String(item.id ?? "").trim();
    const id = idRaw || `qq-${Math.random().toString(36).slice(2, 8)}`;
    if (dedup.has(id)) continue;
    dedup.add(id);
    out.push({
      id,
      name: String(item.name ?? "").trim() || id,
      appId,
      clientSecret,
      allowedChatIds: Array.isArray(item.allowedChatIds)
        ? item.allowedChatIds.map((v) => String(v).trim()).filter(Boolean)
        : []
    });
  }
  return out;
}

export function sanitizeSessionAutoArchiveDays(input: unknown, fallback: number): number {
  const n = Math.round(Number(input));
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.max(1, Math.min(365, n));
}

export function sanitizeSessionAutoArchiveSettings(
  input: unknown,
  fallback: SessionAutoArchiveSettings = defaultRuntimeSettings.sessionAutoArchive
): SessionAutoArchiveSettings {
  const source = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const enabledRaw = source.enabled;
  const enabled = typeof enabledRaw === "boolean"
    ? enabledRaw
    : enabledRaw === undefined
      ? fallback.enabled
      : String(enabledRaw).toLowerCase() === "true";
  const inactiveDays = sanitizeSessionAutoArchiveDays(source.inactiveDays, fallback.inactiveDays);
  const bots: Record<string, SessionAutoArchiveBotPolicy> = {};
  const rawBots = source.bots;
  if (rawBots && typeof rawBots === "object" && !Array.isArray(rawBots)) {
    for (const [key, value] of Object.entries(rawBots as Record<string, unknown>)) {
      const botId = String(key ?? "").trim();
      if (!botId || Object.keys(bots).length >= 200) continue;
      if (!value || typeof value !== "object") continue;
      const row = value as Record<string, unknown>;
      const mode = String(row.mode ?? "inherit").trim();
      if (mode !== "inherit" && mode !== "disabled" && mode !== "custom") continue;
      if (mode === "custom") {
        const days = Math.round(Number(row.inactiveDays));
        if (!Number.isFinite(days) || days < 1) {
          bots[botId] = { mode };
        } else {
          bots[botId] = { mode, inactiveDays: Math.max(1, Math.min(365, days)) };
        }
      } else {
        bots[botId] = { mode: mode as SessionAutoArchiveBotPolicy["mode"] };
      }
    }
  }
  return { enabled, inactiveDays, bots };
}

export function sanitizeMcpServers(input: unknown): McpServerConfig[] {
  const rows: Array<{ id: string; value: Record<string, unknown> }> = Array.isArray(input)
    ? input
      .filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object")
      .map((row) => ({ id: String(row.id ?? "").trim(), value: row }))
    : (input && typeof input === "object")
      ? Object.entries(input as Record<string, unknown>)
        .filter(([, row]) => Boolean(row) && typeof row === "object")
        .map(([id, row]) => ({ id: String(id).trim(), value: row as Record<string, unknown> }))
      : [];
  if (rows.length === 0) return [];

  const out: McpServerConfig[] = [];
  const dedup = new Set<string>();
  for (const row of rows) {
    const item = row.value;
    const id = row.id || String(item.id ?? "").trim() || `mcp-${Math.random().toString(36).slice(2, 8)}`;
    if (dedup.has(id)) continue;
    dedup.add(id);

    const stdioRaw = item.stdio && typeof item.stdio === "object"
      ? item.stdio as Record<string, unknown>
      : {};
    const command = String(stdioRaw.command ?? item.command ?? "").trim();

    const args = Array.isArray(stdioRaw.args)
      ? stdioRaw.args.map((value) => String(value ?? "").trim()).filter(Boolean)
      : [];
    const envRaw = stdioRaw.env && typeof stdioRaw.env === "object"
      ? stdioRaw.env as Record<string, unknown>
      : {};
    const env = Object.fromEntries(
      Object.entries(envRaw)
        .map(([key, value]) => [String(key).trim(), String(value ?? "").trim()])
        .filter(([key]) => Boolean(key))
    );
    const httpRaw = item.http && typeof item.http === "object"
      ? item.http as Record<string, unknown>
      : {};
    const topLevelHeadersRaw = item.headers && typeof item.headers === "object"
      ? item.headers as Record<string, unknown>
      : {};
    const headersRaw = httpRaw.headers && typeof httpRaw.headers === "object"
      ? httpRaw.headers as Record<string, unknown>
      : topLevelHeadersRaw;
    const url = String(httpRaw.url ?? item.url ?? "").trim();
    const transportRaw = String(item.transport ?? item.type ?? (url ? "http" : "stdio")).trim().toLowerCase();
    const transport = transportRaw === "http" ? "http" : "stdio";
    const headers = Object.fromEntries(
      Object.entries(headersRaw)
        .map(([key, value]) => [String(key).trim(), String(value ?? "").trim()])
        .filter(([key]) => Boolean(key))
    );
    if (transport === "stdio" && !command) continue;
    if (transport === "http" && !url) continue;

    // OAuth is HTTP-only and must not be mixed with a manual Authorization
    // header: two token sources on one server make the effective credential
    // ambiguous. Selecting OAuth drops any manual Authorization header.
    const auth = resolveMcpAuthConfig(transport, item, headers);

    out.push({
      id,
      name: String(item.name ?? "").trim() || id,
      enabled: item.enabled === undefined ? true : Boolean(item.enabled),
      transport,
      stdio: {
        command,
        args,
        env,
        cwd: String(stdioRaw.cwd ?? "").trim()
      },
      http: {
        url,
        headers
      },
      auth,
      ...(item.timeoutMs === undefined ? {} : { timeoutMs: Math.round(clampNumber(item.timeoutMs, 120_000, 1_000, 3_600_000)) }),
      toolNamePrefix: String(item.toolNamePrefix ?? "").trim()
    });
  }

  return out;
}

export function sanitizeOpenConnector(input: unknown, current: RuntimeSettings["openConnector"] = defaultRuntimeSettings.openConnector): RuntimeSettings["openConnector"] {
  const raw = input && typeof input === "object" ? input as Record<string, unknown> : {};
  const baseUrl = String(raw.baseUrl ?? current.baseUrl).trim().replace(/\/+$/, "");
  const consoleUrl = String(raw.consoleUrl ?? current.consoleUrl ?? `${baseUrl}/providers`).trim().replace(/\/+$/, "");
  return {
    enabled: raw.enabled === undefined ? current.enabled : Boolean(raw.enabled),
    baseUrl,
    runtimeToken: String(raw.runtimeToken ?? current.runtimeToken).trim(),
    consoleUrl
  };
}

export function sanitizeChannelInstanceDisplaySettings(input: unknown): ChannelInstanceSettings["display"] {
  if (!input || typeof input !== "object") return undefined;
  const raw = input as Record<string, unknown>;
  const toolProgress = raw.toolProgress != null && ["off", "new", "all", "verbose"].includes(String(raw.toolProgress))
    ? (raw.toolProgress as any)
    : undefined;
  const showReasoning = raw.showReasoning != null && ["off", "on", "stream", "new"].includes(String(raw.showReasoning))
    ? (raw.showReasoning as any)
    : undefined;
  // `null` means "clear the override / follow global" — never a concrete value.
  const gatewayNotifyInterval = raw.gatewayNotifyInterval != null && !isNaN(Number(raw.gatewayNotifyInterval))
    ? Number(raw.gatewayNotifyInterval)
    : undefined;
  const runLogNotice = raw.runLogNotice == null ? undefined : Boolean(raw.runLogNotice);

  const out: NonNullable<ChannelInstanceSettings["display"]> = {};
  if (toolProgress !== undefined) out.toolProgress = toolProgress;
  if (showReasoning !== undefined) out.showReasoning = showReasoning;
  if (gatewayNotifyInterval !== undefined) out.gatewayNotifyInterval = gatewayNotifyInterval;
  if (runLogNotice !== undefined) out.runLogNotice = runLogNotice;
  return Object.keys(out).length > 0 ? out : undefined;
}

export function sanitizeChannelInstanceIdleCompactionSettings(
  input: unknown,
  channel?: string
): ChannelInstanceIdleCompactionSettings | undefined {
  if (channel === "web") return undefined;
  if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;
  const raw = input as Record<string, unknown>;
  const out: ChannelInstanceIdleCompactionSettings = {};
  if (typeof raw.enabled === "boolean") {
    out.enabled = raw.enabled;
  }
  const rawMinutes = Number(raw.idleMinutes);
  if (raw.idleMinutes !== undefined && raw.idleMinutes !== null && Number.isFinite(rawMinutes)) {
    out.idleMinutes = Math.min(1440, Math.max(MIN_CHANNEL_IDLE_COMPACTION_MINUTES, Math.round(rawMinutes)));
  }
  const rawTokens = Number(raw.minContextTokens);
  if (raw.minContextTokens !== undefined && raw.minContextTokens !== null && Number.isFinite(rawTokens)) {
    out.minContextTokens = Math.min(200_000, Math.max(500, Math.round(rawTokens)));
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function sanitizeSuperMomoLiveReplySettings(
  input: unknown,
  fallback?: RuntimeSettings["superMomoLiveReply"]
): RuntimeSettings["superMomoLiveReply"] {
  const base = fallback ?? { enabled: false, modelKey: "" };
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ...base };
  const raw = input as Record<string, unknown>;
  return {
    enabled: raw.enabled === undefined ? base.enabled : raw.enabled === true,
    modelKey: raw.modelKey === undefined ? base.modelKey : String(raw.modelKey ?? "").trim()
  };
}

export function sanitizeAttentionDigestSettings(
  input: unknown,
  fallback?: RuntimeSettings["attentionDigest"]
): RuntimeSettings["attentionDigest"] {
  const base = fallback ?? defaultRuntimeSettings.attentionDigest;
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ...base };
  const raw = input as Record<string, unknown>;
  const hour = (value: unknown, current: number): number => {
    if (value === undefined) return current;
    const num = Number(value);
    return Number.isFinite(num) ? Math.max(0, Math.min(23, Math.round(num))) : current;
  };
  const bounded = (value: unknown, current: number, min: number, max: number): number => {
    if (value === undefined) return current;
    const num = Number(value);
    return Number.isFinite(num) ? Math.max(min, Math.min(max, Math.round(num))) : current;
  };
  const sourcesRaw = raw.sources && typeof raw.sources === "object" && !Array.isArray(raw.sources)
    ? raw.sources as Record<string, unknown>
    : {};
  const ghRaw = sourcesRaw.githubActions && typeof sourcesRaw.githubActions === "object" && !Array.isArray(sourcesRaw.githubActions)
    ? sourcesRaw.githubActions as Record<string, unknown>
    : {};
  const mailRaw = sourcesRaw.enterpriseMail && typeof sourcesRaw.enterpriseMail === "object" && !Array.isArray(sourcesRaw.enterpriseMail)
    ? sourcesRaw.enterpriseMail as Record<string, unknown>
    : {};
  const strings = (value: unknown, fallback: readonly string[], max = 50): string[] =>
    Array.isArray(value)
      ? Array.from(new Set(value.map(item => String(item ?? "").trim()).filter(Boolean))).slice(0, max)
      : [...fallback];
  return {
    enabled: raw.enabled === undefined ? base.enabled : raw.enabled === true,
    includeTaskResults: raw.includeTaskResults === undefined ? base.includeTaskResults : raw.includeTaskResults === true,
    quietHoursStart: hour(raw.quietHoursStart, base.quietHoursStart),
    quietHoursEnd: hour(raw.quietHoursEnd, base.quietHoursEnd),
    maxConditionalPerDay: bounded(raw.maxConditionalPerDay, base.maxConditionalPerDay, 1, 10),
    sourceCooldownHours: bounded(raw.sourceCooldownHours, base.sourceCooldownHours, 0, 168),
    sources: {
      githubActions: {
        enabled: ghRaw.enabled === undefined ? base.sources.githubActions.enabled : ghRaw.enabled === true,
        repos: strings(ghRaw.repos, base.sources.githubActions.repos, 20)
          .filter(repo => /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)),
        pollIntervalMinutes: bounded(ghRaw.pollIntervalMinutes, base.sources.githubActions.pollIntervalMinutes, 5, 1440),
        onlyFailures: ghRaw.onlyFailures === undefined ? base.sources.githubActions.onlyFailures : ghRaw.onlyFailures === true
      },
      enterpriseMail: {
        enabled: mailRaw.enabled === undefined ? base.sources.enterpriseMail.enabled : mailRaw.enabled === true,
        projectName: (() => {
          if (mailRaw.projectName === undefined) return base.sources.enterpriseMail.projectName;
          const rawName = String(mailRaw.projectName ?? "").trim();
          if (!rawName || /[\\/]|\.\./.test(rawName)) return base.sources.enterpriseMail.projectName;
          return rawName.slice(0, 80);
        })(),
        pollIntervalMinutes: bounded(mailRaw.pollIntervalMinutes, base.sources.enterpriseMail.pollIntervalMinutes, 5, 1440),
        importantSenders: strings(mailRaw.importantSenders, base.sources.enterpriseMail.importantSenders, 50),
        keywords: strings(mailRaw.keywords, base.sources.enterpriseMail.keywords, 50),
        maxItemsPerPoll: bounded(mailRaw.maxItemsPerPoll, base.sources.enterpriseMail.maxItemsPerPoll, 1, 50)
      }
    }
  };
}

export function sanitizeChannelSuperMomoSettings(
  input: unknown
): ChannelInstanceSettings["superMomo"] {
  if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;
  const raw = input as Record<string, unknown>;
  const normalizeIds = (value: unknown): string[] => Array.isArray(value)
    ? Array.from(new Set(value.map((item) => String(item ?? "").trim()).filter(Boolean)))
    : [];
  return {
    enabled: raw.enabled === true,
    allowedAgentIds: normalizeIds(raw.allowedAgentIds),
    allowedProjectIds: normalizeIds(raw.allowedProjectIds)
  };
}

export function sanitizeSingleChannelInstance(input: unknown, channel?: string): ChannelInstanceSettings {
  if (!input || typeof input !== "object") throw new Error("instance is required");
  const item = input as Record<string, unknown>;
  const id = String(item.id ?? "").trim();
  if (!id) throw new Error("instance.id is required");
  const credentialsSource = item.credentials && typeof item.credentials === "object"
    ? item.credentials as Record<string, unknown>
    : {};
  const credentials = Object.fromEntries(
    Object.entries(credentialsSource)
      .map(([credKey, credValue]) => [String(credKey).trim(), String(credValue ?? "").trim()])
      .filter(([credKey, credValue]) => Boolean(credKey) && Boolean(credValue))
  );
  const idleCompaction = sanitizeChannelInstanceIdleCompactionSettings(item.idleCompaction, channel);
  const superMomo = sanitizeChannelSuperMomoSettings(item.superMomo);
  return {
    id,
    name: String(item.name ?? "").trim() || id,
    enabled: item.enabled === undefined ? true : Boolean(item.enabled),
    agentId: normalizeChannelAgentId(item.agentId),
    credentials,
    allowedChatIds: Array.isArray(item.allowedChatIds)
      ? item.allowedChatIds.map((v) => String(v).trim()).filter(Boolean)
      : [],
    permissionMode: PERMISSION_MODES.includes(item.permissionMode as PermissionMode) ? (item.permissionMode as PermissionMode) : undefined,
    display: item.display ? sanitizeChannelInstanceDisplaySettings(item.display) : undefined,
    ...(idleCompaction ? { idleCompaction } : {}),
    ...(superMomo ? { superMomo } : {})
  };
}

function sanitizeChannels(
  input: unknown,
  telegramBots: TelegramBotConfig[],
  feishuBots: FeishuBotConfig[],
  qqBots: QQBotConfig[],
  current: ChannelSettingsMap
): ChannelSettingsMap {
  const channels: ChannelSettingsMap = Object.fromEntries(
    Object.entries(current ?? {}).map(([key, value]) => [
      key,
      {
        instances: (value?.instances ?? []).map((instance) => {
          const idleCompaction = sanitizeChannelInstanceIdleCompactionSettings(instance.idleCompaction, key);
          const superMomo = sanitizeChannelSuperMomoSettings(instance.superMomo);
          return {
            ...instance,
            agentId: normalizeChannelAgentId(instance.agentId),
            credentials: { ...(instance.credentials ?? {}) },
            allowedChatIds: [...(instance.allowedChatIds ?? [])],
            display: instance.display ? sanitizeChannelInstanceDisplaySettings(instance.display) : undefined,
            ...(idleCompaction ? { idleCompaction } : {}),
            ...(superMomo ? { superMomo } : {})
          };
        })
      }
    ])
  );
  const source = input && typeof input === "object" ? input as Record<string, unknown> : {};

  for (const [key, rawValue] of Object.entries(source)) {
    if (!rawValue || typeof rawValue !== "object") continue;
    const rawInstances = Array.isArray((rawValue as { instances?: unknown }).instances)
      ? ((rawValue as { instances: unknown[] }).instances ?? [])
      : [];
    const instances = rawInstances
      .map((row) => {
        try {
          return sanitizeSingleChannelInstance(row, key);
        } catch {
          return null;
        }
      })
      .filter(Boolean) as ChannelSettingsMap[string]["instances"];

    channels[key] = { instances };
  }

  channels.telegram = channels.telegram ?? {
    instances: telegramBots.map((bot) => ({
      id: bot.id,
      name: bot.name,
      enabled: true,
      agentId: DEFAULT_AGENT_ID,
      credentials: { token: bot.token },
      allowedChatIds: bot.allowedChatIds
    }))
  };

  channels.feishu = channels.feishu ?? {
    instances: feishuBots.map((bot) => ({
      id: bot.id,
      name: bot.name,
      enabled: true,
      agentId: DEFAULT_AGENT_ID,
      credentials: { appId: bot.appId, appSecret: bot.appSecret },
      allowedChatIds: bot.allowedChatIds
    }))
  };

  channels.qq = channels.qq ?? {
    instances: qqBots.map((bot) => ({
      id: bot.id,
      name: bot.name,
      enabled: true,
      agentId: DEFAULT_AGENT_ID,
      credentials: { appId: bot.appId, clientSecret: bot.clientSecret },
      allowedChatIds: bot.allowedChatIds
    }))
  };

  channels.weixin = channels.weixin ?? {
    instances: []
  };

  return channels;
}

export function sanitizeCustomProviderProtocol(input: unknown): CustomProviderProtocol {
  return String(input ?? "").trim() === "anthropic" ? "anthropic" : "openai-compatible";
}

export function sanitizeBudgetSettings(
  input: unknown,
  fallback: RuntimeSettings["budget"]
): RuntimeSettings["budget"] {
  const source = input && typeof input === "object"
    ? input as Record<string, unknown>
    : {};
  const maxToolCalls = clampNumber(source.maxToolCalls, fallback.maxToolCalls, 1, 500);
  // Same rule as the settings store: an explicit failure budget wins, otherwise
  // it tracks a raised tool-call budget instead of silently staying at 6.
  const maxToolFailuresFallback = source.maxToolCalls != null && source.maxToolFailures == null
    ? deriveToolFailureBudget(maxToolCalls)
    : fallback.maxToolFailures;
  return {
    maxToolCalls,
    maxToolFailures: clampNumber(source.maxToolFailures, maxToolFailuresFallback, 1, 100),
    maxModelAttempts: clampNumber(source.maxModelAttempts, fallback.maxModelAttempts, 1, 100)
  };
}

export function sanitizeSubagentRuntimeSettings(
  input: unknown,
  fallback: RuntimeSettings["subagentRuntime"]
): RuntimeSettings["subagentRuntime"] {
  const source = input && typeof input === "object"
    ? input as Record<string, unknown>
    : {};
  const integer = (value: unknown, defaultValue: number, min: number, max: number): number =>
    Math.round(clampNumber(value, defaultValue, min, max));
  const boolean = (value: unknown, defaultValue: boolean): boolean => {
    if (value === undefined) return defaultValue;
    if (typeof value === "string") return value.trim().toLowerCase() !== "false";
    return Boolean(value);
  };
  const maxTasks = integer(source.maxTasks, fallback.maxTasks, 1, 16);
  return {
    maxToolCalls: integer(source.maxToolCalls, fallback.maxToolCalls, 1, 500),
    maxToolFailures: integer(source.maxToolFailures, fallback.maxToolFailures, 1, 100),
    maxModelRetries: integer(source.maxModelRetries, fallback.maxModelRetries, 1, 100),
    deadlineMs: integer(source.deadlineMs, fallback.deadlineMs, 1000, 24 * 60 * 60 * 1000),
    maxTasks,
    maxConcurrency: Math.min(
      maxTasks,
      integer(source.maxConcurrency, fallback.maxConcurrency, 1, 4)
    ),
    compactionEnabled: boolean(source.compactionEnabled, fallback.compactionEnabled),
    persistSessions: boolean(source.persistSessions, fallback.persistSessions)
  };
}

export function sanitizeEventExecutionSettings(
  input: unknown,
  fallback: RuntimeSettings["events"]
): RuntimeSettings["events"] {
  const source = input && typeof input === "object"
    ? input as Record<string, unknown>
    : {};
  return {
    executionTimeoutMs: clampNumber(source.executionTimeoutMs, fallback.executionTimeoutMs, 1000, 24 * 60 * 60 * 1000),
    maxAttempts: clampNumber(source.maxAttempts, fallback.maxAttempts, 1, 20),
    retryDelayMs: clampNumber(source.retryDelayMs, fallback.retryDelayMs, 0, 60 * 60 * 1000),
    taskSessionRetentionDays: clampNumber(source.taskSessionRetentionDays, fallback.taskSessionRetentionDays, 0, 365)
  };
}

export function sanitizeDurableExecutionSettings(
  input: unknown,
  fallback: RuntimeSettings["durable"]
): RuntimeSettings["durable"] {
  const source = input && typeof input === "object"
    ? input as Record<string, unknown>
    : {};
  const mode = String(source.wakeupMode ?? fallback.wakeupMode).trim().toLowerCase();
  return {
    leaseDurationMs: clampNumber(source.leaseDurationMs, fallback.leaseDurationMs, 5_000, 24 * 60 * 60 * 1000),
    wakeupMode: mode === "file" || mode === "both" || mode === "db" ? mode : fallback.wakeupMode,
    wakeupRetentionDays: clampNumber(source.wakeupRetentionDays, fallback.wakeupRetentionDays, 0, 365),
    instanceGuard: source.instanceGuard === undefined
      ? fallback.instanceGuard
      : source.instanceGuard === true || String(source.instanceGuard).trim().toLowerCase() === "true"
  };
}

export function sanitizeModelRoutingConfig(input: unknown, fallback: ModelRoutingConfig): ModelRoutingConfig {
  const source = input && typeof input === "object" ? input as Record<string, unknown> : {};
  return {
    textModelKey: String(source.textModelKey ?? "").trim() || fallback.textModelKey,
    sttModelKey: String(source.sttModelKey ?? "").trim() || fallback.sttModelKey,
    ttsModelKey: String(source.ttsModelKey ?? "").trim() || fallback.ttsModelKey,
    compactionModelKey: String(source.compactionModelKey ?? "").trim(),
    subagentModelKey: String(source.subagentModelKey ?? "").trim() || fallback.subagentModelKey,
    subagentHaikuModelKey: String(source.subagentHaikuModelKey ?? "").trim(),
    subagentSonnetModelKey: String(source.subagentSonnetModelKey ?? "").trim(),
    subagentOpusModelKey: String(source.subagentOpusModelKey ?? "").trim(),
    subagentThinkingModelKey: String(source.subagentThinkingModelKey ?? "").trim()
  };
}

export function sanitizeModelFallback(input: unknown, fallback: ModelFallbackSettings): ModelFallbackSettings {
  const source = input && typeof input === "object" ? input as Record<string, unknown> : {};
  const mode = String(source.mode ?? fallback.mode).trim();
  const firstTokenTimeoutRaw = Number(source.firstTokenTimeoutMs);
  const firstTokenTimeoutMs = !Number.isFinite(firstTokenTimeoutRaw)
    ? fallback.firstTokenTimeoutMs
    : firstTokenTimeoutRaw <= 0
      ? 0
      : clampNumber(firstTokenTimeoutRaw, fallback.firstTokenTimeoutMs, 1000, 600000);
  return {
    mode: mode === "off" || mode === "any-enabled" ? mode : "same-provider",
    firstTokenTimeoutMs
  } as ModelFallbackSettings;
}

export function sanitizeCompaction(input: unknown, fallback: CompactionSettings): CompactionSettings {
  const source = input && typeof input === "object" ? input as Record<string, unknown> : {};
  const reserveTokensRaw = Number(source.reserveTokens);
  const keepRecentTokensRaw = Number(source.keepRecentTokens);
  const thresholdPercentRaw = Number(source.thresholdPercent);
  const defaultContextWindowRaw = Number(source.defaultContextWindow);
  return {
    enabled: source.enabled === undefined ? fallback.enabled : Boolean(source.enabled),
    thresholdPercent: Number.isFinite(thresholdPercentRaw) ? Math.max(10, Math.min(95, Math.round(thresholdPercentRaw))) : fallback.thresholdPercent,
    reserveTokens: Number.isFinite(reserveTokensRaw) ? Math.max(1024, Math.round(reserveTokensRaw)) : fallback.reserveTokens,
    keepRecentTokens: Number.isFinite(keepRecentTokensRaw) ? Math.max(2048, Math.round(keepRecentTokensRaw)) : fallback.keepRecentTokens,
    defaultContextWindow: Number.isFinite(defaultContextWindowRaw) ? Math.max(1024, Math.round(defaultContextWindowRaw)) : fallback.defaultContextWindow
  };
}

export interface AiRoutingInput {
  providerMode?: unknown;
  piModelProvider?: unknown;
  piModelName?: unknown;
  defaultThinkingLevel?: unknown;
  defaultCustomProviderId?: unknown;
  modelRouting?: unknown;
  modelFallback?: unknown;
  compaction?: unknown;
  systemPrompt?: unknown;
  timezone?: unknown;
}

export function sanitizeAiRoutingConfig(input: AiRoutingInput, current: RuntimeSettings): Partial<RuntimeSettings> {
  const patch: Partial<RuntimeSettings> = {};
  if (input.providerMode !== undefined) {
    const mode = String(input.providerMode ?? "pi").toLowerCase();
    patch.providerMode = (mode === "custom" ? "custom" : "pi") as ProviderMode;
  }
  if (input.piModelProvider !== undefined) {
    const candidate = normalizePiProviderId(String(input.piModelProvider ?? ""));
    if (isKnownProvider(candidate)) patch.piModelProvider = candidate;
  }
  if (input.piModelName !== undefined) {
    patch.piModelName = String(input.piModelName ?? "").trim() || current.piModelName;
  }
  if (input.defaultThinkingLevel !== undefined) {
    patch.defaultThinkingLevel = sanitizeRuntimeThinkingLevel(input.defaultThinkingLevel, current.defaultThinkingLevel);
  }
  if (input.defaultCustomProviderId !== undefined) {
    patch.defaultCustomProviderId = String(input.defaultCustomProviderId ?? "").trim();
  }
  if (input.modelRouting !== undefined) {
    patch.modelRouting = sanitizeModelRoutingConfig(input.modelRouting, current.modelRouting);
  }
  if (input.modelFallback !== undefined) {
    patch.modelFallback = sanitizeModelFallback(input.modelFallback, current.modelFallback);
  }
  if (input.compaction !== undefined) {
    patch.compaction = sanitizeCompaction(input.compaction, current.compaction);
  }
  if (input.systemPrompt !== undefined) {
    patch.systemPrompt = String(input.systemPrompt ?? "").trim() || defaultRuntimeSettings.systemPrompt;
  }
  if (input.timezone !== undefined) {
    patch.timezone = String(input.timezone ?? "").trim();
  }
  return patch;
}

export function sanitizeSettings(input: { [K in keyof RuntimeSettings]?: unknown }, current: RuntimeSettings): RuntimeSettings {
  const next = {
    ...current,
    ...input
  } as RuntimeSettings;

  const mode = String(next.providerMode ?? "pi").toLowerCase();
  next.providerMode = (mode === "custom" ? "custom" : "pi") as ProviderMode;

  const providerCandidate = normalizePiProviderId(String(next.piModelProvider ?? ""));
  if (isKnownProvider(providerCandidate)) next.piModelProvider = providerCandidate;
  else next.piModelProvider = current.piModelProvider;

  next.piModelName = String(next.piModelName ?? "").trim() || current.piModelName;
  const rows = normalizeProviderConfigRows(Array.isArray(next.customProviders) ? next.customProviders : current.customProviders);
  const dedup = new Set<string>();
  const customProviders: CustomProviderConfig[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const id = String(row.id ?? "").trim() || `custom-${Math.random().toString(36).slice(2, 8)}`;
    if (dedup.has(id)) continue;
    dedup.add(id);
    const rawModels = Array.isArray((row as { models?: unknown }).models)
      ? ((row as { models: unknown[] }).models ?? [])
      : [];
    const legacyModel = String((row as { model?: unknown }).model ?? "").trim();
    const models: ProviderModelConfig[] = [];
    for (const m of rawModels) {
      if (typeof m === "string") {
        const id = m.trim();
        if (id) {
          models.push({
            id,
            tags: [...DEFAULT_MODEL_TAGS],
            supportedRoles: sanitizeRoles((row as { supportedRoles?: unknown }).supportedRoles),
            enabled: true
          });
        }
        continue;
      }
      if (!m || typeof m !== "object") continue;
      const modelObj = m as {
        id?: unknown;
        model?: unknown;
        alias?: unknown;
        tags?: unknown;
        supportedRoles?: unknown;
        verification?: unknown;
        contextWindow?: unknown;
        samplingParams?: unknown;
        enabled?: unknown;
      };
      const id = String(modelObj.id ?? modelObj.model ?? "").trim();
      if (!id) continue;
      const alias = String(modelObj.alias ?? "").trim();
      const rawVerification = modelObj.verification && typeof modelObj.verification === "object"
        ? modelObj.verification as Record<string, unknown>
        : {};
      const verification = Object.fromEntries(
        Object.entries(rawVerification)
          .map(([key, value]) => [String(key).trim(), String(value ?? "").trim()])
          .filter(([key, value]) =>
            ["text", "vision", "audio_input", "stt", "tts", "tool"].includes(key) &&
            ["untested", "passed", "failed"].includes(value)
          )
      ) as ProviderModelConfig["verification"];
      models.push({
        id,
        alias: alias || undefined,
        tags: sanitizeModelTags(modelObj.tags),
        supportedRoles: sanitizeRoles(modelObj.supportedRoles ?? (row as { supportedRoles?: unknown }).supportedRoles),
        contextWindow: typeof modelObj.contextWindow === "number" && modelObj.contextWindow > 0 ? modelObj.contextWindow : undefined,
        samplingParams: sanitizeSamplingParams(modelObj.samplingParams),
        enabled: modelObj.enabled !== false,
        verification: Object.keys(verification ?? {}).length > 0 ? verification : undefined
      });
    }
    if (models.length === 0 && legacyModel) {
      models.push({
        id: legacyModel,
        tags: [...DEFAULT_MODEL_TAGS],
        supportedRoles: sanitizeRoles((row as { supportedRoles?: unknown }).supportedRoles),
        contextWindow: undefined,
        enabled: true
      });
    }
    const modelIds = models.map((m) => m.id);
    const defaultModelRaw = String((row as { defaultModel?: unknown }).defaultModel ?? "").trim();
    const defaultModel = modelIds.includes(defaultModelRaw) ? defaultModelRaw : (modelIds[0] ?? "");
    const name = String(row.name ?? "").trim() || id;
    const baseUrl = String(row.baseUrl ?? "").trim();
    const protocol = sanitizeCustomProviderProtocol((row as { protocol?: unknown }).protocol);
    customProviders.push({
      id,
      name,
      enabled: row.enabled === undefined ? !isKnownProvider(normalizePiProviderId(id)) : Boolean(row.enabled),
      protocol,
      baseUrl,
      apiKey: String(row.apiKey ?? "").trim(),
      models,
      defaultModel,
      embeddingModel: String((row as { embeddingModel?: unknown }).embeddingModel ?? "").trim() || undefined,
      path: String(row.path ?? "").trim() || (protocol === "anthropic" ? "/v1/messages" : "/v1/chat/completions"),
      sttPath: String((row as { sttPath?: unknown }).sttPath ?? "").trim() || undefined,
      thinkingFormat: resolveCustomProviderThinkingFormat(
        (row as { thinkingFormat?: unknown }).thinkingFormat,
        { id, name, baseUrl }
      )
    });
  }
  next.customProviders = customProviders;
  next.defaultCustomProviderId = selectDefaultCustomProvider(
    customProviders, String(next.defaultCustomProviderId ?? "").trim()
  )?.id ?? "";

  next.modelRouting = {
    textModelKey: String((next as { modelRouting?: { textModelKey?: unknown } }).modelRouting?.textModelKey ?? "").trim(),
    sttModelKey: String((next as { modelRouting?: { sttModelKey?: unknown } }).modelRouting?.sttModelKey ?? "").trim(),
    ttsModelKey: String((next as { modelRouting?: { ttsModelKey?: unknown } }).modelRouting?.ttsModelKey ?? "").trim(),
    compactionModelKey: String((next as { modelRouting?: { compactionModelKey?: unknown } }).modelRouting?.compactionModelKey ?? "").trim(),
    subagentModelKey: String((next as { modelRouting?: { subagentModelKey?: unknown } }).modelRouting?.subagentModelKey ?? "").trim(),
    subagentHaikuModelKey: String((next as { modelRouting?: { subagentHaikuModelKey?: unknown } }).modelRouting?.subagentHaikuModelKey ?? "").trim(),
    subagentSonnetModelKey: String((next as { modelRouting?: { subagentSonnetModelKey?: unknown } }).modelRouting?.subagentSonnetModelKey ?? "").trim(),
    subagentOpusModelKey: String((next as { modelRouting?: { subagentOpusModelKey?: unknown } }).modelRouting?.subagentOpusModelKey ?? "").trim(),
    subagentThinkingModelKey: String((next as { modelRouting?: { subagentThinkingModelKey?: unknown } }).modelRouting?.subagentThinkingModelKey ?? "").trim()
  };
  const fallbackMode = String(
    (next as { modelFallback?: { mode?: unknown } }).modelFallback?.mode ??
    current.modelFallback.mode
  ).trim();
  const firstTokenTimeoutRaw = Number(
    (next as { modelFallback?: { firstTokenTimeoutMs?: unknown } }).modelFallback?.firstTokenTimeoutMs
  );
  // 0 (or a falsy value) disables the guard; any positive value is clamped to a
  // sane 1s–10min window so a typo can't make it fire after one millisecond.
  const firstTokenTimeoutMs = !Number.isFinite(firstTokenTimeoutRaw)
    ? current.modelFallback.firstTokenTimeoutMs
    : firstTokenTimeoutRaw <= 0
      ? 0
      : clampNumber(firstTokenTimeoutRaw, current.modelFallback.firstTokenTimeoutMs, 1000, 600000);
  next.modelFallback = {
    mode: fallbackMode === "off" || fallbackMode === "any-enabled" ? fallbackMode : "same-provider",
    firstTokenTimeoutMs
  };
  next.defaultThinkingLevel = sanitizeRuntimeThinkingLevel(
    (next as { defaultThinkingLevel?: unknown }).defaultThinkingLevel,
    current.defaultThinkingLevel
  );
  next.adaptiveThinking = sanitizeAdaptiveThinkingSettings(
    (next as { adaptiveThinking?: unknown }).adaptiveThinking,
    current.adaptiveThinking
  );
  const compactionInput = next.compaction ?? current.compaction;
  const reserveTokensRaw = Number(compactionInput?.reserveTokens ?? current.compaction.reserveTokens);
  const keepRecentTokensRaw = Number(compactionInput?.keepRecentTokens ?? current.compaction.keepRecentTokens);
  const thresholdPercentRaw = Number(compactionInput?.thresholdPercent ?? current.compaction.thresholdPercent);
  const defaultContextWindowRaw = Number(compactionInput?.defaultContextWindow ?? current.compaction.defaultContextWindow);
  next.compaction = {
    enabled: compactionInput?.enabled === undefined ? current.compaction.enabled : Boolean(compactionInput.enabled),
    thresholdPercent: Number.isFinite(thresholdPercentRaw) ? Math.max(10, Math.min(95, Math.round(thresholdPercentRaw))) : current.compaction.thresholdPercent,
    reserveTokens: Number.isFinite(reserveTokensRaw) ? Math.max(1024, Math.round(reserveTokensRaw)) : current.compaction.reserveTokens,
    keepRecentTokens: Number.isFinite(keepRecentTokensRaw) ? Math.max(2048, Math.round(keepRecentTokensRaw)) : current.compaction.keepRecentTokens,
    defaultContextWindow: Number.isFinite(defaultContextWindowRaw) ? Math.max(1024, Math.round(defaultContextWindowRaw)) : current.compaction.defaultContextWindow
  };

  next.systemPrompt = String(next.systemPrompt ?? "").trim() || defaultRuntimeSettings.systemPrompt;
  next.locale = next.locale === "zh-CN" ? "zh-CN" : "en-US";
  const sanitizedAgents = sanitizeAgents(next.agents ?? current.agents);
  next.agents = sanitizedAgents.length > 0 ? sanitizedAgents : [defaultAgentSettings()];
  next.defaultAgentId = String(next.defaultAgentId ?? current.defaultAgentId ?? "default").trim();
  next.deletedAgentIds = Array.isArray(next.deletedAgentIds) ? [...new Set(next.deletedAgentIds.map(String))] : [];
  next.pendingAgentDeletions = Array.isArray(next.pendingAgentDeletions)
    ? [...new Set(next.pendingAgentDeletions.map(String))].filter(id => !next.deletedAgentIds.includes(id))
    : [];
  if (!next.deletedAgentIds.includes(DEFAULT_AGENT_ID) && !next.agents.some(agent => agent.id === DEFAULT_AGENT_ID)) {
    next.agents.unshift(defaultAgentSettings());
  }
  next.desktopNavigation = withHandoverState(sanitizeDesktopNavigation(next.desktopNavigation), current.desktopNavigation);
  const sanitizedTelegramBots = sanitizeTelegramBots(next.telegramBots);
  const sanitizedFeishuBots = sanitizeFeishuBots(next.feishuBots);
  const sanitizedQQBots = sanitizeQQBots(next.qqBots);
  const legacyToken = String(next.telegramBotToken ?? "").trim();
  const legacyAllowed = Array.isArray(next.telegramAllowedChatIds)
    ? next.telegramAllowedChatIds.map((v) => String(v).trim()).filter(Boolean)
    : current.telegramAllowedChatIds;
  next.telegramBots = sanitizedTelegramBots.length > 0
    ? sanitizedTelegramBots
    : (legacyToken
      ? [{
        id: "default",
        name: "Default Bot",
        token: legacyToken,
        allowedChatIds: legacyAllowed
      }]
      : []);

  next.feishuBots = sanitizedFeishuBots;
  next.qqBots = sanitizedQQBots;
  next.mcpServers = sanitizeMcpServers(next.mcpServers ?? current.mcpServers);
  next.openConnector = sanitizeOpenConnector(next.openConnector ?? current.openConnector, current.openConnector);
  next.searchRouting = sanitizeSearchRoutingSettings(next.searchRouting ?? current.searchRouting, current.searchRouting);
  next.skillDrafts = sanitizeSkillDraftSettings(next.skillDrafts ?? current.skillDrafts, current.skillDrafts);
  next.webSearch = sanitizeWebSearchSettings(next.webSearch ?? current.webSearch, current.webSearch);
  next.imageGenerate = sanitizeImageGenerateSettings(next.imageGenerate ?? current.imageGenerate, current.imageGenerate);
  next.imageRecognition = sanitizeImageRecognitionSettings(next.imageRecognition ?? current.imageRecognition, current.imageRecognition);
  next.videoGenerate = sanitizeVideoGenerateSettings(next.videoGenerate ?? current.videoGenerate, current.videoGenerate);
  next.ttsGenerate = sanitizeTtsGenerateSettings(next.ttsGenerate ?? current.ttsGenerate, current.ttsGenerate);
  next.toolSandbox = sanitizeToolSandboxSettings(next.toolSandbox ?? current.toolSandbox, current.toolSandbox);
  // An unrecognized mode keeps the current one rather than silently becoming a
  // stricter or looser gate: a request-level value is an override, never a
  // second source of defaults.
  next.permissionMode = PERMISSION_MODES.includes(next.permissionMode as PermissionMode)
    ? (next.permissionMode as PermissionMode)
    : (current.permissionMode ?? DEFAULT_PERMISSION_MODE);
  next.hostTools = sanitizeHostToolSettings(next.hostTools ?? current.hostTools);
  next.disabledSkillPaths = Array.isArray(next.disabledSkillPaths)
    ? next.disabledSkillPaths.map((v) => String(v).trim()).filter(Boolean)
    : current.disabledSkillPaths;
  next.channels = sanitizeChannels(next.channels, next.telegramBots, next.feishuBots, next.qqBots, current.channels);
  if (next.agents.some((agent) => agent.id === DEFAULT_AGENT_ID)) {
    const webInstances = Array.isArray(next.channels.web?.instances) ? next.channels.web.instances : [];
    next.channels.web = {
      instances: webInstances.length > 0
        ? webInstances.map((instance) =>
          instance.id === "default" && !String(instance.agentId ?? "").trim()
            ? { ...instance, agentId: DEFAULT_AGENT_ID }
            : instance
        )
        : [{
          id: "default",
          name: "Default Web",
          enabled: true,
          agentId: DEFAULT_AGENT_ID,
          credentials: {},
          allowedChatIds: []
        }]
    };
  }

  const displayInput = next.display ?? current.display;
  next.display = {
    toolProgress: displayInput && ["off", "new", "all", "verbose"].includes(String(displayInput.toolProgress)) ? (displayInput.toolProgress as any) : (current.display?.toolProgress ?? "all"),
    showReasoning: displayInput && ["off", "on", "stream", "new"].includes(String(displayInput.showReasoning)) ? (displayInput.showReasoning as any) : (current.display?.showReasoning ?? "off"),
    gatewayNotifyInterval: displayInput && !isNaN(Number(displayInput.gatewayNotifyInterval)) ? Number(displayInput.gatewayNotifyInterval) : (current.display?.gatewayNotifyInterval ?? 0),
    runLogNotice: displayInput?.runLogNotice === undefined ? (current.display?.runLogNotice ?? false) : Boolean(displayInput.runLogNotice)
  };

  next.telegramBotToken = next.telegramBots[0]?.token ?? "";
  next.telegramAllowedChatIds = next.telegramBots[0]?.allowedChatIds ?? [];
  const memoryPluginInput = next.plugins?.memory ?? current.plugins.memory;
  // Dynamic feature-plugin settings live as extra keys on plugins (keyed by
  // each plugin's settingsKey); carry them through so a save never drops them.
  const currentPluginExtras = Object.fromEntries(
    Object.entries(current.plugins as unknown as Record<string, unknown>)
      .filter(([key]) => !RESERVED_PLUGIN_KEYS.includes(key))
  );
  const nextPluginExtras = next.plugins
    ? Object.fromEntries(
        Object.entries(next.plugins as unknown as Record<string, unknown>)
          .filter(([key]) => !RESERVED_PLUGIN_KEYS.includes(key))
      )
    : {};
  next.plugins = {
    ...currentPluginExtras,
    ...nextPluginExtras,
    entries: sanitizePluginEntries(next.plugins?.entries, current.plugins.entries ?? {}),
    memory: sanitizeMemoryPluginSettings(memoryPluginInput, current.plugins.memory),
    cloudflareHtml: sanitizeCloudflareHtmlPluginSettings(
      next.plugins?.cloudflareHtml ?? current.plugins.cloudflareHtml,
      current.plugins.cloudflareHtml
    ),
    hooks: sanitizeHookPluginEntries(next.plugins?.hooks ?? current.plugins.hooks),
    piExtensions: sanitizePiExtensionSettings(
      next.plugins?.piExtensions ?? current.plugins.piExtensions,
      current.plugins.piExtensions ?? defaultRuntimeSettings.plugins.piExtensions
    ),
    miniApps: sanitizeMiniAppSettings(
      next.plugins?.miniApps ?? current.plugins.miniApps,
      current.plugins.miniApps ?? defaultRuntimeSettings.plugins.miniApps
    )
  } as RuntimeSettings["plugins"];

  migrateLegacyEmbeddingModels(next);

  next.budget = sanitizeBudgetSettings(next.budget ?? current.budget, current.budget);
  next.subagentRuntime = sanitizeSubagentRuntimeSettings(
    next.subagentRuntime ?? current.subagentRuntime,
    current.subagentRuntime
  );
  next.events = sanitizeEventExecutionSettings(next.events ?? current.events, current.events);
  next.durable = sanitizeDurableExecutionSettings(
    next.durable ?? current.durable,
    current.durable ?? defaultRuntimeSettings.durable
  );

  const browserInput = next.browserAutomation ?? current.browserAutomation;
  const browserTimeoutRaw = browserInput?.defaultTimeoutMs;
  next.browserAutomation = {
    defaultTimeoutMs: browserTimeoutRaw != null && Number.isFinite(Number(browserTimeoutRaw))
      ? Math.max(5000, Math.min(300000, Math.round(Number(browserTimeoutRaw))))
      : current.browserAutomation.defaultTimeoutMs
  };
  next.sessionAutoArchive = sanitizeSessionAutoArchiveSettings(
    next.sessionAutoArchive ?? current.sessionAutoArchive,
    current.sessionAutoArchive ?? defaultRuntimeSettings.sessionAutoArchive
  );
  next.superMomoLiveReply = sanitizeSuperMomoLiveReplySettings(
    next.superMomoLiveReply ?? current.superMomoLiveReply,
    current.superMomoLiveReply ?? defaultRuntimeSettings.superMomoLiveReply
  );
  next.attentionDigest = sanitizeAttentionDigestSettings(
    next.attentionDigest ?? current.attentionDigest,
    current.attentionDigest ?? defaultRuntimeSettings.attentionDigest
  );

  return next;
}
