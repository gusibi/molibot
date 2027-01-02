import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { sanitizeMiniAppResultCard } from "@molibot/shared/miniappCard";
import type { AttentionDigestConfig } from "@molibot/shared/attentionDigest";
import { parseMiniAppDeepLink } from "@molibot/shared/miniappDeepLink";
import { sanitizeA2uiSurface } from "@molibot/shared/a2ui/sanitize";
import { sanitizeComputerUseActivityInfo, type ComputerUseLiveActivity, type DesktopComputerUseActivityResponse } from "@molibot/shared/computerUse";
import type {
  SuperMomoEvent,
  SuperMomoMemoryContext,
  SuperMomoPage,
  SuperMomoProjectProfile,
  SuperMomoRequest,
  SuperMomoRequestInput,
  SuperMomoScope,
  SuperMomoSearchQuery,
  SuperMomoSearchResult,
  SuperMomoStateView,
  SuperMomoConfigView,
  SuperMomoLiveReplyConfig,
  SuperMomoAgentRoutingProfile,
  SuperMomoAppRoutingConfig,
  SuperMomoConversationSummary
} from "@molibot/shared/superMomo";
import type {
  DesktopAgentsResponse,
  DesktopAgentActivityResponse,
  DesktopAgentActivityItem,
  DesktopActiveRunActionResponse,
  DesktopActiveRunItem,
  DesktopActiveRunsResponse,
  DesktopAgentsSummary,
  DesktopAgentItem,
  DesktopAgentSaveRequest,
  DesktopMcpOAuthResponse,
  DesktopMcpResponse,
  DesktopMcpSummary,
  DesktopMcpSaveRequest,
  DesktopOpenConnectorResponse,
  DesktopOpenConnectorSummary,
  DesktopOpenConnectorSaveRequest,
  DesktopOpenConnectorTokenResponse,
  DesktopDecisionModelSecretResponse,
  DesktopOwnerProfileResponse,
  DesktopChannelsResponse,
  DesktopChannelsSummary,
  DesktopChannelInstance,
  DesktopChannelSaveRequest,
  DesktopChannelTestRequest,
  DesktopChannelTestResponse,
  DesktopConversationActivity,
  DesktopConversationMessage,
  DesktopConversationPlan,
  DesktopConversationChannel,
  DesktopConversationItem,
  DesktopConversationSearchResponse,
  DesktopConversationSearchScope,
  DesktopConversationsResponse,
  DesktopExternalSession,
  DesktopExternalSessionsResponse,
  DesktopExternalSessionsSummary,
  DesktopExternalTranscript,
  DesktopExternalTranscriptResponse,
  DesktopRuntimeEnvResponse,
  DesktopRuntimeEnvSummary,
  DesktopMemoryResponse,
  DesktopMemorySummary,
  DesktopMemoryActionRequest,
  DesktopMemoryActionResponse,
  DesktopMemoryRejectionsResponse,
  DesktopMemoryFeedbackValue,
  DesktopMemoryTraceResponse,
  DesktopPluginsResponse,
  DesktopPluginsSummary,
  DesktopPluginsUpdateRequest,
  DesktopMiniAppItem,
  DesktopMiniAppBuiltinItem,
  DesktopMiniAppBuiltinInstallRequest,
  DesktopMiniAppBuiltinInstallResponse,
  DesktopMiniAppsResponse,
  DesktopMiniAppToggleRequest,
  DesktopMiniAppUninstallRequest,
  DesktopMiniAppUpdateRequest,
  DesktopMiniAppUpdateResponse,
  DesktopMiniAppInstallRequest,
  DesktopMiniAppInstallResponse,
  DesktopMiniAppInvokeRequest,
  DesktopMiniAppInvokeResponse,
  DesktopMiniAppAttachRequest,
  DesktopMiniAppAttachResponse,
  DesktopMiniAppBadgeClearRequest,
  DesktopMiniAppAiSettings,
  DesktopMiniAppAiSettingsResponse,
  DailyMaterialsBackfillResponse,
  DailyMaterialsBackfillStatus,
  DesktopProfileFilesResponse,
  DesktopWebSearchResponse,
  DesktopWebSearchSummary,
  DesktopWebSearchUpdateRequest,
  DesktopMediaGenerateUpdateRequest,
  DesktopTtsUpdateRequest,
  DesktopSettingsTestResponse,
  DesktopMediaTask,
  DesktopMediaTaskKind,
  DesktopMediaTasksResponse,
  DesktopImageGenerateResponse,
  DesktopImageRecognitionResponse,
  DesktopImageRecognitionSummary,
  DesktopImageRecognitionUpdateRequest,
  DesktopVideoGenerateResponse,
  DesktopMediaGenerateSummary,
  DesktopTtsResponse,
  DesktopTtsSummary,
  DesktopSkillConsolidatePreflight,
  DesktopSkillConsolidateRequest,
  DesktopSkillConsolidateResponse,
  DesktopSkillFileResponse,
  DesktopSkillManagerAction,
  DesktopSkillManagerDetail,
  DesktopSkillManagerDetailResponse,
  DesktopSkillManagerResponse,
  DesktopSkillManagerSummary,
  DesktopSkillPreflightRequest,
  DesktopSkillPreflightResponse,
  DesktopSkillPreflightResult,
  DesktopSearchRoutingConfig,
  DesktopSearchRoutingResponse,
  DesktopSearchRoutingUpdate,
  DesktopComposerSuggestion,
  DesktopApprovalDecision,
  DesktopApprovalOption,
  DesktopApprovalPrompt,
  DesktopApprovalResult,
  DesktopBootstrapResponse,
  DesktopFileMediaType,
  DesktopHandover,
  DesktopHandoverAckResponse,
  DesktopHandoverResponse,
  DesktopHostBashResponse,
  DesktopHostBashSummary,
  DesktopHostBashToggleResponse,
  DesktopModelState,
  DesktopModelRoutingResponse,
  DesktopModelRoutingSettings,
  DesktopModelRoutingUpdateRequest,
  DesktopSessionModelResponse,
  DesktopSessionThinkingResponse,
  DesktopProfileSummary,
  DesktopProvidersResponse,
  DesktopProvidersSummary,
  DesktopProviderSubmitResponse,
  DesktopProviderKeyRevealResponse,
  DesktopProviderGlobalsRequest,
  DesktopProviderCreateRequest,
  DesktopProviderItem,
  DesktopProviderModel,
  DesktopProviderModelTag,
  DesktopProviderModelsResponse,
  DesktopDiscoveredModelItem,
  DesktopProviderMutationResponse,
  DesktopProviderTestResponse,
  DesktopProviderUpdateRequest,
  DesktopProviderAuthAnswerRequest,
  DesktopProviderAuthLogoutResponse,
  DesktopProviderAuthOverviewResponse,
  DesktopProviderAuthSession,
  DesktopProviderAuthSessionResponse,
  DesktopProviderAuthVerifyResponse,
  DesktopRunHistoryItem,
  DesktopRunHistoryResponse,
  DesktopSandboxResponse,
  DesktopSandboxSummary,
  DesktopSandboxUpdateRequest,
  DesktopSessionDetail,
  DesktopSessionFile,
  DesktopSessionFilesResponse,
  DesktopSessionRun,
  DesktopSessionRunsResponse,
  DesktopSessionSummary,
  DesktopSessionUsageSummary,
  DesktopTaskResponse,
  DesktopTaskSummary,
  DesktopTaskActionRequest,
  DesktopTaskActionResponse,
  DesktopHomeNotification,
  DesktopHomeNotificationType,
  DesktopHomeNotificationsResponse,
  DesktopDurableExecutionActionRequest,
  DesktopDurableExecutionActionResponse,
  DesktopDurableExecutionEvidenceRead,
  DesktopDurableExecutionEvidenceReadResponse,
  DesktopDurableExecutionInspection,
  DesktopDurableExecutionInspectionResponse,
  DesktopDurableExecutionItem,
  DesktopDurableExecutionResponse,
  DesktopPlanActionRequest,
  DesktopPlanActionResponse,
  DesktopPlanDetail,
  DesktopPlanDetailResponse,
  DesktopPlanDiagnostics,
  DesktopPlanDiagnosticsResponse,
  DesktopPlanListItem,
  DesktopPlanListResponse,
  DesktopThinkingLevel,
  DesktopThinkingSelection,
  DesktopTraceFactType,
  DesktopTraceRange,
  DesktopTraceResponse,
  DesktopTraceSummary,
  DesktopUsageRange,
  DesktopUsageResponse,
  DesktopUsageSummary,
  DesktopWebProfile,
  DesktopWebProfilePatch,
  DesktopWebProfilesResponse,
  DesktopKanbanBoardPage,
  DesktopKanbanTaskBundle,
  DesktopComputerUseActionRequest,
  DesktopComputerUseResponse,
  DesktopComputerUseSummary,
  DesktopBackgroundJobActionRequest,
  DesktopBackgroundJobActionResponse,
  DesktopBackgroundJobItem,
  DesktopBackgroundJobLogResponse,
  DesktopBackgroundJobsResponse
} from "@molibot/desktop-contract";

type SseHandler = (event: string, data: Record<string, unknown>) => void | Promise<void>;

function serviceUrl(endpoint: string, route: string): string {
  return `${endpoint.replace(/\/$/, "")}${route.startsWith("/") ? route : `/${route}`}`;
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function fetchFromDesktop(input: string, init?: RequestInit): Promise<Response> {
  if (isTauriRuntime()) {
    return tauriFetch(input, init);
  }
  return globalThis.fetch(input, init);
}

async function requestJson<T>(endpoint: string, route: string, init?: RequestInit): Promise<T> {
  const response = await fetchFromDesktop(serviceUrl(endpoint, route), init);
  const text = await response.text();
  let payload: Record<string, unknown> = {};
  try {
    payload = text ? JSON.parse(text) as Record<string, unknown> : {};
  } catch {
    // A non-JSON body is an infrastructure response (a router 404 page, a
    // proxy error) - surfacing it verbatim once painted an entire HTML
    // document into a panel error card. The status is the useful part.
    throw new Error(`Request failed (${response.status})`);
  }
  if (!response.ok || payload.ok === false) {
    throw new Error(String(payload.error ?? `Request failed (${response.status})`));
  }
  return payload as T;
}

export type DesktopD2Theme = "light" | "dark";

export async function renderDesktopD2(
  endpoint: string,
  source: string,
  theme: DesktopD2Theme,
  signal?: AbortSignal
): Promise<string> {
  const payload = await requestJson<{ ok: true; svg: string }>(endpoint, "/api/desktop/d2/render", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ source, theme }),
    signal
  });
  return payload.svg;
}

export async function loadDesktopBootstrap(endpoint: string): Promise<DesktopProfileSummary[]> {
  const payload = await requestJson<DesktopBootstrapResponse>(endpoint, "/api/desktop/bootstrap");
  return payload.profiles;
}

export interface DesktopProject {
  id: string;
  name: string;
  rootPath: string;
  instructions?: string;
  modelKey?: string;
  thinkingLevel?: DesktopThinkingSelection;
  toolProgress?: "off" | "new" | "all" | "verbose";
  showReasoning?: "off" | "on" | "stream" | "new";
  runLogNotice?: boolean;
  customCommands?: DesktopProjectCustomCommand[];
  /** Directory names the file tree hides; absent follows the built-in defaults, [] hides none. */
  hiddenDirectories?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface DesktopProjectCustomCommand {
  name: string;
  content: string;
  description?: string;
}

export interface DesktopProjectSession {
  conversationId: string;
  title: string;
  updatedAt: string;
  origin: string;
}

export interface DesktopProjectSessionCreation {
  session: DesktopProjectSession;
  reused: boolean;
}

export interface DesktopProjectTreeEntry {
  name: string;
  path: string;
  kind: "file" | "directory" | "symlink";
  sizeBytes?: number;
}

export interface DesktopProjectTreePage {
  path: string;
  entries: DesktopProjectTreeEntry[];
  truncated: boolean;
  nextCursor?: string;
}

export type DesktopProjectFilePreview =
  | {
      status: "text";
      path: string;
      content: string;
      sizeBytes: number;
      byteOffset: number;
      byteLength: number;
      truncated: boolean;
    }
  | { status: "binary" | "oversized"; path: string; sizeBytes: number };

export interface DesktopProjectGitEntry {
  path: string;
  previousPath?: string;
  previousOutsideProject?: boolean;
  indexStatus: string;
  worktreeStatus: string;
  untracked: boolean;
  additions: number | null;
  deletions: number | null;
  binary: boolean;
}

export type DesktopProjectGitStatus =
  | { status: "ok"; entries: DesktopProjectGitEntry[]; truncated: boolean }
  | { status: "unavailable"; reason: string };

export type DesktopProjectGitDiff =
  | { status: "diff"; path: string; content: string; truncated: boolean }
  | { status: "untracked"; path: string; preview: DesktopProjectFilePreview }
  | { status: "binary" | "oversized"; path: string; sizeBytes: number }
  | { status: "unavailable"; reason: string };

export interface DesktopProjectSearchNameHit {
  path: string;
  name: string;
  sizeBytes: number;
  score: number;
}

export interface DesktopProjectSearchContentLine {
  line: number;
  text: string;
  start: number;
  end: number;
}

export interface DesktopProjectSearchContentHit {
  path: string;
  name: string;
  lines: DesktopProjectSearchContentLine[];
  truncated: boolean;
}

export type DesktopProjectSearchResult =
  | { mode: "name"; query: string; hits: DesktopProjectSearchNameHit[]; scanned: number; truncated: boolean }
  | { mode: "content"; query: string; hits: DesktopProjectSearchContentHit[]; scanned: number; truncated: boolean };

export interface DesktopProjectChangeBatch {
  paths: string[];
  overflow: boolean;
}

export interface DesktopProjectMessage {
  id: string;
  conversationId: string;
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  createdAt: string;
  attachments?: Array<{ original: string; local: string; mediaType: "image" | "audio" | "video" | "file"; mimeType?: string; size?: number }>;
  activities?: DesktopConversationActivity[];
}

export async function loadDesktopProjects(endpoint: string): Promise<DesktopProject[]> {
  return (await requestJson<{ ok: true; projects: DesktopProject[] }>(endpoint, "/api/settings/projects")).projects;
}

export async function createDesktopProject(endpoint: string, input: { name: string; rootPath?: string; createDirectory?: boolean; instructions?: string }): Promise<DesktopProject> {
  return (await requestJson<{ ok: true; project: DesktopProject }>(endpoint, "/api/settings/projects", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input)
  })).project;
}

export async function patchDesktopProject(endpoint: string, id: string, patch: { name?: string; rootPath?: string; instructions?: string; modelKey?: string | null; thinkingLevel?: DesktopThinkingSelection | null; toolProgress?: DesktopProject["toolProgress"] | null; showReasoning?: DesktopProject["showReasoning"] | null; runLogNotice?: boolean | null; customCommands?: DesktopProjectCustomCommand[] | null; hiddenDirectories?: string[] | null }): Promise<DesktopProject> {
  return (await requestJson<{ ok: true; project: DesktopProject }>(endpoint, `/api/settings/projects/${encodeURIComponent(id)}`, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch)
  })).project;
}

export async function deleteDesktopProject(endpoint: string, id: string, removeSessions = false): Promise<void> {
  await requestJson(endpoint, `/api/settings/projects/${encodeURIComponent(id)}?removeSessions=${String(removeSessions)}`, { method: "DELETE" });
}

export async function loadDesktopProjectSessions(endpoint: string, id: string): Promise<DesktopProjectSession[]> {
  return (await requestJson<{ ok: true; sessions: DesktopProjectSession[] }>(endpoint, `/api/settings/projects/${encodeURIComponent(id)}/sessions`)).sessions;
}

export async function createDesktopProjectSession(endpoint: string, id: string): Promise<DesktopProjectSessionCreation> {
  const payload = await requestJson<{ ok: true; session: DesktopProjectSession; reused: boolean }>(endpoint, `/api/settings/projects/${encodeURIComponent(id)}/sessions`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: "{}"
  });
  return { session: payload.session, reused: payload.reused };
}

type ProjectSessionTranscript = { messages: DesktopProjectMessage[]; usage: DesktopSessionUsageSummary | null };

type ProjectSessionSnapshot =
  | { revision: string; unchanged: true }
  | { revision: string; unchanged?: false; messages: DesktopProjectMessage[]; usage?: DesktopSessionUsageSummary };

export async function loadDesktopProjectSession(
  endpoint: string,
  projectId: string,
  conversationId: string
): Promise<ProjectSessionTranscript> {
  const snapshot = await observeDesktopProjectSession(endpoint, projectId, conversationId);
  if (snapshot.unchanged) throw new Error("Project transcript is missing.");
  return { messages: snapshot.messages, usage: snapshot.usage ?? null };
}

export async function observeDesktopProjectSession(
  endpoint: string,
  projectId: string,
  conversationId: string,
  revision?: string
): Promise<ProjectSessionSnapshot> {
  const query = revision ? `?revision=${encodeURIComponent(revision)}` : "";
  return requestJson(
    endpoint,
    `/api/settings/projects/${encodeURIComponent(projectId)}/sessions/${encodeURIComponent(conversationId)}${query}`
  );
}

/** Ledger-only usage refresh for a Project session while a turn runs. */
export async function loadDesktopProjectSessionUsage(
  endpoint: string,
  projectId: string,
  conversationId: string
): Promise<DesktopSessionUsageSummary> {
  const payload = await requestJson<{ ok: true; usage: DesktopSessionUsageSummary }>(
    endpoint,
    `/api/settings/projects/${encodeURIComponent(projectId)}/sessions/${encodeURIComponent(conversationId)}?usageOnly=1`
  );
  return payload.usage;
}

export async function renameDesktopProjectSession(endpoint: string, projectId: string, conversationId: string, title: string): Promise<DesktopProjectSession> {
  const payload = await requestJson<{ ok: true; conversation: { id: string; title: string; updatedAt: string; origin?: string } }>(
    endpoint,
    `/api/settings/projects/${encodeURIComponent(projectId)}/sessions/${encodeURIComponent(conversationId)}`,
    { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title }) }
  );
  const conv = payload.conversation;
  return { conversationId: conv.id, title: conv.title, updatedAt: conv.updatedAt, origin: conv.origin ?? "" };
}

export async function deleteDesktopProjectSession(endpoint: string, projectId: string, conversationId: string): Promise<void> {
  await requestJson(endpoint, `/api/settings/projects/${encodeURIComponent(projectId)}/sessions/${encodeURIComponent(conversationId)}`, { method: "DELETE" });
}

export async function loadDesktopProjectTree(endpoint: string, projectId: string, treePath = "", cursor?: string): Promise<DesktopProjectTreePage> {
  const query = new URLSearchParams({ path: treePath });
  if (cursor) query.set("cursor", cursor);
  return (await requestJson<{ ok: true; page: DesktopProjectTreePage }>(endpoint, `/api/settings/projects/${encodeURIComponent(projectId)}/inspection/tree?${query}`)).page;
}

export async function loadDesktopProjectFile(
  endpoint: string,
  projectId: string,
  filePath: string,
  options: { offset?: number } = {}
): Promise<DesktopProjectFilePreview> {
  const query = new URLSearchParams({ path: filePath });
  if (options.offset) query.set("offset", String(options.offset));
  return (await requestJson<{ ok: true; preview: DesktopProjectFilePreview }>(endpoint, `/api/settings/projects/${encodeURIComponent(projectId)}/inspection/file?${query}`)).preview;
}

/** Streams a Project file's raw bytes; used for media, PDF and rendered SVG. */
export function desktopProjectRawFileUrl(endpoint: string, projectId: string, filePath: string, version?: number): string {
  const query = new URLSearchParams({ path: filePath, raw: "true" });
  if (version) query.set("v", String(version));
  return serviceUrl(endpoint, `/api/settings/projects/${encodeURIComponent(projectId)}/inspection/file?${query}`);
}

/** Asks the local service to show a Project file in Finder, or open it with its default app. */
export async function revealDesktopProjectFile(
  endpoint: string,
  projectId: string,
  filePath: string,
  mode: "reveal" | "open"
): Promise<void> {
  await requestJson(endpoint, `/api/settings/projects/${encodeURIComponent(projectId)}/inspection/reveal`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: filePath, mode })
  });
}

/**
 * Session-scope peer of `revealDesktopProjectFile`: shows a chat attachment in
 * Finder, or opens it with its default app. `filePath` is workspace-relative -
 * the service resolves the absolute path behind its own root check and never
 * returns it.
 */
export async function revealDesktopSessionFile(
  endpoint: string,
  input: { profileId: string; sessionId: string; projectId?: string; path: string },
  mode: "reveal" | "open"
): Promise<void> {
  await requestJson(endpoint, "/api/web/files/reveal", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      profileId: input.profileId,
      sessionId: input.sessionId,
      projectId: input.projectId ?? "",
      path: input.path,
      mode
    })
  });
}

export async function loadDesktopProjectGitStatus(endpoint: string, projectId: string): Promise<DesktopProjectGitStatus> {
  return (await requestJson<{ ok: true; result: DesktopProjectGitStatus }>(endpoint, `/api/settings/projects/${encodeURIComponent(projectId)}/inspection/status`)).result;
}

export async function loadDesktopProjectGitDiff(endpoint: string, projectId: string, filePath: string): Promise<DesktopProjectGitDiff> {
  const query = new URLSearchParams({ path: filePath });
  return (await requestJson<{ ok: true; result: DesktopProjectGitDiff }>(endpoint, `/api/settings/projects/${encodeURIComponent(projectId)}/inspection/diff?${query}`)).result;
}

export async function searchDesktopProjectFiles(
  endpoint: string,
  projectId: string,
  input: { query: string; mode?: "name" | "content"; limit?: number; caseSensitive?: boolean },
  signal?: AbortSignal
): Promise<DesktopProjectSearchResult> {
  const query = new URLSearchParams({ q: input.query, mode: input.mode ?? "name" });
  if (input.limit) query.set("limit", String(input.limit));
  if (input.caseSensitive) query.set("caseSensitive", "true");
  const payload = await requestJson<{ ok: true; result: DesktopProjectSearchResult }>(
    endpoint,
    `/api/settings/projects/${encodeURIComponent(projectId)}/inspection/search?${query}`,
    signal ? { signal } : undefined
  );
  return payload.result;
}

/**
 * Opens the Project file-change stream. Resolves once the stream ends; abort the
 * signal to unsubscribe. Callers treat `onUnavailable` as "fall back to the
 * manual refresh button" rather than as an error.
 */
export async function watchDesktopProjectFiles(
  endpoint: string,
  projectId: string,
  handlers: {
    onReady?: () => void;
    onChange: (batch: DesktopProjectChangeBatch) => void;
    onUnavailable?: (reason: string) => void;
  },
  signal: AbortSignal
): Promise<void> {
  const response = await fetchFromDesktop(
    serviceUrl(endpoint, `/api/settings/projects/${encodeURIComponent(projectId)}/inspection/watch`),
    { signal }
  );
  if (!response.ok) throw new Error(`Watch failed (${response.status})`);
  await consumeDesktopSse(response, (event, data) => {
    if (event === "ready") handlers.onReady?.();
    else if (event === "change") handlers.onChange(data as unknown as DesktopProjectChangeBatch);
    else if (event === "unavailable") handlers.onUnavailable?.(String((data as { reason?: string })?.reason ?? ""));
  });
}

export type DesktopModelRoute = "text" | "vision" | "stt" | "tts" | "subagent";

export async function loadDesktopModels(
  endpoint: string,
  route: DesktopModelRoute = "text"
): Promise<DesktopModelState> {
  const query = new URLSearchParams({ route });
  const payload = await requestJson<{ ok: true; model: DesktopModelState }>(
    endpoint,
    `/api/desktop/models?${query.toString()}`
  );
  return payload.model;
}

export async function switchDesktopModel(
  endpoint: string,
  selector: string,
  route: DesktopModelRoute = "text"
): Promise<DesktopModelState> {
  const payload = await requestJson<{ ok: true; model: DesktopModelState }>(
    endpoint,
    "/api/desktop/models",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ selector, route })
    }
  );
  return payload.model;
}

/** Reads a session's persisted per-session text-model override (empty = follow global). */
export async function loadDesktopSessionModel(endpoint: string, conversationId: string): Promise<string> {
  const payload = await requestJson<DesktopSessionModelResponse>(
    endpoint,
    `/api/desktop/session-model?conversationId=${encodeURIComponent(conversationId)}`
  );
  return payload.modelKey;
}

/** Persists a session's per-session text-model override (empty string clears it). */
export async function saveDesktopSessionModel(
  endpoint: string,
  conversationId: string,
  modelKey: string
): Promise<string> {
  const payload = await requestJson<DesktopSessionModelResponse>(endpoint, "/api/desktop/session-model", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversationId, modelKey })
  });
  return payload.modelKey;
}

export interface DesktopAdaptiveThinkingConfig {
  enabled: boolean;
  defaultStrategy: "fixed" | "auto";
  autoAvailable: boolean;
}

export type DesktopDecisionModelSettings =
  | { id: "jev"; provider: "jev"; enabled?: boolean; baseUrl: string; hasApiKey: boolean }
  | { id: "cloudflare-jev"; provider: "cloudflare"; enabled?: boolean; accountId: string; hasApiToken: boolean }
  | { id: string; provider: "siliconflow"; enabled?: boolean; baseUrl: string; modelId: string; hasApiKey: boolean }
  | { id: string; provider: "custom-jev"; enabled?: boolean; name: string; baseUrl: string; modelId: string; hasApiKey: boolean }
  | { id: "llm"; provider: "llm"; enabled?: boolean; llmModelKey: string };

export interface DesktopAdaptiveThinkingSettings extends DesktopAdaptiveThinkingConfig {
  decisionModels: DesktopDecisionModelSettings[];
  selectedDecisionModelId: string;
  availableDecisionModelIds: string[];
  maxThinkingLevel: "low" | "medium" | "high";
  fallbackThinkingLevel: "low" | "medium" | "high";
  confidenceThreshold: number;
  timeoutMs: number;
}

/** Reads the decision-provider readiness and thinking strategy used by the composer. */
export async function loadDesktopAdaptiveThinking(endpoint: string): Promise<DesktopAdaptiveThinkingConfig> {
  const payload = await requestJson<DesktopAdaptiveThinkingConfig & { ok: true }>(endpoint, "/api/settings/adaptive-thinking");
  return {
    enabled: Boolean(payload.enabled),
    defaultStrategy: payload.defaultStrategy === "auto" ? "auto" : "fixed",
    autoAvailable: Boolean(payload.autoAvailable)
  };
}

/** Reads the redacted decision model and automatic thinking strategy settings. */
export async function loadDesktopAdaptiveThinkingSettings(endpoint: string): Promise<DesktopAdaptiveThinkingSettings> {
  return requestJson<DesktopAdaptiveThinkingSettings & { ok: true }>(endpoint, "/api/settings/adaptive-thinking");
}

/** Saves decision model settings; provider credentials are sent only when replacing them. */
export async function saveDesktopAdaptiveThinkingSettings(
  endpoint: string,
  settings: DesktopAdaptiveThinkingSettings,
  apiKeys: Record<string, string> = {},
  clearApiKeys: string[] = []
): Promise<DesktopAdaptiveThinkingSettings> {
  const { autoAvailable: _autoAvailable, availableDecisionModelIds: _availableDecisionModelIds, ...config } = settings;
  const decisionModels = config.decisionModels.map((model) => {
    if (model.provider === "jev") {
      const { hasApiKey: _hasApiKey, ...safe } = model;
      return safe;
    }
    if (model.provider === "cloudflare") {
      const { hasApiToken: _hasApiToken, ...safe } = model;
      return safe;
    }
    if (model.provider === "siliconflow" || model.provider === "custom-jev") {
      const { hasApiKey: _hasApiKey, ...safe } = model;
      return safe;
    }
    return model;
  });
  return requestJson<DesktopAdaptiveThinkingSettings & { ok: true }>(endpoint, "/api/settings/adaptive-thinking", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...config, decisionModels, apiKeys, clearApiKeys })
  });
}

/** Explicitly reveals one saved decision-model credential; projections stay redacted. */
export async function revealDesktopDecisionModelSecret(endpoint: string, id: string): Promise<string> {
  const payload = await requestJson<DesktopDecisionModelSecretResponse>(endpoint, "/api/settings/adaptive-thinking", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "reveal-secret", id })
  });
  if (!payload.secret) throw new Error(payload.error || "Failed to reveal decision model secret");
  return payload.secret;
}

export type DecisionTestMode = "noul" | "choice" | "score";
export interface DecisionTestResult {
  provider: string;
  model: string;
  testCase: { id: DecisionTestMode; state: unknown; questions: Record<string, unknown> };
  answers: Record<string, unknown>;
}

/** Runs the same Jev evaluation case through the selected decision model. */
export async function testDesktopDecisionModelCase(
  endpoint: string,
  input: {
    provider: "jev" | "llm" | "cloudflare" | "siliconflow" | "custom-jev";
    baseUrl?: string;
    apiKey?: string;
    accountId?: string;
    llmModelKey?: string;
    modelId?: string;
    decisionModelId?: string;
    testCaseId: DecisionTestMode;
  }
): Promise<DecisionTestResult> {
  return requestJson<DecisionTestResult & { ok: true }>(endpoint, "/api/settings/adaptive-thinking/test", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
}

/** Reads a session's persisted Thinking strategy override (null = inherit). */
export async function loadDesktopSessionThinking(
  endpoint: string,
  profileId: string,
  conversationId: string
): Promise<DesktopThinkingSelection | null> {
  const query = new URLSearchParams({ profileId, conversationId });
  const payload = await requestJson<DesktopSessionThinkingResponse>(
    endpoint,
    `/api/desktop/session-thinking?${query.toString()}`
  );
  return payload.thinkingLevel;
}

/** Persists a session's Thinking strategy override (null clears it). */
export async function saveDesktopSessionThinking(
  endpoint: string,
  profileId: string,
  conversationId: string,
  thinkingLevel: DesktopThinkingSelection | null
): Promise<DesktopThinkingSelection | null> {
  const payload = await requestJson<DesktopSessionThinkingResponse>(endpoint, "/api/desktop/session-thinking", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ profileId, conversationId, thinkingLevel })
  });
  return payload.thinkingLevel;
}

export type DesktopPluginCategory =
  | "trigger"
  | "agent"
  | "publishing"
  | "observability"
  | "integration"
  | "general";

export interface DesktopContractPluginItem {
  id: string;
  name: string;
  version: string;
  description: string;
  source: { kind: "builtin" | "directory" | "npm" | "git"; label?: string };
  status: "active" | "disabled" | "error" | "incompatible";
  enabled: boolean;
  error?: string;
  hasSettings: boolean;
  settingsMode?: "schema" | "custom";
  iconUri?: string;
  capabilities: string[];
  category?: DesktopPluginCategory;
  trigger?: { mode: "poll"; action: string; defaultIntervalMinutes: number };
}

export interface DesktopPiExtension {
  id: string;
  name: string;
  version: string;
  description?: string;
  enabled: boolean;
  disabledBots: string[];
  toolNames: string[];
  commandNames: string[];
  eventNames: string[];
  unsupported: string[];
  error?: string;
}

export interface DesktopPiExtensionsResponse {
  ok: boolean;
  mode?: "server" | "native";
  masterEnabled?: boolean;
  extensions?: DesktopPiExtension[];
  description?: string;
  id?: string;
}

export type DesktopPiExtensionAction =
  | { action: "setMode"; mode: "server" | "native" }
  | { action: "resolve" | "install"; input: string }
  | { action: "toggle"; id: string; enabled: boolean }
  | { action: "uninstall"; id: string }
  | { action: "setMaster"; enabled: boolean }
  | { action: "reload" };

export async function loadDesktopPiExtensions(endpoint: string): Promise<DesktopPiExtensionsResponse> {
  return requestJson(endpoint, "/api/settings/plugins/extensions");
}

export async function loadDesktopPiTerminals(endpoint: string): Promise<import("@molibot/shared/piExtensionTerminal").PiExtensionTerminalSummary[]> {
  const result = await requestJson<{ terminals: import("@molibot/shared/piExtensionTerminal").PiExtensionTerminalSummary[] }>(endpoint, "/api/settings/plugins/extensions/terminal?client=desktop");
  return result.terminals;
}

export async function loadDesktopPiTerminalOutput(endpoint: string, id: string, after: number): Promise<import("@molibot/shared/piExtensionTerminal").PiExtensionTerminalOutput> {
  return requestJson(endpoint, `/api/settings/plugins/extensions/terminal?id=${encodeURIComponent(id)}&after=${after}&client=desktop`);
}

export async function runDesktopPiTerminalAction(endpoint: string, action: { id: string; action: "input"; data: string } | { id: string; action: "resize"; columns: number; rows: number } | { id: string; action: "stop" | "review" | "retrySharing" } | {id: string; action: "respond"; dialogId: string; value: string | boolean | null}): Promise<void> {
  await requestJson(endpoint, "/api/settings/plugins/extensions/terminal", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(action) });
}

export async function runDesktopPiExtensionAction(endpoint: string, input: DesktopPiExtensionAction): Promise<DesktopPiExtensionsResponse> {
  return requestJson(endpoint, "/api/settings/plugins/extensions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
}

export type DesktopCorePluginId = "memory" | "daily-materials";

export interface DesktopCorePluginItem {
  id: DesktopCorePluginId;
  name: string;
  version: "built-in";
  description: string;
  source: { kind: "builtin" };
  enabled: boolean;
  settingsHref: string;
}

interface DesktopCorePluginNotificationOptions {
  notificationTargets: Array<{ value: string; label: string }>;
}

export interface DesktopMemoryPluginDetail extends DesktopCorePluginNotificationOptions {
  id: "memory";
  values: {
    enabled: boolean;
    backend: string;
    idleExtractionMinutes: number;
    reflectionTime: string;
    reflectionModelKey: string;
    reflectionNotifications: boolean;
    reflectionNotificationTarget: string;
  };
  embedding: { providerId: string; providerName: string; model: string } | null;
  backends: Array<{ value: string; label: string }>;
  models: Array<{ value: string; label: string }>;
}

export interface DesktopDailyMaterialsPluginDetail extends DesktopCorePluginNotificationOptions {
  id: "daily-materials";
  values: {
    enabled: boolean;
    time: string;
    projectId: string;
    dir: string;
    promptPath: string;
    notifications: boolean;
    scanTokenBudget: number;
    scanModelKey: string;
    reflectionNotificationTarget: string;
  };
  projects: Array<{ value: string; label: string }>;
  models: Array<{ value: string; label: string }>;
}

export type DesktopCorePluginDetail = DesktopMemoryPluginDetail | DesktopDailyMaterialsPluginDetail;

export async function loadDesktopCorePlugins(endpoint: string): Promise<DesktopCorePluginItem[]> {
  const payload = await requestJson<{ ok: boolean; items: DesktopCorePluginItem[] }>(
    endpoint,
    "/api/settings/plugins/core"
  );
  return payload.items ?? [];
}

export async function loadDesktopCorePluginDetail(
  endpoint: string,
  pluginId: DesktopCorePluginId
): Promise<DesktopCorePluginDetail> {
  const path = `/api/settings/plugins/core/${encodeURIComponent(pluginId)}`;
  if (pluginId === "memory") {
    const payload = await requestJson<Omit<DesktopMemoryPluginDetail, "id"> & { ok: boolean }>(endpoint, path);
    return {
      id: "memory",
      values: { ...payload.values, reflectionModelKey: payload.values.reflectionModelKey ?? "" },
      notificationTargets: payload.notificationTargets ?? [],
      backends: payload.backends,
      embedding: payload.embedding,
      models: payload.models ?? []
    };
  }
  const payload = await requestJson<Omit<DesktopDailyMaterialsPluginDetail, "id"> & { ok: boolean }>(endpoint, path);
  return { id: "daily-materials", values: payload.values, notificationTargets: payload.notificationTargets ?? [], projects: payload.projects, models: payload.models };
}

/**
 * Fixed-origin URL for a custom plugin's settings document in the Tauri app.
 * The native protocol forwards only this plugin's UI mount to the managed
 * loopback service, so Desktop never needs a wildcard localhost frame source.
 */
export function desktopPluginSettingsFrameUrl(pluginId: string, uiEntry: string): string {
  const cleanEntry = uiEntry.replace(/^ui\//, "");
  return `molibot-plugin://${pluginId}/${cleanEntry}`;
}

export async function setDesktopCorePluginEnabled(
  endpoint: string,
  pluginId: DesktopCorePluginId,
  enabled: boolean
): Promise<boolean> {
  const payload = await requestJson<{ ok: boolean; enabled: boolean }>(
    endpoint,
    `/api/settings/plugins/core/${encodeURIComponent(pluginId)}/enable`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled })
    }
  );
  return payload.enabled;
}

export async function saveDesktopCorePluginSettings(
  endpoint: string,
  pluginId: DesktopCorePluginId,
  values: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const payload = await requestJson<{ ok: boolean; values: Record<string, unknown> }>(
    endpoint,
    `/api/settings/plugins/core/${encodeURIComponent(pluginId)}`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values)
    }
  );
  return payload.values;
}

export interface DesktopPluginTriggerRunRecord {
  id: string;
  pluginId: string;
  action: string;
  source: "schedule" | "manual" | "test";
  status: "ok" | "skipped" | "error";
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  scanned?: number;
  matched?: number;
  created?: number;
  skippedExisting?: number;
  newCount?: number;
  reason?: string;
  error?: string;
}

export interface DesktopPluginTriggerScheduleInfo {
  enabled: boolean;
  schedule?: string;
  timezone?: string;
  lastTriggeredAt?: string;
  runCount?: number;
  lastError?: string;
}

export interface DesktopContractPluginDetail {
  item: DesktopContractPluginItem;
  manifest?: any;
  schema?: Record<string, any>;
  presentation?: Array<{
    key: string;
    label: { zh: string; en: string };
    description?: { zh: string; en: string };
    secret?: boolean;
    placeholder?: string;
  }>;
  settingsValues?: Record<string, any>;
  secretsPresence?: Record<string, { present: boolean }>;
  retainedState: {
    hasConfig: boolean;
    hasData: boolean;
    hasCache: boolean;
  };
  triggerRuns?: DesktopPluginTriggerRunRecord[];
  triggerSchedule?: DesktopPluginTriggerScheduleInfo | null;
}

export async function loadDesktopContractPlugins(endpoint: string): Promise<DesktopContractPluginItem[]> {
  const payload = await requestJson<{ ok: boolean; items: DesktopContractPluginItem[] }>(
    endpoint,
    "/api/settings/plugins/contract"
  );
  return payload.items ?? [];
}

export async function loadDesktopContractPluginDetail(
  endpoint: string,
  pluginId: string
): Promise<DesktopContractPluginDetail | null> {
  const payload = await requestJson<{ ok: boolean; detail?: DesktopContractPluginDetail }>(
    endpoint,
    `/api/settings/plugins/contract/${encodeURIComponent(pluginId)}`
  );
  return payload.detail ?? null;
}

export interface DesktopContractPluginInstallResult {
  pluginId: string;
  name: string;
  version: string;
  replaced: boolean;
  alreadyInstalled: boolean;
  item: DesktopContractPluginItem | null;
}

export async function installDesktopContractPluginFromDirectory(
  endpoint: string,
  directoryPath: string
): Promise<DesktopContractPluginInstallResult> {
  const payload = await requestJson<{
    ok: boolean;
    error?: string;
    pluginId?: string;
    name?: string;
    version?: string;
    replaced?: boolean;
    alreadyInstalled?: boolean;
    item?: DesktopContractPluginItem | null;
  }>(
    endpoint,
    "/api/settings/plugins/contract/install",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: directoryPath })
    }
  );
  if (!payload.ok || !payload.pluginId) {
    throw new Error(payload.error || "Failed to install plugin");
  }
  return {
    pluginId: payload.pluginId,
    name: payload.name || payload.pluginId,
    version: payload.version || "",
    replaced: Boolean(payload.replaced),
    alreadyInstalled: Boolean(payload.alreadyInstalled),
    item: payload.item ?? null
  };
}

export async function setDesktopContractPluginEnabled(
  endpoint: string,
  pluginId: string,
  enabled: boolean
): Promise<boolean> {
  const payload = await requestJson<{ ok: boolean; enabled: boolean }>(
    endpoint,
    `/api/settings/plugins/contract/${encodeURIComponent(pluginId)}/enable`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled })
    }
  );
  return payload.ok;
}

export async function saveDesktopContractPluginSettings(
  endpoint: string,
  pluginId: string,
  patch: { values?: Record<string, any>; secrets?: { replace?: Record<string, string>; clear?: string[] } }
): Promise<boolean> {
  const payload = await requestJson<{ ok: boolean }>(
    endpoint,
    `/api/settings/plugins/contract/${encodeURIComponent(pluginId)}/settings`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch)
    }
  );
  return payload.ok;
}

export async function invokeDesktopContractPluginAction(
  endpoint: string,
  pluginId: string,
  action: string,
  input?: unknown
): Promise<unknown> {
  const payload = await requestJson<{ ok: boolean; result?: unknown; error?: string }>(
    endpoint,
    `/api/settings/plugins/contract/${encodeURIComponent(pluginId)}/actions/${encodeURIComponent(action)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input })
    }
  );
  if (!payload.ok) throw new Error(payload.error || "Plugin action failed");
  return payload.result;
}

export async function performDesktopContractPluginLifecycle(
  endpoint: string,
  pluginId: string,
  action: "uninstall" | "clear-cache" | "delete-config" | "delete-data"
): Promise<boolean> {
  const payload = await requestJson<{ ok: boolean }>(
    endpoint,
    `/api/settings/plugins/contract/${encodeURIComponent(pluginId)}/lifecycle`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action })
    }
  );
  return payload.ok;
}

export type SessionPermissionSource = "session" | "project" | "instance" | "agent" | "global";

export async function loadDesktopExecutionDefault(
  endpoint: string
): Promise<"plan" | "manual" | "accept_edits" | "auto"> {
  return (await requestJson<{ ok: true; mode: "plan" | "manual" | "accept_edits" | "auto" }>(
    endpoint,
    "/api/desktop/execution-default"
  )).mode;
}

export async function saveDesktopExecutionDefault(
  endpoint: string,
  mode: "plan" | "manual" | "accept_edits" | "auto"
): Promise<typeof mode> {
  return (await requestJson<{ ok: true; mode: typeof mode }>(endpoint, "/api/desktop/execution-default", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode })
  })).mode;
}

export async function loadDesktopSessionPermission(
  endpoint: string,
  profileId: string,
  conversationId: string
): Promise<{ mode: "plan" | "manual" | "accept_edits" | "auto"; source: SessionPermissionSource }> {
  const query = new URLSearchParams({ profileId, conversationId });
  const payload = await requestJson<{ ok: true; mode: "plan" | "manual" | "accept_edits" | "auto"; source: SessionPermissionSource }>(
    endpoint,
    `/api/desktop/session-permission?${query}`
  );
  return { mode: payload.mode, source: payload.source };
}

export async function saveDesktopSessionPermission(
  endpoint: string,
  profileId: string,
  conversationId: string,
  mode: "plan" | "manual" | "accept_edits" | "auto"
): Promise<typeof mode> {
  return (await requestJson<{ ok: true; mode: typeof mode }>(endpoint, "/api/desktop/session-permission", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ profileId, conversationId, mode })
  })).mode;
}

export async function resolveDesktopPlan(
  endpoint: string,
  input: {
    profileId: string;
    conversationId: string;
    planId: string;
    decision: "accept" | "reject" | "modify" | "complete" | "resume";
    expectedVersion?: number;
    mode?: "manual" | "accept_edits";
    title?: string;
    summary?: string;
    steps?: string[];
  }
): Promise<{ plan: DesktopConversationPlan; mode: "plan" | "manual" | "accept_edits" }> {
  return requestJson(endpoint, "/api/desktop/session-permission", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
}

export async function loadDesktopModelRouting(endpoint: string): Promise<DesktopModelRoutingSettings> {
  const payload = await requestJson<DesktopModelRoutingResponse>(endpoint, "/api/desktop/model-routing");
  return payload.routing;
}

export async function saveDesktopModelRouting(
  endpoint: string,
  routing: DesktopModelRoutingUpdateRequest
): Promise<DesktopModelRoutingSettings> {
  const payload = await requestJson<DesktopModelRoutingResponse>(endpoint, "/api/desktop/model-routing", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(routing)
  });
  return payload.routing;
}

export async function loadDesktopWebProfiles(endpoint: string): Promise<DesktopWebProfile[]> {
  const payload = await requestJson<DesktopWebProfilesResponse>(endpoint, "/api/desktop/profiles");
  return payload.profiles;
}

export async function patchDesktopWebProfile(
  endpoint: string,
  profileId: string,
  patch: DesktopWebProfilePatch
): Promise<DesktopWebProfile> {
  const payload = await requestJson<{ ok: true; profile: DesktopWebProfile }>(
    endpoint,
    "/api/desktop/profiles",
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: profileId, ...patch })
    }
  );
  return payload.profile;
}

export interface InferredModelMatchResponse {
  ok: boolean;
  matched: boolean;
  matchedId?: string;
  alias?: string;
  tags?: DesktopProviderModelTag[];
  supportedRoles?: string[];
  contextWindow?: number;
  maxTokens?: number;
  thinking?: {
    supported: boolean;
    format?: "thought_tag" | "reasoning_content" | "standard";
    options?: Array<{ type: string; values?: string[] }>;
  };
  reasoning?: boolean;
  toolCall?: boolean;
  vision?: boolean;
  audioInput?: boolean;
  stt?: boolean;
  tts?: boolean;
}

export async function matchModelCapabilities(
  endpoint: string,
  modelId: string
): Promise<InferredModelMatchResponse> {
  return requestJson<InferredModelMatchResponse>(
    endpoint,
    `/api/desktop/models/match?query=${encodeURIComponent(modelId)}`
  );
}


export interface DesktopUsageQuery {
  range: DesktopUsageRange;
  modelId: string;
  agentId: string;
  botId: string;
  channel: string;
  page: number;
  pageSize: number;
}

export async function loadDesktopUsage(endpoint: string, query: DesktopUsageQuery): Promise<DesktopUsageSummary> {
  const params = new URLSearchParams({
    range: query.range,
    modelId: query.modelId,
    agentId: query.agentId,
    botId: query.botId,
    channel: query.channel,
    page: String(Math.max(1, query.page)),
    pageSize: String(Math.max(10, Math.min(100, query.pageSize)))
  });
  const payload = await requestJson<DesktopUsageResponse>(endpoint, `/api/desktop/usage?${params.toString()}`);
  return payload.summary;
}

/** Formats a token count with thousands separators (e.g. 1234567 → "1,234,567"). */
export function formatTokenCount(value: number): string {
  const n = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  return n.toLocaleString("en-US");
}

/** Formats a millisecond duration as a compact "1m 23s" / "12s" / "<1s" string. */
export function formatDurationMs(valueMs: number): string {
  const ms = Number.isFinite(valueMs) ? Math.max(0, Math.round(valueMs)) : 0;
  if (ms < 1000) return "<1s";
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes === 0) return `${seconds}s`;
  return seconds === 0 ? `${minutes}m` : `${minutes}m ${seconds}s`;
}

/** Formats long-running Trace durations without leaking unbounded raw minutes. */
export function formatLongDurationMs(valueMs: number, locale: "zh-CN" | "en"): string {
  const ms = Number.isFinite(valueMs) ? Math.max(0, Math.round(valueMs)) : 0;
  if (ms < 1000) return locale === "zh-CN" ? "少于 1 秒" : "<1s";
  const totalSeconds = Math.floor(ms / 1000);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor(totalSeconds % 86_400 / 3_600);
  const minutes = Math.floor(totalSeconds % 3_600 / 60);
  const seconds = totalSeconds % 60;
  const parts = locale === "zh-CN"
    ? [[days, " 天"], [hours, " 小时"], [minutes, " 分钟"], [seconds, " 秒"]] as const
    : [[days, "d"], [hours, "h"], [minutes, "m"], [seconds, "s"]] as const;
  const first = parts.findIndex(([value]) => value > 0);
  return parts.slice(first < 0 ? parts.length - 1 : first, Math.min(parts.length, (first < 0 ? parts.length - 1 : first) + 3))
    .filter(([value], index) => value > 0 || index === 0)
    .map(([value, unit]) => `${value}${unit}`)
    .join(" ");
}

export async function loadDesktopRunHistory(endpoint: string, limit = 200): Promise<DesktopRunHistoryItem[]> {
  const query = new URLSearchParams({ limit: String(limit) });
  const payload = await requestJson<DesktopRunHistoryResponse>(
    endpoint,
    `/api/desktop/run-history?${query.toString()}`,
    { signal: AbortSignal.timeout(20_000) }
  );
  return payload.items;
}

export interface DesktopTraceQuery {
  range: DesktopTraceRange;
  factType: DesktopTraceFactType;
  botId: string;
  channel: string;
  chatId: string;
  sessionId: string;
  runId: string;
  agentId: string;
  modelId: string;
  page: number;
  pageSize: number;
}

export async function loadDesktopTrace(endpoint: string, query: DesktopTraceQuery): Promise<DesktopTraceSummary> {
  const params = new URLSearchParams({
    range: query.range,
    factType: query.factType,
    botId: query.botId,
    channel: query.channel,
    chatId: query.chatId,
    sessionId: query.sessionId,
    runId: query.runId,
    agentId: query.agentId,
    modelId: query.modelId,
    page: String(Math.max(1, query.page)),
    pageSize: String(Math.max(10, Math.min(100, query.pageSize)))
  });
  const payload = await requestJson<DesktopTraceResponse>(endpoint, `/api/desktop/trace?${params.toString()}`);
  return payload.summary;
}

export async function loadDesktopSandbox(endpoint: string): Promise<DesktopSandboxSummary> {
  const payload = await requestJson<DesktopSandboxResponse>(endpoint, "/api/desktop/sandbox");
  return payload.sandbox;
}

export async function saveDesktopSandbox(endpoint: string, input: DesktopSandboxUpdateRequest): Promise<DesktopSandboxSummary> {
  const payload = await requestJson<DesktopSandboxResponse>(endpoint, "/api/desktop/sandbox", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
  return payload.sandbox;
}

export function parseDesktopSandboxList(input: string): string[] {
  const seen = new Set<string>();
  const values: string[] = [];
  for (const row of input.split(/\r?\n|,/)) {
    const value = row.trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    values.push(value);
  }
  return values;
}

export interface DesktopHostBashPermissions {
  envAllowlist: string[];
  filesystem: string;
  network: string;
}

export interface DesktopHostBashPendingRecord {
  id: string;
  toolId: string;
  category?: "bash" | "mcp" | "file_write" | "miniapp";
  displayName: string;
  command: string;
  reason: string;
  channel?: string;
  chatId?: string;
  scopeId: string;
  sessionId?: string;
  approvalMode: "persistent" | "ephemeral" | "session" | "all";
  status: string;
  permissions: DesktopHostBashPermissions;
  requestedAt: string;
  resolvedAt?: string;
  executedAt?: string;
  errorText?: string;
}

export interface DesktopHostBashWhitelistEntry {
  id: string;
  toolId: string;
  category?: "bash" | "mcp" | "file_write" | "miniapp";
  displayName: string;
  command: string;
  reason: string;
  channel?: string;
  chatId?: string;
  scopeId: string;
  permissions: DesktopHostBashPermissions;
  approvedAt: string;
  approvedFromRecordId: string;
  enabled: boolean;
}

export interface DesktopHostBashSettingsData {
  pending: DesktopHostBashPendingRecord[];
  whitelist: DesktopHostBashWhitelistEntry[];
  history: DesktopHostBashPendingRecord[];
  counts: {
    pending: number;
    whitelist: number;
    whitelistEnabled: number;
    history: number;
  };
}

export async function loadDesktopHostBash(endpoint: string): Promise<DesktopHostBashSummary> {
  const payload = await requestJson<DesktopHostBashResponse>(endpoint, "/api/desktop/host-bash");
  return payload.summary;
}

/** PA-HD1–13: the Default Agent home's one read model. */
export async function loadDesktopHandover(endpoint: string): Promise<DesktopHandover> {
  const payload = await requestJson<DesktopHandoverResponse>(endpoint, "/api/desktop/handover");
  return payload.handover;
}

/**
 * Writes the Handover window when the user leaves the home. Called on route
 * changes, window hide and unload — never on open, so glancing at the page
 * cannot consume events.
 */
export async function acknowledgeDesktopHandover(endpoint: string): Promise<DesktopHandoverAckResponse> {
  return requestJson<DesktopHandoverAckResponse>(endpoint, "/api/desktop/handover/ack", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}"
  });
}

export async function loadDesktopHostBashSettings(
  endpoint: string,
  params?: { category?: string; status?: string; mode?: string; query?: string }
): Promise<DesktopHostBashSettingsData> {
  const search = new URLSearchParams();
  if (params?.category && params.category !== "all") search.set("category", params.category);
  if (params?.status && params.status !== "all") search.set("status", params.status);
  if (params?.mode && params.mode !== "all") search.set("mode", params.mode);
  if (params?.query?.trim()) search.set("query", params.query.trim());
  const queryStr = search.toString() ? `?${search.toString()}` : "";
  const payload = await requestJson<{ ok: boolean } & DesktopHostBashSettingsData>(
    endpoint,
    `/api/desktop/host-bash${queryStr}`
  );
  return {
    pending: Array.isArray(payload.pending) ? payload.pending : [],
    whitelist: Array.isArray(payload.whitelist) ? payload.whitelist : [],
    history: Array.isArray(payload.history) ? payload.history : [],
    counts: payload.counts ?? {
      pending: payload.pending?.length ?? 0,
      whitelist: payload.whitelist?.length ?? 0,
      whitelistEnabled: payload.whitelist?.filter((i) => i.enabled).length ?? 0,
      history: payload.history?.length ?? 0
    }
  };
}

export async function toggleDesktopHostBashWhitelist(
  endpoint: string,
  id: string,
  enabled: boolean
): Promise<DesktopHostBashSummary> {
  await requestJson<DesktopHostBashToggleResponse>(endpoint, "/api/desktop/host-bash", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "toggle_whitelist", id, enabled })
  });
  return loadDesktopHostBash(endpoint);
}

export const toggleDesktopHostBashWhitelistItem = toggleDesktopHostBashWhitelist;

export async function deleteDesktopHostBashWhitelistItem(
  endpoint: string,
  id: string
): Promise<void> {
  await requestJson(endpoint, "/api/desktop/host-bash", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "delete_whitelist", id })
  });
}

export async function deleteDesktopHostBashHistoryRecord(
  endpoint: string,
  id: string
): Promise<void> {
  await requestJson(endpoint, "/api/desktop/host-bash", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "delete_history", id })
  });
}

export async function loadDesktopTasks(endpoint: string): Promise<DesktopTaskSummary> {
  const payload = await requestJson<DesktopTaskResponse>(endpoint, "/api/desktop/tasks");
  const items = payload.summary.items
    .filter((item) => item.type === "periodic" || item.type === "one-shot")
    .map((item) => ({
      ...item,
      category: item.category === "system" ? "system" as const : item.category === "project" ? "project" as const : "user" as const,
      systemKind: (item.systemKind === "memory-reflection" || item.systemKind === "daily-materials" ? item.systemKind : "") as DesktopTaskSummary["items"][number]["systemKind"],
      enabled: item.enabled !== false,
      reminderUnread: item.type === "one-shot" && item.reminderUnread === true,
      executions: Array.isArray(item.executions) ? item.executions : [],
      executionCount: Number(item.executionCount ?? item.executions?.length ?? 0)
    }));
  const counts: DesktopTaskSummary["counts"] = {
    total: items.length,
    byType: { "one-shot": 0, periodic: 0, immediate: 0 },
    byStatus: { pending: 0, running: 0, completed: 0, skipped: 0, error: 0 },
    byScope: { workspace: 0, chatScratch: 0 },
    byChannel: {},
    unreadOneShot: 0,
    executions: payload.summary.counts.executions ?? { total: 0, completed: 0, failed: 0 }
  };
  for (const item of items) {
    counts.byType[item.type] += 1;
    counts.byStatus[item.status] += 1;
    item.scope === "workspace" ? counts.byScope.workspace += 1 : counts.byScope.chatScratch += 1;
    counts.byChannel[item.channel] = (counts.byChannel[item.channel] ?? 0) + 1;
    if (item.type === "one-shot" && item.category === "user" && item.reminderUnread) counts.unreadOneShot += 1;
  }
  return { items, counts, targets: Array.isArray(payload.summary.targets) ? payload.summary.targets : [] };
}

export async function loadDesktopBackgroundJobs(
  endpoint: string,
  options?: { sessionId?: string; agentId?: string; projectId?: string; roomId?: string; limit?: number }
): Promise<DesktopBackgroundJobItem[]> {
  const query = new URLSearchParams();
  if (options?.sessionId) query.set("sessionId", options.sessionId);
  if (options?.agentId) query.set("agentId", options.agentId);
  if (options?.projectId) query.set("projectId", options.projectId);
  if (options?.roomId) query.set("roomId", options.roomId);
  if (options?.limit) query.set("limit", String(options.limit));
  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  const payload = await requestJson<DesktopBackgroundJobsResponse>(endpoint, `/api/desktop/background-jobs${suffix}`);
  return payload.items;
}

export async function loadDesktopSubagentTasks(
  endpoint: string,
  options?: { sessionId?: string; agentId?: string; projectId?: string; roomId?: string; limit?: number }
): Promise<import("@molibot/desktop-contract").DesktopSubagentTaskItem[]> {
  const query = new URLSearchParams();
  if (options?.sessionId) query.set("sessionId", options.sessionId);
  if (options?.agentId) query.set("agentId", options.agentId);
  if (options?.projectId) query.set("projectId", options.projectId);
  if (options?.roomId) query.set("roomId", options.roomId);
  if (options?.limit) query.set("limit", String(options.limit));
  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  const payload = await requestJson<import("@molibot/desktop-contract").DesktopSubagentTasksResponse>(endpoint, `/api/desktop/subagent-tasks${suffix}`);
  return payload.items;
}

export async function loadDesktopBackgroundJobLog(
  endpoint: string,
  jobId: string
): Promise<DesktopBackgroundJobLogResponse> {
  return requestJson<DesktopBackgroundJobLogResponse>(
    endpoint,
    `/api/desktop/background-jobs/log?jobId=${encodeURIComponent(jobId)}`
  );
}

export async function killDesktopBackgroundJob(
  endpoint: string,
  jobId: string
): Promise<DesktopBackgroundJobActionResponse> {
  const body: DesktopBackgroundJobActionRequest = { action: "kill", jobId };
  return requestJson<DesktopBackgroundJobActionResponse>(endpoint, "/api/desktop/background-jobs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

export async function loadDesktopTaskUnreadCount(endpoint: string): Promise<number> {
  const payload = await requestJson<DesktopTaskResponse>(endpoint, "/api/desktop/tasks?view=badge");
  if (Number.isFinite(payload.summary.counts.unreadOneShot)) return payload.summary.counts.unreadOneShot;
  return payload.summary.items.filter((item) => item.type === "one-shot" && item.category !== "system" && item.reminderUnread === true).length;
}

export async function runDesktopTaskAction(endpoint: string, input: DesktopTaskActionRequest): Promise<DesktopTaskActionResponse> {
  return requestJson<DesktopTaskActionResponse>(endpoint, "/api/desktop/tasks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
}

export interface DesktopNotificationsQuery {
  status?: "all" | "unread" | "read";
  type?: DesktopHomeNotificationType;
  limit?: number;
}

export async function loadDesktopNotifications(
  endpoint: string,
  options?: DesktopNotificationsQuery
): Promise<DesktopHomeNotification[]> {
  const query = new URLSearchParams();
  if (options?.status) query.set("status", options.status);
  if (options?.type) query.set("type", options.type);
  if (options?.limit) query.set("limit", String(options.limit));
  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  const payload = await requestJson<DesktopHomeNotificationsResponse>(endpoint, `/api/desktop/notifications${suffix}`);
  return payload.notifications ?? [];
}

export async function markDesktopNotificationsRead(
  endpoint: string,
  ids?: string[],
  options?: DesktopNotificationsQuery
): Promise<DesktopHomeNotification[]> {
  const body = {
    ...(ids ? { action: "mark_read", ids } : { action: "mark_all_read" }),
    ...(options?.status ? { status: options.status } : {}),
    ...(options?.type ? { type: options.type } : {}),
    ...(options?.limit ? { limit: options.limit } : {})
  };
  const payload = await requestJson<DesktopHomeNotificationsResponse>(endpoint, "/api/desktop/notifications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return payload.notifications ?? [];
}

export async function loadDesktopDurableExecutions(endpoint: string): Promise<DesktopDurableExecutionItem[]> {
  const payload = await requestJson<DesktopDurableExecutionResponse>(endpoint, "/api/desktop/durable-executions");
  return payload.items;
}

export async function loadDesktopDurableExecution(endpoint: string, executionId: string): Promise<DesktopDurableExecutionInspection> {
  const route = "/api/desktop/durable-executions?id=" + encodeURIComponent(executionId);
  const payload = await requestJson<DesktopDurableExecutionInspectionResponse>(endpoint, route);
  return payload.item;
}

export async function loadDesktopDurableEvidence(endpoint: string, executionId: string, evidenceId: string): Promise<DesktopDurableExecutionEvidenceRead> {
  const route = "/api/desktop/durable-executions?id=" + encodeURIComponent(executionId) + "&evidenceId=" + encodeURIComponent(evidenceId);
  const payload = await requestJson<DesktopDurableExecutionEvidenceReadResponse>(endpoint, route);
  return payload.evidence;
}

export async function runDesktopDurableExecutionAction(
  endpoint: string,
  input: DesktopDurableExecutionActionRequest
): Promise<DesktopDurableExecutionActionResponse> {
  return requestJson<DesktopDurableExecutionActionResponse>(endpoint, "/api/desktop/durable-executions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
}

export async function loadDesktopPlans(
  endpoint: string,
  params: { search?: string; statuses?: string[]; includeArchived?: boolean; projectId?: string; limit?: number; offset?: number } = {}
): Promise<DesktopPlanListResponse> {
  const query = new URLSearchParams();
  if (params.search) query.set("search", params.search);
  if (params.statuses && params.statuses.length > 0) query.set("statuses", params.statuses.join(","));
  if (params.includeArchived) query.set("includeArchived", "true");
  if (params.projectId) query.set("projectId", params.projectId);
  if (params.limit) query.set("limit", String(params.limit));
  if (params.offset) query.set("offset", String(params.offset));
  const suffix = query.toString();
  const payload = await requestJson<DesktopPlanListResponse>(endpoint, "/api/desktop/plans" + (suffix ? `?${suffix}` : ""));
  return payload;
}

export async function loadDesktopPlan(endpoint: string, planId: string): Promise<DesktopPlanDetail> {
  const payload = await requestJson<DesktopPlanDetailResponse>(endpoint, "/api/desktop/plans?id=" + encodeURIComponent(planId));
  return payload.item;
}

/** Board page: kanban tasks and legacy plans projected onto the kanban stages. */
export async function loadDesktopKanbanBoard(
  endpoint: string,
  params: { search?: string; projectId?: string; stage?: string; limit?: number; offset?: number } = {}
): Promise<DesktopKanbanBoardPage> {
  const query = new URLSearchParams({ view: "board" });
  if (params.search) query.set("search", params.search);
  if (params.projectId) query.set("projectId", params.projectId);
  if (params.stage) query.set("stage", params.stage);
  if (params.limit) query.set("limit", String(params.limit));
  if (params.offset) query.set("offset", String(params.offset));
  return requestJson<DesktopKanbanBoardPage>(endpoint, "/api/desktop/plans?" + query.toString());
}

/** Kanban task detail bundle: config, execution detail, receipts, checklist, pending inputs, handoffs. */
export async function loadDesktopKanbanTask(endpoint: string, executionId: string): Promise<DesktopKanbanTaskBundle> {
  const payload = await requestJson<DesktopKanbanTaskBundle>(
    endpoint,
    "/api/desktop/plans?kanban=true&id=" + encodeURIComponent(executionId)
  );
  return payload;
}

export async function loadDesktopPlanDiagnostics(endpoint: string, planId: string): Promise<DesktopPlanDiagnostics> {
  const payload = await requestJson<DesktopPlanDiagnosticsResponse>(
    endpoint,
    "/api/desktop/plans?diagnostics=true&id=" + encodeURIComponent(planId)
  );
  return payload.diagnostics;
}

export async function runDesktopPlanAction(endpoint: string, input: DesktopPlanActionRequest): Promise<DesktopPlanActionResponse> {
  return requestJson<DesktopPlanActionResponse>(endpoint, "/api/desktop/plans", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
}

export async function loadDesktopTaskHistory(endpoint: string, id: string, page: number, pageSize = 10) {
  const payload = await runDesktopTaskAction(endpoint, { action: "history", id, page, pageSize });
  if (!payload.history) throw new Error("Execution history not found");
  return payload.history;
}
/** Resolve the stable task identity, then read only the requested execution. */
export async function loadDesktopHomeTaskResult(endpoint: string, taskId: string, executionId: string): Promise<NonNullable<DesktopTaskActionResponse["session"]>> {
  if (!taskId || !executionId) throw new Error("Task execution identity is required");
  const summary = await loadDesktopTasks(endpoint);
  const task = summary.items.find(item => item.taskId === taskId && !item.projectId);
  if (!task) throw new Error("Task is unavailable");
  return loadDesktopTaskSession(endpoint, task.id, executionId);
}

export async function loadDesktopTaskSession(
  endpoint: string,
  id: string,
  executionId: string
): Promise<NonNullable<DesktopTaskActionResponse["session"]>> {
  const payload = await runDesktopTaskAction(endpoint, { action: "session", id, executionId });
  if (!payload.session) throw new Error("Session not found");
  return normalizeDesktopTaskSession(payload.session);
}

function desktopTaskContentText(content: unknown): string {
  if (typeof content === "string") {
    const value = content.trim();
    if (!value || (value[0] !== "[" && value[0] !== "{")) return value;
    try {
      const parsed = JSON.parse(value) as unknown;
      if (isDesktopAgentContent(parsed)) return desktopTaskContentText(parsed);
    } catch {
      // Preserve ordinary text and malformed JSON verbatim.
    }
    return value;
  }
  const blocks = Array.isArray(content) ? content : [content];
  return blocks.map((block) => {
    if (!block || typeof block !== "object") return "";
    const item = block as { type?: unknown; text?: unknown };
    return item.type === "text" && typeof item.text === "string" ? item.text.trim() : "";
  }).filter(Boolean).join("\n").trim();
}

function isDesktopAgentContent(value: unknown): boolean {
  const blocks = Array.isArray(value) ? value : [value];
  const knownTypes = new Set(["text", "thinking", "toolCall", "toolResult", "image"]);
  return blocks.length > 0 && blocks.every((block) => Boolean(block) && typeof block === "object" && knownTypes.has(String((block as { type?: unknown }).type ?? "")));
}

export function normalizeDesktopTaskSession(session: {
  taskId: string;
  sessionId: string;
  messages: Array<{ role: string; content: string; createdAt?: string; activities?: DesktopConversationActivity[] }>;
}): NonNullable<DesktopTaskActionResponse["session"]> {
  return {
    ...session,
    messages: session.messages.flatMap((message) => {
      if (message.role !== "user" && message.role !== "assistant") return [];
      const content = desktopTaskContentText(message.content);
      const activities = message.activities?.length ? message.activities.map((activity) => ({ ...activity })) : undefined;
      // A run that suspended mid-tool has no answer text — its activity trail
      // is the content, so the transcript must keep the message.
      if (!content && !activities?.length) return [];
      return [{
        role: message.role,
        content,
        createdAt: message.createdAt ?? "",
        ...(activities ? { activities } : {})
      }];
    })
  };
}

export async function loadDesktopProviders(endpoint: string): Promise<DesktopProvidersSummary> {
  const payload = await requestJson<DesktopProvidersResponse>(endpoint, "/api/desktop/providers");
  return payload.summary;
}

export async function loadDesktopProviderAuth(endpoint: string): Promise<DesktopProviderAuthOverviewResponse["providers"]> {
  const payload = await requestJson<DesktopProviderAuthOverviewResponse>(endpoint, "/api/desktop/provider-auth");
  return payload.providers;
}

export async function startDesktopProviderAuth(endpoint: string, providerId: string): Promise<DesktopProviderAuthSession> {
  const payload = await requestJson<DesktopProviderAuthSessionResponse>(endpoint, "/api/desktop/provider-auth", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ providerId })
  });
  return payload.session;
}

export async function loadDesktopProviderAuthSession(endpoint: string, sessionId: string): Promise<DesktopProviderAuthSession> {
  const payload = await requestJson<DesktopProviderAuthSessionResponse>(
    endpoint,
    `/api/desktop/provider-auth/sessions/${encodeURIComponent(sessionId)}`
  );
  return payload.session;
}

export async function answerDesktopProviderAuth(
  endpoint: string,
  sessionId: string,
  answer: DesktopProviderAuthAnswerRequest
): Promise<DesktopProviderAuthSession> {
  const payload = await requestJson<DesktopProviderAuthSessionResponse>(
    endpoint,
    `/api/desktop/provider-auth/sessions/${encodeURIComponent(sessionId)}/answer`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(answer)
    }
  );
  return payload.session;
}

export async function cancelDesktopProviderAuth(endpoint: string, sessionId: string): Promise<DesktopProviderAuthSession> {
  const payload = await requestJson<DesktopProviderAuthSessionResponse>(
    endpoint,
    `/api/desktop/provider-auth/sessions/${encodeURIComponent(sessionId)}`,
    { method: "DELETE" }
  );
  return payload.session;
}

export async function verifyDesktopProviderAuth(
  endpoint: string,
  providerId: string,
  model?: string
): Promise<DesktopProviderAuthVerifyResponse["result"]> {
  const payload = await requestJson<DesktopProviderAuthVerifyResponse>(
    endpoint,
    "/api/desktop/provider-auth/verify",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ providerId, model })
    }
  );
  return payload.result;
}

export async function logoutDesktopProviderAuth(endpoint: string, providerId: string): Promise<boolean> {
  const payload = await requestJson<DesktopProviderAuthLogoutResponse>(
    endpoint,
    `/api/desktop/provider-auth/credentials/${encodeURIComponent(providerId)}`,
    { method: "DELETE" }
  );
  return payload.removed;
}

export interface DesktopAgentTemplateSummary {
  id: string;
  name: string;
  description: string;
  category: string;
  source: string;
  /** The version this build ships. */
  version: string;
  installed: boolean;
  /** The installed copy's version; empty when it predates version tracking. */
  installedVersion: string;
  updateAvailable: boolean;
  /** True when the installed copy no longer matches the files Molibot wrote. */
  modified: boolean;
}

export interface DesktopAgentTemplateInstallResult {
  templateId: string;
  agentId: string;
}

export interface DesktopAgentTemplateUpdateResult {
  templateId: string;
  agentId: string;
  from: string;
  to: string;
  /** Set when the installed copy had diverged and was preserved at this path. */
  backupDir?: string;
}

export async function loadDesktopAgentTemplates(endpoint: string): Promise<DesktopAgentTemplateSummary[]> {
  const payload = await requestJson<{ ok: true; templates: DesktopAgentTemplateSummary[] }>(endpoint, "/api/desktop/agent-templates");
  return payload.templates;
}

export async function installDesktopAgentTemplate(endpoint: string, templateId: string): Promise<DesktopAgentTemplateInstallResult> {
  const payload = await requestJson<{ ok: true; templateId: string; agentId: string }>(endpoint, "/api/desktop/agent-templates", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ templateId, action: "install" })
  });
  return { templateId: payload.templateId, agentId: payload.agentId };
}

/** Re-applies the shipped files of an installed built-in Agent over the owner's copy. */
export async function updateDesktopAgentTemplate(endpoint: string, templateId: string): Promise<DesktopAgentTemplateUpdateResult> {
  const payload = await requestJson<{ ok: true; templateId: string; agentId: string; from: string; to: string; backupDir?: string }>(endpoint, "/api/desktop/agent-templates", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ templateId, action: "update" })
  });
  return { templateId: payload.templateId, agentId: payload.agentId, from: payload.from, to: payload.to, backupDir: payload.backupDir };
}

export async function loadDesktopAgents(endpoint: string): Promise<DesktopAgentsSummary> {
  const payload = await requestJson<DesktopAgentsResponse>(endpoint, "/api/desktop/agents");
  return payload.summary;
}

export async function loadDesktopAgentActivity(endpoint: string): Promise<DesktopAgentActivityItem[]> {
  const payload = await requestJson<DesktopAgentActivityResponse>(endpoint, "/api/desktop/agent-activity");
  return payload.items;
}

export async function loadDesktopActiveRuns(endpoint: string): Promise<DesktopActiveRunItem[]> {
  const payload = await requestJson<DesktopActiveRunsResponse>(endpoint, "/api/desktop/active-runs");
  return payload.items;
}

export async function stopDesktopActiveRun(endpoint: string, runId: string): Promise<DesktopActiveRunActionResponse["result"]> {
  const payload = await requestJson<DesktopActiveRunActionResponse>(endpoint, "/api/desktop/active-runs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ runId }) });
  return payload.result;
}

export async function saveDesktopAgent(endpoint: string, agent: DesktopAgentSaveRequest): Promise<DesktopAgentsSummary> {
  const payload = await requestJson<DesktopAgentsResponse>(endpoint, "/api/desktop/agents", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(agent)
  });
  return payload.summary;
}

export async function deleteDesktopAgent(endpoint: string, agentId: string): Promise<DesktopAgentsSummary> {
  const payload = await requestJson<DesktopAgentsResponse>(endpoint, `/api/desktop/agents?id=${encodeURIComponent(agentId)}`, { method: "DELETE" });
  return payload.summary;
}

export async function loadDesktopAgentFiles(endpoint: string, agentId: string): Promise<Record<string, string>> {
  const query = new URLSearchParams({ scope: "agent", agentId });
  const payload = await requestJson<DesktopProfileFilesResponse>(endpoint, `/api/desktop/profile-files?${query.toString()}`);
  return payload.files;
}

export async function saveDesktopAgentFiles(endpoint: string, agentId: string, files: Record<string, string>): Promise<Record<string, string>> {
  const payload = await requestJson<DesktopProfileFilesResponse>(endpoint, "/api/desktop/profile-files", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ scope: "agent", agentId, files })
  });
  return payload.files;
}

export async function loadDesktopMcp(endpoint: string): Promise<DesktopMcpSummary> {
  const payload = await requestJson<DesktopMcpResponse>(endpoint, "/api/desktop/mcp");
  return payload.summary;
}

export async function saveDesktopMcp(endpoint: string, input: DesktopMcpSaveRequest): Promise<DesktopMcpSummary> {
  const payload = await requestJson<DesktopMcpResponse>(endpoint, "/api/desktop/mcp", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
  return payload.summary;
}

export async function deleteDesktopMcp(endpoint: string, id: string): Promise<DesktopMcpSummary> {
  const payload = await requestJson<DesktopMcpResponse>(endpoint, `/api/desktop/mcp?id=${encodeURIComponent(id)}`, { method: "DELETE" });
  return payload.summary;
}

export async function toggleDesktopMcp(endpoint: string, id: string, enabled: boolean): Promise<DesktopMcpSummary> {
  const payload = await requestJson<DesktopMcpResponse>(endpoint, "/api/desktop/mcp", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, enabled })
  });
  return payload.summary;
}

export async function reconnectDesktopMcp(endpoint: string, id: string): Promise<DesktopMcpSummary> {
  const payload = await requestJson<DesktopMcpResponse>(endpoint, "/api/desktop/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, action: "reconnect" })
  });
  return payload.summary;
}

export async function reconnectAllDesktopMcp(endpoint: string): Promise<DesktopMcpSummary> {
  const payload = await requestJson<DesktopMcpResponse>(endpoint, "/api/desktop/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "reconnectAll" })
  });
  return payload.summary;
}

export async function oauthLoginDesktopMcp(endpoint: string, id: string, reauthorize: boolean): Promise<DesktopMcpOAuthResponse> {
  return requestJson<DesktopMcpOAuthResponse>(endpoint, "/api/desktop/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, action: reauthorize ? "oauth_reauthorize" : "oauth_login" })
  });
}

export async function oauthLogoutDesktopMcp(endpoint: string, id: string): Promise<DesktopMcpSummary> {
  const payload = await requestJson<DesktopMcpResponse>(endpoint, "/api/desktop/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, action: "oauth_logout" })
  });
  return payload.summary;
}

export async function loadDesktopOpenConnector(endpoint: string): Promise<DesktopOpenConnectorSummary> {
  const payload = await requestJson<DesktopOpenConnectorResponse>(endpoint, "/api/desktop/open-connector");
  return payload.summary;
}

export async function refreshDesktopOpenConnector(endpoint: string): Promise<DesktopOpenConnectorSummary> {
  const payload = await requestJson<DesktopOpenConnectorResponse>(endpoint, "/api/desktop/open-connector", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "refresh-catalog" })
  });
  return payload.summary;
}

export async function saveDesktopOpenConnector(endpoint: string, input: DesktopOpenConnectorSaveRequest): Promise<DesktopOpenConnectorSummary> {
  const payload = await requestJson<DesktopOpenConnectorResponse>(endpoint, "/api/desktop/open-connector", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
  return payload.summary;
}

export async function revealDesktopOpenConnectorToken(endpoint: string): Promise<string> {
  const payload = await requestJson<DesktopOpenConnectorTokenResponse>(endpoint, "/api/desktop/open-connector", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "reveal-token" })
  });
  if (!payload.ok) throw new Error(payload.error || "Failed to reveal OpenConnector Runtime Token");
  return payload.runtimeToken ?? "";
}

export async function loadSkillManager(endpoint: string): Promise<DesktopSkillManagerSummary> {
  const payload = await requestJson<DesktopSkillManagerResponse>(endpoint, "/api/desktop/skill-manager");
  return payload.summary;
}

export async function loadDesktopComposerSuggestions(endpoint: string, projectId = "", profileId = "personal"): Promise<DesktopComposerSuggestion[]> {
  const query = projectId ? `?projectId=${encodeURIComponent(projectId)}&profileId=${encodeURIComponent(profileId)}` : `?profileId=${encodeURIComponent(profileId)}`;
  const payload = await requestJson<{ ok: true; suggestions: DesktopComposerSuggestion[] }>(endpoint, `/api/desktop/composer-suggestions${query}`);
  return payload.suggestions;
}

export async function runSkillManagerAction<T>(endpoint: string, action: DesktopSkillManagerAction): Promise<{ summary?: DesktopSkillManagerSummary } & Partial<T>> {
  return requestJson<{ summary?: DesktopSkillManagerSummary } & Partial<T>>(endpoint, "/api/desktop/skill-manager", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(action)
  });
}

export async function loadSkillPreflight(endpoint: string, request: DesktopSkillPreflightRequest): Promise<DesktopSkillPreflightResult> {
  const payload = await requestJson<DesktopSkillPreflightResponse>(endpoint, "/api/desktop/skill-manager", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "preflight", request })
  });
  return payload.preflight;
}

export async function loadConsolidatePreflight(endpoint: string, request: DesktopSkillConsolidateRequest): Promise<DesktopSkillConsolidatePreflight> {
  const payload = await requestJson<DesktopSkillConsolidateResponse>(endpoint, "/api/desktop/skill-manager", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "consolidate-preflight", request })
  });
  return payload.preflight;
}

export async function loadDesktopSkillDetail(endpoint: string, id: string): Promise<DesktopSkillManagerDetail> {
  const payload = await requestJson<DesktopSkillManagerDetailResponse>(endpoint, `/api/desktop/skill-manager/detail?id=${encodeURIComponent(id)}`);
  return payload.detail;
}

export async function loadDesktopSkillFile(endpoint: string, id: string, path: string): Promise<DesktopSkillFileResponse> {
  return requestJson<DesktopSkillFileResponse>(endpoint, `/api/desktop/skill-manager/file?id=${encodeURIComponent(id)}&path=${encodeURIComponent(path)}`);
}

export async function loadDesktopSearchRouting(endpoint: string): Promise<DesktopSearchRoutingConfig> {
  const payload = await requestJson<DesktopSearchRoutingResponse>(endpoint, "/api/desktop/search-routing");
  return payload.routing;
}

export async function saveDesktopSearchRouting(endpoint: string, input: DesktopSearchRoutingUpdate): Promise<DesktopSearchRoutingConfig> {
  const payload = await requestJson<DesktopSearchRoutingResponse>(endpoint, "/api/desktop/search-routing", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
  return payload.routing;
}

export async function loadDesktopMemory(endpoint: string): Promise<DesktopMemorySummary> {
  const payload = await requestJson<DesktopMemoryResponse>(endpoint, "/api/desktop/memory");
  return payload.summary;
}

export async function runDesktopMemoryAction(endpoint: string, input: DesktopMemoryActionRequest): Promise<DesktopMemoryActionResponse> {
  return requestJson<DesktopMemoryActionResponse>(endpoint, "/api/desktop/memory", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
}

export async function loadDesktopMemoryRejections(endpoint: string): Promise<DesktopMemoryRejectionsResponse> {
  return requestJson<DesktopMemoryRejectionsResponse>(endpoint, "/api/desktop/memory?view=rejections");
}

export async function loadDesktopChannels(endpoint: string): Promise<DesktopChannelsSummary> {
  const payload = await requestJson<DesktopChannelsResponse>(endpoint, "/api/desktop/channels");
  return payload.summary;
}

export async function saveDesktopChannel(endpoint: string, channel: DesktopChannelSaveRequest): Promise<DesktopChannelsSummary> {
  const payload = await requestJson<DesktopChannelsResponse>(endpoint, "/api/desktop/channels", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(channel)
  });
  return payload.summary;
}

export async function deleteDesktopChannel(endpoint: string, channel: string, instanceId: string): Promise<DesktopChannelsSummary> {
  const query = new URLSearchParams({ channel, id: instanceId });
  const payload = await requestJson<DesktopChannelsResponse>(endpoint, `/api/desktop/channels?${query.toString()}`, { method: "DELETE" });
  return payload.summary;
}

export async function testDesktopChannel(endpoint: string, request: DesktopChannelTestRequest): Promise<DesktopChannelTestResponse> {
  return requestJson<DesktopChannelTestResponse>(endpoint, "/api/desktop/channel-test", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request)
  });
}

export async function loadDesktopBotFiles(endpoint: string, channel: string, botId: string): Promise<Record<string, string>> {
  const query = new URLSearchParams({ scope: "bot", channel, profileId: botId });
  const payload = await requestJson<DesktopProfileFilesResponse>(endpoint, `/api/desktop/profile-files?${query.toString()}`);
  return payload.files;
}

export async function saveDesktopBotFiles(endpoint: string, channel: string, botId: string, files: Record<string, string>): Promise<Record<string, string>> {
  const payload = await requestJson<DesktopProfileFilesResponse>(endpoint, "/api/desktop/profile-files", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ scope: "bot", channel, profileId: botId, files })
  });
  return payload.files;
}

export async function loadDesktopPlugins(endpoint: string): Promise<DesktopPluginsSummary> {
  const payload = await requestJson<DesktopPluginsResponse>(endpoint, "/api/desktop/plugins");
  return payload.summary;
}

export async function saveDesktopPlugins(endpoint: string, input: DesktopPluginsUpdateRequest): Promise<DesktopPluginsSummary> {
  const payload = await requestJson<DesktopPluginsResponse>(endpoint, "/api/desktop/plugins", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
  return payload.summary;
}

/**
 * The installed catalog and the built-in catalog always travel together.
 *
 * They are two views of one state: installing, updating or uninstalling changes
 * both, so returning only one is how a list ends up showing what was true
 * before the click.
 */
export interface DesktopMiniAppCatalogs {
  items: DesktopMiniAppItem[];
  builtin: DesktopMiniAppBuiltinItem[];
}

function miniAppCatalogs(payload: {
  items: DesktopMiniAppItem[];
  builtin?: DesktopMiniAppBuiltinItem[];
}): DesktopMiniAppCatalogs {
  // `builtin` is tolerated as absent so a desktop build talking to an older
  // service degrades to "no built-ins on offer" instead of throwing.
  return { items: payload.items, builtin: payload.builtin ?? [] };
}

export async function loadDesktopMiniApps(endpoint: string): Promise<DesktopMiniAppCatalogs> {
  return miniAppCatalogs(
    await requestJson<DesktopMiniAppsResponse>(endpoint, "/api/desktop/miniapps")
  );
}

/**
 * Installs (or reinstalls) a built-in from the copy this Molibot build ships.
 *
 * No source to choose and nothing to confirm: the code shipped inside the app
 * the owner is already running, and the app's data directory is never touched.
 */
export async function installDesktopBuiltinMiniApp(
  endpoint: string,
  appId: string
): Promise<DesktopMiniAppBuiltinInstallResponse> {
  return requestJson<DesktopMiniAppBuiltinInstallResponse>(endpoint, "/api/desktop/miniapps/builtin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ appId } satisfies DesktopMiniAppBuiltinInstallRequest)
  });
}

export async function invokeDesktopMiniAppAction(
  endpoint: string,
  input: DesktopMiniAppInvokeRequest
): Promise<DesktopMiniAppInvokeResponse> {
  return requestJson<DesktopMiniAppInvokeResponse>(endpoint, "/api/desktop/miniapps/invoke", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
}

/**
 * Fetches a file out of a Mini App's data directory and rebuilds it as a `File`
 * for the composer (bridge v2 `composer.attach`).
 *
 * The WebView never learns where the file really lives: it sends the
 * app-relative locator its own iframe supplied and receives bytes.
 */
export async function fetchDesktopMiniAppAttachment(
  endpoint: string,
  input: DesktopMiniAppAttachRequest,
  mimeType: string
): Promise<File> {
  const result = await requestJson<DesktopMiniAppAttachResponse>(endpoint, "/api/desktop/miniapps/attach", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
  const binary = atob(result.base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new File([bytes.buffer as ArrayBuffer], result.name, { type: mimeType });
}

export type DesktopMiniAppAudioRequest =
  | {
      action: "chunk";
      appId: string;
      meetingId: string;
      trackId: string;
      seq: number;
      startMs: number;
      endMs: number;
      mimeType: string;
      silent?: boolean;
      audioBase64: string;
    }
  | {
      action: "finish";
      appId: string;
      meetingId: string;
      trackId: string;
      expectedLastSeq: number | null;
      endMs: number;
      captureError: string;
    };

export async function postDesktopMiniAppAudio(endpoint: string, input: DesktopMiniAppAudioRequest): Promise<void> {
  await requestJson(endpoint, "/api/desktop/miniapps/audio", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
}

/** Clears an app's sidebar badge and returns the refreshed catalogs. */
export async function clearDesktopMiniAppBadge(
  endpoint: string,
  appId: string
): Promise<DesktopMiniAppCatalogs> {
  const result = await requestJson<{ items: DesktopMiniAppItem[]; builtin: DesktopMiniAppBuiltinItem[] }>(
    endpoint,
    "/api/desktop/miniapps/badge",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ appId } satisfies DesktopMiniAppBadgeClearRequest)
    }
  );
  return { items: result.items, builtin: result.builtin };
}

export async function loadDesktopMiniAppAi(endpoint: string): Promise<DesktopMiniAppAiSettingsResponse> {
  return requestJson<DesktopMiniAppAiSettingsResponse>(endpoint, "/api/desktop/miniapps/ai");
}

export async function saveDesktopMiniAppAiSettings(
  endpoint: string,
  settings: DesktopMiniAppAiSettings
): Promise<DesktopMiniAppAiSettings> {
  return (await requestJson<DesktopMiniAppAiSettingsResponse>(endpoint, "/api/desktop/miniapps/ai", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(settings)
  })).settings;
}

/**
 * Toggling one app is its own request, not part of the Plugins editor's PUT:
 * a switch must not also commit whatever else is unsaved on that page.
 */
export async function setDesktopMiniAppEnabled(
  endpoint: string,
  appId: string,
  enabled: boolean
): Promise<DesktopMiniAppCatalogs> {
  return miniAppCatalogs(
    await requestJson<DesktopMiniAppsResponse>(endpoint, "/api/desktop/miniapps", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ appId, enabled } satisfies DesktopMiniAppToggleRequest)
    })
  );
}

export async function uninstallDesktopMiniApp(
  endpoint: string,
  appId: string,
  deleteData: boolean
): Promise<DesktopMiniAppCatalogs> {
  return miniAppCatalogs(
    await requestJson<DesktopMiniAppsResponse>(endpoint, "/api/desktop/miniapps", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ appId, deleteData } satisfies DesktopMiniAppUninstallRequest)
    })
  );
}

/**
 * Reinstalls a built-in Mini App from the copy this Molibot build ships.
 *
 * Code only: the app's stored data survives the update untouched, which is why
 * this is offered as a one-click button rather than an uninstall/reinstall.
 */
export async function updateDesktopMiniApp(
  endpoint: string,
  appId: string
): Promise<DesktopMiniAppUpdateResponse> {
  return requestJson<DesktopMiniAppUpdateResponse>(endpoint, "/api/desktop/miniapps/update", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ appId } satisfies DesktopMiniAppUpdateRequest)
  });
}

/**
 * Installs a Mini App from a local directory, a local ZIP, or a GitHub repo.
 *
 * Success means the new runtime is already active in the current service.
 */
export async function installDesktopMiniApp(
  endpoint: string,
  request: DesktopMiniAppInstallRequest
): Promise<DesktopMiniAppInstallResponse> {
  return requestJson<DesktopMiniAppInstallResponse>(endpoint, "/api/desktop/miniapps/install", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request)
  });
}

/**
 * The iframe URL for a Mini App panel.
 *
 * Deliberately NOT a loopback URL: the service port is decided at runtime while
 * the WebView CSP is fixed at build time, so the panel loads from the fixed
 * `molibot-miniapp://` origin and the Tauri transport forwards it to the real
 * port. `locale` and `theme` are non-sensitive display hints the app reads at
 * startup.
 */
export function miniAppPanelUrl(
  appId: string,
  locale: string,
  theme: "light" | "dark",
  deepLinkPath = ""
): string {
  const params = new URLSearchParams({ locale, theme });
  // A deep link's path is an App-defined locator. It rides along as a query
  // hint exactly like locale/theme so the App reads it at startup, and it is
  // never joined into the URL's path — the transport's traversal rules apply to
  // asset paths, and this value is not one.
  if (deepLinkPath) params.set("path", deepLinkPath);
  return `molibot-miniapp://${appId}/index.html?${params.toString()}`;
}

/**
 * The iframe URL for an Artifact Panel HTML preview.
 *
 * Same pattern as `miniAppPanelUrl`: a fixed `molibot-artifact://` origin the
 * build-time CSP can name, forwarded to the runtime service port by the Tauri
 * transport. The scope + token identify the root - a Project id, or a Session's
 * opaque token from `sessionArtifactToken` - and the path is relative to that
 * root. Each path segment is encoded so spaces and CJK characters survive the
 * URL without becoming traversal; the transport's `is_safe_path` still rejects
 * any `..` segment outright.
 */
export function artifactPreviewUrl(
  scope: "project" | "session",
  token: string,
  path: string,
  locale: string,
  theme: "light" | "dark"
): string {
  const params = new URLSearchParams({ locale, theme });
  const cleanPath = String(path ?? "")
    .replace(/^\/+/, "")
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `molibot-artifact://artifact/${scope}/${token}/${cleanPath}?${params.toString()}`;
}

/**
 * The opaque token identifying a Session root for `artifactPreviewUrl`.
 *
 * Re-exported from the shared codec the service decodes with, so the two can
 * never drift - a drift here 404s every Session HTML preview and silently falls
 * back to the pathless blob.
 */
export { encodeSessionArtifactToken as sessionArtifactToken } from "@molibot/shared/artifactToken";

export async function startDailyMaterialsBackfill(endpoint: string): Promise<DailyMaterialsBackfillStatus> {
  const payload = await requestJson<DailyMaterialsBackfillResponse>(endpoint, "/api/desktop/plugins/daily-materials-backfill", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "start" }) });
  return payload.status;
}

export async function loadDailyMaterialsBackfillStatus(endpoint: string): Promise<DailyMaterialsBackfillStatus> {
  const payload = await requestJson<DailyMaterialsBackfillResponse>(endpoint, "/api/desktop/plugins/daily-materials-backfill");
  return payload.status;
}

export async function loadDesktopWebSearch(endpoint: string): Promise<DesktopWebSearchSummary> {
  const payload = await requestJson<DesktopWebSearchResponse>(endpoint, "/api/desktop/web-search");
  return payload.summary;
}

export async function saveDesktopWebSearch(endpoint: string, input: DesktopWebSearchUpdateRequest): Promise<DesktopWebSearchSummary> {
  const payload = await requestJson<DesktopWebSearchResponse>(endpoint, "/api/desktop/web-search", {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input)
  });
  return payload.summary;
}

export async function loadDesktopImageGenerate(endpoint: string): Promise<DesktopMediaGenerateSummary> {
  const payload = await requestJson<DesktopImageGenerateResponse>(endpoint, "/api/desktop/image-generate");
  return payload.summary;
}

export async function loadPiImageModels(endpoint: string): Promise<import("@molibot/desktop-contract").DesktopPiImageModel[]> {
  const payload = await requestJson<{ ok: true; models: import("@molibot/desktop-contract").DesktopPiImageModel[] }>(endpoint, "/api/settings/image-generate/models");
  return payload.models;
}

export async function saveDesktopImageGenerate(endpoint: string, input: DesktopMediaGenerateUpdateRequest): Promise<DesktopMediaGenerateSummary> {
  const payload = await requestJson<DesktopImageGenerateResponse>(endpoint, "/api/desktop/image-generate", {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input)
  });
  return payload.summary;
}

export async function loadDesktopImageRecognition(endpoint: string): Promise<DesktopImageRecognitionSummary> {
  const payload = await requestJson<DesktopImageRecognitionResponse>(endpoint, "/api/desktop/image-recognition", {
    signal: AbortSignal.timeout(5_000)
  });
  return payload.summary;
}

export async function saveDesktopImageRecognition(
  endpoint: string,
  input: DesktopImageRecognitionUpdateRequest
): Promise<DesktopImageRecognitionSummary> {
  const payload = await requestJson<DesktopImageRecognitionResponse>(endpoint, "/api/desktop/image-recognition", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
  return payload.summary;
}

export async function testDesktopImageRecognitionSettings(
  endpoint: string,
  input: DesktopImageRecognitionUpdateRequest,
  image: File,
  prompt: string,
  engineId: string
): Promise<DesktopSettingsTestResponse> {
  const value = {
    enabled: input.enabled,
    defaultEngine: input.defaultEngine,
    maxImageSizeKiB: input.maxImageSizeKiB,
    engineOrder: input.engines.map((engine) => engine.id),
    engines: Object.fromEntries(input.engines.map(({ id, ...engine }) => [id, engine]))
  };
  const form = new FormData();
  form.set("value", JSON.stringify(value));
  form.set("image", image);
  form.set("prompt", prompt);
  form.set("engineId", engineId);
  return requestJson<DesktopSettingsTestResponse>(endpoint, "/api/settings/image-recognition/test", {
    method: "POST",
    body: form
  });
}

export async function loadDesktopVideoGenerate(endpoint: string): Promise<DesktopMediaGenerateSummary> {
  const payload = await requestJson<DesktopVideoGenerateResponse>(endpoint, "/api/desktop/video-generate");
  return payload.summary;
}

export async function saveDesktopVideoGenerate(endpoint: string, input: DesktopMediaGenerateUpdateRequest): Promise<DesktopMediaGenerateSummary> {
  const payload = await requestJson<DesktopVideoGenerateResponse>(endpoint, "/api/desktop/video-generate", {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input)
  });
  return payload.summary;
}

export async function loadDesktopTts(endpoint: string): Promise<DesktopTtsSummary> {
  const payload = await requestJson<DesktopTtsResponse>(endpoint, "/api/desktop/tts-generate");
  return payload.summary;
}

export async function saveDesktopTts(endpoint: string, input: DesktopTtsUpdateRequest): Promise<DesktopTtsSummary> {
  const payload = await requestJson<DesktopTtsResponse>(endpoint, "/api/desktop/tts-generate", {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input)
  });
  return payload.summary;
}

function keyedConfig<T extends { id: string }>(items: T[]): Record<string, Omit<T, "id">> {
  return Object.fromEntries(items.map(({ id, ...item }) => {
    const draft = { ...item } as Omit<T, "id"> & { apiKey?: string; clearApiKey?: boolean };
    if (!draft.clearApiKey && !draft.apiKey?.trim()) delete draft.apiKey;
    return [id, draft];
  }));
}

export async function testDesktopWebSearchSettings(endpoint: string, input: DesktopWebSearchUpdateRequest, query: string, engine: string): Promise<DesktopSettingsTestResponse> {
  return requestJson<DesktopSettingsTestResponse>(endpoint, "/api/settings/web-search/test", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query, engine, webSearch: { ...input, engines: keyedConfig(input.engines) } })
  });
}

export async function testDesktopImageGenerateSettings(endpoint: string, input: DesktopMediaGenerateUpdateRequest, prompt: string, engine: string, size?: string): Promise<DesktopSettingsTestResponse> {
  return requestJson<DesktopSettingsTestResponse>(endpoint, "/api/settings/image-generate/test", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, engine, size, imageGenerate: { ...input, engines: keyedConfig(input.engines) } })
  });
}

export async function testDesktopVideoGenerateSettings(endpoint: string, input: DesktopMediaGenerateUpdateRequest, prompt: string, engine: string): Promise<DesktopSettingsTestResponse> {
  return requestJson<DesktopSettingsTestResponse>(endpoint, "/api/settings/video-generate/test", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, engine, videoGenerate: { ...input, engines: keyedConfig(input.engines) } })
  });
}

export async function testDesktopTtsSettings(endpoint: string, input: DesktopTtsUpdateRequest, text: string, provider: string): Promise<DesktopSettingsTestResponse> {
  const providers = keyedConfig(input.providers);
  const selected = providers[provider];
  return requestJson<DesktopSettingsTestResponse>(endpoint, "/api/settings/tts-generate/test", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, provider, voice: selected?.voice, model: selected?.model, format: selected?.format, ttsGenerate: { ...input, providers } })
  });
}

export async function loadDesktopTtsVoices(endpoint: string): Promise<Array<{ id: string; label?: string; locale?: string; gender?: string }>> {
  const payload = await requestJson<{ ok: true; voices: Array<{ id: string; label?: string; locale?: string; gender?: string }> }>(endpoint, "/api/settings/tts-generate/voices?provider=macos");
  return payload.voices;
}

export function desktopTtsAudioUrl(endpoint: string, response: DesktopSettingsTestResponse): string {
  const result = response.result && typeof response.result === "object" ? response.result as Record<string, unknown> : {};
  const details = result.details && typeof result.details === "object" ? result.details as Record<string, unknown> : {};
  const filePath = String(details.filePath ?? details.path ?? "").replaceAll("\\", "/");
  const marker = "/test-audio/";
  const markerIndex = filePath.lastIndexOf(marker);
  const relative = markerIndex >= 0 ? filePath.slice(markerIndex + marker.length) : "";
  if (!relative || relative.includes("..")) return "";
  return `${endpoint.replace(/\/+$/, "")}/api/settings/tts-generate/audio?file=${encodeURIComponent(`test-audio/${relative}`)}`;
}

export async function loadDesktopMediaTasks(endpoint: string, kind: DesktopMediaTaskKind): Promise<DesktopMediaTask[]> {
  const payload = await requestJson<DesktopMediaTasksResponse>(endpoint, `/api/desktop/media-tasks?kind=${kind}`);
  return payload.tasks;
}

export async function deleteDesktopMediaTask(endpoint: string, kind: DesktopMediaTaskKind, taskId: string): Promise<void> {
  const query = new URLSearchParams({ kind, taskId });
  await requestJson<{ ok: true }>(endpoint, `/api/desktop/media-tasks?${query.toString()}`, { method: "DELETE" });
}

export async function loadDesktopExternalSessions(
  endpoint: string
): Promise<DesktopExternalSessionsSummary> {
  const payload = await requestJson<DesktopExternalSessionsResponse>(
    endpoint,
    "/api/desktop/external-sessions"
  );
  return payload.summary;
}

export async function loadDesktopExternalTranscript(
  endpoint: string,
  sessionId: string,
  signal?: AbortSignal
): Promise<DesktopExternalTranscript> {
  const payload = await requestJson<DesktopExternalTranscriptResponse>(
    endpoint,
    `/api/desktop/external-sessions/${encodeURIComponent(sessionId)}`,
    { signal }
  );
  return payload.transcript;
}

export async function loadDesktopRuntimeEnv(endpoint: string): Promise<DesktopRuntimeEnvSummary> {
  const payload = await requestJson<DesktopRuntimeEnvResponse>(endpoint, "/api/desktop/runtime-env");
  return payload.summary;
}

/**
 * Returns the dependencies a user still needs to install (plan §10 install
 * page surfaces these prominently). Pure derivation for testability.
 */
export function missingRuntimeDependencies(
  summary: DesktopRuntimeEnvSummary
): DesktopRuntimeEnvSummary["dependencies"] {
  return summary.dependencies.filter((d) => d.status !== "installed");
}

/** A structured runtime/service diagnostics summary for the §9.2 step 5 step. */
export interface OnboardingDiagnostics {
  serviceReady: boolean;
  depsInstalled: number;
  depsTotal: number;
  /** Display names of the optional dependencies still missing. */
  missingDependencyNames: string[];
}

/**
 * Projects the credential-safe runtime-env summary plus the live service-ready
 * flag into the §9.2 step 5 ("展示运行环境诊断") onboarding diagnostics view.
 * Pure for testability. Missing optional dependencies never block onboarding —
 * the step is informational and routes to Settings → Runtime environment.
 */
export function summarizeOnboardingDiagnostics(
  runtimeEnv: DesktopRuntimeEnvSummary | null,
  serviceReady: boolean
): OnboardingDiagnostics {
  if (!runtimeEnv) {
    return { serviceReady, depsInstalled: 0, depsTotal: 0, missingDependencyNames: [] };
  }
  return {
    serviceReady,
    depsInstalled: runtimeEnv.counts.installed,
    depsTotal: runtimeEnv.counts.total,
    missingDependencyNames: missingRuntimeDependencies(runtimeEnv).map((d) => d.name)
  };
}

/**
 * The ordered 2-step guided-setup flow. Step 1 connects a model provider (with
 * one-click presets or OAuth); Step 2 confirms readiness and lands on Momo's desk.
 */
export const ONBOARDING_STEPS = [
  "provider",
  "ready"
] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

/**
 * A provider draft collected in the guided-setup form. The Desktop is
 * credential-blind: `apiKeyPresent` is a boolean, never the key itself — the
 * actual key is submitted only through a later desktop-token-gated route.
 */
export interface ProviderDraft {
  name: string;
  protocol: "openai-compatible" | "anthropic";
  baseUrl: string;
  model: string;
  apiKeyPresent: boolean;
  /** True for local runtimes such as Ollama where no API key is needed. */
  apiKeyOptional?: boolean;
}

export interface ProviderDraftValidation {
  valid: boolean;
  errors: { field: keyof ProviderDraft; message: string }[];
}

/**
 * Validates a guided-setup provider draft client-side (step 1).
 * Checks structure only — it does not contact the provider or handle the key.
 * `baseUrl` must look like an http(s) URL; `apiKeyPresent` must be true unless
 * `apiKeyOptional` is set (e.g. Ollama).
 */
export function validateProviderDraft(draft: ProviderDraft): ProviderDraftValidation {
  const errors: ProviderDraftValidation["errors"] = [];
  if (!draft.name.trim()) {
    errors.push({ field: "name", message: "Name is required" });
  }
  if (draft.protocol !== "openai-compatible" && draft.protocol !== "anthropic") {
    errors.push({ field: "protocol", message: "Unsupported protocol" });
  }
  const baseUrl = draft.baseUrl.trim();
  if (!baseUrl) {
    errors.push({ field: "baseUrl", message: "Base URL is required" });
  } else if (!/^https?:\/\//i.test(baseUrl)) {
    errors.push({ field: "baseUrl", message: "Base URL must start with http:// or https://" });
  }
  if (!draft.model.trim()) {
    errors.push({ field: "model", message: "Model is required" });
  }
  if (!draft.apiKeyPresent && !draft.apiKeyOptional) {
    errors.push({ field: "apiKeyPresent", message: "API key is required" });
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Returns the next step in the §9.2 order, or null at the end. Pure for
 * testability — the UI uses this to advance the guided flow.
 */
export function advanceOnboardingStep(current: OnboardingStep): OnboardingStep | null {
  const index = ONBOARDING_STEPS.indexOf(current);
  if (index < 0 || index >= ONBOARDING_STEPS.length - 1) return null;
  return ONBOARDING_STEPS[index + 1];
}

/** A single channel row shown in the onboarding "connect channels" step. */
export interface OnboardingChannelRow {
  channel: string;
  enabled: number;
  total: number;
}

export interface OnboardingChannelsView {
  rows: OnboardingChannelRow[];
  /** Total enabled instances across all external channels. */
  connectedCount: number;
}

/**
 * Projects the credential-safe channels summary into the read-only rows shown in
 * the §9.2 step 3 ("可选连接渠道") onboarding step. Pure for testability; the
 * onboarding step only displays configured/enabled counts and routes the user to
 * Settings to actually connect — it never edits channel config or shows secrets.
 */
export function summarizeOnboardingChannels(
  summary: DesktopChannelsSummary | null
): OnboardingChannelsView {
  if (!summary) return { rows: [], connectedCount: 0 };
  const rows = summary.groups.map((group) => ({
    channel: group.channel,
    enabled: group.enabled,
    total: group.total
  }));
  return { rows, connectedCount: summary.counts.enabledInstances };
}

/** Starts a broken config at the missing prerequisite instead of replaying completed setup. */
export function resolveOnboardingStartStep(readiness: DesktopReadiness): OnboardingStep {
  return resolveOnboardingRepairTarget(readiness) === "profile" ? "ready" : "provider";
}

export type OnboardingRepairTarget = "model" | "profile";

/** Records which prerequisite made an otherwise configured install enter repair mode. */
export function resolveOnboardingRepairTarget(
  readiness: DesktopReadiness
): OnboardingRepairTarget | null {
  if (!readiness.hasModel && readiness.hasProfile) return "model";
  if (readiness.hasModel && !readiness.hasProfile) return "profile";
  return null;
}

export interface OnboardingAgentSelection {
  profileId: string;
  agentId: string;
  canConfirm: boolean;
}

/** Chooses a stable initial Profile/Agent pair for onboarding step 2. */
export function resolveOnboardingAgentSelection(
  profiles: DesktopWebProfile[],
  agents: DesktopAgentItem[],
  preferredProfileId: string
): OnboardingAgentSelection {
  const profile = profiles.find((item) => item.id === preferredProfileId)
    ?? profiles.find((item) => item.enabled)
    ?? profiles[0];
  const enabledAgents = agents.filter((agent) => agent.enabled);
  const linkedAgent = enabledAgents.find((agent) => agent.id === profile?.agentId);
  const agent = linkedAgent ?? enabledAgents[0];
  const profileId = profile?.id ?? "";
  const agentId = agent?.id ?? "";
  return { profileId, agentId, canConfirm: Boolean(profileId && agentId) };
}

/**
 * A structured migration/health-check summary for an existing-but-usable config
 * (plan §9.1 "已存在可用 Provider/模型：显示一次迁移和健康检查摘要"). Pure
 * derivation from the readiness summary — no new endpoint needed.
 */
export interface OnboardingHealthCheck {
  ready: boolean;
  modelStatus: "ready" | "missing";
  modelLabel: string;
  profileStatus: "ready" | "missing";
  profileCount: number;
  /** Short, display-ready lines summarizing the detected state. */
  lines: string[];
}

/**
 * Builds the §9.1 health-check summary shown to an existing usable config.
 * The summary names what was detected (model + profile) so the user sees a
 * one-time migration/health confirmation before entering Chat.
 */
export function buildOnboardingHealthCheck(
  readiness: DesktopReadiness,
  labels: { modelReady: string; modelMissing: string; profileReady: (count: number) => string; profileMissing: string }
): OnboardingHealthCheck {
  const modelStatus: OnboardingHealthCheck["modelStatus"] = readiness.hasModel ? "ready" : "missing";
  const profileStatus: OnboardingHealthCheck["profileStatus"] = readiness.hasProfile ? "ready" : "missing";
  const lines: string[] = [];
  lines.push(`${labels.modelReady}: ${readiness.modelLabel || labels.modelMissing}`);
  lines.push(readiness.hasProfile ? labels.profileReady(readiness.profileCount) : labels.profileMissing);
  return {
    ready: readiness.hasModel && readiness.hasProfile,
    modelStatus,
    modelLabel: readiness.modelLabel,
    profileStatus,
    profileCount: readiness.profileCount,
    lines
  };
}

/**
 * Groups transcript messages by role for read-only rendering. Pure derivation
 * for testability — the external transcript has no input or write affordances.
 */
export function groupExternalTranscriptByRole(
  messages: DesktopExternalTranscript["messages"]
): { userCount: number; assistantCount: number } {
  let userCount = 0;
  let assistantCount = 0;
  for (const message of messages) {
    if (message.role === "user") userCount += 1;
    else assistantCount += 1;
  }
  return { userCount, assistantCount };
}

export type ExternalChatTypeLabel = "private" | "group" | "channel";

/**
 * A flat, view-ready external-session row derived from the grouped summary.
 * Read-only aggregation only — no transcript content and no write affordances.
 */
export interface DesktopExternalSessionView {
  id: string;
  channel: string;
  title: string;
  senderName: string;
  chatType: ExternalChatTypeLabel;
  updatedAt: string;
  threadTitle?: string;
  botInstanceId?: string;
  botInstanceName?: string;
}

/**
 * Flattens the grouped external-sessions summary into a single ordered list,
 * preserving the server's known-channel grouping order and within-group
 * newest-first order. Pure derivation for testability.
 */
export function groupExternalSessionsForView(
  summary: DesktopExternalSessionsSummary
): DesktopExternalSessionView[] {
  const rows: DesktopExternalSessionView[] = [];
  for (const group of summary.groups) {
    for (const session of [...group.sessions].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))) {
      rows.push({
        id: session.id,
        channel: group.channel,
        title: session.title,
        senderName: session.senderName,
        chatType: session.chatType,
        updatedAt: session.updatedAt,
        threadTitle: session.threadTitle,
        botInstanceId: session.botInstanceId,
        botInstanceName: session.botInstanceName
      });
    }
  }
  return rows;
}

/**
 * Builds a compact one-line preview for an external-session row. Returns an
 * empty string when there is nothing meaningful to show.
 */
export function formatExternalSessionPreview(session: DesktopExternalSessionView): string {
  const parts: string[] = [];
  if (session.botInstanceName) parts.push(session.botInstanceName);
  if (session.threadTitle) parts.push(session.threadTitle);
  if (session.senderName) parts.push(session.senderName);
  return parts.join(" · ");
}

/** External channels surfaced in the chat rail, in display order (web is local). */
export const EXTERNAL_CHANNEL_ORDER = ["telegram", "feishu", "qq", "weixin"] as const;

/** Sentinel instance id for external sessions whose Bot id can't be recovered. */
export const UNKNOWN_BOT_INSTANCE = "__unknown__";

/** One Bot entry under a channel in the chat rail (column 1). */
export interface ChannelNavBot {
  /** Selection key, unique across the rail: `<channel>:<instanceId>`. */
  key: string;
  channel: string;
  /** Configured instance id, or "" for the unknown/legacy bucket. */
  instanceId: string;
  /** Display name; "" when unknown (callers substitute a localized fallback). */
  name: string;
  /** Number of read-only external sessions belonging to this Bot. */
  count: number;
  /** True when the Bot exists in channel settings (may have zero sessions). */
  configured: boolean;
}

/** One external channel group in the chat rail, with its Bot instances. */
export interface ChannelNavGroup {
  channel: string;
  bots: ChannelNavBot[];
  total: number;
}

/**
 * Builds the external-channel side of the chat rail: each known channel lists
 * its Bot instances (column 1 → expand → bots). Bots come from channel settings
 * so every configured Bot appears even with zero sessions (per design), in
 * config order; any Bot id seen in sessions but not configured is appended as an
 * unconfigured entry, and sessions whose Bot id can't be recovered fall into a
 * single unknown bucket. Channels with neither configured Bots nor sessions are
 * omitted. Pure derivation for testability.
 */
export function buildExternalChannelNav(
  channelSummary: DesktopChannelsSummary | null,
  externalSummary: DesktopExternalSessionsSummary | null
): ChannelNavGroup[] {
  const countsByChannel = new Map<string, Map<string, number>>();
  if (externalSummary) {
    for (const group of externalSummary.groups) {
      const perInstance = countsByChannel.get(group.channel) ?? new Map<string, number>();
      for (const session of group.sessions) {
        const id = session.botInstanceId?.trim() || UNKNOWN_BOT_INSTANCE;
        perInstance.set(id, (perInstance.get(id) ?? 0) + 1);
      }
      countsByChannel.set(group.channel, perInstance);
    }
  }
  const configuredByChannel = new Map<string, DesktopChannelInstance[]>();
  if (channelSummary) {
    for (const group of channelSummary.groups) configuredByChannel.set(group.channel, group.instances);
  }

  const groups: ChannelNavGroup[] = [];
  for (const channel of EXTERNAL_CHANNEL_ORDER) {
    const instances = configuredByChannel.get(channel) ?? [];
    const perInstance = countsByChannel.get(channel) ?? new Map<string, number>();
    const seen = new Set<string>();
    const bots: ChannelNavBot[] = [];
    for (const instance of instances) {
      seen.add(instance.id);
      bots.push({
        key: `${channel}:${instance.id}`,
        channel,
        instanceId: instance.id,
        name: instance.name || instance.id,
        count: perInstance.get(instance.id) ?? 0,
        configured: true
      });
    }
    for (const [instanceId, count] of perInstance) {
      if (instanceId === UNKNOWN_BOT_INSTANCE) {
        bots.push({ key: `${channel}:${UNKNOWN_BOT_INSTANCE}`, channel, instanceId: "", name: "", count, configured: false });
        continue;
      }
      if (seen.has(instanceId)) continue;
      bots.push({ key: `${channel}:${instanceId}`, channel, instanceId, name: instanceId, count, configured: false });
    }
    if (bots.length === 0) continue;
    groups.push({ channel, bots, total: bots.reduce((sum, bot) => sum + bot.count, 0) });
  }
  return groups;
}

/**
 * Selects the external sessions belonging to one Bot (column 2 of the rail).
 * Matches on channel plus recovered Bot instance id; an empty `instanceId`
 * selects the unknown/legacy bucket. Input order (newest-first) is preserved.
 */
export function externalSessionsForBot(
  views: DesktopExternalSessionView[],
  channel: string,
  instanceId: string
): DesktopExternalSessionView[] {
  return views
    .filter((view) => view.channel === channel && (view.botInstanceId?.trim() || "") === instanceId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function listDesktopConversations(
  endpoint: string,
  params: {
    channel: DesktopConversationChannel;
    limit?: number;
    cursor?: string | null;
    query?: string;
    botId?: string;
    agentId?: string;
    allAgents?: boolean;
    sessionId?: string;
    includeArchived?: boolean;
  }
): Promise<DesktopConversationsResponse> {
  const search = new URLSearchParams({ channel: params.channel });
  if (params.limit) search.set("limit", String(params.limit));
  if (params.cursor) search.set("cursor", params.cursor);
  if (params.query) search.set("query", params.query);
  if (params.botId) search.set("botId", params.botId);
  if (params.agentId !== undefined) search.set("agentId", params.agentId);
  if (params.allAgents) search.set("allAgents", "true");
  if (params.sessionId) search.set("sessionId", params.sessionId);
  if (params.includeArchived) search.set("includeArchived", "true");
  return requestJson<DesktopConversationsResponse>(
    endpoint,
    `/api/desktop/conversations?${search.toString()}`
  );
}

export async function renameDesktopConversation(
  endpoint: string,
  sessionId: string,
  title: string
): Promise<string> {
  const payload = await requestJson<{ ok: true; title: string }>(
    endpoint,
    "/api/desktop/conversations",
    { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId, title }) }
  );
  return payload.title;
}

export async function deleteDesktopConversation(endpoint: string, sessionId: string): Promise<void> {
  await requestJson(
    endpoint,
    `/api/desktop/conversations?sessionId=${encodeURIComponent(sessionId)}`,
    { method: "DELETE" }
  );
}

export async function getDesktopSessionPath(
  endpoint: string,
  input: { sessionId: string; projectId?: string; target?: "file" | "directory" }
): Promise<string> {
  const query = new URLSearchParams({ sessionId: input.sessionId });
  if (input.projectId) query.set("projectId", input.projectId);
  if (input.target) query.set("target", input.target);
  const payload = await requestJson<{ ok: true; path: string }>(
    endpoint,
    `/api/desktop/conversations/path?${query}`
  );
  return payload.path;
}

export async function revealDesktopSession(
  endpoint: string,
  input: { sessionId: string; projectId?: string; target?: "file" | "directory" }
): Promise<{ ok: boolean; path?: string }> {
  return await requestJson<{ ok: true; path?: string }>(
    endpoint,
    "/api/desktop/conversations/reveal",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: input.sessionId,
        projectId: input.projectId,
        target: input.target
      })
    }
  );
}

/**
 * Edit-and-resend: truncate a session's transcript at `fromMessageId`,
 * dropping that message and everything after it so the caller can append a
 * fresh, edited user message and re-run the turn. Used by both main chat and
 * project chat; branching off a message without rewriting history is a
 * separate action - see `forkDesktopSession` below.
 *
 * Errors carry a `status` field so callers can distinguish a structurally
 * valid request that referenced a stale message id (HTTP 422) from a missing
 * session (404) or a running session (409) - the client reloads the session
 * and asks the user to retry on 422.
 */
export async function truncateDesktopMessages(
  endpoint: string,
  profileId: string,
  sessionId: string,
  fromMessageId: string
): Promise<{ removed: number }> {
  const search = new URLSearchParams({ fromMessageId });
  const response = await fetchFromDesktop(
    serviceUrl(endpoint, `/api/sessions/${encodeURIComponent(sessionId)}/messages?${search.toString()}`),
    {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profileId })
    }
  );
  let payload: { ok?: boolean; removed?: number; error?: string } = {};
  try {
    payload = response.status === 204 ? {} : await response.json();
  } catch {
    payload = {};
  }
  if (!response.ok || payload.ok === false) {
    const message = String(payload.error ?? `Request failed (${response.status})`);
    const err = new Error(message) as Error & { status?: number };
    err.status = response.status;
    throw err;
  }
  return { removed: payload.removed ?? 0 };
}

/** Creates (or reuses) a visible child Session whose transcript includes
 * `fromMessageId`. The request id makes an ambiguous client retry
 * idempotent, so it cannot create duplicate sibling Sessions. */
export async function forkDesktopSession(
  endpoint: string,
  profileId: string,
  sessionId: string,
  fromMessageId: string,
  requestId: string
): Promise<DesktopSessionSummary & { reused: boolean }> {
  const payload = await requestJson<{
    ok: true;
    reused: boolean;
    session: DesktopSessionSummary;
  }>(
    endpoint,
    `/api/sessions/${encodeURIComponent(sessionId)}/fork`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profileId, fromMessageId, requestId })
    }
  );
  return { ...payload.session, reused: payload.reused };
}

export async function searchDesktopConversations(
  endpoint: string,
  params: {
    scope: DesktopConversationSearchScope;
    agentId?: string;
    includeArchived?: boolean;
    query?: string;
    limit?: number;
    cursor?: string | null;
  }
): Promise<DesktopConversationSearchResponse> {
  const search = new URLSearchParams({ scope: params.scope });
  if (params.agentId !== undefined) search.set("agentId", params.agentId);
  if (params.includeArchived) search.set("includeArchived", "true");
  if (params.query) search.set("query", params.query);
  if (params.limit) search.set("limit", String(params.limit));
  if (params.cursor) search.set("cursor", params.cursor);
  return requestJson<DesktopConversationSearchResponse>(
    endpoint,
    `/api/desktop/conversations/search?${search.toString()}`
  );
}

export async function listDesktopSessionRuns(endpoint: string, signal?: AbortSignal): Promise<DesktopSessionRunsResponse> {
  return requestJson<DesktopSessionRunsResponse>(endpoint, "/api/desktop/session-runs", { signal });
}

export async function listDesktopSessions(
  endpoint: string,
  profileId: string
): Promise<DesktopSessionSummary[]> {
  const query = new URLSearchParams({ profileId });
  const payload = await requestJson<{ ok: true; sessions: DesktopSessionSummary[] }>(
    endpoint,
    `/api/sessions?${query.toString()}`
  );
  return [...payload.sessions].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function createDesktopSession(
  endpoint: string,
  profileId: string,
  agentId?: string
): Promise<DesktopSessionSummary & { reused: boolean }> {
  const payload = await requestJson<{ ok: true; session: DesktopSessionSummary; reused: boolean }>(
    endpoint,
    "/api/sessions",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profileId, agentId })
    }
  );
  return { ...payload.session, reused: payload.reused };
}

export async function loadDesktopSession(
  endpoint: string,
  profileId: string,
  sessionId: string
): Promise<DesktopSessionDetail> {
  const query = new URLSearchParams({ profileId });
  const payload = await requestJson<{ ok: true; session: DesktopSessionDetail }>(
    endpoint,
    `/api/sessions/${encodeURIComponent(sessionId)}?${query.toString()}`
  );
  return payload.session;
}

/** Ledger-only usage refresh for a main-chat session while a turn runs. */
export async function loadDesktopSessionUsage(
  endpoint: string,
  profileId: string,
  sessionId: string
): Promise<DesktopSessionUsageSummary> {
  const query = new URLSearchParams({ profileId, usageOnly: "1" });
  const payload = await requestJson<{ ok: true; usage: DesktopSessionUsageSummary }>(
    endpoint,
    `/api/sessions/${encodeURIComponent(sessionId)}?${query.toString()}`
  );
  return payload.usage;
}

export async function loadDesktopMemoryTrace(
  endpoint: string,
  traceId: string
): Promise<DesktopMemoryTraceResponse["trace"]> {
  const payload = await requestJson<DesktopMemoryTraceResponse>(
    endpoint,
    `/api/desktop/memory-trace/${encodeURIComponent(traceId)}`
  );
  return payload.trace;
}

export async function submitDesktopMemoryTraceFeedback(
  endpoint: string,
  traceId: string,
  memoryId: string,
  value: DesktopMemoryFeedbackValue,
  idempotencyKey: string = crypto.randomUUID()
): Promise<void> {
  await requestJson(
    endpoint,
    `/api/desktop/memory-trace/${encodeURIComponent(traceId)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memoryId, value, idempotencyKey })
    }
  );
}

export async function renameDesktopSession(
  endpoint: string,
  profileId: string,
  sessionId: string,
  title: string
): Promise<DesktopSessionSummary> {
  const payload = await requestJson<{ ok: true; session: DesktopSessionSummary }>(
    endpoint,
    `/api/sessions/${encodeURIComponent(sessionId)}`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profileId, title })
    }
  );
  return payload.session;
}

export async function deleteDesktopSession(
  endpoint: string,
  profileId: string,
  sessionId: string
): Promise<void> {
  await requestJson(endpoint, `/api/sessions/${encodeURIComponent(sessionId)}`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ profileId })
  });
}

export type DesktopFileFilter = "all" | DesktopFileMediaType;

export async function listDesktopSessionFiles(
  endpoint: string,
  profileId: string,
  sessionId: string,
  projectId?: string
): Promise<DesktopSessionFile[]> {
  const query = new URLSearchParams({ profileId, sessionId });
  if (projectId) query.set("projectId", projectId);
  const payload = await requestJson<DesktopSessionFilesResponse>(
    endpoint,
    `/api/web/files?${query.toString()}`
  );
  return payload.files;
}

export function desktopFileContentUrl(
  endpoint: string,
  profileId: string,
  sessionId: string,
  fileId: string,
  download = false,
  projectId?: string,
  version?: number
): string {
  const query = new URLSearchParams({ profileId, sessionId, fileId });
  if (download) query.set("download", "1");
  if (projectId) query.set("projectId", projectId);
  if (version) query.set("v", String(version));
  return serviceUrl(endpoint, `/api/web/files?${query.toString()}`);
}

// Read the body stream manually rather than `response.blob()`. Under the
// Tauri plugin-http transport `response.blob()` can truncate silently on
// larger responses (1MB+ images stopped rendering). Concatenating chunks
// ourselves surfaces any mid-stream error as a thrown exception instead.
async function responseToBlob(response: Response): Promise<Blob> {
  const body = response.body;
  if (!body) {
    return await response.blob();
  }
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    chunks.push(value);
    total += value.byteLength;
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const mime = response.headers.get("content-type") || undefined;
  return new Blob([merged], { type: mime });
}

export async function fetchDesktopFileBlob(
  endpoint: string,
  profileId: string,
  sessionId: string,
  fileId: string,
  download = false,
  projectId?: string
): Promise<Blob> {
  const response = await fetchFromDesktop(
    desktopFileContentUrl(endpoint, profileId, sessionId, fileId, download, projectId)
  );
  if (!response.ok) {
    throw new Error(`Failed to load file (${response.status})`);
  }
  return await responseToBlob(response);
}

/**
 * Loads an audio source's bytes as a Blob for download. `blob:` / `data:` URLs
 * exist only inside the WebView, where the Tauri HTTP plugin cannot reach them;
 * every other source is a service URL and must use the desktop transport
 * (pitfall 74). Resolves null on any failure so callers leave the player or
 * clipboard untouched instead of saving a partial file.
 */
export async function fetchDesktopAudioBlob(url: string): Promise<Blob | null> {
  try {
    const response = /^(?:blob|data):/i.test(url) ? await fetch(url) : await fetchFromDesktop(url);
    if (!response.ok) return null;
    return await responseToBlob(response);
  } catch {
    return null;
  }
}

/**
 * Loads an audio source's bytes so the shared player can decode a real waveform.
 * See `fetchDesktopAudioBlob` for the transport rules; resolves null on any
 * failure so the player falls back to its flat progress line.
 */
export async function fetchDesktopAudioBytes(url: string): Promise<ArrayBuffer | null> {
  const blob = await fetchDesktopAudioBlob(url);
  return blob ? await blob.arrayBuffer() : null;
}

/**
 * Fetches a Project file's raw bytes as a Blob for the Artifact Panel's download
 * action. Goes through the Tauri HTTP transport (not `fetch`) so the WebView CSP
 * `connect-src` does not need to name the runtime service port.
 */
export async function fetchDesktopProjectRawBlob(
  endpoint: string,
  projectId: string,
  path: string,
  version?: number
): Promise<Blob> {
  const response = await fetchFromDesktop(desktopProjectRawFileUrl(endpoint, projectId, path, version));
  if (!response.ok) {
    throw new Error(`Failed to load file (${response.status})`);
  }
  return await responseToBlob(response);
}

// Fetch a completed media task's result (image/video) from the local service
// as a blob. The saved-on-disk file is served by taskId; loading via blob URL
// keeps rendering inside the WebView CSP (raw provider URLs are blocked and
// often expire). Mirrors how the web settings page serves the same file.
export async function fetchDesktopMediaTaskBlob(
  endpoint: string,
  kind: DesktopMediaTaskKind,
  taskId: string,
  imageIndex = 0
): Promise<Blob> {
  const route = kind === "image"
    ? `/api/settings/image-generate/image?taskId=${encodeURIComponent(taskId)}&index=${imageIndex}`
    : `/api/settings/video-generate/video?taskId=${encodeURIComponent(taskId)}`;
  const response = await fetchFromDesktop(serviceUrl(endpoint, route));
  if (!response.ok) {
    throw new Error(`Failed to load media (${response.status})`);
  }
  return await responseToBlob(response);
}

export function filterDesktopFiles(
  files: DesktopSessionFile[],
  filter: DesktopFileFilter
): DesktopSessionFile[] {
  if (filter === "all") return files;
  return files.filter((file) => file.mediaType === filter);
}

export type DesktopAppearance = "system" | "light" | "dark";
export type DesktopThemeFamily =
  | "macos"
  | "copilotkit"
  | "rose-pine"
  | "catppuccin"
  | "midnight"
  | "win98"
  | "terminal"
  | "brutalism"
  | "raft"
  | "blueprint"
  | "system6"
  | "cyberpunk"
  | "ios"
  | "android"
  | "office"
  | "wps"
  | "whatsapp"
  | "wechat"
  | "telegram"
  | "discord"
  | "qq"
  | "candy"
  | "cartoon"
  | "facebook"
  | "google"
  | "feishu";

const DESKTOP_APPEARANCES: readonly DesktopAppearance[] = ["system", "light", "dark"];
const DESKTOP_THEME_FAMILIES: readonly DesktopThemeFamily[] = [
  "macos",
  "copilotkit",
  "rose-pine",
  "catppuccin",
  "midnight",
  "win98",
  "terminal",
  "brutalism",
  "raft",
  "blueprint",
  "system6",
  "cyberpunk",
  "ios",
  "android",
  "office",
  "wps",
  "whatsapp",
  "wechat",
  "telegram",
  "discord",
  "qq",
  "candy",
  "cartoon",
  "facebook",
  "google",
  "feishu"
];

/** Validates the independent brightness preference, defaulting to OS-following. */
export function normalizeAppearance(value: unknown): DesktopAppearance {
  const candidate = String(value ?? "").trim();
  return (DESKTOP_APPEARANCES as readonly string[]).includes(candidate)
    ? (candidate as DesktopAppearance)
    : "system";
}

/** Validates the independent palette family preference, defaulting to macOS. */
export function normalizeThemeFamily(value: unknown): DesktopThemeFamily {
  const candidate = String(value ?? "").trim();
  return (DESKTOP_THEME_FAMILIES as readonly string[]).includes(candidate)
    ? (candidate as DesktopThemeFamily)
    : "macos";
}

export interface DesktopDiagnostics {
  appVersion: string | null;
  serviceVersion: string | null;
  ownership: "managed" | "external" | null;
  endpoint: string | null;
  state: string;
  appBuildId?: string | null;
  serviceBuildId?: string | null;
  serviceStartedAt?: string | null;
}

export interface DesktopServiceHealth {
  status?: string;
  buildId?: string;
  gitSha?: string;
  builtAt?: string;
  startedAt?: string;
  version?: string;
  sourceStale?: boolean;
}

/** Fetches the running service's `/health` build identity; null on any failure. */
export async function loadDesktopServiceHealth(endpoint: string): Promise<DesktopServiceHealth | null> {
  if (!endpoint) return null;
  try {
    const response = await fetchFromDesktop(serviceUrl(endpoint, "/health"), {
      cache: "no-store",
      signal: AbortSignal.timeout(1500)
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as unknown;
    return payload && typeof payload === "object" ? (payload as DesktopServiceHealth) : null;
  } catch {
    return null;
  }
}

/**
 * Formats a sanitized, copyable diagnostics summary. Only non-secret runtime
 * facts (version, ownership, loopback endpoint, connection state) are included —
 * never provider credentials or tokens (plan §11.3).
 */
export function buildDiagnosticsSummary(info: DesktopDiagnostics): string {
  const lines = [
    "Molibot Desktop diagnostics",
    `app version: ${info.appVersion ?? "unknown"}`,
    `service version: ${info.serviceVersion ?? "unknown"}`,
    `ownership: ${info.ownership ?? "unknown"}`,
    `endpoint: ${info.endpoint ?? "n/a"}`,
    `state: ${info.state}`
  ];
  if (info.appBuildId) lines.push(`app build: ${info.appBuildId}`);
  if (info.serviceBuildId) lines.push(`service build: ${info.serviceBuildId}`);
  if (info.serviceStartedAt) lines.push(`service started: ${info.serviceStartedAt}`);
  return lines.join("\n");
}

export interface DesktopReadiness {
  hasModel: boolean;
  modelLabel: string;
  profileCount: number;
  hasProfile: boolean;
}

export function shouldShowServiceReconnect(serviceReady: boolean): boolean {
  return !serviceReady;
}

/**
 * Derives a credential-safe readiness summary from the desktop bootstrap and the
 * text-model state — the signal a first-launch triage uses to decide whether the
 * existing `~/.molibot` config is usable or needs setup/repair.
 */
export function summarizeDesktopReadiness(
  profiles: DesktopProfileSummary[],
  textModel: DesktopModelState | null
): DesktopReadiness {
  const hasModel = !!textModel && textModel.currentKey.trim().length > 0 && textModel.options.length > 0;
  const current = textModel?.options.find((option) => option.key === textModel.currentKey);
  return {
    hasModel,
    modelLabel: current?.label ?? textModel?.currentKey ?? "",
    profileCount: profiles.length,
    hasProfile: profiles.length > 0
  };
}

export type FirstLaunchClassification = "new" | "usable" | "broken";

/**
 * Classifies the first-launch triage (plan §9.1) from a readiness summary:
 * - "new": no model and no profile → full onboarding
 * - "usable": both a model and a profile → health-check summary, then Chat
 * - "broken": config exists (a profile or a model) but not both → lightweight
 *   repair guide that does not overwrite the existing config
 */
export function classifyFirstLaunch(readiness: DesktopReadiness): FirstLaunchClassification {
  if (readiness.hasModel && readiness.hasProfile) return "usable";
  if (!readiness.hasModel && !readiness.hasProfile) return "new";
  return "broken";
}

export function filterSessionsByTitle<T extends { title: string }>(
  sessions: T[],
  query: string
): T[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return sessions;
  return sessions.filter((session) => session.title.toLowerCase().includes(needle));
}

export function addToFollowUpQueue(queue: string[], text: string): string[] {
  const trimmed = text.trim();
  return trimmed ? [...queue, trimmed] : queue;
}

/** Splits a follow-up queue into the next message to send and the remaining queue. */
export function nextFollowUp(queue: string[]): { next: string | null; rest: string[] } {
  if (queue.length === 0) return { next: null, rest: [] };
  const [next, ...rest] = queue;
  return { next, rest };
}

export type DesktopActivityEntry = DesktopConversationActivity;

/**
 * Maps a runtime SSE event into a human-facing run-progress entry, or null when
 * the event is not a tool/subagent/thread-note step worth showing in the timeline.
 */
export function parseDesktopActivity(
  event: string,
  data: Record<string, unknown>
): DesktopActivityEntry | null {
  const structured = data.activity;
  if (structured && typeof structured === "object") {
    const item = structured as Record<string, unknown>;
    const kind = String(item.kind ?? "");
    const state = String(item.state ?? "");
    const key = String(item.key ?? "").trim();
    const label = String(item.label ?? "").trim();
    if (["tool", "subagent", "note", "retry"].includes(kind) && ["running", "success", "error", "info"].includes(state) && key && label) {
      const summary = String(item.summary ?? "").trim();
      const paths = Array.isArray(item.paths) ? item.paths.filter((path): path is string => typeof path === "string" && Boolean(path.trim())) : [];
      const rawOutput = item.fileOutput && typeof item.fileOutput === "object" ? item.fileOutput as Record<string, unknown> : null;
      const outputPath = typeof rawOutput?.path === "string" ? rawOutput.path.trim() : "";
      const outputAction = rawOutput?.action === "created" || rawOutput?.action === "modified" ? rawOutput.action : null;
      const outputRootKind = rawOutput?.rootKind === "project" || rawOutput?.rootKind === "scratch" ? rawOutput.rootKind : null;
      const rawMiniAppCard = item.miniAppCard && typeof item.miniAppCard === "object" ? item.miniAppCard as Record<string, unknown> : null;
      const miniAppToolId = typeof item.tool === "string" && item.tool.startsWith("miniapp__")
        ? item.tool.slice("miniapp__".length).split("__", 1)[0]
        : "";
      const miniAppCardAppId = miniAppToolId || parseMiniAppDeepLink(rawMiniAppCard?.link)?.appId || "";
      const miniAppCard = rawMiniAppCard && miniAppCardAppId
        ? sanitizeMiniAppResultCard(rawMiniAppCard, miniAppCardAppId)
        : null;
      const a2uiSurface = item.a2uiSurface !== undefined ? sanitizeA2uiSurface(item.a2uiSurface) : null;
      const computerUse = sanitizeComputerUseActivityInfo(item.computerUse);
      const rawRetry = item.retry && typeof item.retry === "object" ? item.retry as Record<string, unknown> : null;
      const retry = rawRetry && ["scheduled", "countdown", "attempt_start", "recovered", "failed", "cancelled"].includes(String(rawRetry.phase))
        && [rawRetry.attempt, rawRetry.maxRetries, rawRetry.remainingSeconds].every(value => typeof value === "number" && Number.isInteger(value) && value >= 0)
        ? { phase: rawRetry.phase as NonNullable<DesktopActivityEntry["retry"]>["phase"], attempt: Number(rawRetry.attempt), maxRetries: Number(rawRetry.maxRetries),
          remainingSeconds: Number(rawRetry.remainingSeconds), ...(typeof rawRetry.model === "string" ? { model: rawRetry.model } : {}) } : undefined;
      return {
        kind: kind as DesktopActivityEntry["kind"],
        state: state as DesktopActivityEntry["state"],
        key,
        label,
        ...(retry ? { retry } : {}),
        ...(summary ? { summary } : {}),
        ...(typeof item.tool === "string" && item.tool ? { tool: item.tool } : {}),
        ...(typeof item.diff === "string" && item.diff ? { diff: item.diff } : {}),
        ...(paths.length ? { paths, mutates: item.mutates === true } : {}),
        ...(outputPath && outputAction && outputRootKind ? { fileOutput: { path: outputPath, action: outputAction, rootKind: outputRootKind } } : {}),
        ...(miniAppCard ? { miniAppCard } : {}),
        ...(a2uiSurface ? { a2uiSurface } : {}),
        ...(computerUse ? { computerUse } : {}),
        ...(typeof item.startedAt === "string" ? { startedAt: item.startedAt } : {}),
        ...(typeof item.finishedAt === "string" ? { finishedAt: item.finishedAt } : {}),
        ...(Number.isFinite(item.durationMs) ? { durationMs: Number(item.durationMs) } : {}),
        ...(Number.isInteger(item.exitCode) ? { exitCode: Number(item.exitCode) } : {}),
        ...(Number.isInteger(item.lineCount) ? { lineCount: Number(item.lineCount) } : {}),
        ...(Number.isFinite(item.tokenUsage) ? { tokenUsage: Number(item.tokenUsage) } : {})
      };
    }
  }
  if (event === "thread_note") {
    const text = String(data.text ?? "").trim();
    return text ? { kind: "note", key: `note-${text}`, label: text, state: "info" } : null;
  }
  return null;
}

export function reduceDesktopActivities(entries: DesktopActivityEntry[], next: DesktopActivityEntry): DesktopActivityEntry[] {
  const index = entries.findIndex((entry) => entry.key === next.key);
  return index < 0 ? [...entries, next] : entries.map((entry, position) => position === index ? next : entry);
}

function parseSseBlock(block: string): { event: string; data: Record<string, unknown> } | null {
  let event = "message";
  const dataLines: string[] = [];
  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
  }
  if (dataLines.length === 0) return null;
  const parsed = JSON.parse(dataLines.join("\n")) as unknown;
  const data = parsed && typeof parsed === "object" ? parsed as Record<string, unknown> : {};
  return { event, data };
}

export async function streamDesktopChat(
  endpoint: string,
  input: {
    profileId: string;
    sessionId: string;
    message: string;
    thinkingLevel: DesktopThinkingSelection;
    projectId?: string;
    modelKey?: string;
    files?: File[];
    resumePlanId?: string;
  },
  onEvent: SseHandler,
  signal?: AbortSignal,
  onConnected?: () => void
): Promise<void> {
  const hasFiles = Boolean(input.files?.length);
  const body = hasFiles ? new FormData() : null;
  if (body) {
    body.set("clientSurface", "desktop");
    body.set("profileId", input.profileId);
    body.set("conversationId", input.sessionId);
    body.set("message", input.message);
    body.set("thinkingLevel", input.thinkingLevel);
    if (input.projectId) body.set("projectId", input.projectId);
    if (input.modelKey) body.set("modelKey", input.modelKey);
    if (input.resumePlanId) body.set("resumePlanId", input.resumePlanId);
    for (const file of input.files ?? []) body.append("files", file);
  }
  const response = await fetchFromDesktop(serviceUrl(endpoint, "/api/stream"), {
    method: "POST",
    ...(body ? { body } : {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
      clientSurface: "desktop",
      profileId: input.profileId,
      conversationId: input.sessionId,
      message: input.message,
      thinkingLevel: input.thinkingLevel,
      projectId: input.projectId,
      modelKey: input.modelKey
      ,resumePlanId: input.resumePlanId
      })
    }),
    signal
  });
  if (!response.ok) {
    const text = await response.text();
    let message = "";
    let code: string | undefined;
    try {
      const payload = JSON.parse(text) as { error?: string; code?: string };
      message = String(payload.error ?? "");
      code = payload.code;
    } catch {
      message = text;
    }
    throw new DesktopChatRejectedError(
      message || `Stream failed (${response.status})`,
      response.status === 409 && code === "SESSION_BUSY"
    );
  }

  onConnected?.();
  await consumeDesktopSse(response, onEvent);
}

/**
 * No bytes for this long (heartbeats included - the server pings every 20s
 * while a run is live) means the stream is dead, not busy: a half-open
 * connection otherwise holds the turn promise open forever, which is exactly
 * the "answer rendered, spinner still turning, send swallowed" freeze. 90s
 * tolerates three missed heartbeats before declaring death.
 */
export const DESKTOP_SSE_IDLE_TIMEOUT_MS = 90_000;

/** The observer disconnected; this does not establish whether the server accepted or finished the task. */
export class DesktopStreamInterruptedError extends Error {
  constructor(readonly accepted = true) {
    super(accepted ? "Conversation connection interrupted; checking the original task." : "Connection interrupted before submission was confirmed. Check the conversation before resending.");
    this.name = "DesktopStreamInterruptedError";
  }
}

export class DesktopChatRejectedError extends Error {
  constructor(message: string, readonly sessionBusy = false) {
    super(message);
  }
}

export class DesktopSseIdleTimeoutError extends Error {
  constructor(idleMs: number) {
    super(
      `Stream connection idle for ${Math.round(idleMs / 1000)}s (no frames, no heartbeat); disconnected. ` +
        "The task may still be finishing server-side - reloading the conversation shows its result."
    );
    this.name = "DesktopSseIdleTimeoutError";
  }
}

export async function consumeDesktopSse(
  response: Response,
  onEvent: SseHandler,
  idleTimeoutMs: number = DESKTOP_SSE_IDLE_TIMEOUT_MS
): Promise<void> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Streaming response body is unavailable");
  const decoder = new TextDecoder();
  let buffer = "";

  // Idle watchdog: every received chunk re-arms the deadline; silence past it
  // rejects the pending read() so the turn settles instead of hanging.
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let rejectIdle: ((error: DesktopSseIdleTimeoutError) => void) | undefined;
  const idleWatch = idleTimeoutMs > 0
    ? new Promise<never>((_, reject) => {
      rejectIdle = reject;
    })
    : null;
  const armIdleDeadline = (): void => {
    if (!idleWatch) return;
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      rejectIdle?.(new DesktopSseIdleTimeoutError(idleTimeoutMs));
      // Free the reader: the server may keep the socket open for a run that
      // outlives our patience, and an unclosed reader pins the connection.
      void reader.cancel().catch(() => undefined);
    }, idleTimeoutMs);
  };

  try {
    armIdleDeadline();
    while (true) {
      const { value, done } = idleWatch
        ? await Promise.race([reader.read(), idleWatch])
        : await reader.read();
      armIdleDeadline();
      buffer += decoder.decode(value, { stream: !done }).replace(/\r\n/g, "\n");
      let separator = buffer.indexOf("\n\n");
      while (separator >= 0) {
        const block = buffer.slice(0, separator);
        buffer = buffer.slice(separator + 2);
        const parsed = parseSseBlock(block);
        if (parsed) {
          try {
            await onEvent(parsed.event, parsed.data);
          } catch (cause) {
            // The protocol `error` frame and the caller's abort are real turn
            // failures and must propagate. Anything else is one bad frame — a
            // malformed payload that crashed a handler — and swallowing it lets
            // the later frames (e.g. a host_bash_approval after a broken
            // activity) still reach the UI instead of dying with it.
            if (parsed.event === "error" || (cause instanceof Error && cause.name === "AbortError")) throw cause;
            console.warn(`[desktop-sse] handler failed for "${parsed.event}"`, cause);
          }
        }
        separator = buffer.indexOf("\n\n");
      }
      if (done) break;
    }

    const parsed = parseSseBlock(buffer.trim());
    if (parsed) await onEvent(parsed.event, parsed.data);
  } finally {
    if (idleTimer) clearTimeout(idleTimer);
  }
}

export interface DesktopChatResult {
  response: string;
  conversationId: string;
  stopReason?: string;
}

/**
 * Sends a message with file attachments through the shared non-streaming
 * `/api/chat` multipart endpoint. The Tauri HTTP client forwards the multipart
 * body and its generated Content-Type boundary.
 *
 * This is a `multipart/form-data` POST from a WebView origin that is never
 * same-origin with the loopback server (`tauri://localhost` when packaged,
 * `http://127.0.0.1:1420` under `desktop:dev`), which SvelteKit's CSRF check
 * would reject as a cross-site form submission; the server allows every such
 * origin via `kit.csrf.trustedOrigins` (`scripts/runtime/csrf-trusted-origins.mjs`).
 */
export async function sendDesktopChatWithFiles(
  endpoint: string,
  input: {
    profileId: string;
    sessionId: string;
    message: string;
    thinkingLevel: DesktopThinkingSelection;
    files: File[];
    projectId?: string;
    modelKey?: string;
  },
  signal?: AbortSignal
): Promise<DesktopChatResult> {
  const form = new FormData();
  form.set("profileId", input.profileId);
  form.set("conversationId", input.sessionId);
  form.set("message", input.message);
  form.set("thinkingLevel", input.thinkingLevel);
  if (input.projectId) form.set("projectId", input.projectId);
  if (input.modelKey) form.set("modelKey", input.modelKey);
  for (const file of input.files) form.append("files", file);

  const payload = await requestJson<{
    ok: true;
    response: string;
    conversationId: string;
    stopReason?: string;
  }>(endpoint, "/api/chat", { method: "POST", body: form, signal });

  return {
    response: payload.response,
    conversationId: payload.conversationId,
    stopReason: payload.stopReason
  };
}

/**
 * Builds a Desktop approval card from a `host_bash_approval` SSE payload
 * (a server-side HostBashApprovalPrompt), or null when the payload lacks a
 * request id. The structured request fields are preferred over the pre-rendered
 * Chinese body so the Desktop UI can localize the option labels itself.
 */
export function parseDesktopApproval(data: Record<string, unknown>): DesktopApprovalPrompt | null {
  const requestId = String(data.requestId ?? "").trim();
  if (!requestId) return null;
  const request = (data.request && typeof data.request === "object" ? data.request : {}) as Record<string, unknown>;
  const command = String(request.command ?? "").trim();
  const args = Array.isArray(request.args) ? request.args.map((arg) => String(arg)) : [];
  const fullCommand = [command, ...args].filter(Boolean).join(" ").trim();
  const rawOptions = Array.isArray(data.options) ? data.options : [];
  const options: DesktopApprovalOption[] = rawOptions
    .map((option) => (option && typeof option === "object" ? option as Record<string, unknown> : {}))
    .map((option) => ({
      id: String(option.id ?? "").trim(),
      label: String(option.label ?? "").trim(),
      style: option.style ? String(option.style) : undefined
    }))
    .filter((option) => option.id);
  const rawOwner = request.owner && typeof request.owner === "object"
    ? request.owner as Record<string, unknown>
    : null;
  const ownerId = rawOwner ? String(rawOwner.id ?? "").trim() : "";
  const rawPayload = request.payload && typeof request.payload === "object"
    ? request.payload as Record<string, unknown>
    : null;
  return {
    requestId,
    command: fullCommand || command,
    reason: request.reason ? String(request.reason) : undefined,
    displayName: request.displayName ? String(request.displayName) : undefined,
    owner: ownerId
      ? {
          kind: String(rawOwner?.kind ?? "") === "project" ? "project" : "bot",
          id: ownerId,
          label: String(rawOwner?.label ?? "").trim() || ownerId
        }
      : undefined,
    options,
    payload: rawPayload ? {
      path: rawPayload.path ? String(rawPayload.path) : undefined,
      diff: rawPayload.diff ? String(rawPayload.diff) : undefined,
      parameters: rawPayload.parameters && typeof rawPayload.parameters === "object"
        ? rawPayload.parameters as Record<string, unknown>
        : undefined
    } : undefined
  };
}

/**
 * Pending approval for a session, or null.
 *
 * Approval cards normally arrive over the chat SSE stream, but a turn that was
 * resumed *by* an approval runs in the background with no stream attached — a
 * second approval raised during it is emitted to nobody. Polling this while
 * waiting on a resumed turn is what makes that card appear at all.
 */
export async function loadDesktopPendingApprovals(
  endpoint: string,
  profileId: string,
  sessionId: string
): Promise<DesktopApprovalPrompt[]> {
  const payload = await requestJson<{ ok: true; approvals: Record<string, unknown>[] }>(
    endpoint,
    "/api/desktop/host-bash",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "list_pending", profileId, sessionId })
    }
  );
  return (payload.approvals ?? []).flatMap((raw) => {
    const prompt = parseDesktopApproval(raw);
    return prompt ? [prompt] : [];
  });
}

/**
 * Resolve a pending Host Bash approval without creating a chat message.
 *
 * Returns the server's outcome, not just its prose: an approved command that
 * fails to execute (wrong cwd, missing binary, non-zero exit) reports `failed`
 * here and nowhere else, so a caller that drops this result leaves the user
 * staring at a card that vanished with nothing happening.
 */
export async function resolveDesktopHostBash(
  endpoint: string,
  profileId: string,
  sessionId: string,
  requestId: string,
  decision: DesktopApprovalDecision
): Promise<DesktopApprovalResult> {
  const payload = await requestJson<{
    ok: true;
    response: string;
    approval?: { status?: string; error?: string };
  }>(endpoint, "/api/desktop/host-bash", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "resolve_approval",
      profileId,
      sessionId,
      requestId,
      decision
    })
  });
  const status = String(payload.approval?.status ?? "").trim();
  return {
    response: payload.response,
    status: status ? status as DesktopApprovalResult["status"] : undefined,
    error: payload.approval?.error
  };
}

/**
 * Resolve a pending Host Bash approval by ID alone (settings-page operator
 * form). Settings lists every scope's approvals but has no chat session
 * context, so the server locates the record by its request ID and routes the
 * resolution through the owning scope's own resume machinery.
 */
export async function resolveDesktopHostBashById(
  endpoint: string,
  requestId: string,
  decision: DesktopApprovalDecision
): Promise<DesktopApprovalResult> {
  const payload = await requestJson<{
    ok: true;
    response: string;
    approval?: { status?: string; error?: string };
  }>(endpoint, "/api/desktop/host-bash", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "resolve_approval",
      requestId,
      decision
    })
  });
  const status = String(payload.approval?.status ?? "").trim();
  return {
    response: payload.response,
    status: status ? status as DesktopApprovalResult["status"] : undefined,
    error: payload.approval?.error
  };
}

export async function stopDesktopChat(
  endpoint: string,
  profileId: string,
  sessionId: string,
  recoveryRunId?: string
): Promise<boolean> {
  const payload = await requestJson<{ ok: true; stopped: boolean }>(endpoint, "/api/stream/stop", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ profileId, conversationId: sessionId, recoveryRunId })
  });
  return payload.stopped;
}

/**
 * Inject a queued message into the turn that is currently running for this
 * session. Resolves to false when the server had nothing running anymore, in
 * which case the caller keeps the message queued and lets it drain normally.
 */
export async function steerDesktopChat(
  endpoint: string,
  profileId: string,
  sessionId: string,
  text: string
): Promise<boolean> {
  const payload = await requestJson<{ ok: true; delivered: boolean }>(endpoint, "/api/stream/steer", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ profileId, conversationId: sessionId, text })
  });
  return payload.delivered;
}

/**
 * Submit a new custom provider from onboarding. The apiKey is sent directly
 * to the server — it is NOT stored in ProviderDraft (which only tracks
 * `apiKeyPresent: boolean`). The response never returns the key.
 */
export async function submitDesktopProvider(
  endpoint: string,
  draft: ProviderDraft,
  apiKey: string
): Promise<DesktopProviderSubmitResponse> {
  const id = `desktop-${Date.now()}`;
  return createDesktopProvider(endpoint, {
    id,
    name: draft.name,
    enabled: true,
    protocol: draft.protocol,
    baseUrl: draft.baseUrl,
    apiKey,
    models: [{
      id: draft.model,
      tags: ["text"],
      supportedRoles: ["system", "user", "assistant", "tool"],
      enabled: true,
      verification: {}
    }],
    defaultModel: draft.model,
    path: draft.protocol === "anthropic" ? "/v1/messages" : "/v1/chat/completions",
    thinkingFormat: null
  });
}

export async function createDesktopProvider(
  endpoint: string,
  provider: DesktopProviderCreateRequest
): Promise<DesktopProviderSubmitResponse> {
  return requestJson<DesktopProviderSubmitResponse>(endpoint, "/api/desktop/providers", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(provider)
  });
}

export async function revealDesktopProviderApiKey(endpoint: string, id: string): Promise<string> {
  const payload = await requestJson<DesktopProviderKeyRevealResponse>(endpoint, "/api/desktop/providers", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "reveal-api-key", id })
  });
  return payload.apiKey;
}

/**
 * Test a saved provider by id. The API key stays server-side — the Desktop
 * only sends the provider id. Returns ok/error/message.
 */
export async function testDesktopProvider(
  endpoint: string,
  providerId: string,
  model?: string
): Promise<DesktopProviderTestResponse> {
  return requestJson<DesktopProviderTestResponse>(endpoint, "/api/desktop/provider-test", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ providerId, model })
  });
}

export async function updateDesktopProvider(
  endpoint: string,
  provider: DesktopProviderUpdateRequest
): Promise<DesktopProvidersSummary> {
  const payload = await requestJson<DesktopProviderMutationResponse>(endpoint, "/api/desktop/providers", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(provider)
  });
  return payload.summary;
}

export async function updateDesktopProviderGlobals(
  endpoint: string,
  globals: DesktopProviderGlobalsRequest
): Promise<DesktopProvidersSummary> {
  const payload = await requestJson<DesktopProviderMutationResponse>(endpoint, "/api/desktop/providers", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(globals)
  });
  return payload.summary;
}

export async function deleteDesktopProvider(endpoint: string, providerId: string): Promise<DesktopProvidersSummary> {
  const payload = await requestJson<DesktopProviderMutationResponse>(
    endpoint,
    `/api/desktop/providers?id=${encodeURIComponent(providerId)}`,
    { method: "DELETE" }
  );
  return payload.summary;
}

export async function discoverDesktopProviderModels(
  endpoint: string,
  providerId: string,
  options?: {
    baseUrl?: string;
    apiKey?: string;
    protocol?: string;
    path?: string;
  }
): Promise<{ models: string[]; items?: DesktopDiscoveredModelItem[] }> {
  const payload = await requestJson<DesktopProviderModelsResponse>(endpoint, "/api/desktop/provider-models", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      providerId,
      ...options
    })
  });
  return { models: payload.models, items: payload.items };
}

export function providerItemToUpdateRequest(provider: DesktopProviderItem): DesktopProviderUpdateRequest {
  return {
    id: provider.id,
    name: provider.name,
    enabled: provider.enabled,
    protocol: provider.protocol,
    baseUrl: provider.baseUrl,
    models: provider.models.map((model): DesktopProviderModel => ({
      id: model.id,
      // Every field of the saved model must survive this projection: the editor
      // draft is rebuilt from it after each save, so anything omitted here is
      // silently dropped on the next write (pitfall 11).
      alias: model.alias,
      tags: [...model.tags],
      supportedRoles: [...model.supportedRoles],
      contextWindow: model.contextWindow,
      samplingParams: model.samplingParams ? structuredClone(model.samplingParams) : undefined,
      enabled: model.enabled,
      verification: { ...model.verification }
    })),
    defaultModel: provider.defaultModel,
    path: provider.path,
    sttPath: provider.sttPath,
    thinkingFormat: provider.thinkingFormat
  };
}

// --- Session management (mirror of the shared managed-session HTTP contract) ---

export type DesktopManagedViewState = "active" | "archived" | "trashed";
export type DesktopManagedSource = "local" | "project" | "external";
export type DesktopManagedLength = "empty" | "short";
export type DesktopExtractionStatus =
  | "unprocessed"
  | "processing"
  | "saved"
  | "no-useful-information"
  | "pending-review"
  | "partially-processed"
  | "failed";

export interface DesktopExtractionDocRef {
  docId: string;
  title?: string;
}

export interface DesktopManagedSessionItem {
  conversationId: string;
  title: string;
  source: DesktopManagedSource;
  channel: string;
  botId: string;
  projectId?: string;
  ownerExternalUserId: string | null;
  createdAt: string;
  updatedAt: string;
  lastActivityAt: string | null;
  userTurnCount: number;
  assistantTurnCount: number;
  state: DesktopManagedViewState;
  version: number;
  retain: boolean;
  archivedAt: string | null;
  trashedAt: string | null;
  extractionStatus: DesktopExtractionStatus;
  extractionRevision: string | null;
  processedThroughId: string | null;
  savedMemoryIds: string[];
  savedDocRefs: DesktopExtractionDocRef[];
  pendingCandidateIds: string[];
}

export interface DesktopManagedSessionCounts {
  active: number;
  archived: number;
  trashed: number;
}

export interface DesktopManagedListQuery {
  state: DesktopManagedViewState;
  botIds?: string;
  sources?: string;
  keyword?: string;
  inactiveDays?: string;
  activityFromDate?: string;
  activityToDate?: string;
  lengths?: string;
  extractionState?: string;
  processedNotArchived?: boolean;
  limit?: number;
  offset?: number;
}

export interface DesktopManagedListResult {
  items: DesktopManagedSessionItem[];
  total: number;
  counts: DesktopManagedSessionCounts;
  limit: number;
  offset: number;
}

/**
 * Full projected transcript row — the same shape the chat transcript renders,
 * so a preview can restore the real conversation UI (attachments, thinking,
 * steps included) instead of a bare text list.
 */
export type DesktopManagedPreviewMessage = DesktopConversationMessage;

export interface DesktopManagedPreview {
  conversationId: string;
  title: string;
  state: DesktopManagedViewState;
  projectId?: string;
  readOnly?: boolean;
  messages: DesktopManagedPreviewMessage[];
}

export interface DesktopExtractionDetail {
  status: DesktopExtractionStatus;
  conversationId: string;
  messageRevision: string | null;
  processedThroughId: string | null;
  savedMemoryIds: string[];
  savedDocRefs: DesktopExtractionDocRef[];
  pendingCandidateIds: string[];
  failureReasons: string[];
}

export interface DesktopBulkTarget {
  conversationId: string;
  expectedVersion?: number | null;
}

export interface DesktopBulkCounts {
  total: number;
  succeeded: number;
  skipped: number;
  failed: number;
}

export interface DesktopBulkResultItem {
  conversationId: string;
  expectedVersion: number | null;
  status: "succeeded" | "skipped" | "failed";
  reason?: string;
  detail?: string;
  state?: DesktopManagedViewState;
  version?: number;
}

export interface DesktopBulkResult {
  operationId: string;
  kind: "archive" | "restore" | "delete" | "purge";
  counts: DesktopBulkCounts;
  items: DesktopBulkResultItem[];
}

export interface DesktopDescribeDelete {
  count: number;
  retentionDays: number;
  retainsMemoriesAndArtifacts: true;
  searchRemovedImmediately: true;
  retainedItemsPath: string;
}

export interface DesktopExtractionItemResult {
  conversationId: string;
  status: DesktopExtractionStatus;
  archived: boolean;
  archiveReason?: string;
  messageRevision: string;
  processedThroughId: string | null;
  failureReasons: string[];
}

export interface DesktopExtractionBatchResult {
  mode: "extract" | "extract-and-archive";
  idempotencyKey: string;
  counts: { total: number; archived: number; failed: number };
  items: DesktopExtractionItemResult[];
}

export type DesktopSessionAutoArchiveBotMode = "inherit" | "disabled" | "custom";

export interface DesktopSessionAutoArchiveBotPolicy {
  mode: DesktopSessionAutoArchiveBotMode;
  inactiveDays?: number;
}

export interface DesktopSessionAutoArchivePolicy {
  enabled: boolean;
  inactiveDays: number;
  bots: Record<string, DesktopSessionAutoArchiveBotPolicy>;
}

export interface DesktopSessionAutoArchiveLastRun {
  runId: string;
  startedAt: string;
  finishedAt: string | null;
  status: string;
  candidateCount: number;
  archivedCount: number;
  skippedCount: number;
  failedCount: number;
}

export interface DesktopSessionAutoArchiveOverview {
  policy: DesktopSessionAutoArchivePolicy;
  previewCount: number;
  lastRun: DesktopSessionAutoArchiveLastRun | null;
}

/** Serializes a managed-list query into the shared endpoint's search params. */
export function desktopManagedQueryParams(query: DesktopManagedListQuery): URLSearchParams {
  const params = new URLSearchParams({ state: query.state });
  params.set("limit", String(query.limit ?? 20));
  params.set("offset", String(query.offset ?? 0));
  if (query.botIds?.trim()) params.set("botIds", query.botIds.trim());
  if (query.sources) params.set("sources", query.sources);
  if (query.keyword?.trim()) params.set("keyword", query.keyword.trim());
  if (query.inactiveDays) params.set("inactiveDays", query.inactiveDays);
  if (query.activityFromDate) params.set("activityFromDate", query.activityFromDate);
  if (query.activityToDate) params.set("activityToDate", query.activityToDate);
  if (query.lengths) params.set("lengths", query.lengths);
  if (query.extractionState) params.set("extraction", query.extractionState);
  if (query.processedNotArchived) params.set("processedNotArchived", "true");
  return params;
}

export async function loadDesktopManagedSessions(
  endpoint: string,
  query: DesktopManagedListQuery,
  signal?: AbortSignal
): Promise<DesktopManagedListResult> {
  return requestJson<DesktopManagedListResult>(
    endpoint,
    `/api/sessions/managed?${desktopManagedQueryParams(query).toString()}`,
    signal ? { signal } : undefined
  );
}

/** Owner-scoped transcript preview; the server answers `source-unavailable` for purged sources. */
export async function loadDesktopManagedPreview(
  endpoint: string,
  conversationId: string
): Promise<DesktopManagedPreview> {
  const payload = await requestJson<{ ok: true; preview: DesktopManagedPreview }>(
    endpoint,
    `/api/sessions/managed/preview?conversationId=${encodeURIComponent(conversationId)}`
  );
  return payload.preview;
}

export async function createDesktopManagedSelection(
  endpoint: string,
  targetIds: string[]
): Promise<{ selectionId: string; count: number }> {
  const payload = await requestJson<{ ok: true; selectionId: string; count: number }>(
    endpoint,
    "/api/sessions/managed/selections",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targets: targetIds })
    }
  );
  return { selectionId: payload.selectionId, count: payload.count };
}

export interface DesktopBulkExecuteInput {
  kind: "archive" | "restore" | "delete" | "purge";
  targets?: DesktopBulkTarget[];
  selectionId?: string;
  idempotencyKey: string;
}

export async function executeDesktopManagedBulk(
  endpoint: string,
  input: DesktopBulkExecuteInput
): Promise<DesktopBulkResult> {
  return requestJson<DesktopBulkResult>(endpoint, "/api/sessions/managed/bulk", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
}

export async function retryDesktopManagedBulk(
  endpoint: string,
  operationId: string
): Promise<DesktopBulkResult> {
  return requestJson<DesktopBulkResult>(endpoint, "/api/sessions/managed/bulk/retry", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ operationId })
  });
}

export async function loadDesktopBulkOperation(
  endpoint: string,
  operationId: string
): Promise<DesktopBulkResult> {
  return requestJson<DesktopBulkResult>(
    endpoint,
    `/api/sessions/managed/bulk/operations/${encodeURIComponent(operationId)}`
  );
}

export async function describeDesktopDelete(endpoint: string, count: number): Promise<DesktopDescribeDelete> {
  return requestJson<DesktopDescribeDelete>(
    endpoint,
    `/api/sessions/managed/bulk/describe-delete?count=${count}`
  );
}

export interface DesktopExtractionExecuteInput {
  mode: "extract" | "extract-and-archive";
  targets?: DesktopBulkTarget[];
  selectionId?: string;
  idempotencyKey: string;
}

export async function executeDesktopManagedExtraction(
  endpoint: string,
  input: DesktopExtractionExecuteInput
): Promise<DesktopExtractionBatchResult> {
  return requestJson<DesktopExtractionBatchResult>(endpoint, "/api/sessions/managed/extraction", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
}

export async function loadDesktopExtractionStatus(
  endpoint: string,
  conversationId: string
): Promise<DesktopExtractionDetail> {
  const payload = await requestJson<{ ok: true; extraction: DesktopExtractionDetail }>(
    endpoint,
    `/api/sessions/managed/extraction/status?conversationId=${encodeURIComponent(conversationId)}`
  );
  return payload.extraction;
}

export async function loadDesktopSessionAutoArchive(endpoint: string): Promise<DesktopSessionAutoArchiveOverview> {
  return requestJson<DesktopSessionAutoArchiveOverview>(endpoint, "/api/settings/session-auto-archive");
}

export async function previewDesktopSessionAutoArchive(
  endpoint: string,
  policy: DesktopSessionAutoArchivePolicy
): Promise<number> {
  return (await requestJson<{ ok: true; previewCount: number }>(endpoint, "/api/settings/session-auto-archive", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ policy })
  })).previewCount;
}

export async function saveDesktopSessionAutoArchiveGlobal(
  endpoint: string,
  global: { enabled: boolean; inactiveDays: number }
): Promise<DesktopSessionAutoArchiveOverview> {
  return requestJson<DesktopSessionAutoArchiveOverview>(endpoint, "/api/settings/session-auto-archive", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ global })
  });
}

export async function saveDesktopSessionAutoArchiveBot(
  endpoint: string,
  botId: string,
  bot: DesktopSessionAutoArchiveBotPolicy
): Promise<DesktopSessionAutoArchiveOverview> {
  return requestJson<DesktopSessionAutoArchiveOverview>(endpoint, "/api/settings/session-auto-archive", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ botId, bot })
  });
}

export async function deleteDesktopSessionAutoArchiveBot(
  endpoint: string,
  botId: string
): Promise<DesktopSessionAutoArchiveOverview> {
  return requestJson<DesktopSessionAutoArchiveOverview>(endpoint, "/api/settings/session-auto-archive", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ botId })
  });
}

export async function loadTraceViewerEnabled(endpoint: string): Promise<boolean> {
  return (await requestJson<{ enabled: boolean }>(endpoint, "/api/desktop/trace-report")).enabled;
}

export async function loadTraceReportHtml(endpoint: string, runIds: string[], language: string, theme: "auto" | "light" | "dark" = "auto"): Promise<string> {
  const query = new URLSearchParams({ language, theme });
  runIds.forEach(id => query.append("runId", id));
  return (await requestJson<{ html: string }>(endpoint, `/api/desktop/trace-report?${query}`)).html;
}

export async function publishTraceReport(endpoint: string, runIds: string[], language: string): Promise<string> {
  return (await requestJson<{ url: string }>(endpoint, "/api/desktop/trace-report", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ runIds, language }) })).url;
}

export async function loadDesktopRooms(endpoint: string) {
  return requestJson<{ ok: true; rooms: import("@molibot/shared/rooms").AgentRoom[] }>(endpoint, "/api/desktop/rooms");
}
export async function loadDesktopRoom(endpoint: string, roomId: string, sessionId = "") {
  const result = await requestJson<{ ok: true; view: import("@molibot/shared/rooms").RoomView }>(endpoint, `/api/desktop/rooms?id=${encodeURIComponent(roomId)}${sessionId ? `&sessionId=${encodeURIComponent(sessionId)}` : ""}`);
  return result.view;
}
export function actOnDesktopRoom(endpoint: string, action: Record<string, unknown>) {
  return requestJson<{ ok: true; room?: import("@molibot/shared/rooms").AgentRoom; session?: import("@molibot/shared/rooms").RoomSession; delivered?: boolean }>(endpoint, "/api/desktop/rooms", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(action)
  });
}
export async function streamDesktopRoom(endpoint: string, roomId: string, after: number, signal: AbortSignal, onEvent: (event: import("@molibot/shared/rooms").RoomEvent) => void) {
  return streamDesktopUpdates(endpoint, `/api/desktop/rooms/events?roomId=${encodeURIComponent(roomId)}&after=${after}`, signal, onEvent);
}
export async function streamDesktopPlans(endpoint: string, signal: AbortSignal, onEvent: (event: { type: string }) => void) {
  return streamDesktopUpdates(endpoint, "/api/desktop/plans?stream=true", signal, onEvent);
}
async function streamDesktopUpdates<T>(endpoint: string, path: string, signal: AbortSignal, onEvent: (event: T) => void) {
  const heartbeatAbort = new AbortController();
  const streamSignal = AbortSignal.any([signal, heartbeatAbort.signal]);
  const response = await fetchFromDesktop(serviceUrl(endpoint, path), { signal: streamSignal });
  if (!response.ok || !response.body) throw new Error(`Event stream unavailable (${response.status})`);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  // The server emits every second even when idle. A dead proxy/socket must
  // release the reader so the Room can reconnect from its persisted cursor.
  let heartbeatTimer: ReturnType<typeof setTimeout> | undefined;
  const resetHeartbeat = () => { clearTimeout(heartbeatTimer); heartbeatTimer = setTimeout(() => heartbeatAbort.abort(), 5000); };
  resetHeartbeat();
  try {
    while (!signal.aborted) {
      const { value, done } = await reader.read();
      if (done) break;
      resetHeartbeat();
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
      let end: number;
      while ((end = buffer.indexOf("\n\n")) >= 0) {
        const frame = buffer.slice(0, end); buffer = buffer.slice(end + 2);
        const data = frame.split("\n").find(line => line.startsWith("data: "));
        if (data) onEvent(JSON.parse(data.slice(6)));
      }
    }
  } finally { clearTimeout(heartbeatTimer); await reader.cancel().catch(() => {}); reader.releaseLock(); }
}
export async function uploadDesktopRoomFiles(endpoint: string, roomId: string, files: File[]) {
  const body = new FormData(); body.set("roomId", roomId); files.forEach(file => body.append("files", file));
  return requestJson<{ ok: true; attachments: Array<{ id: string; attachment: import("@molibot/shared/types/message").ConversationAttachment }> }>(endpoint, "/api/desktop/rooms/files", { method: "POST", body });
}

export function desktopRoomAttachmentUrl(endpoint: string, roomId: string, local: string): string {
  return serviceUrl(endpoint, `/api/desktop/rooms/files?roomId=${encodeURIComponent(roomId)}&local=${encodeURIComponent(local)}`);
}

export async function fetchDesktopRoomFileBlob(endpoint: string, roomId: string, local: string): Promise<Blob> {
  const response = await fetchFromDesktop(desktopRoomAttachmentUrl(endpoint, roomId, local));
  if (!response.ok) throw new Error(`Failed to load Room file (${response.status})`);
  return responseToBlob(response);
}

export async function loadDesktopSystem(endpoint: string): Promise<import("@molibot/desktop-contract").DesktopSystemConfig> {
  const payload = await requestJson<{ ok: true; config: import("@molibot/desktop-contract").DesktopSystemConfig }>(endpoint, "/api/desktop/system");
  return payload.config;
}

export async function saveDesktopSystem(endpoint: string, patch: import("@molibot/desktop-contract").DesktopSystemUpdate): Promise<import("@molibot/desktop-contract").DesktopSystemConfig> {
  const payload = await requestJson<{ ok: true; config: import("@molibot/desktop-contract").DesktopSystemConfig }>(endpoint, "/api/desktop/system", {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch)
  });
  return payload.config;
}

export interface DesktopAgentNavigation { projectId?: string; roomId?: string; expandedAgentIds: string[]; page: string; agentId: string; sessionId: string }
export function loadDesktopAgentNavigation(endpoint: string): Promise<{ navigation: DesktopAgentNavigation; defaultAgentId: string }> {
  return requestJson(endpoint, "/api/desktop/agent-navigation");
}
export function saveDesktopAgentNavigation(endpoint: string, navigation: DesktopAgentNavigation): Promise<unknown> {
  return requestJson(endpoint, "/api/desktop/agent-navigation", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ navigation }) });
}
export function setDesktopDefaultAgent(endpoint: string, defaultAgentId: string): Promise<unknown> {
  return requestJson(endpoint, "/api/desktop/agent-navigation", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ defaultAgentId }) });
}
export function claimDesktopSessionAgent(endpoint: string, conversationId: string, agentId: string): Promise<unknown> {
  return requestJson(endpoint, "/api/desktop/session-agent", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ conversationId, agentId }) });
}

export interface AgentStorageBotAssignment { channel: string; botId: string; agentId: string | null; }

export interface AgentStorageMigrationStatus {
  skippedIssues?: string[];
  files: number;
  publishedFiles: number;
  copiedFiles: number;
  needed: boolean;
  sessions: number;
  conflicts: string[];
  conflictItems: Array<{ message: string; path?: string; canSkip?: boolean; skipBlockedReason?: string; reason?: "missing-bot" | "missing-agent"; channel?: string; botId?: string; agentId?: string; sessionIds?: string[]; details?: string[] }>;
  ignoredPaths: string[];
  botAssignments: AgentStorageBotAssignment[];
  availableAgents: Array<{ id: string; name: string }>;
  fixedBotAssignments: AgentStorageBotAssignment[];
  automaticSkippedPaths: string[];
  phase: string;
  running: boolean;
  error?: string;
}
export function loadAgentStorageMigration(endpoint: string): Promise<AgentStorageMigrationStatus> {
  return requestJson(endpoint, "/api/desktop/storage-migration");
}
export function confirmAgentStorageMigration(endpoint: string, ignoredPaths: string[] = [], botAssignments: AgentStorageBotAssignment[] = [], force = false): Promise<AgentStorageMigrationStatus> {
  return requestJson(endpoint, "/api/desktop/storage-migration", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "confirm", ignoredPaths, botAssignments, force }) });
}

export function previewAgentStorageMigration(endpoint: string, ignoredPaths: string[], botAssignments: AgentStorageBotAssignment[] = []): Promise<AgentStorageMigrationStatus> {
  return requestJson(endpoint, "/api/desktop/storage-migration", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "preview", ignoredPaths, botAssignments }) });
}

export interface DesktopAgentSkillOption { name: string; description: string; path: string; scope: string }
export async function loadDesktopAgentSkills(endpoint: string, agentId: string): Promise<DesktopAgentSkillOption[]> {
  const payload = await requestJson<{ ok: true; skills: DesktopAgentSkillOption[] }>(endpoint, `/api/desktop/agent-skills?agentId=${encodeURIComponent(agentId)}`);
  return payload.skills;
}

export interface DesktopAgentBinding { channel: string; id: string; name: string; agentId: string }
export type DesktopAgentBindingChange = Pick<DesktopAgentBinding, "channel" | "id" | "agentId">;
export async function loadDesktopAgentBindings(endpoint: string): Promise<DesktopAgentBinding[]> {
  return (await requestJson<{ ok: true; items: DesktopAgentBinding[] }>(endpoint, "/api/desktop/agent-bindings")).items;
}
export async function saveDesktopAgentBinding(endpoint: string, change: DesktopAgentBindingChange): Promise<void> {
  await requestJson(endpoint, "/api/desktop/agent-bindings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change) });
}

export async function uploadDesktopAgentAvatar(endpoint: string, agentId: string, file: File): Promise<string> {
  const payload = await requestJson<{ ok: true; avatar: string }>(endpoint, `/api/desktop/agent-avatar?id=${encodeURIComponent(agentId)}`, { method: "POST", body: new Uint8Array(await file.arrayBuffer()), headers: { "Content-Type": file.type || "application/octet-stream" } });
  return payload.avatar;
}

export async function loadDesktopSharedAgentRules(endpoint: string): Promise<string> {
  return loadDesktopGlobalProfileFile(endpoint, "AGENTS.md");
}

export async function loadDesktopOwnerProfile(endpoint: string): Promise<string> {
  return (await requestJson<DesktopOwnerProfileResponse>(endpoint, "/api/desktop/owner-profile")).name;
}

export async function saveDesktopOwnerProfile(endpoint: string, name: string): Promise<string> {
  return (await requestJson<DesktopOwnerProfileResponse>(endpoint, "/api/desktop/owner-profile", {
    method: "PUT", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name })
  })).name;
}

export async function saveDesktopSharedAgentRules(endpoint: string, rules: string): Promise<string> {
  return saveDesktopGlobalProfileFile(endpoint, "AGENTS.md", rules);
}

/** Reads or writes one file of the global profile layer (the default Agent's directory). */
export async function loadDesktopGlobalProfileFile(endpoint: string, fileName: string): Promise<string> {
  const payload = await requestJson<DesktopProfileFilesResponse>(endpoint, "/api/desktop/profile-files?scope=global");
  return payload.files[fileName] ?? "";
}

export async function saveDesktopGlobalProfileFile(endpoint: string, fileName: string, content: string): Promise<string> {
  const payload = await requestJson<DesktopProfileFilesResponse>(endpoint, "/api/desktop/profile-files", {
    method: "PUT", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ scope: "global", files: { [fileName]: content } })
  });
  return payload.files[fileName] ?? "";
}

export interface DesktopEmbeddingModel {
  id: string;
  name: string;
  enabled: boolean;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface DesktopEmbeddingStatus {
  providerId: string;
  providerName: string;
  model: string;
}

export interface DesktopEmbeddingFailure {
  providerId: string;
  providerName: string;
  model?: string;
  message: string;
}

export interface DesktopLocalEmbeddingService {
  id: string;
  name: string;
  baseUrl: string;
  models: string[];
  recommended?: string;
}

export interface DesktopEmbeddingState {
  items: DesktopEmbeddingModel[];
  activeId: string;
  status: DesktopEmbeddingStatus | null;
  error: DesktopEmbeddingFailure | null;
  local?: DesktopLocalEmbeddingService[];
  suggestions?: string[];
}

export async function loadDesktopEmbeddingModels(endpoint: string): Promise<DesktopEmbeddingState> {
  return requestJson<DesktopEmbeddingState & { ok: true }>(endpoint, "/api/settings/embedding-models");
}

export async function saveDesktopEmbeddingModel(
  endpoint: string,
  item: DesktopEmbeddingModel
): Promise<DesktopEmbeddingState> {
  return requestJson<DesktopEmbeddingState & { ok: true }>(endpoint, "/api/settings/embedding-models", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(item)
  });
}

export async function deleteDesktopEmbeddingModel(endpoint: string, id: string): Promise<DesktopEmbeddingState> {
  return requestJson<DesktopEmbeddingState & { ok: true }>(
    endpoint,
    `/api/settings/embedding-models?id=${encodeURIComponent(id)}`,
    { method: "DELETE" }
  );
}

export async function activateDesktopEmbeddingModel(endpoint: string, id: string): Promise<DesktopEmbeddingState> {
  return requestJson<DesktopEmbeddingState & { ok: true }>(endpoint, "/api/settings/embedding-models", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "activate", id })
  });
}

export async function testDesktopEmbeddingModel(
  endpoint: string,
  item: Pick<DesktopEmbeddingModel, "id" | "name" | "baseUrl" | "apiKey" | "model">
): Promise<{ probe: { ok: boolean; model: string; dimension?: number; latencyMs?: number; error?: string } }> {
  return requestJson(endpoint, "/api/settings/embedding-models", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "test", ...item })
  });
}

export async function addLocalDesktopEmbeddingModel(
  endpoint: string,
  serviceId: string,
  model: string
): Promise<DesktopEmbeddingState> {
  return requestJson<DesktopEmbeddingState & { ok: true }>(endpoint, "/api/settings/embedding-models", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "use-local", serviceId, model })
  });
}

export async function backfillDesktopEmbeddings(
  endpoint: string,
  limit = 100
): Promise<{ result: { scannedCount: number; updatedCount: number; remainingCount: number } }> {
  return requestJson(endpoint, "/api/settings/embedding-models", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "backfill", limit })
  });
}

export interface DesktopModelError {
  ts: string;
  channel: string;
  botId: string;
  chatId: string;
  sessionId?: string;
  runId?: string;
  source: string;
  route: string;
  api?: string;
  baseUrl?: string;
  endpointUrl?: string;
  provider: string;
  model: string;
  kind: "request_error" | "empty_response" | "missing_api_key";
  message: string;
  recovered: boolean;
  fallbackUsed: boolean;
  finalProvider?: string;
  finalModel?: string;
}

export async function loadDesktopModelErrors(endpoint: string, signal?: AbortSignal) {
  return (await requestJson<{ items: DesktopModelError[] }>(endpoint, "/api/settings/model-errors", { signal })).items;
}

export interface DesktopBuiltInSubagent {
  name: string;
  description: string;
  tools: string[];
  modelLevel?: string;
  modelHint?: string;
  activeModelLabel: string;
  activeModelSource: string;
}

export async function loadDesktopBuiltInSubagents(endpoint: string, signal?: AbortSignal) {
  return (await requestJson<{ subagents: DesktopBuiltInSubagent[] }>(endpoint, "/api/settings/subagents", { signal })).subagents;
}

export function loadDesktopSystemPrompt(endpoint: string, profileId: string, sessionId: string, query: string, signal?: AbortSignal) {
  const params = new URLSearchParams({ profileId, sessionId, query });
  return requestJson<{
    prompt: string;
    sources: { global: string[]; agent: string[]; bot: string[] };
  }>(endpoint, `/api/web/system-prompt?${params}`, { signal });
}

export async function loadDesktopComputerUse(
  endpoint: string,
  options: { checkUpdates?: boolean } = {}
): Promise<DesktopComputerUseSummary> {
  const route = options.checkUpdates ? "/api/desktop/computer-use?checkUpdates=1" : "/api/desktop/computer-use";
  const payload = await requestJson<DesktopComputerUseResponse>(endpoint, route);
  return payload.summary;
}

export async function runDesktopComputerUseAction(
  endpoint: string,
  input: DesktopComputerUseActionRequest
): Promise<DesktopComputerUseResponse> {
  const response = await fetchFromDesktop(serviceUrl(endpoint, "/api/desktop/computer-use"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
  const text = await response.text();
  let payload: DesktopComputerUseResponse | null = null;
  try {
    payload = text ? (JSON.parse(text) as DesktopComputerUseResponse) : null;
  } catch {
    payload = null;
  }
  if (!payload) {
    throw new Error(text || `Request failed (${response.status})`);
  }
  return payload;
}

export async function loadDesktopComputerUseActivity(
  endpoint: string,
  signal?: AbortSignal
): Promise<ComputerUseLiveActivity> {
  const payload = await requestJson<DesktopComputerUseActivityResponse>(endpoint, "/api/desktop/computer-use/activity", { signal });
  return payload.activity;
}

export function desktopComputerUseScreenshotUrl(endpoint: string, key: string, version?: string): string {
  const params = new URLSearchParams({ key });
  if (version) params.set("v", version);
  return serviceUrl(endpoint, `/api/desktop/computer-use/screenshot?${params.toString()}`);
}

export interface SuperMomoStateResponse {
  state: SuperMomoStateView;
  config: SuperMomoConfigView;
}

export async function loadSuperMomoState(endpoint: string, options: { scopeKey?: string } = {}, signal?: AbortSignal): Promise<SuperMomoStateResponse> {
  const params = new URLSearchParams({ view: "state" });
  if (options.scopeKey) params.set("scopeKey", options.scopeKey);
  const payload = await requestJson<{ ok: true } & SuperMomoStateResponse>(endpoint, `/api/super-momo?${params.toString()}`, { signal });
  return { state: payload.state, config: payload.config };
}

export async function loadSuperMomoConversations(endpoint: string, signal?: AbortSignal): Promise<SuperMomoConversationSummary[]> {
  const payload = await requestJson<{ ok: true; conversations: SuperMomoConversationSummary[] }>(
    endpoint,
    "/api/super-momo?view=conversations",
    { signal }
  );
  return payload.conversations;
}

export interface DesktopSuperMomoLiveReplyOption {
  key: string;
  label: string;
  thinkingOffSupported: boolean;
}

export interface DesktopSuperMomoLiveReplySettings {
  config: SuperMomoLiveReplyConfig;
  options: DesktopSuperMomoLiveReplyOption[];
}

export async function loadSuperMomoLiveReplySettings(endpoint: string): Promise<DesktopSuperMomoLiveReplySettings> {
  const payload = await requestJson<{ ok: true } & DesktopSuperMomoLiveReplySettings>(
    endpoint,
    "/api/settings/super-momo-live-reply"
  );
  return { config: payload.config, options: payload.options };
}

export async function saveSuperMomoLiveReplySettings(
  endpoint: string,
  input: { enabled: boolean; modelKey: string }
): Promise<DesktopSuperMomoLiveReplySettings> {
  const payload = await requestJson<{ ok: true } & DesktopSuperMomoLiveReplySettings>(
    endpoint,
    "/api/settings/super-momo-live-reply",
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input)
    }
  );
  return { config: payload.config, options: payload.options };
}

export async function loadAttentionDigestSettings(endpoint: string): Promise<AttentionDigestConfig> {
  const payload = await requestJson<{ ok: true; config: AttentionDigestConfig }>(
    endpoint,
    "/api/settings/attention-digest"
  );
  return payload.config;
}

export async function saveAttentionDigestSettings(
  endpoint: string,
  config: AttentionDigestConfig
): Promise<AttentionDigestConfig> {
  const payload = await requestJson<{ ok: true; config: AttentionDigestConfig }>(
    endpoint,
    "/api/settings/attention-digest",
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(config)
    }
  );
  return payload.config;
}

export async function loadSuperMomoConfig(endpoint: string, signal?: AbortSignal): Promise<SuperMomoConfigView> {
  return (await requestJson<{ ok: true; config: SuperMomoConfigView }>(endpoint, "/api/super-momo?view=config", { signal })).config;
}

export async function loadSuperMomoAgentRoutingProfile(
  endpoint: string,
  agentId: string,
  refresh = false,
  signal?: AbortSignal
): Promise<SuperMomoAgentRoutingProfile> {
  const payload = await requestJson<{ ok: true; profile: SuperMomoAgentRoutingProfile }>(endpoint, "/api/super-momo", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "app_routing_profile", agentId, refresh }),
    signal
  });
  return payload.profile;
}

export async function loadSuperMomoProjectRoutingProfile(
  endpoint: string,
  projectId: string,
  refresh = false
): Promise<SuperMomoAgentRoutingProfile> {
  const payload = await requestJson<{ ok: true; profile: SuperMomoAgentRoutingProfile }>(endpoint, "/api/super-momo", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "project_routing_profile", projectId, refresh })
  });
  return payload.profile;
}

export async function saveSuperMomoAppRouting(
  endpoint: string,
  agentIds: string[],
  signal?: AbortSignal
): Promise<SuperMomoAppRoutingConfig> {
  const payload = await requestJson<{ ok: true; routing: SuperMomoAppRoutingConfig }>(endpoint, "/api/super-momo", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "app_routing_save", agentIds }),
    signal
  });
  return payload.routing;
}

export async function loadSuperMomoHistory(endpoint: string, options: { cursor?: string; limit?: number; watch?: string[]; scopeKey?: string } = {}, signal?: AbortSignal): Promise<SuperMomoPage> {
  const params = new URLSearchParams({ view: "history", limit: String(options.limit ?? 50) });
  if (options.cursor) params.set("cursor", options.cursor);
  if (options.scopeKey) params.set("scopeKey", options.scopeKey);
  for (const id of options.watch ?? []) params.append("watch", id);
  return requestJson<{ ok: true } & SuperMomoPage>(endpoint, `/api/super-momo?${params.toString()}`, { signal });
}

export async function waitForSuperMomoChange(endpoint: string, cursor: number, signal: AbortSignal, scopeKey = "") {
  type Preview = Pick<SuperMomoRequest, "id" | "streamingText" | "liveSummary">;
  const params = new URLSearchParams({ view: "changes", cursor: String(cursor) });
  if (scopeKey) params.set("scopeKey", scopeKey);
  return requestJson<{ update: { cursor: number; previews: Preview[] } | null }>(
    endpoint, `/api/super-momo?${params.toString()}`, { signal }
  );
}

export async function loadSuperMomoEvents(endpoint: string, afterSeq = 0, signal?: AbortSignal, scopeKey = ""): Promise<SuperMomoEvent[]> {
  const params = new URLSearchParams({ view: "events", afterSeq: String(Math.max(0, afterSeq)) });
  if (scopeKey) params.set("scopeKey", scopeKey);
  return (await requestJson<{ ok: true; events: SuperMomoEvent[] }>(endpoint, `/api/super-momo?${params.toString()}`, { signal })).events;
}

export async function loadSuperMomoProfiles(endpoint: string, signal?: AbortSignal): Promise<SuperMomoProjectProfile[]> {
  return (await requestJson<{ ok: true; profiles: SuperMomoProjectProfile[] }>(endpoint, "/api/super-momo?view=profiles", { signal })).profiles;
}

export async function loadSuperMomoMemory(endpoint: string, signal?: AbortSignal): Promise<SuperMomoMemoryContext> {
  return (await requestJson<{ ok: true; memory: SuperMomoMemoryContext }>(endpoint, "/api/super-momo?view=memory", { signal })).memory;
}

export async function exportSuperMomoScope(endpoint: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
  return (await requestJson<{ ok: true; export: Record<string, unknown> }>(endpoint, "/api/super-momo?view=export", { signal })).export;
}

export interface SuperMomoSubmitWireRequest extends Omit<SuperMomoRequestInput, "scope" | "source"> {
  timezone?: string;
  clientRequestId?: string;
  /** Desktop attachments travel multipart; the server stages and records their refs. */
  files?: File[];
}

export interface SuperMomoSubmitResponse {
  ok: boolean;
  request?: SuperMomoRequest;
  duplicate?: boolean;
  notice?: string;
  error?: string;
  clarification?: import("@molibot/shared/superMomo").SuperMomoClarification;
}

export async function submitSuperMomo(endpoint: string, input: SuperMomoSubmitWireRequest, signal?: AbortSignal): Promise<SuperMomoSubmitResponse> {
  const { files, ...payload } = input;
  if (files?.length) {
    const form = new FormData();
    form.set("payload", JSON.stringify({ action: "submit", ...payload, source: "desktop" }));
    for (const file of files) form.append("files", file);
    return requestJson<SuperMomoSubmitResponse>(endpoint, "/api/super-momo", {
      method: "POST",
      body: form,
      signal
    });
  }
  return requestJson<SuperMomoSubmitResponse>(endpoint, "/api/super-momo", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "submit", ...payload, source: "desktop" }),
    signal
  });
}

export async function stopSuperMomo(endpoint: string, requestId?: string): Promise<SuperMomoSubmitResponse> {
  return requestJson<SuperMomoSubmitResponse>(endpoint, "/api/super-momo", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "stop", requestId })
  });
}

export async function decideSuperMomoApproval(
  endpoint: string,
  input: { requestId?: string; approvalRequestId?: string; decision: "approve" | "reject" }
): Promise<SuperMomoSubmitResponse> {
  return requestJson<SuperMomoSubmitResponse>(endpoint, "/api/super-momo", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "approval", ...input })
  });
}

export async function saveSuperMomoProjectProfile(
  endpoint: string,
  input: { projectId: string; description?: string; aliases?: string[] }
): Promise<SuperMomoProjectProfile> {
  const payload = await requestJson<{ ok: true; profile: SuperMomoProjectProfile }>(endpoint, "/api/super-momo", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "profile_save", ...input })
  });
  return payload.profile;
}

export async function deleteSuperMomoProjectProfile(endpoint: string, projectId: string): Promise<void> {
  await requestJson(endpoint, "/api/super-momo", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "profile_delete", projectId })
  });
}

export async function searchSuperMomo(
  endpoint: string,
  query: Omit<SuperMomoSearchQuery, "scope">,
  signal?: AbortSignal
): Promise<SuperMomoSearchResult> {
  return (await requestJson<{ ok: true; result: SuperMomoSearchResult }>(endpoint, "/api/super-momo", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "search", ...query }),
    signal
  })).result;
}

export async function deleteSuperMomoScope(endpoint: string): Promise<void> {
  await requestJson(endpoint, "/api/super-momo", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "delete_scope" })
  });
}

export async function backupSuperMomo(endpoint: string): Promise<{ file: string }> {
  return (await requestJson<{ ok: true; backup: { file: string } }>(endpoint, "/api/super-momo", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "backup" })
  })).backup;
}

export async function restoreSuperMomo(endpoint: string, file: string): Promise<{ file: string }> {
  return (await requestJson<{ ok: true; backup: { file: string } }>(endpoint, "/api/super-momo", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "restore", file })
  })).backup;
}

export async function loadSuperMomoBackups(endpoint: string, signal?: AbortSignal): Promise<import("@molibot/shared/superMomo").SuperMomoBackupInfo[]> {
  return (await requestJson<{ ok: true; backups: import("@molibot/shared/superMomo").SuperMomoBackupInfo[] }>(endpoint, "/api/super-momo?view=backups", { signal })).backups;
}
