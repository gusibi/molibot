import type { KnownProvider } from "@earendil-works/pi-ai";
import type {
  CustomProviderThinkingFormat,
  RuntimeThinkingLevel,
  ThinkingStrategy
} from "$lib/server/settings/thinking.js";
import type { PermissionMode } from "$lib/server/agent/permissions/decidePermission.js";
import type { DesktopHandoverSnapshot } from "$lib/shared/desktop.js";
import type { AttentionDigestConfig, AttentionDigestSourcesConfig } from "$lib/shared/attentionDigest.js";
import { getPiProviders, isPiProvider, normalizePiProviderId } from "$lib/server/providers/piRegistry.js";

export { normalizePiProviderId };

export type ProviderMode = "pi" | "custom";
export type CustomProviderProtocol = "openai-compatible" | "anthropic";

export type ModelRole = "system" | "user" | "assistant" | "tool" | "developer";
export type ModelCapabilityTag = "text" | "vision" | "audio_input" | "stt" | "tts" | "tool";
export type ModelCapabilityVerification = "untested" | "passed" | "failed";

export interface ProviderModelConfig {
  id: string;
  /**
   * Optional human-friendly display name. When set, UI surfaces (chat composer
   * model selector, provider list) prefer this over the raw model id, which can
   * be long enough to truncate. The id remains the routing key.
   */
  alias?: string;
  tags: ModelCapabilityTag[];
  supportedRoles: ModelRole[];
  contextWindow?: number;
  /** Provider request-body sampling fields for OpenAI-compatible models. */
  samplingParams?: Record<string, unknown>;
  enabled: boolean;
  verification?: Partial<Record<ModelCapabilityTag, ModelCapabilityVerification>>;
}

export interface ModelRoutingConfig {
  textModelKey: string;
  sttModelKey: string;
  ttsModelKey: string;
  /**
   * Dedicated model for session context compaction (summarization). Empty means
   * reuse the primary text model. Lets a cheaper/faster model do summaries while
   * the conversation runs on a stronger text model.
   */
  compactionModelKey: string;
  subagentModelKey: string;
  subagentHaikuModelKey: string;
  subagentSonnetModelKey: string;
  subagentOpusModelKey: string;
  subagentThinkingModelKey: string;
}

export interface CompactionSettings {
  enabled: boolean;
  thresholdPercent: number;
  reserveTokens: number;
  keepRecentTokens: number;
  defaultContextWindow: number;
}

export interface JevDecisionModelSettings {
  id: "jev";
  provider: "jev";
  enabled?: boolean;
  /** TypeSafe API origin/base URL. The Jev adapter appends `/v1/systemone`. */
  baseUrl: string;
  /** Server-owned Jev credential; never include this in client projections. */
  apiKey: string;
}

export interface LlmDecisionModelSettings {
  id: "llm";
  provider: "llm";
  enabled?: boolean;
  /** Key of the configured text model used by this decision model. */
  llmModelKey: string;
}

export interface CloudflareDecisionModelSettings {
  id: "cloudflare-jev";
  provider: "cloudflare";
  enabled?: boolean;
  accountId: string;
  /** Server-owned Cloudflare API token; never include it in client projections. */
  apiToken: string;
}

export interface SiliconFlowDecisionModelSettings {
  id: string;
  provider: "siliconflow";
  enabled?: boolean;
  /** TypeSafe System One API host; the SDK appends /v1/systemone. */
  baseUrl: string;
  /** SiliconFlow System One model ID, such as diffusiongemma, Kev-4b, or SemIf. */
  modelId: string;
  /** Server-owned SiliconFlow API key; never include this in client projections. */
  apiKey: string;
}

export interface CustomJevDecisionModelSettings {
  id: string;
  provider: "custom-jev";
  enabled?: boolean;
  name: string;
  baseUrl: string;
  modelId: string;
  /** Server-owned API key; never include it in client projections. */
  apiKey: string;
}

export type DecisionModelSettings = JevDecisionModelSettings | LlmDecisionModelSettings | CloudflareDecisionModelSettings | SiliconFlowDecisionModelSettings | CustomJevDecisionModelSettings;

export interface AdaptiveThinkingSettings {
  /** Enables decision-model use for Auto selections. Off is the safe installation default. */
  enabled: boolean;
  /** Provider-specific decision-model connections configured by the user. */
  decisionModels: DecisionModelSettings[];
  /** Configured decision model used for the current Auto policy. */
  selectedDecisionModelId: string;
  /** Global default strategy for scopes without an explicit override. */
  defaultStrategy: ThinkingStrategy;
  /** Highest concrete level Auto may execute. */
  maxThinkingLevel: RuntimeThinkingLevel;
  /** Concrete level used when Auto cannot produce an accepted decision. */
  fallbackThinkingLevel: RuntimeThinkingLevel;
  /** Confidence floor for accepting a decision from either provider. */
  confidenceThreshold: number;
  /** Complete decision deadline, including transport and SDK work. */
  timeoutMs: number;
}

export type ModelFallbackMode = "off" | "same-provider" | "any-enabled";

export interface ModelFallbackSettings {
  mode: ModelFallbackMode;
  /**
   * Maximum time (ms) to wait for the FIRST streamed token from a model before
   * giving up on it and falling back to the next candidate. Guards against an
   * upstream that accepts the request but never starts responding. 0 disables
   * the guard. Only the first token is bounded — a model that has started
   * responding is never interrupted.
   */
  firstTokenTimeoutMs: number;
}

export interface CustomProviderConfig {
  id: string;
  name: string;
  enabled: boolean;
  protocol?: CustomProviderProtocol;
  baseUrl: string;
  apiKey: string;
  models: ProviderModelConfig[];
  defaultModel: string;
  /** @deprecated One-time migration source; embedding lanes live in plugins.memory.embeddingModels. */
  embeddingModel?: string;
  path: string;
  /**
   * Optional dedicated endpoint path for speech-to-text (for providers whose
   * `/audio/transcriptions` route differs from the chat completions `path`).
   * Falls back to `path` when empty so existing STT-only providers keep working.
   */
  sttPath?: string;
  thinkingFormat?: CustomProviderThinkingFormat;
}

export interface TelegramBotConfig {
  id: string;
  name: string;
  token: string;
  allowedChatIds: string[];
}

export interface FeishuBotConfig {
  id: string;
  name: string;
  appId: string;
  appSecret: string;
  verificationToken?: string;
  encryptKey?: string;
  allowedChatIds: string[];
}

export interface QQBotConfig {
  id: string;
  name: string;
  appId: string;
  clientSecret: string;
  allowedChatIds: string[];
}

/**
 * Per-agent model overrides. Only the text/stt routes can be overridden;
 * every other route (tts, compaction, subagent levels) always follows the global
 * `modelRouting`. An empty/absent key means "follow global" for that route.
 */
export interface AgentModelRouting {
  textModelKey?: string;
  sttModelKey?: string;
}

export const AGENT_MODEL_ROUTING_KEYS = [
  "textModelKey",
  "sttModelKey"
] as const;

/**
 * Trim and keep only the supported override keys. Returns `undefined` when no
 * non-empty override remains so the agent transparently follows global routing.
 */
export function sanitizeAgentModelRouting(input: unknown): AgentModelRouting | undefined {
  if (!input || typeof input !== "object") return undefined;
  const obj = input as Record<string, unknown>;
  const out: AgentModelRouting = {};
  for (const key of AGENT_MODEL_ROUTING_KEYS) {
    const value = String(obj[key] ?? "").trim();
    if (value) out[key] = value;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export interface DesktopNavigationSettings {
  projectId?: string;
  roomId?: string;
  expandedAgentIds: string[];
  page: string;
  agentId: string;
  sessionId: string;
  /** Window start for the Agent Handover; written when the user leaves the home. */
  lastAcknowledgedAt?: string;
  /** The one frozen previous Handover generation (PA-HD13). */
  previousHandover?: DesktopHandoverSnapshot;
}

export interface AgentSettings {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  visible?: boolean;
  avatar?: string;
  shareOwnerMemory?: boolean;
  disabledSkillPaths?: string[];
  disabledTools?: string[];
  /** Undefined = inherit; never "off". Resolved by the shared override chain. */
  permissionMode?: PermissionMode;
  modelRouting?: AgentModelRouting;
}

export const DEFAULT_AGENT_ID = "default";

/** Global Bot execution belongs to Momo; the Desktop default is a separate choice. */
export function normalizeChannelAgentId(value: unknown): string {
  return String(value ?? "").trim() || DEFAULT_AGENT_ID;
}

export function defaultAgentSettings(): AgentSettings {
  return {
    id: DEFAULT_AGENT_ID,
    name: "Momo",
    description: "Momo, the default assistant used by Web and new channel profiles.",
    enabled: true
  };
}

export function normalizeDefaultAgentSettings(agent: AgentSettings): AgentSettings {
  const isLegacyPlaceholder = agent.id === DEFAULT_AGENT_ID
    && agent.name === "Default"
    && (!agent.description || agent.description === "Default assistant used by Web and new channel profiles.");
  if (!isLegacyPlaceholder) return agent;
  const defaults = defaultAgentSettings();
  return {
    ...agent,
    name: defaults.name,
    description: defaults.description
  };
}

export const DEFAULT_CHANNEL_IDLE_COMPACTION_MINUTES = 60;
export const MIN_CHANNEL_IDLE_COMPACTION_MINUTES = 5;
export const DEFAULT_CHANNEL_IDLE_COMPACTION_MIN_TOKENS = 4000;
export const DEFAULT_MEMORY_IDLE_EXTRACTION_MINUTES = 1.5;

export interface ChannelInstanceIdleCompactionSettings {
  enabled?: boolean;
  idleMinutes?: number;
  minContextTokens?: number;
}

export function defaultChannelIdleCompactionEnabled(channel: string): boolean {
  return channel === "feishu" || channel === "weixin";
}

export function resolveChannelIdleCompaction(
  channel: string,
  input?: ChannelInstanceIdleCompactionSettings | null
): Required<ChannelInstanceIdleCompactionSettings> {
  if (channel === "web") {
    return {
      enabled: false,
      idleMinutes: DEFAULT_CHANNEL_IDLE_COMPACTION_MINUTES,
      minContextTokens: DEFAULT_CHANNEL_IDLE_COMPACTION_MIN_TOKENS
    };
  }
  const defaultEnabled = defaultChannelIdleCompactionEnabled(channel);
  const rawMinutes = Number(input?.idleMinutes);
  const rawTokens = Number(input?.minContextTokens);
  return {
    enabled: typeof input?.enabled === "boolean" ? input.enabled : defaultEnabled,
    idleMinutes: Number.isFinite(rawMinutes)
      ? Math.min(1440, Math.max(MIN_CHANNEL_IDLE_COMPACTION_MINUTES, Math.round(rawMinutes)))
      : DEFAULT_CHANNEL_IDLE_COMPACTION_MINUTES,
    minContextTokens: Number.isFinite(rawTokens)
      ? Math.min(200_000, Math.max(500, Math.round(rawTokens)))
      : DEFAULT_CHANNEL_IDLE_COMPACTION_MIN_TOKENS
  };
}

export interface ChannelInstanceDisplaySettings {
  toolProgress?: "off" | "new" | "all" | "verbose";
  showReasoning?: "off" | "on" | "stream" | "new";
  gatewayNotifyInterval?: number;
  runLogNotice?: boolean;
}

export interface ChannelSuperMomoSettings {
  /** Off unless explicitly enabled; missing or malformed config never expands access. */
  enabled: boolean;
  /** Legal targets for this Bot instance. Empty means "only the bound Agent" when resolved by the super-momo config layer. */
  allowedAgentIds: string[];
  /** Explicit project allow-list. Missing or invalid never grants project access. */
  allowedProjectIds: string[];
}

export interface ChannelInstanceSettings {
  id: string;
  name: string;
  enabled: boolean;
  agentId?: string;
  credentials: Record<string, string>;
  allowedChatIds: string[];
  /** Undefined = inherit; never "off". Resolved by the shared override chain. */
  permissionMode?: PermissionMode;
  display?: ChannelInstanceDisplaySettings;
  idleCompaction?: ChannelInstanceIdleCompactionSettings;
  superMomo?: ChannelSuperMomoSettings;
}

export interface ChannelPluginSettings {
  instances: ChannelInstanceSettings[];
}

export type ChannelSettingsMap = Record<string, ChannelPluginSettings>;

export interface MemoryReflectionNotificationTarget {
  channel: "telegram" | "feishu";
  botId: string;
  chatId: string;
}

export interface EmbeddingModelConfig {
  id: string;
  name: string;
  enabled: boolean;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface MemoryBackendSettings {
  enabled: boolean;
  backend: string;
  /** Independent embedding targets; one active target is used by memory. */
  embeddingModels: EmbeddingModelConfig[];
  activeEmbeddingModelId: string;
  idleExtractionMinutes: number;
  reflectionTime: string;
  reflectionModelKey: string;
  reflectionNotifications: boolean;
  reflectionNotificationTarget: MemoryReflectionNotificationTarget | null;
  autoConfirm: {
    enabled: boolean;
    occurrenceThreshold: number;
    confidenceThreshold: number;
    allowProjectTasks: boolean;
  };
  dailyMaterials: {
    enabled: boolean;
    time: string;
    projectId: string;
    dir: string;
    promptPath: string;
    notifications: boolean;
    scanTokenBudget: number;
    // Model key (`pi|provider|model` / `custom|id|model`) for the scan+synthesis
    // calls. Empty = follow the main text model. Lets a cheaper model do the scan.
    scanModelKey: string;
  };
}

export interface CloudflareHtmlPluginSettings {
  enabled: boolean;
  accessMode: "worker" | "direct";
  workerBaseHost: string;
  publicBaseHost: string;
  routePrefix: string;
  bucketName: string;
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  objectPrefix: string;
}

export interface HookPluginEntry {
  id: string;
  enabled: boolean;
  options?: Record<string, unknown>;
}

/**
 * Per-extension state for third-party pi extensions installed under
 * `${DATA_DIR}/extensions`. Keyed by extension id (the install directory name).
 */
export interface PiExtensionEntrySettings {
  enabled: boolean;
  /** Bot ids (workspace dir names) this extension is switched off for. */
  disabledBots: string[];
  /** Values for flags the extension declared via `registerFlag`. */
  flags?: Record<string, boolean | string>;
}

export interface PiExtensionsSettings {
  /** Master switch: false disables every installed extension. */
  enabled: boolean;
  /** Existing installations keep server mode until explicitly switched. */
  mode?: "server" | "native";
  entries: Record<string, PiExtensionEntrySettings>;
}

/**
 * Per-Mini-App state. Keyed by app id (the install directory name under
 * `~/.molibot/miniapps/apps`).
 */
export interface MiniAppEntrySettings {
  enabled: boolean;
  /**
   * Where the app was installed from. Display-only provenance — it does not
   * grant or restrict anything, since app server code runs unsandboxed
   * regardless of source.
   */
  source?:
    | { kind: "directory"; label: string }
    | { kind: "zip"; label: string }
    | { kind: "github"; repo: string; ref: string };
  /**
   * Tombstone for a built-in app the owner uninstalled. Without it,
   * `ensureBuiltinMiniApps()` would silently reinstall the app on next boot.
   */
  removedBuiltin?: boolean;
}

export interface MiniAppsSettings {
  entries: Record<string, MiniAppEntrySettings>;
  ai: {
    /** Empty follows the global text route. */
    textModelKey: string;
    /** Empty follows the global STT route. */
    transcriptionModelKey: string;
  };
}

export interface PluginEntrySettings {
  /**
   * Master host switch for this installable plugin (issue #34). The rest of
   * the plugin's configuration, secrets, and data live in its own scoped
   * directory under `<dataDir>/plugins/` - not in global RuntimeSettings.
   */
  enabled: boolean;
  /**
   * Display-only provenance (built-in, local directory, npm, git). Does not
   * grant permissions; all plugin code runs in the plugin fault domain.
   */
  source?:
    | { kind: "builtin" }
    | { kind: "directory"; label: string }
    | { kind: "npm"; package: string; version: string }
    | { kind: "git"; repo: string; ref: string };
}

export interface PluginSettings {
  /**
   * Host enablement for installable Molibot plugins (issue #34). Keyed by
   * plugin id (directory name under `plugins/packages`).
   */
  entries?: Record<string, PluginEntrySettings>;
  memory: MemoryBackendSettings;
  cloudflareHtml: CloudflareHtmlPluginSettings;
  hooks: HookPluginEntry[];
  piExtensions: PiExtensionsSettings;
  miniApps: MiniAppsSettings;
}


export type McpTransport = "stdio" | "http";

export interface McpStdioConfig {
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd: string;
}

export interface McpHttpConfig {
  url: string;
  headers: Record<string, string>;
}

/** Explicit authentication choice for one MCP server; never inferred from a token's presence. */
export type McpAuthMode = "headers" | "oauth";

export interface McpOAuthConfig {
  /**
   * Authorization-server metadata document to trust instead of discovery, for
   * services that advertise a wrong authorization server or none. Must be https
   * except on loopback.
   */
  authServerMetadataUrl: string;
  /** Client name presented during dynamic client registration. */
  clientName: string;
}

export interface McpServerAuthConfig {
  mode: McpAuthMode;
  oauth: McpOAuthConfig;
}

export interface McpServerConfig {
  /** Absolute tool execution deadline in milliseconds; omitted uses 120 seconds. */
  timeoutMs?: number;
  id: string;
  name: string;
  enabled: boolean;
  transport: McpTransport;
  stdio: McpStdioConfig;
  http: McpHttpConfig;
  auth?: McpServerAuthConfig;
  toolNamePrefix: string;
}

export interface OpenConnectorSettings {
  enabled: boolean;
  baseUrl: string;
  runtimeToken: string;
  consoleUrl: string;
}

/** One search surface's local/decision switches. */
export interface SearchTargetSettings {
  localEnabled: boolean;
  decisionEnabled: boolean;
}

/**
 * Shared search routing for skills, deferred tools, and loaded MCP tools.
 * The decision model is shared by all three surfaces so users configure one
 * provider route instead of three. Empty `decisionModelId` follows
 * `adaptiveThinking.selectedDecisionModelId`; an off switch means local-only.
 */
export interface SearchRoutingSettings {
  /** Empty follows `adaptiveThinking.selectedDecisionModelId`. */
  decisionModelId: string;
  timeoutMs: number;
  minConfidence: number;
  skills: SearchTargetSettings;
  tools: SearchTargetSettings;
  mcp: SearchTargetSettings;
}

export interface SkillDraftAutoSaveSettings {
  enabled: boolean;
  minToolCalls: number;
  allowRecoveredToolFailures: boolean;
  allowModelRetries: boolean;
}

export interface SkillDraftTemplateSettings {
  /**
   * Path to a draft *structure skeleton* SKILL.md. Only its section headings
   * (When To Use / Goal / Suggested Steps / Verification / Pitfalls / Example
   * Outcome) are reused to shape generated drafts — the file's body is never
   * copied into drafts. Do NOT point this at a real skill (e.g. skill-creator);
   * if no heading matches a standard section the template is ignored and a
   * built-in default skeleton is used. Empty string disables auto draft generation.
   */
  skillPath: string;
}

export interface SkillDraftSettings {
  autoSave: SkillDraftAutoSaveSettings;
  template: SkillDraftTemplateSettings;
}

export type WebSearchEngineId =
  | "duckduckgo"
  | "anysearch"
  | "brave"
  | "tavily"
  | "exa"
  | "serper"
  | "baidu"
  | "baidu_fast"
  | "baidu_web"
  | "ark"
  | "grok"
  | "bocha";

export type WebSearchRoute = "auto" | "china" | "global" | "official_docs" | "research";
export type WebSearchEngineSelectionStrategy = "priority" | "random" | "round_robin";

export interface WebSearchEngineSettings {
  enabled: boolean;
  apiKey: string;
  baseUrl?: string;
}

export interface WebSearchSettings {
  enabled: boolean;
  defaultRoute: WebSearchRoute;
  defaultEngine: WebSearchEngineId | "auto";
  engineSelectionStrategy: WebSearchEngineSelectionStrategy;
  maxResults: number;
  timeoutMs: number;
  retryTimeoutMs: number;
  engines: Record<WebSearchEngineId, WebSearchEngineSettings>;
}

export type ImageGenerateProtocol = "images-generations" | "chat-completions";

/** Engine ids are free-form strings; built-in engines keep their historic ids. */
export type ImageGenerateEngineId = string;

export interface ImageGenerateEngineSettings {
  enabled: boolean;
  credentialSource?: "api-key" | "provider";
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  /** Optional display name for custom engines. */
  name?: string;
  /** Required for custom engines; built-in engines default to their historic protocol. */
  protocol?: ImageGenerateProtocol;
}

export interface ImageGenerateSettings {
  enabled: boolean;
  defaultEngine: ImageGenerateEngineId | "auto";
  engines: Record<ImageGenerateEngineId, ImageGenerateEngineSettings>;
}

/** Engine ids are user-owned stable identifiers; engines currently reference API-backed models. */
export type ImageRecognitionEngineId = string;

export interface ImageRecognitionEngineSettings {
  enabled: boolean;
  /** Optional human-readable label shown in routing traces and Settings. */
  name?: string;
  /** `pi|provider|model` or `custom|provider|model`; credentials remain owned by the Provider registry. */
  modelKey: string;
}

export interface ImageRecognitionSettings {
  enabled: boolean;
  maxImageSizeKiB: number;
  defaultEngine: ImageRecognitionEngineId | "auto";
  /** Ordered failover chain used by auto routing. Every configured engine appears exactly once. */
  engineOrder: ImageRecognitionEngineId[];
  engines: Record<ImageRecognitionEngineId, ImageRecognitionEngineSettings>;
}

export type VideoGenerateEngineId = "agnes" | "volcengine";

export interface VideoGenerateEngineSettings {
  enabled: boolean;
  apiKey: string;
  baseUrl?: string;
  model?: string;
}

export interface VideoGenerateSettings {
  enabled: boolean;
  defaultEngine: VideoGenerateEngineId | "auto";
  engines: Record<VideoGenerateEngineId, VideoGenerateEngineSettings>;
}

export type TtsGenerateProviderId = "macos" | "xiaomi";

export type TtsGenerateAudioFormat = "wav" | "mp3" | "aiff" | "m4a" | "caf";

export interface TtsGenerateMacosProviderSettings {
  enabled: boolean;
  voice: string;
  format: TtsGenerateAudioFormat;
}

export interface TtsGenerateXiaomiProviderSettings {
  enabled: boolean;
  apiKey: string;
  baseUrl: string;
  model: string;
  voice: string;
  format: TtsGenerateAudioFormat;
}

export interface TtsGenerateProviderSettingsMap {
  macos: TtsGenerateMacosProviderSettings;
  xiaomi: TtsGenerateXiaomiProviderSettings;
}

export interface TtsGenerateSettings {
  enabled: boolean;
  defaultProvider: TtsGenerateProviderId;
  providers: TtsGenerateProviderSettingsMap;
}


export type ToolSandboxEnvInheritMode = "minimal" | "allowlist" | "full";

export interface ToolSandboxEnvSettings {
  inheritMode: ToolSandboxEnvInheritMode;
  allow: string[];
  deny: string[];
}

export interface ToolSandboxNetworkSettings {
  allowedDomains: string[];
  deniedDomains: string[];
}

export interface ToolSandboxFilesystemSettings {
  denyRead: string[];
  allowWrite: string[];
  denyWrite: string[];
}

/**
 * Advanced sandbox restrictions. Whether the sandbox participates at all is
 * decided by the effective permission mode (manual/accept_edits → sandbox,
 * auto → host, plan → no execution), not by a switch here — these fields only
 * shape sandboxed commands and never apply to host execution.
 */
export interface ToolSandboxSettings {
  envFilePath: string;
  env: ToolSandboxEnvSettings;
  network: ToolSandboxNetworkSettings;
  filesystem: ToolSandboxFilesystemSettings;
}

export type HostToolApprovalStatus = "pending" | "approved" | "rejected";
export type HostToolApprovalMode = "persistent" | "ephemeral";
export type HostToolNetworkAccess = "none" | "loopback" | "internet";
export type HostToolFilesystemAccess = "none" | "scratch-only" | "workspace-read" | "workspace-write";

export interface HostToolPermissions {
  envAllowlist: string[];
  filesystem: HostToolFilesystemAccess;
  network: HostToolNetworkAccess;
}

export interface HostToolPendingAction {
  kind: "run_approved_host_tool" | "run_one_time_host_script";
  originalCommand: string;
  args?: string[];
  stdin?: string;
  timeout?: number;
}

export interface HostToolApprovalRequest {
  id: string;
  toolId: string;
  displayName: string;
  command: string;
  reason: string;
  permissions: HostToolPermissions;
  channel: string;
  chatId: string;
  scopeId: string;
  requestedAt: string;
  approvalMode: HostToolApprovalMode;
  status: HostToolApprovalStatus;
  resolvedAt?: string;
  pendingAction?: HostToolPendingAction;
}

export interface ApprovedHostTool {
  toolId: string;
  displayName: string;
  command: string;
  reason: string;
  permissions: HostToolPermissions;
  approvedAt: string;
  approvedFromRequestId: string;
  channel: string;
  chatId: string;
  scopeId: string;
  enabled: boolean;
}

export interface HostToolSettings {
  pendingApprovals: HostToolApprovalRequest[];
  approvalHistory: HostToolApprovalRequest[];
  approvedTools: ApprovedHostTool[];
}

export interface BrowserAutomationSettings {
  /** Playwright navigation/action default timeout in ms */
  defaultTimeoutMs: number;
}

export type SessionAutoArchiveBotMode = "inherit" | "disabled" | "custom";

export interface SessionAutoArchiveBotPolicy {
  mode: SessionAutoArchiveBotMode;
  /** Whole-day threshold used only when mode is custom. Empty falls back to global. */
  inactiveDays?: number;
}

/**
 * Automatic archiving policy (session-mgmt T6). Off by default; when enabled
 * the daily sweep archives sessions inactive for the global threshold.
 * Per-BOT overrides apply to external-channel sessions only — local and
 * Project sessions always inherit the global threshold in this version.
 * The switch governs archiving only, never trash expiry.
 */
export interface SessionAutoArchiveSettings {
  enabled: boolean;
  inactiveDays: number;
  bots: Record<string, SessionAutoArchiveBotPolicy>;
}

export interface EventExecutionSettings {
  executionTimeoutMs: number;
  maxAttempts: number;
  retryDelayMs: number;
  /** Days to keep fresh task sessions before pruning; 0 disables cleanup. */
  taskSessionRetentionDays: number;
}

/**
 * Durable Execution executor policy. The lease is independent of the generic
 * event timeout: a durable step can legitimately run longer than a scheduled
 * event, and sharing one number made long steps lose their lease mid-run.
 */
export interface DurableExecutionSettings {
  /** Execution Attempt lease; renewed every third of this value while running. */
  leaseDurationMs: number;
  /** Where scheduling truth lives: the database queue, legacy event files, or both. */
  wakeupMode: "db" | "file" | "both";
  /** Days to keep `done`/`discarded` wakeups; failed wakeups are kept. */
  wakeupRetentionDays: number;
  /** Refuse to start a second executor against the same data directory. */
  instanceGuard: boolean;
}

export interface RunBudgetLimits {
  maxToolCalls: number;
  maxToolFailures: number;
  /** Failure retries across the parent run; successful model/tool rounds do not consume this limit. */
  maxModelAttempts: number;
}

export interface SubagentRuntimeSettings {
  maxToolCalls: number;
  maxToolFailures: number;
  /** Failed model retries inside one delegated task; successful requests do not consume them. */
  maxModelRetries: number;
  /** Wall-clock deadline for one delegated task. */
  deadlineMs: number;
  /** Maximum tasks accepted by one parallel or chain invocation. */
  maxTasks: number;
  /** Maximum tasks executed concurrently by one parallel invocation. */
  maxConcurrency: number;
  /** Use pi AgentSession auto-compaction inside delegated tasks. */
  compactionEnabled: boolean;
  /** Persist delegated pi session transcripts under the bot workspace. */
  persistSessions: boolean;
}

export type RuntimeLocale = "zh-CN" | "en-US";

export interface SuperMomoLiveReplySettings {
  /** Explicit opt-in only; absent/malformed config keeps the feature off. */
  enabled: boolean;
  /** Configured text model key (`pi|...` or `custom|...`); empty means not selected. */
  modelKey: string;
}

export type AttentionSourcesSettings = AttentionDigestSourcesConfig;
export type AttentionDigestSettings = AttentionDigestConfig;

export interface RuntimeSettings {
  providerMode: ProviderMode;
  piModelProvider: KnownProvider;
  piModelName: string;
  defaultThinkingLevel: RuntimeThinkingLevel;
  adaptiveThinking: AdaptiveThinkingSettings;
  customProviders: CustomProviderConfig[];
  defaultCustomProviderId: string;
  modelRouting: ModelRoutingConfig;
  modelFallback: ModelFallbackSettings;
  compaction: CompactionSettings;
  systemPrompt: string;
  locale: RuntimeLocale;
  serverPort: number;
  /**
   * Maximum completion tokens for one model request (custom-provider models
   * only; built-in pi models keep their catalog limit). Reasoning tokens share
   * this budget, so a reasoning model that truncates mid-thinking needs it
   * raised. Editable in `settings.json`; no settings-page control.
   */
  maxOutputTokens: number;
  timezone: string;
  agents: AgentSettings[];
  defaultAgentId: string;
  deletedAgentIds: string[];
  /** Agents whose deletion is archived but not yet tombstoned. Persisted so a restart resumes. */
  pendingAgentDeletions: string[];
  desktopNavigation: DesktopNavigationSettings;
  channels: ChannelSettingsMap;
  mcpServers: McpServerConfig[];
  openConnector: OpenConnectorSettings;
  searchRouting: SearchRoutingSettings;
  skillDrafts: SkillDraftSettings;
  webSearch: WebSearchSettings;
  imageGenerate: ImageGenerateSettings;
  imageRecognition: ImageRecognitionSettings;
  videoGenerate: VideoGenerateSettings;
  ttsGenerate: TtsGenerateSettings;
  toolSandbox: ToolSandboxSettings;
  /**
   * Installation default for the permission mode (the "do we ask" axis).
   * Sits beside `toolSandbox` (the "what may it touch" axis) because the two
   * are orthogonal halves of one decision.
   */
  permissionMode: PermissionMode;
  hostTools: HostToolSettings;
  disabledSkillPaths: string[];
  telegramBots: TelegramBotConfig[];
  feishuBots: FeishuBotConfig[];
  qqBots: QQBotConfig[];
  plugins: PluginSettings;
  telegramBotToken: string;
  telegramAllowedChatIds: string[];
  budget: RunBudgetLimits;
  subagentRuntime: SubagentRuntimeSettings;
  events: EventExecutionSettings;
  durable: DurableExecutionSettings;
  browserAutomation: BrowserAutomationSettings;
  sessionAutoArchive: SessionAutoArchiveSettings;
  superMomoLiveReply: SuperMomoLiveReplySettings;
  attentionDigest: AttentionDigestSettings;
  display?: GlobalDisplaySettings;
}

export interface GlobalDisplaySettings {
  toolProgress: "off" | "new" | "all" | "verbose";
  showReasoning: "off" | "on" | "stream" | "new";
  gatewayNotifyInterval: number;
  runLogNotice: boolean;
}

export const KNOWN_PROVIDER_LIST: KnownProvider[] = getPiProviders().map((provider) => provider.id);

export function isKnownProvider(value: string): value is KnownProvider {
  return isPiProvider(value);
}
