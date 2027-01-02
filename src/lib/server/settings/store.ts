import { migrateLegacyEmbeddingModels, sanitizeAgents, sanitizeAttentionDigestSettings, sanitizeChannelSuperMomoSettings, sanitizeSuperMomoLiveReplySettings } from "./sanitize.js";
import { normalizeProviderConfigRows, selectDefaultCustomProvider } from "./providerIdentity.js";
import { DatabaseSync } from "node:sqlite";
import {
  type AgentSettings,
  DEFAULT_AGENT_ID,
  normalizeChannelAgentId,
  type ChannelSettingsMap,
  defaultRuntimeSettings,
  defaultAgentSettings,
  sanitizeAgentModelRouting,
  type ModelCapabilityTag,
  type ModelCapabilityVerification,
  type ProviderModelConfig,
  type CustomProviderConfig,
  type CustomProviderProtocol,
  type TelegramBotConfig,
  type FeishuBotConfig,
  type QQBotConfig,
  isKnownProvider,
  normalizePiProviderId,
  type ProviderMode,
  type RuntimeSettings,
  type WebSearchEngineId,
  type WebSearchEngineSelectionStrategy,
  type WebSearchRoute,
  type VideoGenerateEngineId,
  type VideoGenerateSettings,
  type TtsGenerateSettings
} from "$lib/server/settings/index.js";
import { sanitizeHostToolSettings } from "$lib/server/settings/hostTools.js";
import { sanitizeToolSandboxSettings } from "$lib/server/settings/toolSandbox.js";
import {
  RESERVED_PLUGIN_KEYS,
  sanitizeChannelInstanceDisplaySettings,
  sanitizeChannelInstanceIdleCompactionSettings,
  sanitizeHookPluginEntries,
  sanitizeImageGenerateSettings as sanitizeImageGenerateConfig,
  sanitizeImageRecognitionSettings,
  sanitizeMemoryPluginSettings,
  sanitizeMiniAppSettings,
  sanitizePiExtensionSettings,
  sanitizePluginEntries,
  sanitizeSessionAutoArchiveSettings,
  sanitizeTtsGenerateSettings,
  sanitizeAdaptiveThinkingSettings,
  sanitizeDesktopNavigation,
  sanitizeMcpServers,
  sanitizeSearchRoutingSettings
} from "$lib/server/settings/sanitize.js";
import {
  resolveCustomProviderThinkingFormat,
  sanitizeRuntimeThinkingLevel
} from "$lib/server/settings/thinking.js";
import { ensureSqliteParentDir, readJsonFile, storagePaths, writeJsonFile } from "$lib/server/infra/db/storage.js";
import { normalizeTimeZone } from "$lib/server/time.js";
import { deriveToolFailureBudget } from "$lib/server/agent/core/runtimeBudget.js";
import { PERMISSION_MODES, type PermissionMode } from "$lib/server/agent/permissions/decidePermission.js";

type DynamicSettingKey =
  | "customProviders"
  | "channels"
  | "agents"
  | "webSearch"
  | "imageGenerate"
  | "imageRecognition"
  | "videoGenerate"
  | "ttsGenerate"
  | "toolSandbox"
  | "desktopNavigation";
const DYNAMIC_SETTING_KEYS: DynamicSettingKey[] = [
  "customProviders",
  "channels",
  "agents",
  "webSearch",
  "imageGenerate",
  "imageRecognition",
  "videoGenerate",
  "ttsGenerate",
  "toolSandbox",
  "desktopNavigation"
];

interface RawSettings {
  providerMode?: string;
  piModelProvider?: string;
  piModelName?: string;
  defaultThinkingLevel?: string;
  adaptiveThinking?: unknown;
  customProviders?: unknown;
  defaultCustomProviderId?: string;
  modelRouting?: {
    textModelKey?: string;
    sttModelKey?: string;
    ttsModelKey?: string;
    compactionModelKey?: string;
    subagentModelKey?: string;
    subagentHaikuModelKey?: string;
    subagentSonnetModelKey?: string;
    subagentOpusModelKey?: string;
    subagentThinkingModelKey?: string;
  };
  modelFallback?: {
    mode?: string;
    firstTokenTimeoutMs?: number | string;
  };
  compaction?: {
    enabled?: boolean | string;
    thresholdPercent?: number | string;
    reserveTokens?: number | string;
    keepRecentTokens?: number | string;
    defaultContextWindow?: number | string;
  };
  systemPrompt?: string;
  superMomoLiveReply?: unknown;
  attentionDigest?: unknown;
  locale?: string;
  serverPort?: number | string;
  maxOutputTokens?: number | string;
  plugins?: {
    entries?: unknown;
    memory?: {
      enabled?: boolean | string;
      backend?: string;
      core?: string;
      idleExtractionMinutes?: number | string;
      reflectionTime?: string;
      reflectionModelKey?: string;
      reflectionNotifications?: boolean;
      reflectionNotificationTarget?: unknown;
      dailyMaterials?: Record<string, unknown>;
    };
    hooks?: unknown;
    cloudflareHtml?: {
      enabled?: boolean | string;
      accessMode?: string;
      workerBaseHost?: string;
      publicBaseHost?: string;
      publicBaseUrl?: string;
      routePrefix?: string;
      bucketName?: string;
      accountId?: string;
      accessKeyId?: string;
      secretAccessKey?: string;
      objectPrefix?: string;
    };
    piExtensions?: unknown;
    miniApps?: unknown;
  };
  telegramBots?: unknown;
  agents?: unknown;
  defaultAgentId?: string;
  deletedAgentIds?: string[];
  pendingAgentDeletions?: string[];
  desktopNavigation?: unknown;
  channels?: unknown;
  telegramBotToken?: string;
  telegramAllowedChatIds?: string[] | string;
  customAiBaseUrl?: string;
  customAiApiKey?: string;
  customAiModel?: string;
  customAiPath?: string;
  timezone?: string;
  feishuBots?: unknown;
  qqBots?: unknown;
  mcpServers?: unknown;
  openConnector?: unknown;
  searchRouting?: unknown;
  /** Legacy persisted shape; migrated into `searchRouting.skills` on load. */
  skillSearch?: unknown;
  skillDrafts?: unknown;
  webSearch?: unknown;
  imageGenerate?: unknown;
  imageRecognition?: unknown;
  videoGenerate?: unknown;
  ttsGenerate?: unknown;
  toolSandbox?: unknown;
  permissionMode?: unknown;
  hostTools?: unknown;
  disabledSkillPaths?: unknown;
  budget?: {
    maxToolCalls?: number | string;
    maxToolFailures?: number | string;
    maxModelAttempts?: number | string;
  };
  subagentRuntime?: {
    maxToolCalls?: number | string;
    maxToolFailures?: number | string;
    maxModelRetries?: number | string;
    deadlineMs?: number | string;
    maxTasks?: number | string;
    maxConcurrency?: number | string;
    compactionEnabled?: boolean | string;
    persistSessions?: boolean | string;
  };
  events?: {
    executionTimeoutMs?: number | string;
    maxAttempts?: number | string;
    retryDelayMs?: number | string;
    taskSessionRetentionDays?: number | string;
  };
  durable?: {
    leaseDurationMs?: number | string;
    wakeupMode?: string;
    wakeupRetentionDays?: number | string;
    instanceGuard?: boolean | string;
  };
  display?: unknown;
  browserAutomation?: {
    defaultTimeoutMs?: number | string;
  };
  sessionAutoArchive?: {
    enabled?: boolean | string;
    inactiveDays?: number | string;
    bots?: unknown;
  };
}

type ModelRole = "system" | "user" | "assistant" | "tool" | "developer";
const DEFAULT_ROLES: ModelRole[] = ["system", "user", "assistant", "tool"];
const ROLE_SET: ReadonlySet<string> = new Set(["system", "user", "assistant", "tool", "developer"]);
const CAPABILITY_SET: ReadonlySet<string> = new Set(["text", "vision", "audio_input", "stt", "tts", "tool"]);
const CAPABILITY_VERIFICATION_SET: ReadonlySet<string> = new Set(["untested", "passed", "failed"]);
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
const VIDEO_GENERATE_ENGINES: VideoGenerateEngineId[] = ["agnes", "volcengine"];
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

function sanitizeSkillDraftSettings(input: unknown): RuntimeSettings["skillDrafts"] {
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
      enabled: autoSave.enabled === undefined
        ? defaultRuntimeSettings.skillDrafts.autoSave.enabled
        : Boolean(autoSave.enabled),
      minToolCalls: clampNumber(
        autoSave.minToolCalls,
        defaultRuntimeSettings.skillDrafts.autoSave.minToolCalls,
        1,
        200
      ),
      allowRecoveredToolFailures: autoSave.allowRecoveredToolFailures === undefined
        ? defaultRuntimeSettings.skillDrafts.autoSave.allowRecoveredToolFailures
        : Boolean(autoSave.allowRecoveredToolFailures),
      allowModelRetries: autoSave.allowModelRetries === undefined
        ? defaultRuntimeSettings.skillDrafts.autoSave.allowModelRetries
        : Boolean(autoSave.allowModelRetries)
    },
    template: {
      skillPath: String(template.skillPath ?? defaultRuntimeSettings.skillDrafts.template.skillPath).trim()
    }
  };
}

function sanitizeWebSearchSettings(input: unknown): RuntimeSettings["webSearch"] {
  const source = input && typeof input === "object"
    ? input as Record<string, unknown>
    : {};
  const enginesSource = source.engines && typeof source.engines === "object"
    ? source.engines as Record<string, unknown>
    : {};
  const engines = Object.fromEntries(WEB_SEARCH_ENGINES.map((engine) => {
    const fallbackEngine = defaultRuntimeSettings.webSearch.engines[engine];
    const raw = enginesSource[engine] && typeof enginesSource[engine] === "object"
      ? enginesSource[engine] as Record<string, unknown>
      : {};
    return [engine, {
      enabled: raw.enabled === undefined ? fallbackEngine.enabled : Boolean(raw.enabled),
      apiKey: String(raw.apiKey ?? fallbackEngine.apiKey ?? "").trim(),
      baseUrl: String(raw.baseUrl ?? fallbackEngine.baseUrl ?? "").trim() || undefined
    }];
  })) as RuntimeSettings["webSearch"]["engines"];
  const rawRoute = String(source.defaultRoute ?? defaultRuntimeSettings.webSearch.defaultRoute).trim();
  const route = (LEGACY_WEB_SEARCH_ROUTE_MAP[rawRoute] ?? rawRoute) as WebSearchRoute;
  const engine = String(source.defaultEngine ?? defaultRuntimeSettings.webSearch.defaultEngine).trim() as WebSearchEngineId | "auto";
  const engineSelectionStrategy = String(
    source.engineSelectionStrategy ?? defaultRuntimeSettings.webSearch.engineSelectionStrategy
  ).trim() as WebSearchEngineSelectionStrategy;
  return {
    enabled: source.enabled === undefined ? defaultRuntimeSettings.webSearch.enabled : Boolean(source.enabled),
    defaultRoute: WEB_SEARCH_ROUTES.includes(route) ? route : defaultRuntimeSettings.webSearch.defaultRoute,
    defaultEngine: engine === "auto" || WEB_SEARCH_ENGINES.includes(engine) ? engine : defaultRuntimeSettings.webSearch.defaultEngine,
    engineSelectionStrategy: WEB_SEARCH_ENGINE_SELECTION_STRATEGIES.includes(engineSelectionStrategy)
      ? engineSelectionStrategy
      : defaultRuntimeSettings.webSearch.engineSelectionStrategy,
    maxResults: clampNumber(source.maxResults, defaultRuntimeSettings.webSearch.maxResults, 1, 20),
    timeoutMs: clampNumber(source.timeoutMs, defaultRuntimeSettings.webSearch.timeoutMs, 1000, 120000),
    retryTimeoutMs: clampNumber(source.retryTimeoutMs, defaultRuntimeSettings.webSearch.retryTimeoutMs, 1000, 180000),
    engines
  };
}

function sanitizeVideoGenerateSettings(input: unknown): RuntimeSettings["videoGenerate"] {
  const source = input && typeof input === "object"
    ? input as Record<string, unknown>
    : {};
  const enginesSource = source.engines && typeof source.engines === "object"
    ? source.engines as Record<string, unknown>
    : {};
  const requestedDefaultEngine = String(source.defaultEngine ?? defaultRuntimeSettings.videoGenerate.defaultEngine).trim() as VideoGenerateEngineId | "auto";
  const engines = Object.fromEntries(VIDEO_GENERATE_ENGINES.map((engine) => {
    const fallbackEngine = defaultRuntimeSettings.videoGenerate.engines[engine];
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
    enabled: source.enabled === undefined ? defaultRuntimeSettings.videoGenerate.enabled : Boolean(source.enabled),
    defaultEngine: requestedDefaultEngine === "auto" || VIDEO_GENERATE_ENGINES.includes(requestedDefaultEngine) ? requestedDefaultEngine : defaultRuntimeSettings.videoGenerate.defaultEngine,
    engines
  };
}


function sanitizeBudgetSettings(input: unknown): RuntimeSettings["budget"] {
  const source = input && typeof input === "object"
    ? input as Record<string, unknown>
    : {};
  const maxToolCallsRaw = Number(source.maxToolCalls ?? defaultRuntimeSettings.budget.maxToolCalls);
  const maxModelAttemptsRaw = Number(source.maxModelAttempts ?? defaultRuntimeSettings.budget.maxModelAttempts);

  const maxToolCalls = Number.isFinite(maxToolCallsRaw)
    ? Math.max(1, Math.min(500, Math.round(maxToolCallsRaw)))
    : defaultRuntimeSettings.budget.maxToolCalls;
  // Raising `maxToolCalls` alone used to leave the failure budget at 6, so a
  // 100-call run still died on its sixth failed tool. An explicit
  // `maxToolFailures` always wins; otherwise it follows the tool-call budget.
  const maxToolFailuresFallback = source.maxToolCalls != null && source.maxToolFailures == null
    ? deriveToolFailureBudget(maxToolCalls)
    : defaultRuntimeSettings.budget.maxToolFailures;
  const maxToolFailuresRaw = Number(source.maxToolFailures ?? maxToolFailuresFallback);
  const maxToolFailures = Number.isFinite(maxToolFailuresRaw)
    ? Math.max(1, Math.min(100, Math.round(maxToolFailuresRaw)))
    : maxToolFailuresFallback;
  const maxModelAttempts = Number.isFinite(maxModelAttemptsRaw)
    ? Math.max(1, Math.min(100, Math.round(maxModelAttemptsRaw)))
    : defaultRuntimeSettings.budget.maxModelAttempts;

  return {
    maxToolCalls,
    maxToolFailures,
    maxModelAttempts
  };
}

function sanitizeSubagentRuntimeSettings(input: unknown): RuntimeSettings["subagentRuntime"] {
  const source = input && typeof input === "object"
    ? input as Record<string, unknown>
    : {};
  const clamp = (key: string, fallback: number, min: number, max: number): number => {
    const raw = Number(source[key] ?? fallback);
    return Number.isFinite(raw) ? Math.max(min, Math.min(max, Math.round(raw))) : fallback;
  };
  const maxTasks = clamp("maxTasks", defaultRuntimeSettings.subagentRuntime.maxTasks, 1, 16);
  return {
    maxToolCalls: clamp("maxToolCalls", defaultRuntimeSettings.subagentRuntime.maxToolCalls, 1, 500),
    maxToolFailures: clamp("maxToolFailures", defaultRuntimeSettings.subagentRuntime.maxToolFailures, 1, 100),
    maxModelRetries: clamp("maxModelRetries", defaultRuntimeSettings.subagentRuntime.maxModelRetries, 1, 100),
    deadlineMs: clamp("deadlineMs", defaultRuntimeSettings.subagentRuntime.deadlineMs, 1000, 24 * 60 * 60 * 1000),
    maxTasks,
    maxConcurrency: Math.min(
      maxTasks,
      clamp("maxConcurrency", defaultRuntimeSettings.subagentRuntime.maxConcurrency, 1, 4)
    ),
    compactionEnabled: source.compactionEnabled === undefined
      ? defaultRuntimeSettings.subagentRuntime.compactionEnabled
      : String(source.compactionEnabled).toLowerCase() !== "false",
    persistSessions: source.persistSessions === undefined
      ? defaultRuntimeSettings.subagentRuntime.persistSessions
      : String(source.persistSessions).toLowerCase() !== "false"
  };
}


function sanitizeBrowserAutomationSettings(input: unknown): RuntimeSettings["browserAutomation"] {
  const source = input && typeof input === "object"
    ? input as Record<string, unknown>
    : {};
  const defaultTimeoutMsRaw = Number(source.defaultTimeoutMs ?? defaultRuntimeSettings.browserAutomation.defaultTimeoutMs);
  const defaultTimeoutMs = Number.isFinite(defaultTimeoutMsRaw)
    ? Math.max(5000, Math.min(300000, Math.round(defaultTimeoutMsRaw)))
    : defaultRuntimeSettings.browserAutomation.defaultTimeoutMs;
  return { defaultTimeoutMs };
}

function sanitizeEventExecutionSettings(input: unknown): RuntimeSettings["events"] {
  const source = input && typeof input === "object"
    ? input as Record<string, unknown>
    : {};
  const executionTimeoutMsRaw = Number(source.executionTimeoutMs ?? defaultRuntimeSettings.events.executionTimeoutMs);
  const maxAttemptsRaw = Number(source.maxAttempts ?? defaultRuntimeSettings.events.maxAttempts);
  const retryDelayMsRaw = Number(source.retryDelayMs ?? defaultRuntimeSettings.events.retryDelayMs);
  const taskSessionRetentionDaysRaw = Number(
    source.taskSessionRetentionDays ?? defaultRuntimeSettings.events.taskSessionRetentionDays
  );
  return {
    executionTimeoutMs: Number.isFinite(executionTimeoutMsRaw)
      ? Math.max(1000, Math.min(24 * 60 * 60 * 1000, Math.round(executionTimeoutMsRaw)))
      : defaultRuntimeSettings.events.executionTimeoutMs,
    maxAttempts: Number.isFinite(maxAttemptsRaw)
      ? Math.max(1, Math.min(20, Math.round(maxAttemptsRaw)))
      : defaultRuntimeSettings.events.maxAttempts,
    retryDelayMs: Number.isFinite(retryDelayMsRaw)
      ? Math.max(0, Math.min(60 * 60 * 1000, Math.round(retryDelayMsRaw)))
      : defaultRuntimeSettings.events.retryDelayMs,
    taskSessionRetentionDays: Number.isFinite(taskSessionRetentionDaysRaw)
      ? Math.max(0, Math.min(365, Math.round(taskSessionRetentionDaysRaw)))
      : defaultRuntimeSettings.events.taskSessionRetentionDays
  };
}

function sanitizeDurableExecutionSettings(input: unknown): RuntimeSettings["durable"] {
  const fallback = defaultRuntimeSettings.durable;
  const source = input && typeof input === "object"
    ? input as Record<string, unknown>
    : {};
  const leaseRaw = Number(source.leaseDurationMs ?? fallback.leaseDurationMs);
  const retentionRaw = Number(source.wakeupRetentionDays ?? fallback.wakeupRetentionDays);
  const mode = String(source.wakeupMode ?? fallback.wakeupMode).trim().toLowerCase();
  return {
    leaseDurationMs: Number.isFinite(leaseRaw)
      ? Math.max(5000, Math.min(24 * 60 * 60 * 1000, Math.round(leaseRaw)))
      : fallback.leaseDurationMs,
    wakeupMode: mode === "file" || mode === "both" || mode === "db" ? mode : fallback.wakeupMode,
    wakeupRetentionDays: Number.isFinite(retentionRaw)
      ? Math.max(0, Math.min(365, Math.round(retentionRaw)))
      : fallback.wakeupRetentionDays,
    instanceGuard: source.instanceGuard === undefined
      ? fallback.instanceGuard
      : source.instanceGuard === true || String(source.instanceGuard).trim().toLowerCase() === "true"
  };
}

function sanitizeCloudflareHtmlPluginSettings(input: unknown): RuntimeSettings["plugins"]["cloudflareHtml"] {
  const source = input && typeof input === "object"
    ? input as Record<string, unknown>
    : {};
  const enabledRaw = source.enabled;
  return {
    enabled: typeof enabledRaw === "boolean"
      ? enabledRaw
      : enabledRaw === undefined
        ? defaultRuntimeSettings.plugins.cloudflareHtml.enabled
        : String(enabledRaw).toLowerCase() === "true",
    accessMode: String(
      source.accessMode ?? defaultRuntimeSettings.plugins.cloudflareHtml.accessMode
    ).trim() === "direct"
      ? "direct"
      : "worker",
    workerBaseHost: String(
      source.workerBaseHost ??
      source.publicBaseUrl ??
      defaultRuntimeSettings.plugins.cloudflareHtml.workerBaseHost
    ).trim(),
    publicBaseHost: String(
      source.publicBaseHost ?? defaultRuntimeSettings.plugins.cloudflareHtml.publicBaseHost
    ).trim(),
    routePrefix: String(
      source.routePrefix ?? defaultRuntimeSettings.plugins.cloudflareHtml.routePrefix
    ).trim() || defaultRuntimeSettings.plugins.cloudflareHtml.routePrefix,
    bucketName: String(
      source.bucketName ?? defaultRuntimeSettings.plugins.cloudflareHtml.bucketName
    ).trim(),
    accountId: String(
      source.accountId ?? defaultRuntimeSettings.plugins.cloudflareHtml.accountId
    ).trim(),
    accessKeyId: String(
      source.accessKeyId ?? defaultRuntimeSettings.plugins.cloudflareHtml.accessKeyId
    ).trim(),
    secretAccessKey: String(
      source.secretAccessKey ?? defaultRuntimeSettings.plugins.cloudflareHtml.secretAccessKey
    ).trim(),
    objectPrefix: String(
      source.objectPrefix ?? defaultRuntimeSettings.plugins.cloudflareHtml.objectPrefix
    ).trim() || defaultRuntimeSettings.plugins.cloudflareHtml.objectPrefix
  };
}

function sanitizeOpenConnector(input: unknown): RuntimeSettings["openConnector"] {
  const raw = input && typeof input === "object" ? input as Record<string, unknown> : {};
  const baseUrl = String(raw.baseUrl ?? "https://opc.eztoolab.com").trim().replace(/\/+$/, "");
  const consoleUrl = String(raw.consoleUrl ?? `${baseUrl}/providers`).trim().replace(/\/+$/, "");
  return {
    enabled: raw.enabled === undefined ? false : Boolean(raw.enabled),
    baseUrl,
    runtimeToken: String(raw.runtimeToken ?? "").trim(),
    consoleUrl
  };
}

function sanitizeRoles(input: unknown): ModelRole[] {
  if (!Array.isArray(input)) return [...DEFAULT_ROLES];
  const out: ModelRole[] = [];
  const dedup = new Set<string>();
  for (const raw of input) {
    const value = String(raw ?? "").trim();
    if (!ROLE_SET.has(value) || dedup.has(value)) continue;
    dedup.add(value);
    out.push(value as ModelRole);
  }
  return out.length > 0 ? out : [...DEFAULT_ROLES];
}

function sanitizeModelTags(input: unknown): ModelCapabilityTag[] {
  if (!Array.isArray(input)) return [...DEFAULT_MODEL_TAGS];
  const out: ModelCapabilityTag[] = [];
  const dedup = new Set<string>();
  for (const raw of input) {
    const value = String(raw ?? "").trim();
    if (!CAPABILITY_SET.has(value) || dedup.has(value)) continue;
    dedup.add(value);
    out.push(value as ModelCapabilityTag);
  }
  return out.length > 0 ? out : [...DEFAULT_MODEL_TAGS];
}

function sanitizeVerification(
  input: unknown
): Partial<Record<ModelCapabilityTag, ModelCapabilityVerification>> | undefined {
  if (!input || typeof input !== "object") return undefined;
  const source = input as Record<string, unknown>;
  const out: Partial<Record<ModelCapabilityTag, ModelCapabilityVerification>> = {};
  for (const [rawKey, rawValue] of Object.entries(source)) {
    const key = String(rawKey).trim();
    const value = String(rawValue ?? "").trim();
    if (!CAPABILITY_SET.has(key) || !CAPABILITY_VERIFICATION_SET.has(value)) continue;
    out[key as ModelCapabilityTag] = value as ModelCapabilityVerification;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function sanitizeModels(
  item: Record<string, unknown>,
  providerRoles: ModelRole[]
): { models: ProviderModelConfig[]; defaultModel: string } {
  const legacySingle = String(item.model ?? "").trim();
  const rawModels = Array.isArray(item.models) ? item.models : [];
  const models: ProviderModelConfig[] = [];
  for (const row of rawModels) {
    if (typeof row === "string") {
      const id = row.trim();
      if (id) models.push({ id, tags: [...DEFAULT_MODEL_TAGS], supportedRoles: [...providerRoles], enabled: true });
      continue;
    }
    if (!row || typeof row !== "object") continue;
    const obj = row as Record<string, unknown>;
    const id = String(obj.id ?? obj.model ?? "").trim();
    if (!id) continue;
    models.push({
      id,
      alias: String(obj.alias ?? "").trim() || undefined,
      tags: sanitizeModelTags(obj.tags),
      supportedRoles: sanitizeRoles(obj.supportedRoles ?? providerRoles),
      contextWindow: typeof obj.contextWindow === "number" && obj.contextWindow > 0 ? obj.contextWindow : undefined,
      samplingParams: sanitizeSamplingParams(obj.samplingParams),
      enabled: obj.enabled !== false,
      verification: sanitizeVerification(obj.verification)
    });
  }

  if (models.length === 0 && legacySingle) {
    models.push({ id: legacySingle, tags: [...DEFAULT_MODEL_TAGS], supportedRoles: [...providerRoles], enabled: true });
  }

  const defaultModelRaw = String(item.defaultModel ?? "").trim();
  const ids = models.map((m) => m.id);
  const defaultModel = ids.includes(defaultModelRaw) ? defaultModelRaw : (ids[0] ?? "");
  return { models, defaultModel };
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

function sanitizeMode(input: unknown): ProviderMode {
  return String(input ?? "").toLowerCase() === "custom" ? "custom" : "pi";
}

function sanitizeModelFallbackSettings(input: unknown): RuntimeSettings["modelFallback"] {
  const source = input && typeof input === "object"
    ? input as Record<string, unknown>
    : {};
  const mode = String(source.mode ?? defaultRuntimeSettings.modelFallback.mode).trim();
  const firstTokenTimeoutRaw = Number(source.firstTokenTimeoutMs);
  // 0 (or a falsy value) disables the first-token guard; any positive value is
  // clamped to a sane 1s–10min window.
  const firstTokenTimeoutMs = !Number.isFinite(firstTokenTimeoutRaw)
    ? defaultRuntimeSettings.modelFallback.firstTokenTimeoutMs
    : firstTokenTimeoutRaw <= 0
      ? 0
      : clampNumber(firstTokenTimeoutRaw, defaultRuntimeSettings.modelFallback.firstTokenTimeoutMs, 1000, 600000);
  return {
    mode: mode === "off" || mode === "any-enabled" ? mode : "same-provider",
    firstTokenTimeoutMs
  };
}

function normalizeBuiltInRouteKey(value: unknown): string {
  const raw = String(value ?? "").trim();
  const [mode, provider, ...rest] = raw.split("|");
  if (!provider || rest.length === 0) return raw;
  if (mode !== "custom" && mode !== "pi") return raw;
  const providerId = normalizePiProviderId(provider);
  const model = rest.join("|").trim();
  if (!model) return raw;
  // A pi route keeps its mode; a legacy provider id written before a rename is translated.
  if (mode === "pi") return providerId === provider.trim() ? raw : `pi|${providerId}|${model}`;
  if (!isKnownProvider(providerId)) return raw;
  return `pi|${providerId}|${model}`;
}

function sanitizeCustomProviderProtocol(input: unknown): CustomProviderProtocol {
  return String(input ?? "").trim() === "anthropic" ? "anthropic" : "openai-compatible";
}

function sanitizeCustomProviders(input: unknown): CustomProviderConfig[] {
  if (!Array.isArray(input)) return [];

  const out: CustomProviderConfig[] = [];
  const dedup = new Set<string>();

  for (const row of normalizeProviderConfigRows(input)) {
    if (!row || typeof row !== "object") continue;
    const item = row as Record<string, unknown>;
    const id = String(item.id ?? "").trim() || `custom-${Math.random().toString(36).slice(2, 8)}`;
    if (dedup.has(id)) continue;
    dedup.add(id);

    const providerRoles = sanitizeRoles(item.supportedRoles);
    const { models, defaultModel } = sanitizeModels(item, providerRoles);
    const name = String(item.name ?? "").trim() || id;
    const baseUrl = String(item.baseUrl ?? "").trim();
    const protocol = sanitizeCustomProviderProtocol(item.protocol);

    out.push({
      id,
      name,
      enabled: item.enabled === undefined ? !isKnownProvider(id) : Boolean(item.enabled),
      protocol,
      baseUrl,
      apiKey: String(item.apiKey ?? "").trim(),
      models,
      defaultModel,
      embeddingModel: String(item.embeddingModel ?? "").trim() || undefined,
      path: String(item.path ?? "").trim() || (protocol === "anthropic" ? "/v1/messages" : "/v1/chat/completions"),
      sttPath: String(item.sttPath ?? "").trim() || undefined,
      thinkingFormat: resolveCustomProviderThinkingFormat(item.thinkingFormat, { id, name, baseUrl })
    });
  }

  return out;
}

function sanitizeList(input: unknown): string[] {
  if (Array.isArray(input)) {
    return input.map((v) => String(v).trim()).filter(Boolean);
  }
  if (typeof input === "string") {
    return input
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);
  }
  return [];
}


function sanitizeTelegramBots(input: unknown): TelegramBotConfig[] {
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
      allowedChatIds: sanitizeList(item.allowedChatIds)
    });
  }

  return out;
}

function sanitizeFeishuBots(input: unknown): FeishuBotConfig[] {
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
      allowedChatIds: sanitizeList(item.allowedChatIds)
    });
  }

  return out;
}

function sanitizeQQBots(input: unknown): QQBotConfig[] {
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
      allowedChatIds: sanitizeList(item.allowedChatIds)
    });
  }

  return out;
}

function sanitizeChannels(
  input: unknown,
  telegramBots: TelegramBotConfig[],
  feishuBots: FeishuBotConfig[],
  qqBots: QQBotConfig[]
): ChannelSettingsMap {
  const channels: ChannelSettingsMap = {};
  const source = input && typeof input === "object" ? input as Record<string, unknown> : {};
  const hasExplicitTelegram = Object.prototype.hasOwnProperty.call(source, "telegram");
  const hasExplicitFeishu = Object.prototype.hasOwnProperty.call(source, "feishu");
  const hasExplicitQQ = Object.prototype.hasOwnProperty.call(source, "qq");

  for (const [key, rawValue] of Object.entries(source)) {
    if (!rawValue || typeof rawValue !== "object") continue;
    const rawInstances = Array.isArray((rawValue as { instances?: unknown }).instances)
      ? ((rawValue as { instances: unknown[] }).instances ?? [])
      : [];
    const instances = rawInstances
      .map((row) => {
        if (!row || typeof row !== "object") return null;
        const item = row as Record<string, unknown>;
        const id = String(item.id ?? "").trim();
        if (!id) return null;
        const credentialsSource = item.credentials && typeof item.credentials === "object"
          ? item.credentials as Record<string, unknown>
          : {};
        const idleCompaction = sanitizeChannelInstanceIdleCompactionSettings(item.idleCompaction, key);
        const superMomo = sanitizeChannelSuperMomoSettings(item.superMomo);
        return {
          id,
          name: String(item.name ?? "").trim() || id,
          enabled: item.enabled === undefined ? true : Boolean(item.enabled),
          agentId: normalizeChannelAgentId(item.agentId),
          credentials: Object.fromEntries(
            Object.entries(credentialsSource)
              .map(([credKey, credValue]) => [credKey, String(credValue ?? "").trim()])
              .filter(([, credValue]) => Boolean(credValue))
          ),
          allowedChatIds: sanitizeList(item.allowedChatIds),
          permissionMode: PERMISSION_MODES.includes(item.permissionMode as PermissionMode) ? (item.permissionMode as PermissionMode) : undefined,
          display: item.display ? sanitizeChannelInstanceDisplaySettings(item.display) : undefined,
          ...(idleCompaction ? { idleCompaction } : {}),
          ...(superMomo ? { superMomo } : {})
        };
      })
      .filter(Boolean) as ChannelSettingsMap[string]["instances"];

    channels[key] = { instances };
  }

  channels.telegram = channels.telegram ?? (hasExplicitTelegram ? channels.telegram : undefined) ?? {
    instances: telegramBots.map((bot) => ({
      id: bot.id,
      name: bot.name,
      enabled: true,
      agentId: DEFAULT_AGENT_ID,
      credentials: { token: bot.token },
      allowedChatIds: bot.allowedChatIds
    }))
  };

  channels.feishu = channels.feishu ?? (hasExplicitFeishu ? channels.feishu : undefined) ?? {
    instances: feishuBots.map((bot) => ({
      id: bot.id,
      name: bot.name,
      enabled: true,
      agentId: DEFAULT_AGENT_ID,
      credentials: {
        appId: bot.appId,
        appSecret: bot.appSecret,
        verificationToken: bot.verificationToken ?? "",
        encryptKey: bot.encryptKey ?? ""
      },
      allowedChatIds: bot.allowedChatIds
    }))
  };

  channels.qq = channels.qq ?? (hasExplicitQQ ? channels.qq : undefined) ?? {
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

function deriveTelegramBotsFromChannels(channels: ChannelSettingsMap): TelegramBotConfig[] {
  const instances = channels.telegram?.instances ?? [];
  const out: TelegramBotConfig[] = [];
  for (const instance of instances) {
    const token = String(instance.credentials?.token ?? "").trim();
    if (!token) continue;
    out.push({
      id: instance.id,
      name: instance.name || instance.id,
      token,
      allowedChatIds: Array.isArray(instance.allowedChatIds) ? instance.allowedChatIds : []
    });
  }
  return out;
}

function deriveFeishuBotsFromChannels(channels: ChannelSettingsMap): FeishuBotConfig[] {
  const instances = channels.feishu?.instances ?? [];
  const out: FeishuBotConfig[] = [];
  for (const instance of instances) {
    const appId = String(instance.credentials?.appId ?? "").trim();
    const appSecret = String(instance.credentials?.appSecret ?? "").trim();
    if (!appId || !appSecret) continue;
    out.push({
      id: instance.id,
      name: instance.name || instance.id,
      appId,
      appSecret,
      verificationToken: String(instance.credentials?.verificationToken ?? "").trim() || undefined,
      encryptKey: String(instance.credentials?.encryptKey ?? "").trim() || undefined,
      allowedChatIds: Array.isArray(instance.allowedChatIds) ? instance.allowedChatIds : []
    });
  }
  return out;
}

function deriveQQBotsFromChannels(channels: ChannelSettingsMap): QQBotConfig[] {
  const instances = channels.qq?.instances ?? [];
  const out: QQBotConfig[] = [];
  for (const instance of instances) {
    const appId = String(instance.credentials?.appId ?? "").trim();
    const clientSecret = String(instance.credentials?.clientSecret ?? "").trim();
    if (!appId || !clientSecret) continue;
    out.push({
      id: instance.id,
      name: instance.name || instance.id,
      appId,
      clientSecret,
      allowedChatIds: Array.isArray(instance.allowedChatIds) ? instance.allowedChatIds : []
    });
  }
  return out;
}

function migrateLegacyCustomProvider(raw: RawSettings): CustomProviderConfig[] {
  const baseUrl = String(raw.customAiBaseUrl ?? "").trim();
  const apiKey = String(raw.customAiApiKey ?? "").trim();
  const model = String(raw.customAiModel ?? "").trim();
  const path = String(raw.customAiPath ?? "").trim() || "/v1/chat/completions";
  if (!baseUrl && !apiKey && !model) return [];

  return [
    {
      id: "custom-legacy",
      name: "Custom (legacy)",
      enabled: true,
      protocol: "openai-compatible",
      baseUrl,
      apiKey,
      models: model ? [{ id: model, tags: ["text"], enabled: true, supportedRoles: [...DEFAULT_ROLES] }] : [],
      defaultModel: model,
      path
    }
  ];
}

function sanitize(raw: RawSettings): RuntimeSettings {
  const piProviderRaw = normalizePiProviderId(String(raw.piModelProvider ?? defaultRuntimeSettings.piModelProvider));
  const providers = sanitizeCustomProviders(raw.customProviders);
  const customProviders = providers.length > 0 ? providers : migrateLegacyCustomProvider(raw);

  const defaultCustomProviderId = selectDefaultCustomProvider(
    customProviders, String(raw.defaultCustomProviderId ?? "").trim()
  )?.id ?? "";

  const telegramBotsFromList = sanitizeTelegramBots(raw.telegramBots);
  const fallbackToken = String(raw.telegramBotToken ?? defaultRuntimeSettings.telegramBotToken).trim();
  const fallbackAllowed = sanitizeList(raw.telegramAllowedChatIds);
  const telegramBots = telegramBotsFromList.length > 0
    ? telegramBotsFromList
    : (fallbackToken
      ? [{
        id: "default",
        name: "Default Bot",
        token: fallbackToken,
        allowedChatIds: fallbackAllowed
      }]
      : []);
  const memoryEnabledRaw = raw.plugins?.memory?.enabled;
  const memoryEnabled = typeof memoryEnabledRaw === "boolean"
    ? memoryEnabledRaw
    : memoryEnabledRaw == null
      ? defaultRuntimeSettings.plugins.memory.enabled
      : String(memoryEnabledRaw).toLowerCase() === "true";
  // Full memory plugin block (reflection + daily materials included) so a
  // restart never resets fields the save path persisted.
  const memoryPlugin = sanitizeMemoryPluginSettings(
    { ...(raw.plugins?.memory ?? {}), enabled: memoryEnabled },
    defaultRuntimeSettings.plugins.memory
  );
  const cloudflareHtml = sanitizeCloudflareHtmlPluginSettings(raw.plugins?.cloudflareHtml);
  const hookPlugins = sanitizeHookPluginEntries(raw.plugins?.hooks);
  const piExtensions = sanitizePiExtensionSettings(
    raw.plugins?.piExtensions && typeof raw.plugins.piExtensions === "object" && !Array.isArray(raw.plugins.piExtensions) && !("mode" in raw.plugins.piExtensions)
      ? { ...raw.plugins.piExtensions, mode: "server" }
      : raw.plugins?.piExtensions,
    defaultRuntimeSettings.plugins.piExtensions
  );
  const miniApps = sanitizeMiniAppSettings(
    raw.plugins?.miniApps,
    defaultRuntimeSettings.plugins.miniApps
  );
  // Feature-plugin settings blobs (keyed by settingsKey) round-trip untouched.
  const pluginExtras = raw.plugins && typeof raw.plugins === "object"
    ? Object.fromEntries(
        Object.entries(raw.plugins as Record<string, unknown>)
          .filter(([key, value]) => !RESERVED_PLUGIN_KEYS.includes(key) && value && typeof value === "object")
      )
    : {};

  const feishuBotsFromList = sanitizeFeishuBots(raw.feishuBots);
  const feishuBots = feishuBotsFromList.length > 0 ? feishuBotsFromList : [];
  const qqBotsFromList = sanitizeQQBots(raw.qqBots);
  const qqBots = qqBotsFromList.length > 0 ? qqBotsFromList : [];
  const sanitizedAgents = sanitizeAgents(raw.agents);
  const agents = sanitizedAgents.length > 0 ? sanitizedAgents : [defaultAgentSettings()];
  if (!Array.isArray(raw.deletedAgentIds) || !raw.deletedAgentIds.includes(DEFAULT_AGENT_ID)) {
    if (!agents.some(agent => agent.id === DEFAULT_AGENT_ID)) agents.unshift(defaultAgentSettings());
  }
  const channels = sanitizeChannels(raw.channels, telegramBots, feishuBots, qqBots);
  if (agents.some((agent) => agent.id === DEFAULT_AGENT_ID)) {
    const webInstances = Array.isArray(channels.web?.instances) ? channels.web.instances : [];
    channels.web = {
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
  const effectiveTelegramBots = telegramBots.length > 0 ? telegramBots : deriveTelegramBotsFromChannels(channels);
  const effectiveFeishuBots = feishuBots.length > 0 ? feishuBots : deriveFeishuBotsFromChannels(channels);
  const effectiveQQBots = qqBots.length > 0 ? qqBots : deriveQQBotsFromChannels(channels);
  const primaryBot = effectiveTelegramBots[0];
  const mcpServers = sanitizeMcpServers(raw.mcpServers ?? defaultRuntimeSettings.mcpServers);
  const openConnector = sanitizeOpenConnector(raw.openConnector ?? defaultRuntimeSettings.openConnector);
  // Legacy `skillSearch` files migrate into the shared routing block; the
  // retired per-search endpoint credentials are dropped here.
  const hasCurrentSearchRouting = raw.searchRouting
    && typeof raw.searchRouting === "object"
    && ("skills" in (raw.searchRouting as Record<string, unknown>)
      || "tools" in (raw.searchRouting as Record<string, unknown>)
      || "mcp" in (raw.searchRouting as Record<string, unknown>));
  const searchRouting = sanitizeSearchRoutingSettings(
    (hasCurrentSearchRouting ? raw.searchRouting : raw.skillSearch) ?? defaultRuntimeSettings.searchRouting,
    defaultRuntimeSettings.searchRouting
  );
  const skillDrafts = sanitizeSkillDraftSettings(raw.skillDrafts ?? defaultRuntimeSettings.skillDrafts);
  const webSearch = sanitizeWebSearchSettings(raw.webSearch ?? defaultRuntimeSettings.webSearch);
  const imageGenerate = sanitizeImageGenerateConfig(
    raw.imageGenerate ?? defaultRuntimeSettings.imageGenerate,
    defaultRuntimeSettings.imageGenerate
  );
  const imageRecognition = sanitizeImageRecognitionSettings(
    raw.imageRecognition ?? defaultRuntimeSettings.imageRecognition,
    defaultRuntimeSettings.imageRecognition
  );
  const videoGenerate = sanitizeVideoGenerateSettings(raw.videoGenerate ?? defaultRuntimeSettings.videoGenerate);
  const ttsGenerate = sanitizeTtsGenerateSettings(raw.ttsGenerate ?? defaultRuntimeSettings.ttsGenerate);
  const toolSandbox = sanitizeToolSandboxSettings(raw.toolSandbox ?? defaultRuntimeSettings.toolSandbox);
  const permissionMode = PERMISSION_MODES.includes(raw.permissionMode as PermissionMode)
    ? (raw.permissionMode as PermissionMode)
    : defaultRuntimeSettings.permissionMode;
  const hostTools = sanitizeHostToolSettings(raw.hostTools ?? defaultRuntimeSettings.hostTools);
  const disabledSkillPaths = sanitizeList(raw.disabledSkillPaths);
  const budget = sanitizeBudgetSettings(raw.budget);
  const subagentRuntime = sanitizeSubagentRuntimeSettings(raw.subagentRuntime);
  const events = sanitizeEventExecutionSettings(raw.events);
  const durable = sanitizeDurableExecutionSettings(raw.durable);
  const browserAutomation = sanitizeBrowserAutomationSettings(raw.browserAutomation);
  const sessionAutoArchive = sanitizeSessionAutoArchiveSettings(raw.sessionAutoArchive);
  const displayInput = raw.display ?? defaultRuntimeSettings.display;
  const display = {
    toolProgress: displayInput && ["off", "new", "all", "verbose"].includes(String((displayInput as any).toolProgress)) ? ((displayInput as any).toolProgress as any) : (defaultRuntimeSettings.display?.toolProgress ?? "all"),
    showReasoning: displayInput && ["off", "on", "stream", "new"].includes(String((displayInput as any).showReasoning)) ? ((displayInput as any).showReasoning as any) : (defaultRuntimeSettings.display?.showReasoning ?? "off"),
    gatewayNotifyInterval: displayInput && !isNaN(Number((displayInput as any).gatewayNotifyInterval)) ? Number((displayInput as any).gatewayNotifyInterval) : (defaultRuntimeSettings.display?.gatewayNotifyInterval ?? 0),
    runLogNotice: (displayInput as any)?.runLogNotice === undefined ? (defaultRuntimeSettings.display?.runLogNotice ?? false) : Boolean((displayInput as any).runLogNotice)
  };
  const compactionEnabledRaw = raw.compaction?.enabled;
  const compactionEnabled =
    typeof compactionEnabledRaw === "boolean"
      ? compactionEnabledRaw
      : compactionEnabledRaw === undefined
        ? defaultRuntimeSettings.compaction.enabled
        : String(compactionEnabledRaw).toLowerCase() === "true";
  const reserveTokensRaw = Number(raw.compaction?.reserveTokens ?? defaultRuntimeSettings.compaction.reserveTokens);
  const keepRecentTokensRaw = Number(raw.compaction?.keepRecentTokens ?? defaultRuntimeSettings.compaction.keepRecentTokens);
  const thresholdPercentRaw = Number(raw.compaction?.thresholdPercent ?? defaultRuntimeSettings.compaction.thresholdPercent);
  const reserveTokens = Number.isFinite(reserveTokensRaw)
    ? Math.max(1024, Math.round(reserveTokensRaw))
    : defaultRuntimeSettings.compaction.reserveTokens;
  const keepRecentTokens = Number.isFinite(keepRecentTokensRaw)
    ? Math.max(2048, Math.round(keepRecentTokensRaw))
    : defaultRuntimeSettings.compaction.keepRecentTokens;
  const thresholdPercent = Number.isFinite(thresholdPercentRaw)
    ? Math.max(10, Math.min(95, Math.round(thresholdPercentRaw)))
    : defaultRuntimeSettings.compaction.thresholdPercent;
  const defaultContextWindowRaw = Number(raw.compaction?.defaultContextWindow ?? defaultRuntimeSettings.compaction.defaultContextWindow);
  const defaultContextWindow = Number.isFinite(defaultContextWindowRaw)
    ? Math.max(1024, Math.round(defaultContextWindowRaw))
    : defaultRuntimeSettings.compaction.defaultContextWindow;

  return migrateLegacyEmbeddingModels({
    providerMode: sanitizeMode(raw.providerMode ?? defaultRuntimeSettings.providerMode),
    piModelProvider: isKnownProvider(piProviderRaw)
      ? piProviderRaw
      : defaultRuntimeSettings.piModelProvider,
    piModelName: String(raw.piModelName ?? defaultRuntimeSettings.piModelName).trim() ||
      defaultRuntimeSettings.piModelName,
    defaultThinkingLevel: sanitizeRuntimeThinkingLevel(
      raw.defaultThinkingLevel,
      defaultRuntimeSettings.defaultThinkingLevel
    ),
    adaptiveThinking: sanitizeAdaptiveThinkingSettings(
      raw.adaptiveThinking,
      defaultRuntimeSettings.adaptiveThinking
    ),
    customProviders,
    defaultCustomProviderId,
    modelRouting: {
      textModelKey: normalizeBuiltInRouteKey(raw.modelRouting?.textModelKey),
      sttModelKey: normalizeBuiltInRouteKey(raw.modelRouting?.sttModelKey),
      ttsModelKey: normalizeBuiltInRouteKey(raw.modelRouting?.ttsModelKey),
      compactionModelKey: normalizeBuiltInRouteKey(raw.modelRouting?.compactionModelKey),
      subagentModelKey: normalizeBuiltInRouteKey(raw.modelRouting?.subagentModelKey),
      subagentHaikuModelKey: normalizeBuiltInRouteKey(raw.modelRouting?.subagentHaikuModelKey),
      subagentSonnetModelKey: normalizeBuiltInRouteKey(raw.modelRouting?.subagentSonnetModelKey),
      subagentOpusModelKey: normalizeBuiltInRouteKey(raw.modelRouting?.subagentOpusModelKey),
      subagentThinkingModelKey: normalizeBuiltInRouteKey(raw.modelRouting?.subagentThinkingModelKey)
    },
    modelFallback: sanitizeModelFallbackSettings(raw.modelFallback),
    compaction: {
      enabled: compactionEnabled,
      thresholdPercent,
      reserveTokens,
      keepRecentTokens,
      defaultContextWindow
    },
    systemPrompt:
      String(raw.systemPrompt ?? defaultRuntimeSettings.systemPrompt).trim() ||
      defaultRuntimeSettings.systemPrompt,
    locale: raw.locale === "en-US" ? "en-US" : "zh-CN",
    serverPort: Math.round(clampNumber(raw.serverPort, defaultRuntimeSettings.serverPort, 1024, 65535)),
    maxOutputTokens: Math.round(clampNumber(raw.maxOutputTokens, defaultRuntimeSettings.maxOutputTokens, 256, 262144)),
    agents,
    defaultAgentId: String(raw.defaultAgentId ?? "default"),
    deletedAgentIds: Array.isArray(raw.deletedAgentIds) ? raw.deletedAgentIds.map(String) : [],
    pendingAgentDeletions: Array.isArray(raw.pendingAgentDeletions) ? raw.pendingAgentDeletions.map(String) : [],
    desktopNavigation: sanitizeDesktopNavigation(raw.desktopNavigation),
    channels,
    mcpServers,
    openConnector,
    searchRouting,
    skillDrafts,
    webSearch,
    imageGenerate,
    imageRecognition,
    videoGenerate,
    ttsGenerate,
    toolSandbox,
    permissionMode,
    hostTools,
    disabledSkillPaths,
    telegramBots: effectiveTelegramBots,
    qqBots: effectiveQQBots,
    plugins: {
      ...pluginExtras,
      entries: sanitizePluginEntries(raw.plugins?.entries),
      memory: memoryPlugin,
      cloudflareHtml,
      hooks: hookPlugins,
      piExtensions,
      miniApps
    } as RuntimeSettings["plugins"],
    timezone: normalizeTimeZone(
      String(raw.timezone ?? ""),
      Intl.DateTimeFormat().resolvedOptions().timeZone
    ),
    telegramBotToken: primaryBot?.token ?? "",
    telegramAllowedChatIds: primaryBot?.allowedChatIds ?? [],
    feishuBots: effectiveFeishuBots,
    budget,
    subagentRuntime,
    events,
    durable,
    browserAutomation,
    sessionAutoArchive,
    superMomoLiveReply: sanitizeSuperMomoLiveReplySettings(raw.superMomoLiveReply),
    attentionDigest: sanitizeAttentionDigestSettings(raw.attentionDigest),
    display
  });
}

export class SettingsStore {
  private openDynamicDb(): DatabaseSync {
    ensureSqliteParentDir(storagePaths.settingsDbFile);
    const db = new DatabaseSync(storagePaths.settingsDbFile);
    db.exec(`
      CREATE TABLE IF NOT EXISTS settings_dynamic (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS settings_agents (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        enabled INTEGER NOT NULL,
        model_routing_json TEXT,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS settings_channel_instances (
        channel_key TEXT NOT NULL,
        id TEXT NOT NULL,
        name TEXT NOT NULL,
        enabled INTEGER NOT NULL,
        agent_id TEXT NOT NULL,
        credentials_json TEXT NOT NULL,
        allowed_chat_ids_json TEXT NOT NULL,
        permission_mode TEXT,
        display_json TEXT,
        idle_compaction_json TEXT,
        super_momo_json TEXT,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (channel_key, id)
      );
      CREATE TABLE IF NOT EXISTS settings_custom_providers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        enabled INTEGER NOT NULL,
        base_url TEXT NOT NULL,
        api_key TEXT NOT NULL,
        protocol TEXT NOT NULL DEFAULT 'openai-compatible',
        default_model TEXT NOT NULL,
        path TEXT NOT NULL,
        stt_path TEXT NOT NULL DEFAULT '',
        supports_thinking INTEGER,
        thinking_format TEXT NOT NULL DEFAULT '',
        reasoning_effort_map_json TEXT NOT NULL DEFAULT '{}',
        embedding_model TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS settings_custom_provider_models (
        provider_id TEXT NOT NULL,
        model_id TEXT NOT NULL,
        alias TEXT,
        tags_json TEXT NOT NULL,
        supported_roles_json TEXT NOT NULL,
        context_window INTEGER,
        sampling_params_json TEXT,
        verification_json TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        order_index INTEGER NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (provider_id, model_id)
      );
      CREATE TABLE IF NOT EXISTS workspaces (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        root_path TEXT,
        enabled_skill_paths TEXT NOT NULL DEFAULT '[]',
        enabled_tool_ids TEXT NOT NULL DEFAULT '[]',
        sandbox_profile_id TEXT,
        approval_profile_id TEXT,
        memory_scope TEXT NOT NULL DEFAULT 'workspace',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_settings_channel_instances_channel ON settings_channel_instances(channel_key);
      CREATE INDEX IF NOT EXISTS idx_settings_provider_models_provider ON settings_custom_provider_models(provider_id);
      CREATE INDEX IF NOT EXISTS idx_settings_provider_models_order ON settings_custom_provider_models(provider_id, order_index);
      CREATE INDEX IF NOT EXISTS idx_workspaces_updated_at ON workspaces(updated_at);
    `);
    try {
      db.exec("ALTER TABLE settings_custom_providers ADD COLUMN protocol TEXT NOT NULL DEFAULT 'openai-compatible'");
    } catch {
      // column already exists
    }
    try {
      db.exec("ALTER TABLE settings_custom_providers ADD COLUMN supports_thinking INTEGER");
    } catch {
      // column already exists
    }
    try {
      db.exec("ALTER TABLE settings_custom_providers ADD COLUMN thinking_format TEXT NOT NULL DEFAULT ''");
    } catch {
      // column already exists
    }
    try {
      db.exec("ALTER TABLE settings_custom_providers ADD COLUMN reasoning_effort_map_json TEXT NOT NULL DEFAULT '{}'");
    } catch {
      // column already exists
    }
    try {
      db.exec("ALTER TABLE settings_custom_providers ADD COLUMN embedding_model TEXT NOT NULL DEFAULT ''");
    } catch {
      // column already exists
    }
    try {
      db.exec("ALTER TABLE settings_custom_providers ADD COLUMN stt_path TEXT NOT NULL DEFAULT ''");
    } catch {
      // column already exists
    }
    try {
      db.exec("ALTER TABLE settings_custom_provider_models ADD COLUMN context_window INTEGER");
    } catch {
      // column already exists
    }
    try {
      db.exec("ALTER TABLE settings_custom_provider_models ADD COLUMN enabled INTEGER NOT NULL DEFAULT 1");
    } catch {
      // column already exists
    }
    try {
      db.exec("ALTER TABLE settings_custom_provider_models ADD COLUMN alias TEXT");
    } catch {
      // column already exists
    }
    try {
      db.exec("ALTER TABLE settings_custom_provider_models ADD COLUMN sampling_params_json TEXT");
    } catch {
      // column already exists
    }
    try {
      db.exec("ALTER TABLE settings_agents ADD COLUMN model_routing_json TEXT");
    } catch {
      // column already exists
    }
    try {
      db.exec("ALTER TABLE settings_agents ADD COLUMN permission_mode TEXT");
    } catch {
      // column already exists
    }
    try {
      db.exec("ALTER TABLE settings_channel_instances ADD COLUMN permission_mode TEXT");
    } catch {
      // column already exists
    }
    try {
      db.exec("ALTER TABLE settings_channel_instances ADD COLUMN display_json TEXT");
    } catch {
      // column already exists
    }
    try {
      db.exec("ALTER TABLE settings_channel_instances ADD COLUMN idle_compaction_json TEXT");
    } catch {
      // column already exists
    }
    try {
      db.exec("ALTER TABLE settings_channel_instances ADD COLUMN super_momo_json TEXT");
    } catch {
      // column already exists
    }

    this.migrateLegacyTables(db);

    return db;
  }

  private migrateLegacyTables(db: DatabaseSync): void {
    const now = new Date().toISOString();

    let hasWebSearchTable = false;
    try {
      const row = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='settings_web_search'").get();
      hasWebSearchTable = !!row;
    } catch {}

    if (hasWebSearchTable) {
      try {
        const row = db.prepare("SELECT enabled, default_route, default_engine, engine_selection_strategy, max_results, timeout_ms, retry_timeout_ms FROM settings_web_search WHERE id = ?").get("global") as any;
        if (row) {
          const engineRows = db.prepare("SELECT engine_id, enabled, api_key, base_url FROM settings_web_search_engines").all() as any[];
          const engines: Record<string, any> = {};
          for (const e of engineRows) {
            engines[e.engine_id] = {
              enabled: Boolean(e.enabled),
              apiKey: e.api_key,
              baseUrl: e.base_url || undefined
            };
          }
          const webSearch = {
            enabled: Boolean(row.enabled),
            defaultRoute: row.default_route,
            defaultEngine: row.default_engine,
            engineSelectionStrategy: row.engine_selection_strategy,
            maxResults: row.max_results,
            timeoutMs: row.timeout_ms,
            retryTimeoutMs: row.retry_timeout_ms,
            engines
          };
          db.prepare(`
            INSERT OR REPLACE INTO settings_dynamic (key, value_json, updated_at)
            VALUES ('settings_web_search', ?, ?)
          `).run(JSON.stringify(webSearch), now);
        }
      } catch (e) {
        console.error("Migration of legacy settings_web_search failed:", e);
      }
    }

    let hasImageGenerateTable = false;
    try {
      const row = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='settings_image_generate'").get();
      hasImageGenerateTable = !!row;
    } catch {}

    if (hasImageGenerateTable) {
      try {
        const row = db.prepare("SELECT enabled, default_engine FROM settings_image_generate WHERE id = ?").get("global") as any;
        if (row) {
          const engineRows = db.prepare("SELECT engine_id, api_key, base_url, model FROM settings_image_generate_engines").all() as any[];
          const engines: Record<string, any> = {};
          for (const e of engineRows) {
            engines[e.engine_id] = {
              apiKey: e.api_key,
              baseUrl: e.base_url || undefined,
              model: e.model || undefined
            };
          }
          const imageGenerate = {
            enabled: Boolean(row.enabled),
            defaultEngine: row.default_engine,
            engines
          };
          db.prepare(`
            INSERT OR REPLACE INTO settings_dynamic (key, value_json, updated_at)
            VALUES ('settings_image_generate', ?, ?)
          `).run(JSON.stringify(imageGenerate), now);
        }
      } catch (e) {
        console.error("Migration of legacy settings_image_generate failed:", e);
      }
    }

    let hasVideoGenerateTable = false;
    try {
      const row = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='settings_video_generate'").get();
      hasVideoGenerateTable = !!row;
    } catch {}

    if (hasVideoGenerateTable) {
      try {
        const row = db.prepare("SELECT enabled, default_engine FROM settings_video_generate WHERE id = ?").get("global") as any;
        if (row) {
          const engineRows = db.prepare("SELECT engine_id, enabled, api_key, base_url, model FROM settings_video_generate_engines").all() as any[];
          const engines: Record<string, any> = {};
          for (const e of engineRows) {
            engines[e.engine_id] = {
              enabled: Boolean(e.enabled),
              apiKey: e.api_key,
              baseUrl: e.base_url || undefined,
              model: e.model || undefined
            };
          }
          const videoGenerate = {
            enabled: Boolean(row.enabled),
            defaultEngine: row.default_engine,
            engines
          };
          db.prepare(`
            INSERT OR REPLACE INTO settings_dynamic (key, value_json, updated_at)
            VALUES ('settings_video_generate', ?, ?)
          `).run(JSON.stringify(videoGenerate), now);
        }
      } catch (e) {
        console.error("Migration of legacy settings_video_generate failed:", e);
      }
    }

    let hasSandboxTable = false;
    try {
      const row = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='settings_sandbox'").get();
      hasSandboxTable = !!row;
    } catch {}

    if (hasSandboxTable) {
      try {
        const row = db.prepare(`
          SELECT enabled, init_failure_mode, env_file_path, env_inherit_mode,
                 env_allow_json, env_deny_json, network_allowed_domains_json, network_denied_domains_json,
                 fs_deny_read_json, fs_allow_write_json, fs_deny_write_json
          FROM settings_sandbox
          WHERE id = ?
        `).get("global") as any;
        if (row) {
          const toolSandbox = {
            envFilePath: row.env_file_path,
            env: {
              inheritMode: row.env_inherit_mode,
              allow: this.parseDynamicValue(row.env_allow_json, []),
              deny: this.parseDynamicValue(row.env_deny_json, [])
            },
            network: {
              allowedDomains: this.parseDynamicValue(row.network_allowed_domains_json, []),
              deniedDomains: this.parseDynamicValue(row.network_denied_domains_json, [])
            },
            filesystem: {
              denyRead: this.parseDynamicValue(row.fs_deny_read_json, []),
              allowWrite: this.parseDynamicValue(row.fs_allow_write_json, []),
              denyWrite: this.parseDynamicValue(row.fs_deny_write_json, [])
            }
          };
          db.prepare(`
            INSERT OR REPLACE INTO settings_dynamic (key, value_json, updated_at)
            VALUES ('settings_sandbox', ?, ?)
          `).run(JSON.stringify(toolSandbox), now);
        }
      } catch (e) {
        console.error("Migration of legacy settings_sandbox failed:", e);
      }
    }

    db.exec(`
      DROP TABLE IF EXISTS settings_web_search;
      DROP TABLE IF EXISTS settings_web_search_engines;
      DROP TABLE IF EXISTS settings_image_generate;
      DROP TABLE IF EXISTS settings_image_generate_engines;
      DROP TABLE IF EXISTS settings_video_generate;
      DROP TABLE IF EXISTS settings_video_generate_engines;
      DROP TABLE IF EXISTS settings_sandbox;
    `);
  }

  private parseDynamicValue<T>(value: string, fallback: T): T {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }

  private loadLegacyDynamicSettings(db: DatabaseSync): Partial<RawSettings> {
    const dynamic: Partial<RawSettings> = {};
    const rows = db.prepare("SELECT key, value_json FROM settings_dynamic").all() as Array<{ key: string; value_json: string }>;
    for (const row of rows) {
      if (row.key === "customProviders") {
        dynamic.customProviders = this.parseDynamicValue(row.value_json, []);
      } else if (row.key === "channels") {
        dynamic.channels = this.parseDynamicValue(row.value_json, {});
      } else if (row.key === "desktopNavigation") {
        dynamic.desktopNavigation = this.parseDynamicValue(row.value_json, {});
      } else if (row.key === "agents") {
        dynamic.agents = this.parseDynamicValue(row.value_json, []);
      }
    }
    return dynamic;
  }

  private loadDynamicSettings(): Partial<RawSettings> {
    const db = this.openDynamicDb();
    try {
      const legacy = this.loadLegacyDynamicSettings(db);

      const agentsRows = db.prepare("SELECT id, name, description, enabled, permission_mode, model_routing_json FROM settings_agents ORDER BY id ASC").all() as Array<{
        id: string;
        name: string;
        description: string;
        enabled: number;
        permission_mode: string | null;
        model_routing_json: string | null;
      }>;
      const agentMetadataRow = db.prepare("SELECT value_json FROM settings_dynamic WHERE key = 'agent_metadata'").get() as { value_json: string } | undefined;
      const agentMetadata = agentMetadataRow ? this.parseDynamicValue<Record<string, Pick<AgentSettings, "visible" | "avatar" | "shareOwnerMemory" | "disabledSkillPaths" | "disabledTools">>>(agentMetadataRow.value_json, {}) : {};
      const agents = agentsRows.map((row) => ({
        ...agentMetadata[row.id],
        id: row.id,
        name: row.name,
        description: row.description,
        enabled: Boolean(row.enabled),
        permissionMode: PERMISSION_MODES.includes(row.permission_mode as PermissionMode) ? (row.permission_mode as PermissionMode) : undefined,
        modelRouting: sanitizeAgentModelRouting(
          row.model_routing_json ? this.parseDynamicValue(row.model_routing_json, undefined) : undefined
        )
      }));

      const channelRows = db.prepare(`
        SELECT channel_key, id, name, enabled, agent_id, credentials_json, allowed_chat_ids_json, permission_mode, display_json, idle_compaction_json, super_momo_json
        FROM settings_channel_instances
        ORDER BY channel_key ASC, id ASC
      `).all() as Array<{
        channel_key: string;
        id: string;
        name: string;
        enabled: number;
        agent_id: string;
        credentials_json: string;
        allowed_chat_ids_json: string;
        permission_mode: string | null;
        display_json: string | null;
        idle_compaction_json: string | null;
        super_momo_json?: string | null;
      }>;
      const channels: ChannelSettingsMap = {};
      for (const row of channelRows) {
        const idleCompaction = sanitizeChannelInstanceIdleCompactionSettings(
          row.idle_compaction_json ? this.parseDynamicValue(row.idle_compaction_json, undefined) : undefined,
          row.channel_key
        );
        const superMomo = sanitizeChannelSuperMomoSettings(
          row.super_momo_json ? this.parseDynamicValue(row.super_momo_json, undefined) : undefined
        );
        channels[row.channel_key] = channels[row.channel_key] ?? { instances: [] };
        channels[row.channel_key].instances.push({
          id: row.id,
          name: row.name || row.id,
          enabled: Boolean(row.enabled),
          agentId: row.agent_id || "",
          credentials: this.parseDynamicValue(row.credentials_json, {}),
          allowedChatIds: this.parseDynamicValue(row.allowed_chat_ids_json, []),
          permissionMode: PERMISSION_MODES.includes(row.permission_mode as PermissionMode) ? (row.permission_mode as PermissionMode) : undefined,
          display: row.display_json ? this.parseDynamicValue(row.display_json, undefined) : undefined,
          ...(idleCompaction ? { idleCompaction } : {}),
          ...(superMomo ? { superMomo } : {})
        });
      }

      const providerRows = db.prepare(`
        SELECT id, name, enabled, base_url, api_key, protocol, default_model, path, stt_path, supports_thinking, thinking_format, reasoning_effort_map_json, embedding_model
        FROM settings_custom_providers
        ORDER BY id ASC
      `).all() as Array<{
        id: string;
        name: string;
        enabled: number;
        base_url: string;
        api_key: string;
        protocol: string;
        default_model: string;
        path: string;
        stt_path: string;
        supports_thinking: number | null;
        thinking_format: string;
        reasoning_effort_map_json: string;
        embedding_model: string;
      }>;
      const modelRows = db.prepare(`
        SELECT provider_id, model_id, alias, tags_json, supported_roles_json, context_window, sampling_params_json, verification_json, enabled
        FROM settings_custom_provider_models
        ORDER BY provider_id ASC, order_index ASC, model_id ASC
      `).all() as Array<{
        provider_id: string;
        model_id: string;
        alias: string | null;
        tags_json: string;
        supported_roles_json: string;
        context_window: number | null;
        sampling_params_json: string | null;
        verification_json: string;
        enabled: number;
      }>;
      const modelsByProvider = new Map<string, ProviderModelConfig[]>();
      for (const row of modelRows) {
        const list = modelsByProvider.get(row.provider_id) ?? [];
        list.push({
          id: row.model_id,
          alias: row.alias?.trim() || undefined,
          tags: this.parseDynamicValue(row.tags_json, []),
          supportedRoles: this.parseDynamicValue(row.supported_roles_json, []),
          contextWindow: row.context_window && row.context_window > 0 ? row.context_window : undefined,
          samplingParams: row.sampling_params_json
            ? this.parseDynamicValue(row.sampling_params_json, undefined)
            : undefined,
          enabled: row.enabled !== 0,
          verification: this.parseDynamicValue(row.verification_json, undefined)
        });
        modelsByProvider.set(row.provider_id, list);
      }
      const customProviders = providerRows.map((row) => ({
        id: row.id,
        name: row.name || row.id,
        enabled: Boolean(row.enabled),
        protocol: sanitizeCustomProviderProtocol(row.protocol),
        baseUrl: row.base_url,
        apiKey: row.api_key,
        models: modelsByProvider.get(row.id) ?? [],
        defaultModel: row.default_model,
        embeddingModel: row.embedding_model?.trim() || undefined,
        path: row.path,
        ...(row.stt_path?.trim() ? { sttPath: row.stt_path.trim() } : {}),
        thinkingFormat: resolveCustomProviderThinkingFormat(row.thinking_format, {
          id: row.id,
          name: row.name || row.id,
          baseUrl: row.base_url
        })
      }));

      const webSearch = this.loadWebSearchSettings(db);
      const imageGenerate = this.loadImageGenerateSettings(db);
      const imageRecognition = this.loadImageRecognitionSettings(db);
      const videoGenerate = this.loadVideoGenerateSettings(db);
      const ttsGenerate = this.loadTtsGenerateSettings(db);
      const toolSandbox = this.loadSandboxSettings(db);

      return {
        desktopNavigation: legacy.desktopNavigation,
        agents: agents.length > 0 ? agents : legacy.agents,
        channels: Object.keys(channels).length > 0 ? channels : legacy.channels,
        customProviders: customProviders.length > 0 ? customProviders : legacy.customProviders,
        webSearch,
        imageGenerate,
        imageRecognition,
        videoGenerate,
        ttsGenerate,
        toolSandbox
      };
    } finally {
      db.close();
    }
  }

  private saveWebSearchSettings(db: DatabaseSync, webSearch: RuntimeSettings["webSearch"]): void {
    const now = new Date().toISOString();
    db.prepare(`
      INSERT OR REPLACE INTO settings_dynamic (key, value_json, updated_at)
      VALUES ('settings_web_search', ?, ?)
    `).run(JSON.stringify(webSearch), now);
  }

  private loadWebSearchSettings(db: DatabaseSync): RuntimeSettings["webSearch"] | undefined {
    const row = db.prepare("SELECT value_json FROM settings_dynamic WHERE key = ?").get("settings_web_search") as {
      value_json: string;
    } | undefined;
    if (!row) return undefined;
    return this.parseDynamicValue<RuntimeSettings["webSearch"]>(row.value_json, undefined as any);
  }

  private saveImageGenerateSettings(db: DatabaseSync, imageGenerate: RuntimeSettings["imageGenerate"]): void {
    const now = new Date().toISOString();
    db.prepare(`
      INSERT OR REPLACE INTO settings_dynamic (key, value_json, updated_at)
      VALUES ('settings_image_generate', ?, ?)
    `).run(JSON.stringify(imageGenerate), now);
  }

  private loadImageGenerateSettings(db: DatabaseSync): RuntimeSettings["imageGenerate"] | undefined {
    const row = db.prepare("SELECT value_json FROM settings_dynamic WHERE key = ?").get("settings_image_generate") as {
      value_json: string;
    } | undefined;
    if (!row) return undefined;
    return this.parseDynamicValue<RuntimeSettings["imageGenerate"]>(row.value_json, undefined as any);
  }

  private saveImageRecognitionSettings(db: DatabaseSync, value: RuntimeSettings["imageRecognition"]): void {
    const now = new Date().toISOString();
    db.prepare(`
      INSERT OR REPLACE INTO settings_dynamic (key, value_json, updated_at)
      VALUES ('settings_image_recognition', ?, ?)
    `).run(JSON.stringify(value), now);
  }

  private loadImageRecognitionSettings(db: DatabaseSync): RuntimeSettings["imageRecognition"] | undefined {
    const row = db.prepare("SELECT value_json FROM settings_dynamic WHERE key = ?").get("settings_image_recognition") as {
      value_json: string;
    } | undefined;
    if (!row) return undefined;
    return this.parseDynamicValue<RuntimeSettings["imageRecognition"]>(row.value_json, undefined as any);
  }

  private saveVideoGenerateSettings(db: DatabaseSync, videoGenerate: RuntimeSettings["videoGenerate"]): void {
    const now = new Date().toISOString();
    db.prepare(`
      INSERT OR REPLACE INTO settings_dynamic (key, value_json, updated_at)
      VALUES ('settings_video_generate', ?, ?)
    `).run(JSON.stringify(videoGenerate), now);
  }

  private loadVideoGenerateSettings(db: DatabaseSync): RuntimeSettings["videoGenerate"] | undefined {
    const row = db.prepare("SELECT value_json FROM settings_dynamic WHERE key = ?").get("settings_video_generate") as {
      value_json: string;
    } | undefined;
    if (!row) return undefined;
    return this.parseDynamicValue<RuntimeSettings["videoGenerate"]>(row.value_json, undefined as any);
  }

  private saveTtsGenerateSettings(db: DatabaseSync, ttsGenerate: RuntimeSettings["ttsGenerate"]): void {
    const now = new Date().toISOString();
    db.prepare(`
      INSERT OR REPLACE INTO settings_dynamic (key, value_json, updated_at)
      VALUES ('settings_tts_generate', ?, ?)
    `).run(JSON.stringify(ttsGenerate), now);
  }

  private loadTtsGenerateSettings(db: DatabaseSync): RuntimeSettings["ttsGenerate"] | undefined {
    const row = db.prepare("SELECT value_json FROM settings_dynamic WHERE key = ?").get("settings_tts_generate") as {
      value_json: string;
    } | undefined;
    if (!row) return undefined;
    return this.parseDynamicValue<RuntimeSettings["ttsGenerate"]>(row.value_json, undefined as any);
  }

  private saveSandboxSettings(db: DatabaseSync, toolSandbox: RuntimeSettings["toolSandbox"]): void {
    const now = new Date().toISOString();
    db.prepare(`
      INSERT OR REPLACE INTO settings_dynamic (key, value_json, updated_at)
      VALUES ('settings_sandbox', ?, ?)
    `).run(JSON.stringify(toolSandbox), now);
  }

  private loadSandboxSettings(db: DatabaseSync): RuntimeSettings["toolSandbox"] | undefined {
    const row = db.prepare("SELECT value_json FROM settings_dynamic WHERE key = ?").get("settings_sandbox") as {
      value_json: string;
    } | undefined;
    if (!row) return undefined;
    return this.parseDynamicValue<RuntimeSettings["toolSandbox"]>(row.value_json, undefined as any);
  }

  private saveDynamicSettings(settings: RuntimeSettings, keys: DynamicSettingKey[] = DYNAMIC_SETTING_KEYS): void {
    const db = this.openDynamicDb();
    try {
      const now = new Date().toISOString();
      db.exec("BEGIN");

      if (keys.includes("desktopNavigation")) {
        db.prepare("INSERT OR REPLACE INTO settings_dynamic (key, value_json, updated_at) VALUES (?, ?, ?)").run("desktopNavigation", JSON.stringify(settings.desktopNavigation), now);
      }
      if (keys.includes("agents")) {
        const metadata = Object.fromEntries(settings.agents.map(agent => [agent.id, { visible: agent.visible, avatar: agent.avatar, shareOwnerMemory: agent.shareOwnerMemory, disabledSkillPaths: agent.disabledSkillPaths, disabledTools: agent.disabledTools }]));
        db.prepare("INSERT OR REPLACE INTO settings_dynamic (key, value_json, updated_at) VALUES ('agent_metadata', ?, ?)").run(JSON.stringify(metadata), now);
        db.exec("DELETE FROM settings_agents");
        const insertAgent = db.prepare(`
          INSERT INTO settings_agents (id, name, description, enabled, permission_mode, model_routing_json, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `);
        for (const agent of settings.agents) {
          insertAgent.run(
            agent.id,
            agent.name,
            agent.description ?? "",
            agent.enabled ? 1 : 0,
            agent.permissionMode ?? null,
            agent.modelRouting ? JSON.stringify(agent.modelRouting) : null,
            now
          );
        }
      }

      if (keys.includes("channels")) {
        db.exec("DELETE FROM settings_channel_instances");
        const insertChannel = db.prepare(`
          INSERT INTO settings_channel_instances
            (channel_key, id, name, enabled, agent_id, credentials_json, allowed_chat_ids_json, permission_mode, display_json, idle_compaction_json, super_momo_json, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const [channelKey, channel] of Object.entries(settings.channels ?? {})) {
          for (const instance of channel.instances ?? []) {
            const idleCompaction = sanitizeChannelInstanceIdleCompactionSettings(instance.idleCompaction, channelKey);
            const superMomo = sanitizeChannelSuperMomoSettings(instance.superMomo);
            insertChannel.run(
              channelKey,
              instance.id,
              instance.name || instance.id,
              instance.enabled ? 1 : 0,
              normalizeChannelAgentId(instance.agentId),
              JSON.stringify(instance.credentials ?? {}),
              JSON.stringify(instance.allowedChatIds ?? []),
              instance.permissionMode ?? null,
              instance.display ? JSON.stringify(instance.display) : null,
              idleCompaction ? JSON.stringify(idleCompaction) : null,
              superMomo ? JSON.stringify(superMomo) : null,
              now
            );
          }
        }
      }

      if (keys.includes("customProviders")) {
        db.exec("DELETE FROM settings_custom_provider_models");
        db.exec("DELETE FROM settings_custom_providers");
        const insertProvider = db.prepare(`
          INSERT INTO settings_custom_providers
            (id, name, enabled, base_url, api_key, protocol, default_model, path, stt_path, thinking_format, embedding_model, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        const insertModel = db.prepare(`
          INSERT INTO settings_custom_provider_models
            (provider_id, model_id, alias, tags_json, supported_roles_json, context_window, sampling_params_json, verification_json, enabled, order_index, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const provider of settings.customProviders) {
          insertProvider.run(
            provider.id,
            provider.name || provider.id,
            provider.enabled ? 1 : 0,
            provider.baseUrl,
            provider.apiKey,
            provider.protocol ?? "openai-compatible",
            provider.defaultModel,
            provider.path,
            provider.sttPath ?? "",
            provider.thinkingFormat ?? "",
            provider.embeddingModel ?? "",
            now
          );
          const seenModelIds = new Set<string>();
          let orderIndex = 0;
          for (let index = 0; index < provider.models.length; index += 1) {
            const model = provider.models[index];
            const modelId = String(model.id ?? "").trim();
            if (!modelId || seenModelIds.has(modelId)) continue;
            seenModelIds.add(modelId);
            insertModel.run(
              provider.id,
              modelId,
              model.alias?.trim() || null,
              JSON.stringify(model.tags ?? []),
              JSON.stringify(model.supportedRoles ?? []),
              model.contextWindow && model.contextWindow > 0 ? model.contextWindow : null,
              model.samplingParams ? JSON.stringify(model.samplingParams) : null,
              JSON.stringify(model.verification ?? null),
              model.enabled === false ? 0 : 1,
              orderIndex,
              now
            );
            orderIndex += 1;
          }
        }
      }

      if (keys.includes("webSearch")) {
        this.saveWebSearchSettings(db, settings.webSearch);
      }

      if (keys.includes("imageGenerate")) {
        this.saveImageGenerateSettings(db, settings.imageGenerate);
      }

      if (keys.includes("imageRecognition")) {
        this.saveImageRecognitionSettings(db, settings.imageRecognition);
      }

      if (keys.includes("videoGenerate")) {
        this.saveVideoGenerateSettings(db, settings.videoGenerate);
      }

      if (keys.includes("ttsGenerate")) {
        this.saveTtsGenerateSettings(db, settings.ttsGenerate);
      }

      if (keys.includes("toolSandbox")) {
        this.saveSandboxSettings(db, settings.toolSandbox);
      }

      db.exec("COMMIT");
    } catch (error) {
      try {
        db.exec("ROLLBACK");
      } catch {
        // ignore rollback failure
      }
      throw error;
    } finally {
      db.close();
    }
  }

  private toStaticSettings(settings: RuntimeSettings): RawSettings {
    return {
      providerMode: settings.providerMode,
      piModelProvider: settings.piModelProvider,
      piModelName: settings.piModelName,
      defaultThinkingLevel: settings.defaultThinkingLevel,
      adaptiveThinking: settings.adaptiveThinking,
      defaultCustomProviderId: settings.defaultCustomProviderId,
      modelRouting: {
        textModelKey: settings.modelRouting.textModelKey,
        sttModelKey: settings.modelRouting.sttModelKey,
        ttsModelKey: settings.modelRouting.ttsModelKey,
        compactionModelKey: settings.modelRouting.compactionModelKey,
        subagentModelKey: settings.modelRouting.subagentModelKey,
        subagentHaikuModelKey: settings.modelRouting.subagentHaikuModelKey,
        subagentSonnetModelKey: settings.modelRouting.subagentSonnetModelKey,
        subagentOpusModelKey: settings.modelRouting.subagentOpusModelKey,
        subagentThinkingModelKey: settings.modelRouting.subagentThinkingModelKey
      },
      modelFallback: {
        mode: settings.modelFallback.mode,
        firstTokenTimeoutMs: settings.modelFallback.firstTokenTimeoutMs
      },
      compaction: {
        enabled: settings.compaction.enabled,
        thresholdPercent: settings.compaction.thresholdPercent,
        reserveTokens: settings.compaction.reserveTokens,
        keepRecentTokens: settings.compaction.keepRecentTokens,
        defaultContextWindow: settings.compaction.defaultContextWindow
      },
      systemPrompt: settings.systemPrompt,
      locale: settings.locale,
      serverPort: settings.serverPort,
      maxOutputTokens: settings.maxOutputTokens,
      // Serialize the whole plugins block (memory reflection/daily-materials,
      // hooks, and dynamic feature-plugin settings) — a narrow field list here
      // silently reset those settings on every restart.
      plugins: settings.plugins,
      timezone: settings.timezone,
      defaultAgentId: settings.defaultAgentId,
      deletedAgentIds: settings.deletedAgentIds,
      pendingAgentDeletions: settings.pendingAgentDeletions,
      mcpServers: settings.mcpServers,
      openConnector: settings.openConnector,
      searchRouting: settings.searchRouting,
      skillDrafts: settings.skillDrafts,
      disabledSkillPaths: settings.disabledSkillPaths,
      // Enumerated serializers are how a new field silently resets on restart
      // (docs/pitfalls.md pitfall 11); the round-trip test asserts this line exists.
      permissionMode: settings.permissionMode,
      telegramBotToken: settings.telegramBotToken,
      telegramAllowedChatIds: settings.telegramAllowedChatIds,
      budget: {
        maxToolCalls: settings.budget.maxToolCalls,
        maxToolFailures: settings.budget.maxToolFailures,
        maxModelAttempts: settings.budget.maxModelAttempts
      },
      subagentRuntime: {
        maxToolCalls: settings.subagentRuntime.maxToolCalls,
        maxToolFailures: settings.subagentRuntime.maxToolFailures,
        maxModelRetries: settings.subagentRuntime.maxModelRetries,
        deadlineMs: settings.subagentRuntime.deadlineMs,
        maxTasks: settings.subagentRuntime.maxTasks,
        maxConcurrency: settings.subagentRuntime.maxConcurrency,
        compactionEnabled: settings.subagentRuntime.compactionEnabled,
        persistSessions: settings.subagentRuntime.persistSessions
      },
      events: {
        executionTimeoutMs: settings.events.executionTimeoutMs,
        maxAttempts: settings.events.maxAttempts,
        retryDelayMs: settings.events.retryDelayMs,
        taskSessionRetentionDays: settings.events.taskSessionRetentionDays
      },
      durable: {
        leaseDurationMs: settings.durable.leaseDurationMs,
        wakeupMode: settings.durable.wakeupMode,
        wakeupRetentionDays: settings.durable.wakeupRetentionDays,
        instanceGuard: settings.durable.instanceGuard
      },
      display: settings.display ? {
        toolProgress: settings.display.toolProgress,
        showReasoning: settings.display.showReasoning,
        gatewayNotifyInterval: settings.display.gatewayNotifyInterval,
        runLogNotice: settings.display.runLogNotice
      } : undefined,
      browserAutomation: {
        defaultTimeoutMs: settings.browserAutomation.defaultTimeoutMs
      },
      sessionAutoArchive: {
        enabled: settings.sessionAutoArchive.enabled,
        inactiveDays: settings.sessionAutoArchive.inactiveDays,
        bots: { ...settings.sessionAutoArchive.bots }
      },
      superMomoLiveReply: {
        enabled: settings.superMomoLiveReply.enabled,
        modelKey: settings.superMomoLiveReply.modelKey
      },
      attentionDigest: {
        enabled: settings.attentionDigest.enabled,
        includeTaskResults: settings.attentionDigest.includeTaskResults,
        quietHoursStart: settings.attentionDigest.quietHoursStart,
        quietHoursEnd: settings.attentionDigest.quietHoursEnd,
        maxConditionalPerDay: settings.attentionDigest.maxConditionalPerDay,
        sourceCooldownHours: settings.attentionDigest.sourceCooldownHours,
        sources: {
          githubActions: { ...settings.attentionDigest.sources.githubActions, repos: [...settings.attentionDigest.sources.githubActions.repos] },
          enterpriseMail: {
            ...settings.attentionDigest.sources.enterpriseMail,
            importantSenders: [...settings.attentionDigest.sources.enterpriseMail.importantSenders],
            keywords: [...settings.attentionDigest.sources.enterpriseMail.keywords]
          }
        }
      }
    };
  }

  load(persist = true): RuntimeSettings {
    const rawStatic = readJsonFile<RawSettings>(storagePaths.settingsFile, {});
    const rawDynamic = this.loadDynamicSettings();

    const db = this.openDynamicDb();
    try {
      db.exec("BEGIN");
      let migrated = false;

      if (!rawDynamic.webSearch && rawStatic.webSearch) {
        this.saveWebSearchSettings(db, sanitizeWebSearchSettings(rawStatic.webSearch));
        migrated = true;
      }
      if (!rawDynamic.imageGenerate && rawStatic.imageGenerate) {
        this.saveImageGenerateSettings(
          db,
          sanitizeImageGenerateConfig(rawStatic.imageGenerate, defaultRuntimeSettings.imageGenerate)
        );
        migrated = true;
      }
      if (!rawDynamic.videoGenerate && rawStatic.videoGenerate) {
        this.saveVideoGenerateSettings(db, sanitizeVideoGenerateSettings(rawStatic.videoGenerate));
        migrated = true;
      }
      if (!rawDynamic.ttsGenerate && rawStatic.ttsGenerate) {
        this.saveTtsGenerateSettings(db, sanitizeTtsGenerateSettings(rawStatic.ttsGenerate));
        migrated = true;
      }
      if (!rawDynamic.toolSandbox && rawStatic.toolSandbox) {
        this.saveSandboxSettings(db, sanitizeToolSandboxSettings(rawStatic.toolSandbox));
        migrated = true;
      }

      if (migrated) {
        db.exec("COMMIT");
      } else {
        db.exec("ROLLBACK");
      }
    } catch (e) {
      try {
        db.exec("ROLLBACK");
      } catch {}
      console.error("Settings migration to SQLite failed:", e);
    } finally {
      db.close();
    }

    const rawDynamicAfterMigration = this.loadDynamicSettings();
    const merged: RawSettings = {
      ...rawStatic,
      desktopNavigation: rawDynamicAfterMigration.desktopNavigation ?? rawStatic.desktopNavigation,
      customProviders: rawDynamicAfterMigration.customProviders ?? rawStatic.customProviders,
      channels: rawDynamicAfterMigration.channels ?? rawStatic.channels,
      agents: rawDynamicAfterMigration.agents ?? rawStatic.agents,
      webSearch: rawDynamicAfterMigration.webSearch ?? rawStatic.webSearch,
      imageGenerate: rawDynamicAfterMigration.imageGenerate ?? rawStatic.imageGenerate,
      imageRecognition: rawDynamicAfterMigration.imageRecognition,
      videoGenerate: rawDynamicAfterMigration.videoGenerate ?? rawStatic.videoGenerate,
      ttsGenerate: rawDynamicAfterMigration.ttsGenerate ?? rawStatic.ttsGenerate,
      toolSandbox: rawDynamicAfterMigration.toolSandbox ?? rawStatic.toolSandbox
    };
    const settings = sanitize(merged);
    if (persist) {
      this.saveDynamicSettings(settings);
      // Overwrite settings.json to clean up migrated keys.
      writeJsonFile(storagePaths.settingsFile, this.toStaticSettings(settings));
    }
    return settings;
  }

  saveChannels(settings: RuntimeSettings): void {
    this.saveDynamicSettings(settings, ["channels"]);
  }

  saveDesktopNavigation(settings: RuntimeSettings): void {
    this.saveDynamicSettings(settings, ["desktopNavigation"]);
  }

  save(settings: RuntimeSettings): void {
    writeJsonFile(storagePaths.settingsFile, this.toStaticSettings(settings));
    this.saveDynamicSettings(settings);
  }
}
