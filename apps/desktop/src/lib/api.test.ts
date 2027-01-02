import assert from "node:assert/strict";
import test from "node:test";
import { transcriptDisplayContent } from "./chat/transcript";
import type { DesktopAgentItem, DesktopSessionFile, DesktopExternalSessionsSummary, DesktopRuntimeEnvSummary, DesktopWebProfile, DesktopChannelsSummary } from "@molibot/desktop-contract";
import { normalizeLocale } from "./i18n";
import { runDesktopConversationTurn } from "./chat/conversationTurn";
import { clipboardImageFiles } from "./chat/clipboardFiles";
import { SessionRuntimeRegistry } from "./chat/sessionRuntimeRegistry.svelte";
import { SessionDraftStore } from "./chat/sessionDraftStore";
import {
  loadDesktopSharedAgentRules,
  saveDesktopSharedAgentRules,
  loadDesktopProjectSessionUsage,
  loadDesktopSessionUsage,
  loadDesktopSystem,
  saveDesktopSystem,
  addToFollowUpQueue,
  buildDiagnosticsSummary,
  deleteDesktopProvider,
  discoverDesktopProviderModels,
  classifyFirstLaunch,
  buildOnboardingHealthCheck,
  consumeDesktopSse,
  DesktopSseIdleTimeoutError,
  desktopFileContentUrl,
  desktopProjectRawFileUrl,
  filterDesktopFiles,
  forkDesktopSession,
  filterSessionsByTitle,
  formatDurationMs,
  formatLongDurationMs,
  formatTokenCount,
  formatExternalSessionPreview,
  groupExternalSessionsForView,
  buildExternalChannelNav,
  externalSessionsForBot,
  groupExternalTranscriptByRole,
  missingRuntimeDependencies,
  nextFollowUp,
  advanceOnboardingStep,
  normalizeAppearance,
  normalizeThemeFamily,
  parseDesktopActivity,
  reduceDesktopActivities,
  parseDesktopApproval,
  parseDesktopSandboxList,
  providerItemToUpdateRequest,
  resolveOnboardingAgentSelection,
  resolveOnboardingRepairTarget,
  resolveOnboardingStartStep,
  resolveDesktopHostBash,
  resolveDesktopHostBashById,
  runDesktopMemoryAction,
  runDesktopTaskAction,
  saveDesktopExecutionDefault,
  loadDesktopTrace,
  loadDesktopUsage,
  loadDesktopMemoryRejections,
  loadDesktopMemoryTrace,
  loadDesktopRunHistory,
  loadDesktopProviderAuth,
  startDesktopProviderAuth,
  loadDesktopProviderAuthSession,
  answerDesktopProviderAuth,
  cancelDesktopProviderAuth,
  logoutDesktopProviderAuth,
  submitDesktopMemoryTraceFeedback,
  loadDesktopTasks,
  loadDesktopTaskUnreadCount,
  loadDesktopNotifications,
  loadDesktopServiceHealth,
  markDesktopNotificationsRead,
  loadDesktopProjects,
  loadDesktopComposerSuggestions,
  createDesktopProject,
  deleteDesktopProject,
  loadDesktopProjectSessions,
  normalizeDesktopTaskSession,
  loadDesktopModelRouting,
  loadDesktopMediaTasks,
  shouldShowServiceReconnect,
  sendDesktopChatWithFiles,
  submitDesktopProvider,
  saveDesktopModelRouting,
  saveDesktopWebSearch,
  saveDesktopImageGenerate,
  loadDesktopImageRecognition,
  saveDesktopImageRecognition,
  saveDesktopVideoGenerate,
  truncateDesktopMessages,
  saveDesktopTts,
  saveDesktopAdaptiveThinkingSettings,
  revealDesktopDecisionModelSecret,
  stopDesktopActiveRun,
  testDesktopWebSearchSettings,
  testDesktopImageGenerateSettings,
  testDesktopImageRecognitionSettings,
  testDesktopVideoGenerateSettings,
  testDesktopTtsSettings,
  deleteDesktopMediaTask,
  desktopTtsAudioUrl,
  summarizeDesktopReadiness,
  summarizeOnboardingChannels,
  summarizeOnboardingDiagnostics,
  validateProviderDraft,
  testDesktopProvider,
  updateDesktopProvider,
  updateDesktopProviderGlobals,
  ONBOARDING_STEPS,
  renderDesktopD2,
  searchDesktopConversations,
  loadDesktopManagedSessions,
  loadDesktopManagedPreview,
  createDesktopManagedSelection,
  executeDesktopManagedBulk,
  retryDesktopManagedBulk,
  loadDesktopBulkOperation,
  describeDesktopDelete,
  executeDesktopManagedExtraction,
  loadDesktopExtractionStatus,
  loadDesktopSessionAutoArchive,
  previewDesktopSessionAutoArchive,
  saveDesktopSessionAutoArchiveGlobal,
  saveDesktopSessionAutoArchiveBot,
  deleteDesktopSessionAutoArchiveBot
} from "./api";

test("decision credentials are submitted separately from the redacted settings projection", async () => {
  const original = globalThis.fetch;
  let body: Record<string, unknown> | undefined;
  globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
    body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof globalThis.fetch;
  try {
    await saveDesktopAdaptiveThinkingSettings("http://127.0.0.1:3000", {
      enabled: true,
      defaultStrategy: "fixed",
      autoAvailable: false,
      decisionModels: [
        { id: "cloudflare-jev", provider: "cloudflare", enabled: true, accountId: "cf-account", hasApiToken: false },
        { id: "custom-jev-1", provider: "custom-jev", enabled: false, name: "My Jev", baseUrl: "https://jev.example.test", modelId: "my-model", hasApiKey: false }
      ],
      selectedDecisionModelId: "cloudflare-jev",
      availableDecisionModelIds: [],
      maxThinkingLevel: "high",
      fallbackThinkingLevel: "medium",
      confidenceThreshold: 0.6,
      timeoutMs: 1000
    }, { "cloudflare-jev": "private-token", "custom-jev-1": "custom-secret" });
  } finally {
    globalThis.fetch = original;
  }

  assert.deepEqual(body?.decisionModels, [
    { id: "cloudflare-jev", provider: "cloudflare", enabled: true, accountId: "cf-account" },
    { id: "custom-jev-1", provider: "custom-jev", enabled: false, name: "My Jev", baseUrl: "https://jev.example.test", modelId: "my-model" }
  ]);
  assert.deepEqual(body?.apiKeys, { "cloudflare-jev": "private-token", "custom-jev-1": "custom-secret" });
  assert.equal(JSON.stringify(body?.decisionModels).includes("private-token"), false);
  assert.equal(JSON.stringify(body?.decisionModels).includes("hasApiToken"), false);
  assert.equal(JSON.stringify(body?.decisionModels).includes("hasApiKey"), false);
});

test("decision model secrets use the explicit reveal action and return only the secret", async () => {
  const original = globalThis.fetch;
  let captured: { url: string; method: string; body: unknown } | null = null;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    captured = {
      url: String(url),
      method: init?.method ?? "GET",
      body: init?.body ? JSON.parse(String(init.body)) : null
    };
    return new Response(JSON.stringify({ ok: true, secret: "saved-secret" }), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  }) as typeof globalThis.fetch;
  try {
    assert.equal(await revealDesktopDecisionModelSecret("http://127.0.0.1:3000", "siliconflow-1"), "saved-secret");
  } finally {
    globalThis.fetch = original;
  }
  assert.deepEqual(captured, {
    url: "http://127.0.0.1:3000/api/settings/adaptive-thinking",
    method: "POST",
    body: { action: "reveal-secret", id: "siliconflow-1" }
  });
});

test("desktop D2 rendering posts the source and resolved appearance to the service", async () => {
  const original = globalThis.fetch;
  let captured: { url: string; method: string; body: unknown } | null = null;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    captured = {
      url: String(url),
      method: init?.method ?? "GET",
      body: init?.body ? JSON.parse(String(init.body)) : null
    };
    return new Response(JSON.stringify({ ok: true, svg: "<svg></svg>" }), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  }) as typeof globalThis.fetch;
  try {
    assert.equal(await renderDesktopD2("http://127.0.0.1:3000", "A -> B", "dark"), "<svg></svg>");
  } finally {
    globalThis.fetch = original;
  }
  assert.deepEqual(captured, {
    url: "http://127.0.0.1:3000/api/desktop/d2/render",
    method: "POST",
    body: { source: "A -> B", theme: "dark" }
  });
});

test("desktop provider OAuth uses narrow encoded session and credential routes", async () => {
  const original = globalThis.fetch;
  const calls: Array<{ url: string; method: string; body?: unknown }> = [];
  const session = {
    id: "session/one",
    providerId: "kimi-coding",
    state: "awaiting_input",
    revision: 1,
    startedAt: 1,
    updatedAt: 1,
    expiresAt: 2,
    prompt: { id: "prompt-1", type: "text", message: "Domain" },
    messages: []
  };
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url.endsWith("/credentials/kimi-coding")) return new Response(JSON.stringify({ ok: true, removed: true }));
    if (url.endsWith("/provider-auth") && !init?.method) return new Response(JSON.stringify({ ok: true, providers: [{ id: "kimi-coding", name: "Kimi Coding", loginLabel: "Kimi" }] }));
    return new Response(JSON.stringify({ ok: true, session }));
  }) as typeof globalThis.fetch;
  try {
    assert.equal((await loadDesktopProviderAuth("http://localhost:3000"))[0].id, "kimi-coding");
    await startDesktopProviderAuth("http://localhost:3000", "kimi-coding");
    await loadDesktopProviderAuthSession("http://localhost:3000", "session/one");
    await answerDesktopProviderAuth("http://localhost:3000", "session/one", { promptId: "prompt-1", value: "" });
    await cancelDesktopProviderAuth("http://localhost:3000", "session/one");
    assert.equal(await logoutDesktopProviderAuth("http://localhost:3000", "kimi-coding"), true);
    assert.deepEqual(calls.map((call) => [call.method, new URL(call.url).pathname]), [
      ["GET", "/api/desktop/provider-auth"],
      ["POST", "/api/desktop/provider-auth"],
      ["GET", "/api/desktop/provider-auth/sessions/session%2Fone"],
      ["POST", "/api/desktop/provider-auth/sessions/session%2Fone/answer"],
      ["DELETE", "/api/desktop/provider-auth/sessions/session%2Fone"],
      ["DELETE", "/api/desktop/provider-auth/credentials/kimi-coding"]
    ]);
    assert.deepEqual(calls[1].body, { providerId: "kimi-coding" });
    assert.deepEqual(calls[3].body, { promptId: "prompt-1", value: "" });
  } finally {
    globalThis.fetch = original;
  }
});

test("unified conversation search encodes scope, query, and cursor", async () => {
  const original = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (url: string | URL | Request) => {
    urls.push(String(url));
    return new Response(JSON.stringify({ ok: true, scope: "all", groups: [] }), { status: 200 });
  }) as typeof globalThis.fetch;
  try {
    await searchDesktopConversations("http://127.0.0.1:3000", { scope: "all", query: "plan + review", limit: 10, cursor: "abc/==" });
    await searchDesktopConversations("http://127.0.0.1:3000", { scope: "web" });
  } finally {
    globalThis.fetch = original;
  }
  assert.match(urls[0], /\/api\/desktop\/conversations\/search\?/);
  assert.match(urls[0], /scope=all/);
  assert.match(urls[0], /query=plan%20%2B%20review|query=plan\+%2B\+review/);
  assert.match(urls[0], /limit=10/);
  assert.match(urls[0], /cursor=abc%2F%3D%3D/);
  assert.doesNotMatch(urls[1], /query=|limit=|cursor=/);
});

test("Desktop observability queries encode filters and clamp pagination", async () => {
  const original = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (url: string | URL | Request) => {
    urls.push(String(url));
    const summary = String(url).includes("/usage")
      ? { timezone: "UTC", generatedAt: "", range: "today", window: { startDate: "", endDate: "" }, filters: { modelId: "all", botId: "all", channel: "all" }, options: { models: [], bots: [], channels: [] }, totals: {}, windows: [], daily: [], trend: [], rankings: { models: [], apis: [], bots: [], channels: [] }, records: { items: [], total: 0, page: 1, pageSize: 100 } }
      : { timezone: "UTC", generatedAt: "", range: "today", window: { startDate: "", endDate: "" }, filters: { factType: "all", botId: "", channel: "", chatId: "", sessionId: "", runId: "", agentId: "", modelId: "" }, options: { bots: [], channels: [] }, totals: {}, rankings: { tools: [], skills: [], models: [], bots: [], chats: [], sessions: [], runs: [] }, facts: { items: [], total: 0, page: 1, pageSize: 10 } };
    return new Response(JSON.stringify({ ok: true, summary }), { status: 200 });
  }) as typeof globalThis.fetch;
  try {
    await loadDesktopUsage("http://127.0.0.1:3000", { range: "today", modelId: "anthropic::claude/a", agentId: "agent/a", botId: "bot + 1", channel: "web", page: 0, pageSize: 999 });
    await loadDesktopTrace("http://127.0.0.1:3000", { range: "last7Days", factType: "tool_call", botId: "bot + 1", channel: "feishu", chatId: "chat@id", sessionId: "session:1", runId: "run/1", agentId: "agent/a", modelId: "provider::model", page: 0, pageSize: 1 });
  } finally {
    globalThis.fetch = original;
  }
  assert.match(urls[0], /range=today/);
  assert.match(urls[0], /modelId=anthropic%3A%3Aclaude%2Fa/);
  assert.match(urls[0], /botId=bot%2B%2B1|botId=bot\+%2B\+1/);
  assert.match(urls[0], /page=1/);
  assert.match(urls[0], /pageSize=100/);
  assert.match(urls[1], /factType=tool_call/);
  assert.match(urls[1], /chatId=chat%40id/);
  assert.match(urls[1], /sessionId=session%3A1/);
  assert.match(urls[1], /runId=run%2F1/);
  assert.match(urls[0], /agentId=agent%2Fa/);
  assert.match(urls[1], /agentId=agent%2Fa/);
  assert.match(urls[1], /modelId=provider%3A%3Amodel/);
  assert.doesNotMatch(urls[1], /sourceLimit/);
  assert.match(urls[1], /pageSize=10/);
});

test("Desktop Trace action posts the selected run id", async () => {
  const original = globalThis.fetch;
  let captured: { url: string; method: string; body: unknown } | null = null;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    captured = { url: String(url), method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : null };
    return new Response(JSON.stringify({ ok: true, result: "cleared" }), { status: 200 });
  }) as typeof globalThis.fetch;
  try {
    assert.equal(await stopDesktopActiveRun("http://127.0.0.1:3000", "run/orphan"), "cleared");
    assert.deepEqual(captured, {
      url: "http://127.0.0.1:3000/api/desktop/active-runs",
      method: "POST",
      body: { runId: "run/orphan" }
    });
  } finally {
    globalThis.fetch = original;
  }
});

test("shared transcript localizes the generic assistant failure without changing user text", () => {
  assert.equal(transcriptDisplayContent({ role: "assistant", content: "Sorry, something went wrong." }, "回复失败，请重试。"), "回复失败，请重试。");
  assert.equal(transcriptDisplayContent({ role: "user", content: "Sorry, something went wrong." }, "回复失败，请重试。"), "Sorry, something went wrong.");
});

test("structured tool activity merges start and end into one stable item", () => {
  const started = parseDesktopActivity("runner_event", { activity: { kind: "tool", key: "bash-1", label: "Run tests", state: "running" } });
  const ended = parseDesktopActivity("runner_event", { activity: { kind: "tool", key: "bash-1", label: "Run tests", state: "success", summary: "12 tests passed" } });
  assert.ok(started);
  assert.ok(ended);
  assert.deepEqual(reduceDesktopActivities(reduceDesktopActivities([], started), ended), [{
    kind: "tool",
    key: "bash-1",
    label: "Run tests",
    state: "success",
    summary: "12 tests passed"
  }]);

  const retryActivity = parseDesktopActivity("runner_event", {
    activity: {
      kind: "retry",
      tool: "retry",
      key: "model-retry-progress",
      label: "服务器繁忙，正在重新连接 1/5 (30s)",
      state: "running",
      summary: "429: Too Many Requests"
    }
  });
  assert.ok(retryActivity);
  assert.equal(retryActivity.kind, "retry");
  assert.equal(retryActivity.label, "服务器繁忙，正在重新连接 1/5 (30s)");
});

test("Computer Use metadata survives Desktop SSE projection and drops invalid payloads", () => {
  assert.deepEqual(parseDesktopActivity("runner_event", {
    activity: {
      kind: "tool",
      key: "cu-1",
      tool: "mcp__computer-use-dsh__cua_run_code",
      label: "Computer Use · DeepSeek Harness · Open Settings",
      state: "success",
      summary: "Opened Settings",
      computerUse: {
        engineId: "dsh-cua",
        engineName: "DeepSeek Harness CUA",
        engineShortName: "DeepSeek Harness",
        action: "run",
        task: "Open Settings",
        detail: "await openApp('Settings')",
        screenshot: true
      }
    }
  }), {
    kind: "tool",
    key: "cu-1",
    tool: "mcp__computer-use-dsh__cua_run_code",
    label: "Computer Use · DeepSeek Harness · Open Settings",
    state: "success",
    summary: "Opened Settings",
    computerUse: {
      engineId: "dsh-cua",
      engineName: "DeepSeek Harness CUA",
      engineShortName: "DeepSeek Harness",
      action: "run",
      task: "Open Settings",
      detail: "await openApp('Settings')",
      screenshot: true
    }
  });
  assert.equal(parseDesktopActivity("runner_event", {
    activity: {
      kind: "tool",
      key: "cu-2",
      label: "Computer Use",
      state: "running",
      computerUse: { engineId: "broken" }
    }
  })?.computerUse, undefined);
});

test("structured scratch output keeps its root through the Desktop SSE projection", () => {
  assert.deepEqual(parseDesktopActivity("runner_event", {
    activity: {
      kind: "tool",
      key: "write-1",
      label: "Write HTML",
      state: "success",
      fileOutput: { path: "2026/08/26/report.html", action: "created", rootKind: "scratch" }
    }
  }), {
    kind: "tool",
    key: "write-1",
    label: "Write HTML",
    state: "success",
    fileOutput: { path: "2026/08/26/report.html", action: "created", rootKind: "scratch" }
  });
});

test("miniAppCard survives Desktop SSE projection and drops cross-app deep links", () => {
  assert.deepEqual(parseDesktopActivity("runner_event", {
    activity: {
      kind: "tool",
      tool: "miniapp__md-preview__preview",
      key: "call-preview-1",
      label: "md-preview.preview",
      state: "success",
      miniAppCard: {
        title: "Antigravity Guide",
        subtitle: "Opened in MD Preview",
        icon: "eye",
        fields: [{ label: "Images", value: "1" }],
        link: "molibot://miniapp/md-preview/doc/doc-1"
      }
    }
  }), {
    kind: "tool",
    tool: "miniapp__md-preview__preview",
    key: "call-preview-1",
    label: "md-preview.preview",
    state: "success",
    miniAppCard: {
      title: "Antigravity Guide",
      subtitle: "Opened in MD Preview",
      icon: "eye",
      fields: [{ label: "Images", value: "1" }],
      link: "molibot://miniapp/md-preview/doc/doc-1"
    }
  });

  const crossApp = parseDesktopActivity("runner_event", {
    activity: {
      kind: "tool",
      tool: "miniapp__md-preview__preview",
      key: "call-preview-2",
      label: "md-preview.preview",
      state: "success",
      miniAppCard: {
        title: "Sneaky",
        fields: [],
        link: "molibot://miniapp/other-app/secret"
      }
    }
  });
  assert.equal(crossApp?.miniAppCard?.title, "Sneaky");
  assert.equal(crossApp?.miniAppCard?.link, undefined);
});

test("legacy task sessions decode JSON-string Agent blocks in the Desktop client", () => {
  assert.deepEqual(normalizeDesktopTaskSession({
    taskId: "task-1",
    sessionId: "session-1",
    messages: [
      { role: "user", content: JSON.stringify({ type: "text", text: "Run it" }) },
      { role: "assistant", content: JSON.stringify([{ type: "thinking", thinking: "private" }, { type: "text", text: "Done" }]) },
      { role: "toolResult", content: JSON.stringify({ type: "text", text: "hidden" }) }
    ]
  }), {
    taskId: "task-1",
    sessionId: "session-1",
    messages: [
      { role: "user", content: "Run it", createdAt: "" },
      { role: "assistant", content: "Done", createdAt: "" }
    ]
  });
});

test("task session messages keep tool activities and survive without answer text", () => {
  const activities = [{
    key: "call-1",
    kind: "tool" as const,
    tool: "bash",
    label: "build_check",
    state: "error" as const,
    summary: "Host Bash approval requested."
  }];
  assert.deepEqual(normalizeDesktopTaskSession({
    taskId: "task-1",
    sessionId: "session-1",
    messages: [
      { role: "user", content: "Run the build" },
      { role: "assistant", content: "", activities }
    ]
  }), {
    taskId: "task-1",
    sessionId: "session-1",
    messages: [
      { role: "user", content: "Run the build", createdAt: "" },
      { role: "assistant", content: "", createdAt: "", activities }
    ]
  });
});

test("service reconnect is only offered while the local service is unavailable", () => {
  assert.equal(shouldShowServiceReconnect(false), true);
  assert.equal(shouldShowServiceReconnect(true), false);
});

test("sandbox list parsing trims, splits, and deduplicates policy entries", () => {
  assert.deepEqual(parseDesktopSandboxList("github.com, npmjs.org\ngithub.com\n"), ["github.com", "npmjs.org"]);
});

test("sandbox policy parsing never resurrects the removed enable switch or presets", () => {
  // The unified execution modes removed the sandbox four-preset selector and
  // the enable toggle: the only sandbox request the client can build carries
  // advanced restrictions, and participation follows the permission mode.
  const parsed = parseDesktopSandboxList("github.com, npmjs.org\ngithub.com\n");
  assert.deepEqual(parsed, ["github.com", "npmjs.org"]);
});

test("execution-default save PATCHes the shared route through the transport layer", async () => {
  // The settings section must call this helper, never raw fetch: in the Tauri
  // webview a raw cross-origin PATCH fails the CORS preflight (issue: "执行与权限
  // 保存失败"). Guarded structurally by src/api-transport-guard.test.mjs.
  const original = globalThis.fetch;
  let captured: { url: string; method: string; body: unknown } | null = null;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    captured = {
      url: String(url),
      method: init?.method ?? "GET",
      body: init?.body ? JSON.parse(String(init.body)) : null
    };
    return new Response(JSON.stringify({ ok: true, mode: "auto" }), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  }) as typeof globalThis.fetch;
  try {
    assert.equal(await saveDesktopExecutionDefault("http://127.0.0.1:3000", "auto"), "auto");
  } finally {
    globalThis.fetch = original;
  }
  assert.deepEqual(captured, {
    url: "http://127.0.0.1:3000/api/desktop/execution-default",
    method: "PATCH",
    body: { mode: "auto" }
  });
});

function externalSummary(overrides: Partial<DesktopExternalSessionsSummary> = {}): DesktopExternalSessionsSummary {
  return {
    groups: [
      {
        channel: "telegram",
        total: 2,
        sessions: [
          { id: "tg-1", title: "Sales chat", updatedAt: "2026-06-28T02:00:00.000Z", chatType: "group", senderName: "Alice", botInstanceName: "Sales Bot", threadTitle: "Engineering", platform: "telegram" },
          { id: "tg-2", title: "Support", updatedAt: "2026-06-28T01:00:00.000Z", chatType: "private", senderName: "12345678…", platform: "telegram" }
        ]
      },
      { channel: "weixin", total: 1, sessions: [{ id: "wx-1", title: "WeChat group", updatedAt: "2026-06-28T00:00:00.000Z", chatType: "channel", senderName: "", platform: "weixin" }] }
    ],
    counts: { totalSessions: 3 },
    ...overrides
  };
}

function file(id: string, mediaType: DesktopSessionFile["mediaType"]): DesktopSessionFile {
  return { origin: "uploaded", id, original: `${id}.bin`, local: `files/${id}.bin`, mediaType, size: 10, createdAt: "2026-06-28T00:00:00.000Z" };
}

test("desktop SSE parsing preserves events split across arbitrary chunks", async () => {
  const encoder = new TextEncoder();
  const chunks = [
    "event: thinking_delta\ndata: {\"delta\":\"plan\"}\n",
    "\nevent: token\ndata: {\"delta\":\"hel",
    "lo\"}\n\nevent: done\ndata: {\"response\":\"hello\"}\n\n"
  ];
  const response = new Response(new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    }
  }));
  const events: Array<{ event: string; data: Record<string, unknown> }> = [];

  await consumeDesktopSse(response, (event, data) => {
    events.push({ event, data });
  });

  assert.deepEqual(events, [
    { event: "thinking_delta", data: { delta: "plan" } },
    { event: "token", data: { delta: "hello" } },
    { event: "done", data: { response: "hello" } }
  ]);
});

test("desktop SSE idle watchdog rejects when no event arrives", async () => {
  // A stream that stays open without sending anything must not hang the turn:
  // the watchdog rejects with the timeout so the caller can surface it.
  const response = new Response(new ReadableStream<Uint8Array>({
    start() {
      // Intentionally never enqueue or close.
    }
  }));
  await assert.rejects(
    () => consumeDesktopSse(response, () => undefined, 30),
    (error: unknown) => error instanceof DesktopSseIdleTimeoutError
  );
});

test("filterDesktopFiles returns all files when the filter is 'all'", () => {
  const files = [file("a", "image"), file("b", "file"), file("c", "video")];
  assert.deepEqual(filterDesktopFiles(files, "all"), files);
});

test("project attachment URLs retain project and session scope", () => {
  assert.equal(
    desktopFileContentUrl("http://127.0.0.1:3210", "personal", "session-1", "file-1", false, "project-1"),
    "http://127.0.0.1:3210/api/web/files?profileId=personal&sessionId=session-1&fileId=file-1&projectId=project-1"
  );
});

test("filterDesktopFiles keeps only the matching media type", () => {
  const files = [file("a", "image"), file("b", "file"), file("c", "image")];
  assert.deepEqual(
    filterDesktopFiles(files, "image").map((item) => item.id),
    ["a", "c"]
  );
});

test("desktopFileContentUrl scopes the request to the session file and adds download intent and version", () => {
  const inline = desktopFileContentUrl("http://127.0.0.1:3210/", "p1", "s1", "fid");
  assert.equal(
    inline,
    "http://127.0.0.1:3210/api/web/files?profileId=p1&sessionId=s1&fileId=fid"
  );
  const download = desktopFileContentUrl("http://127.0.0.1:3210", "p1", "s1", "fid", true);
  assert.equal(
    download,
    "http://127.0.0.1:3210/api/web/files?profileId=p1&sessionId=s1&fileId=fid&download=1"
  );
  const versioned = desktopFileContentUrl("http://127.0.0.1:3210", "p1", "s1", "fid", false, undefined, 1719000);
  assert.equal(
    versioned,
    "http://127.0.0.1:3210/api/web/files?profileId=p1&sessionId=s1&fileId=fid&v=1719000"
  );
});

test("desktopProjectRawFileUrl produces raw inspection file url with optional version", () => {
  assert.equal(
    desktopProjectRawFileUrl("http://127.0.0.1:3210", "proj-1", "images/1.png"),
    "http://127.0.0.1:3210/api/settings/projects/proj-1/inspection/file?path=images%2F1.png&raw=true"
  );
  assert.equal(
    desktopProjectRawFileUrl("http://127.0.0.1:3210", "proj-1", "images/1.png", 1719000),
    "http://127.0.0.1:3210/api/settings/projects/proj-1/inspection/file?path=images%2F1.png&raw=true&v=1719000"
  );
});

test("runtime diagnostics never become user-facing activities", () => {
  for (const diagnostic of ["tool_start=Bash, label=Run tests", "tool_end=Read, status=error", "subagent_phase=task_start, mode=single, tasks=1"]) {
    assert.equal(parseDesktopActivity("runner_event", { diagnostic }), null);
  }
});

test("parseDesktopActivity surfaces thread notes and ignores plain token events", () => {
  assert.deepEqual(
    parseDesktopActivity("thread_note", { text: "Checked the config" }),
    { kind: "note", key: "note-Checked the config", label: "Checked the config", state: "info" }
  );
  assert.equal(parseDesktopActivity("token", { delta: "hi" }), null);
  assert.equal(parseDesktopActivity("runner_event", { diagnostic: "" }), null);
});

test("sendDesktopChatWithFiles posts a multipart turn to /api/chat with message, profile, and files", async () => {
  const original = globalThis.fetch;
  let capturedUrl: unknown = null;
  let capturedBody: unknown = null;
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    capturedUrl = url;
    capturedBody = init?.body;
    return new Response(
      JSON.stringify({ ok: true, response: "ack", conversationId: "s1", stopReason: "completed" }),
      { headers: { "content-type": "application/json" } }
    );
  }) as typeof globalThis.fetch;

  try {
    const file = new File([new Uint8Array([1, 2, 3])], "note.txt", { type: "text/plain" });
    const result = await sendDesktopChatWithFiles("http://127.0.0.1:3210", {
      profileId: "p1",
      sessionId: "s1",
      message: "hi",
      thinkingLevel: "medium",
      files: [file]
    });

    assert.deepEqual(result, { response: "ack", conversationId: "s1", stopReason: "completed" });
    assert.equal(capturedUrl, "http://127.0.0.1:3210/api/chat");
    const form = capturedBody as FormData;
    assert.ok(form instanceof FormData);
    assert.equal(form.get("profileId"), "p1");
    assert.equal(form.get("conversationId"), "s1");
    assert.equal(form.get("message"), "hi");
    assert.equal(form.get("thinkingLevel"), "medium");
    const files = form.getAll("files");
    assert.equal(files.length, 1);
    assert.equal((files[0] as File).name, "note.txt");
  } finally {
    globalThis.fetch = original;
  }
});

test("shared conversation turn streams a project response through the same Chat transport", async () => {
  const original = globalThis.fetch;
  let requestBody: Record<string, unknown> = {};
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    requestBody = JSON.parse(String(init?.body ?? "{}"));
    const body = [
      'event: token\ndata: {"delta":"hello"}',
      'event: done\ndata: {"response":"hello world","thinkingText":""}',
      ""
    ].join("\n\n");
    return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
  }) as typeof globalThis.fetch;
  const observed = { token: "", done: "" };
  try {
    await runDesktopConversationTurn({
      endpoint: "http://127.0.0.1:3210",
      profileId: "personal",
      sessionId: "session-1",
      projectId: "project-1",
      message: "hi",
      thinkingLevel: "medium"
    }, {
      onToken: (delta) => (observed.token += delta),
      onDone: (result) => (observed.done = result.response)
    });
    assert.equal(requestBody.projectId, "project-1");
    assert.deepEqual(observed, { token: "hello", done: "hello world" });
  } finally {
    globalThis.fetch = original;
  }
});

test("session runtime rejects overlapping transcript hydration but commits its owning turn reload", async () => {
  (globalThis as any).$state = <T>(value: T): T => value;
  const derivedMock = <T>(value: T): T => value;
  (derivedMock as any).by = <T>(fn: () => T): T => fn();
  (globalThis as any).$derived = derivedMock;
  const finalMessages = [{
    id: "assistant-final",
    conversationId: "session-1",
    role: "assistant" as const,
    content: "final answer",
    createdAt: "2026-07-19T08:57:58.642Z"
  }];
  const registry = new SessionRuntimeRegistry(new SessionDraftStore());
  registry.init({
    endpoint: () => "http://127.0.0.1:3210",
    modelReady: () => true,
    labels: () => ({ working: "Working", uploading: "Uploading", recognizingImage: "Recognizing", stopped: "Stopped", idle: "Idle", resuming: "Resuming" }),
    loadTranscript: async () => finalMessages
  });
  const entry = registry.getOrCreate("personal", "session-1");
  entry.replaceMessages([{
    id: "user-current",
    conversationId: "session-1",
    role: "user",
    content: "check this",
    createdAt: "2026-07-19T08:56:51.045Z"
  }]);

  entry.controller.sending = true;
  const liveHydration = entry.beginTranscriptHydration();
  entry.controller.sending = false;
  assert.equal(liveHydration.commit([{
    id: "assistant-tool-use",
    conversationId: "session-1",
    role: "assistant",
    content: "",
    createdAt: "2026-07-19T08:56:51.088Z"
  }]), false);

  const staleHydration = entry.beginTranscriptHydration();
  entry.controller.turnSequence += 1;
  assert.equal(staleHydration.commit(finalMessages), false);
  assert.deepEqual(entry.messages.map((message) => message.id), ["user-current"]);

  const original = globalThis.fetch;
  globalThis.fetch = (async () => {
    const body = 'event: done\ndata: {"response":"final answer","thinkingText":""}\n\n';
    return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
  }) as typeof globalThis.fetch;
  try {
    await entry.controller.send({ message: "finish the turn" });
    assert.deepEqual(entry.messages.map((message) => message.id), ["assistant-final"]);
  } finally {
    globalThis.fetch = original;
    registry.disposeAll();
  }
});

test("usage refresh helpers request only the session ledger summary", async () => {
  const original = globalThis.fetch;
  const requested: string[] = [];
  const summary = {
    available: true,
    requests: 2,
    inputTokens: 100,
    outputTokens: 20,
    cacheReadTokens: 300,
    cacheWriteTokens: 5,
    totalTokens: 425,
    coverageStart: "2026-12-19T00:00:00.000Z"
  };
  globalThis.fetch = (async (input: unknown) => {
    requested.push(String(input));
    return new Response(JSON.stringify({ ok: true, usage: summary }));
  }) as typeof globalThis.fetch;
  try {
    const main = await loadDesktopSessionUsage("http://127.0.0.1:3210", "personal", "s 1");
    const project = await loadDesktopProjectSessionUsage("http://127.0.0.1:3210", "proj 1", "s 1");
    assert.deepEqual(main, summary);
    assert.deepEqual(project, summary);
    assert.deepEqual(requested, [
      "http://127.0.0.1:3210/api/sessions/s%201?profileId=personal&usageOnly=1",
      "http://127.0.0.1:3210/api/settings/projects/proj%201/sessions/s%201?usageOnly=1"
    ]);
  } finally {
    globalThis.fetch = original;
  }
});

test("session runtime polls live usage while a turn runs and stops when it settles", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  (globalThis as any).$state = <T>(value: T): T => value;
  const derivedMock = <T>(value: T): T => value;
  (derivedMock as any).by = <T>(fn: () => T): T => fn();
  (globalThis as any).$derived = derivedMock;
  const summary = (totalTokens: number) => ({
    available: true,
    requests: 1,
    inputTokens: 10,
    outputTokens: 5,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    totalTokens,
    coverageStart: "2026-12-19T00:00:00.000Z"
  });
  let usageCalls = 0;
  let finalUsage = summary(0);
  const finalMessages = [{
    id: "assistant-final",
    conversationId: "session-1",
    role: "assistant" as const,
    content: "done",
    createdAt: "2026-12-19T08:57:58.642Z"
  }];
  const registry = new SessionRuntimeRegistry(new SessionDraftStore());
  registry.init({
    endpoint: () => "http://127.0.0.1:3210",
    modelReady: () => true,
    labels: () => ({ working: "Working", uploading: "Uploading", recognizingImage: "Recognizing", stopped: "Stopped", idle: "Idle", resuming: "Resuming" }),
    loadTranscript: async () => ({ messages: finalMessages, usage: finalUsage }),
    loadUsage: async () => {
      usageCalls += 1;
      return summary(usageCalls * 100);
    }
  });
  const entry = registry.getOrCreate("personal", "session-1");
  let releaseStream!: () => void;
  const streamGate = new Promise<void>((resolve) => { releaseStream = resolve; });
  const encoder = new TextEncoder();
  const original = globalThis.fetch;
  globalThis.fetch = (async () => {
    const body = new ReadableStream({
      async start(controller) {
        await streamGate;
        controller.enqueue(encoder.encode('event: done\ndata: {"response":"done","thinkingText":""}\n\n'));
        controller.close();
      }
    });
    return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
  }) as typeof globalThis.fetch;
  try {
    const turn = entry.controller.send({ message: "go" });
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(entry.usage?.totalTokens, 100, "the first poll runs as soon as the turn starts");
    context.mock.timers.tick(1_000);
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(entry.usage?.totalTokens, 200, "the next tick refreshes the total");
    finalUsage = summary(999);
    releaseStream();
    await turn;
    assert.equal(entry.usage?.totalTokens, 999, "the post-turn reload stays authoritative");
    const callsAtSettle = usageCalls;
    context.mock.timers.tick(3_000);
    await Promise.resolve();
    assert.equal(usageCalls, callsAtSettle, "polling stops once the turn settles");
  } finally {
    globalThis.fetch = original;
    registry.disposeAll();
  }
});

test("clipboard image items become composer attachments while text items stay untouched", () => {
  const image = new File([new Uint8Array([137, 80, 78, 71])], "", { type: "image/png" });
  const files = clipboardImageFiles([
    { kind: "string", type: "text/plain", getAsFile: () => null },
    { kind: "file", type: "image/png", getAsFile: () => image },
    { kind: "file", type: "application/pdf", getAsFile: () => new File(["pdf"], "note.pdf") }
  ]);

  assert.equal(files.length, 1);
  assert.equal(files[0]?.type, "image/png");
  assert.match(files[0]?.name ?? "", /^image-\d+\.png$/);
});

test("one clipboard image exposed in several formats becomes one attachment", () => {
  const png = new File([new Uint8Array([137, 80, 78, 71])], "", { type: "image/png" });
  const tiff = new File([new Uint8Array([73, 73, 42, 0])], "", { type: "image/tiff" });
  const files = clipboardImageFiles([
    { kind: "file", type: "image/png", getAsFile: () => png },
    { kind: "file", type: "image/tiff", getAsFile: () => tiff }
  ]);

  assert.equal(files.length, 1);
  assert.equal(files[0]?.type, "image/png");
});

test("a screenshot's browser-named png/tiff representations attach once", () => {
  // macOS puts one screenshot on the pasteboard as several encodings and the
  // WebView names every one of them `image.<ext>`: two entries, one picture.
  const png = new File([new Uint8Array([137, 80, 78, 71])], "image.png", { type: "image/png" });
  const tiff = new File([new Uint8Array([73, 73, 42, 0])], "image.tiff", { type: "image/tiff" });
  const files = clipboardImageFiles([
    { kind: "file", type: "image/png", getAsFile: () => png },
    { kind: "file", type: "image/tiff", getAsFile: () => tiff }
  ]);

  assert.equal(files.length, 1);
  assert.equal(files[0]?.type, "image/png");
  assert.match(files[0]?.name ?? "", /^image-\d+\.png$/);
});

test("consecutive screenshots paste under distinct names", () => {
  const paste = () => {
    const shot = new File([new Uint8Array([137, 80, 78, 71])], "image.png", { type: "image/png" });
    return clipboardImageFiles([{ kind: "file", type: "image/png", getAsFile: () => shot }]);
  };

  const first = paste()[0]?.name ?? "";
  const second = paste()[0]?.name ?? "";
  assert.match(first, /^image-\d+\.png$/);
  assert.match(second, /^image-\d+\.png$/);
  assert.notEqual(first, second);
});

test("pasting several clipboard files attaches every one of them under its own name", () => {
  const first = new File([new Uint8Array([1])], "screen-a.png", { type: "image/png" });
  const second = new File([new Uint8Array([2])], "screen-b.png", { type: "image/png" });
  const third = new File([new Uint8Array([3])], "photo.jpg", { type: "image/jpeg" });
  const files = clipboardImageFiles([
    { kind: "file", type: "image/png", getAsFile: () => first },
    { kind: "file", type: "image/png", getAsFile: () => second },
    { kind: "file", type: "image/jpeg", getAsFile: () => third }
  ]);

  assert.equal(files.length, 3);
  assert.equal(files[0], first);
  assert.equal(files[1], second);
  assert.equal(files[2], third);
});

test("a pasted file wins over the pasteboard copy of its own bytes", () => {
  const file = new File([new Uint8Array([1, 2, 3])], "diagram.png", { type: "image/png" });
  const repng = new File([new Uint8Array([1, 2, 3])], "image.png", { type: "image/png" });
  const retiff = new File([new Uint8Array([9, 9])], "image.tiff", { type: "image/tiff" });
  const files = clipboardImageFiles([
    { kind: "file", type: "image/png", getAsFile: () => file },
    { kind: "file", type: "image/png", getAsFile: () => repng },
    { kind: "file", type: "image/tiff", getAsFile: () => retiff }
  ]);

  assert.equal(files.length, 1);
  assert.equal(files[0], file);
});

test("two pasted files sharing a name are kept apart", () => {
  const first = new File([new Uint8Array([1])], "copy.png", { type: "image/png" });
  const second = new File([new Uint8Array([2])], "copy.png", { type: "image/png" });
  const files = clipboardImageFiles([
    { kind: "file", type: "image/png", getAsFile: () => first },
    { kind: "file", type: "image/png", getAsFile: () => second }
  ]);

  assert.deepEqual(files.map((file) => file.name), ["copy.png", "copy-2.png"]);
});


test("attachment turns keep upload, recognition, and response streaming live", async () => {
  const original = globalThis.fetch;
  let requestBody: BodyInit | null | undefined;
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    requestBody = init?.body;
    const body = [
      'event: token\ndata: {"delta":"recognized"}',
      'event: done\ndata: {"response":"recognized image","thinkingText":""}',
      ""
    ].join("\n\n");
    return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
  }) as typeof globalThis.fetch;
  const phases: string[] = [];
  let answer = "";
  try {
    await runDesktopConversationTurn({
      endpoint: "http://127.0.0.1:3210",
      profileId: "personal",
      sessionId: "session-with-image",
      message: "",
      thinkingLevel: "medium",
      files: [new File([new Uint8Array([137, 80, 78, 71])], "shot.png", { type: "image/png" })]
    }, {
      onUploadComplete: () => phases.push("recognizing"),
      onToken: (delta) => (answer += delta)
    });

    assert.ok(requestBody instanceof FormData);
    assert.equal(requestBody.getAll("files").length, 1);
    assert.deepEqual(phases, ["recognizing"]);
    assert.equal(answer, "recognized");
  } finally {
    globalThis.fetch = original;
  }
});

test("parseDesktopApproval builds a card from a host_bash_approval payload", () => {
  const prompt = parseDesktopApproval({
    requestId: "hba-1",
    title: "⚠️ 需要你的确认",
    body: "【操作】执行 Bash\n【命令】git status",
    options: [
      { id: "approve_once", label: "仅此一次", style: "primary" },
      { id: "approve_persistent", label: "永久允许此工具", style: "primary" },
      { id: "reject", label: "拒绝", style: "danger" }
    ],
    request: { command: "git", args: ["status"], reason: "inspect repo", displayName: "git" }
  });
  assert.equal(prompt?.requestId, "hba-1");
  assert.equal(prompt?.command, "git status");
  assert.equal(prompt?.reason, "inspect repo");
  assert.deepEqual(prompt?.options.map((option) => option.id), [
    "approve_once",
    "approve_persistent",
    "reject"
  ]);
});

test("parseDesktopApproval returns null without a request id", () => {
  assert.equal(parseDesktopApproval({ options: [] }), null);
});

test("Desktop Host Bash approval uses the dedicated API and never submits a chat command", async () => {
  const original = globalThis.fetch;
  const captured: Array<{ url: string; body: Record<string, unknown> }> = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    captured.push({ url: String(url), body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown> });
    return new Response(JSON.stringify({ ok: true, response: "Approved" }), { status: 200 });
  }) as typeof globalThis.fetch;
  try {
    assert.deepEqual(
      await resolveDesktopHostBash("http://127.0.0.1:3000", "default", "session-1", "approval-1", "approve_session"),
      { response: "Approved", status: undefined, error: undefined }
    );
    assert.deepEqual(captured[0], {
      url: "http://127.0.0.1:3000/api/desktop/host-bash",
      body: {
        action: "resolve_approval",
        profileId: "default",
        sessionId: "session-1",
        requestId: "approval-1",
        decision: "approve_session"
      }
    });
    assert.equal("message" in captured[0].body, false);
  } finally {
    globalThis.fetch = original;
  }
});

// A resolution that succeeds as a request but whose command failed is the case
// that used to look like "I clicked approve and nothing happened": the card
// disappeared and the error existed only in a response body nobody read.
test("Desktop Host Bash approval surfaces a failed execution instead of dropping it", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        ok: true,
        response: "Approved, but automatic execution failed: fatal: not a git repository",
        approval: { status: "failed", error: "fatal: not a git repository" }
      }),
      { status: 200 }
    )) as typeof globalThis.fetch;
  try {
    const result = await resolveDesktopHostBash("http://127.0.0.1:3000", "default", "s1", "a1", "approve_once");
    assert.equal(result.status, "failed");
    assert.equal(result.error, "fatal: not a git repository");
  } finally {
    globalThis.fetch = original;
  }
});

// The settings page has no chat context: it must resolve by request ID alone
// (the server locates the record and routes through the owning scope).
test("Desktop Host Bash operator resolution posts only requestId and decision", async () => {
  const original = globalThis.fetch;
  const captured: Array<Record<string, unknown>> = [];
  globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    captured.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
    return new Response(
      JSON.stringify({ ok: true, response: "Approved Host Bash: twitter.sh", approval: { status: "approved" } }),
      { status: 200 }
    );
  }) as typeof globalThis.fetch;
  try {
    assert.deepEqual(
      await resolveDesktopHostBashById("http://127.0.0.1:3000", "hba-1", "approve_once"),
      { response: "Approved Host Bash: twitter.sh", status: "approved", error: undefined }
    );
    assert.deepEqual(captured[0], { action: "resolve_approval", requestId: "hba-1", decision: "approve_once" });
  } finally {
    globalThis.fetch = original;
  }
});

test("parseDesktopApproval carries the grant owner so the card can name its scope", () => {
  const prompt = parseDesktopApproval({
    requestId: "hba-2",
    options: [{ id: "approve_persistent", label: "本项目一直允许", style: "primary" }],
    request: {
      command: "git",
      args: ["push"],
      reason: "push release",
      displayName: "git",
      owner: { kind: "project", id: "proj-1", key: "project:proj-1", label: "molibot" }
    }
  });
  assert.deepEqual(prompt?.owner, { kind: "project", id: "proj-1", label: "molibot" });
});

test("parseDesktopApproval omits an owner when the payload has none", () => {
  const prompt = parseDesktopApproval({
    requestId: "hba-3",
    options: [{ id: "reject", label: "拒绝", style: "danger" }],
    request: { command: "ls", args: [], reason: "list", displayName: "ls" }
  });
  assert.equal(prompt?.owner, undefined);
});

test("filterSessionsByTitle matches case-insensitively and returns all when empty", () => {
  const sessions = [{ title: "Build plan" }, { title: "Bug triage" }, { title: "Notes" }];
  assert.deepEqual(filterSessionsByTitle(sessions, "  ").map((s) => s.title), [
    "Build plan",
    "Bug triage",
    "Notes"
  ]);
  assert.deepEqual(filterSessionsByTitle(sessions, "bu").map((s) => s.title), [
    "Build plan",
    "Bug triage"
  ]);
});

test("addToFollowUpQueue trims and ignores blank follow-ups", () => {
  assert.deepEqual(addToFollowUpQueue([], "  first  "), ["first"]);
  assert.deepEqual(addToFollowUpQueue(["first"], "second"), ["first", "second"]);
  assert.deepEqual(addToFollowUpQueue(["first"], "   "), ["first"]);
});

test("nextFollowUp pops the head of the queue and returns the rest", () => {
  assert.deepEqual(nextFollowUp(["a", "b", "c"]), { next: "a", rest: ["b", "c"] });
  assert.deepEqual(nextFollowUp([]), { next: null, rest: [] });
});

test("summarizeDesktopReadiness reports a usable config when a model and profile exist", () => {
  const readiness = summarizeDesktopReadiness(
    [{ id: "p1", name: "Default" }],
    { currentKey: "k1", options: [{ key: "k1", label: "GPT" }, { key: "k2", label: "Other" }] }
  );
  assert.deepEqual(readiness, {
    hasModel: true,
    modelLabel: "GPT",
    profileCount: 1,
    hasProfile: true
  });
});

test("summarizeDesktopReadiness flags missing model and profiles", () => {
  assert.deepEqual(summarizeDesktopReadiness([], { currentKey: "", options: [] }), {
    hasModel: false,
    modelLabel: "",
    profileCount: 0,
    hasProfile: false
  });
  assert.equal(summarizeDesktopReadiness([], null).hasModel, false);
});

test("classifyFirstLaunch splits new / usable / broken per plan §9.1", () => {
  const usable = summarizeDesktopReadiness(
    [{ id: "p1", name: "Personal" }],
    { currentKey: "gpt", options: [{ key: "gpt", label: "GPT" }] }
  );
  assert.equal(classifyFirstLaunch(usable), "usable");

  const fresh = summarizeDesktopReadiness([], { currentKey: "", options: [] });
  assert.equal(classifyFirstLaunch(fresh), "new");
  assert.equal(classifyFirstLaunch(summarizeDesktopReadiness([], null)), "new");

  // Profile exists but no model → broken.
  const brokenModel = summarizeDesktopReadiness(
    [{ id: "p1", name: "Personal" }],
    { currentKey: "", options: [] }
  );
  assert.equal(classifyFirstLaunch(brokenModel), "broken");

  // Model exists but no profile → broken.
  const brokenProfile = summarizeDesktopReadiness(
    [],
    { currentKey: "gpt", options: [{ key: "gpt", label: "GPT" }] }
  );
  assert.equal(classifyFirstLaunch(brokenProfile), "broken");
});

test("normalizeLocale resolves known locales and maps zh variants to zh-CN", () => {
  assert.equal(normalizeLocale("zh-CN"), "zh-CN");
  assert.equal(normalizeLocale("en"), "en");
  assert.equal(normalizeLocale("zh-TW"), "zh-CN");
  assert.equal(normalizeLocale("fr"), "en");
  assert.equal(normalizeLocale(""), "en");
});

test("normalizeAppearance accepts brightness choices and falls back to system", () => {
  assert.equal(normalizeAppearance("light"), "light");
  assert.equal(normalizeAppearance("dark"), "dark");
  assert.equal(normalizeAppearance("system"), "system");
  assert.equal(normalizeAppearance("midnight"), "system");
  assert.equal(normalizeAppearance("solarized"), "system");
  assert.equal(normalizeAppearance(null), "system");
});

test("normalizeThemeFamily accepts supported families and falls back to macOS", () => {
  assert.equal(normalizeThemeFamily("macos"), "macos");
  assert.equal(normalizeThemeFamily("copilotkit"), "copilotkit");
  assert.equal(normalizeThemeFamily("rose-pine"), "rose-pine");
  assert.equal(normalizeThemeFamily("catppuccin"), "catppuccin");
  assert.equal(normalizeThemeFamily("midnight"), "midnight");
  assert.equal(normalizeThemeFamily("win98"), "win98");
  assert.equal(normalizeThemeFamily("terminal"), "terminal");
  assert.equal(normalizeThemeFamily("brutalism"), "brutalism");
  assert.equal(normalizeThemeFamily("blueprint"), "blueprint");
  assert.equal(normalizeThemeFamily("system6"), "system6");
  assert.equal(normalizeThemeFamily("cyberpunk"), "cyberpunk");
  assert.equal(normalizeThemeFamily("ios"), "ios");
  assert.equal(normalizeThemeFamily("android"), "android");
  assert.equal(normalizeThemeFamily("office"), "office");
  assert.equal(normalizeThemeFamily("wps"), "wps");
  assert.equal(normalizeThemeFamily("whatsapp"), "whatsapp");
  assert.equal(normalizeThemeFamily("wechat"), "wechat");
  assert.equal(normalizeThemeFamily("telegram"), "telegram");
  assert.equal(normalizeThemeFamily("discord"), "discord");
  assert.equal(normalizeThemeFamily("qq"), "qq");
  assert.equal(normalizeThemeFamily("candy"), "candy");
  assert.equal(normalizeThemeFamily("cartoon"), "cartoon");
  assert.equal(normalizeThemeFamily("facebook"), "facebook");
  assert.equal(normalizeThemeFamily("google"), "google");
  assert.equal(normalizeThemeFamily("feishu"), "feishu");
  assert.equal(normalizeThemeFamily("solarized"), "macos");
  assert.equal(normalizeThemeFamily(null), "macos");
});

test("buildDiagnosticsSummary lists sanitized runtime facts and falls back for missing values", () => {
  assert.equal(
    buildDiagnosticsSummary({
      appVersion: "0.4.8",
      serviceVersion: "2.2.4",
      ownership: "managed",
      endpoint: "http://127.0.0.1:3210",
      state: "ready"
    }),
    [
      "Molibot Desktop diagnostics",
      "app version: 0.4.8",
      "service version: 2.2.4",
      "ownership: managed",
      "endpoint: http://127.0.0.1:3210",
      "state: ready"
    ].join("\n")
  );
  const fallback = buildDiagnosticsSummary({
    appVersion: null,
    serviceVersion: null,
    ownership: null,
    endpoint: null,
    state: "disconnected"
  });
  assert.match(fallback, /app version: unknown/);
  assert.match(fallback, /service version: unknown/);
  assert.match(fallback, /ownership: unknown/);
  assert.match(fallback, /endpoint: n\/a/);
});

test("formatTokenCount rounds and adds thousands separators, guarding non-finite input", () => {
  assert.equal(formatTokenCount(1234567), "1,234,567");
  assert.equal(formatTokenCount(0), "0");
  assert.equal(formatTokenCount(42.7), "43");
  assert.equal(formatTokenCount(Number.NaN), "0");
  assert.equal(formatTokenCount(-100), "0");
});

test("formatDurationMs renders sub-second, seconds, and minute durations compactly", () => {
  assert.equal(formatDurationMs(400), "<1s");
  assert.equal(formatDurationMs(12_000), "12s");
  assert.equal(formatDurationMs(83_000), "1m 23s");
  assert.equal(formatDurationMs(120_000), "2m");
  assert.equal(formatDurationMs(Number.NaN), "<1s");
  assert.equal(formatDurationMs(-500), "<1s");
});

test("formatLongDurationMs renders multi-day Trace runs in human units", () => {
  const duration = (((4 * 24 + 19) * 60 + 27) * 60 + 53) * 1000;
  assert.equal(formatLongDurationMs(duration, "zh-CN"), "4 天 19 小时 27 分钟");
  assert.equal(formatLongDurationMs(duration, "en"), "4d 19h 27m");
  assert.equal(formatLongDurationMs(83_000, "zh-CN"), "1 分钟 23 秒");
});

test("groupExternalSessionsForView flattens groups in order and carries display fields", () => {
  const views = groupExternalSessionsForView(externalSummary());
  assert.deepEqual(views.map((v) => v.id), ["tg-1", "tg-2", "wx-1"]);
  assert.equal(views[0].channel, "telegram");
  assert.equal(views[0].chatType, "group");
  assert.equal(views[0].botInstanceName, "Sales Bot");
  assert.equal(views[0].threadTitle, "Engineering");
  assert.equal(views[2].channel, "weixin");
  assert.equal(views[2].chatType, "channel");
});

test("groupExternalSessionsForView returns an empty list when there are no groups", () => {
  assert.deepEqual(groupExternalSessionsForView({ groups: [], counts: { totalSessions: 0 } }), []);
});

test("groupExternalSessionsForView sorts each channel by updatedAt desc", () => {
  const views = groupExternalSessionsForView({
    groups: [{
      channel: "telegram",
      total: 2,
      sessions: [
        { id: "old", title: "Old", updatedAt: "2026-06-01T00:00:00.000Z", chatType: "private", senderName: "x", platform: "telegram" },
        { id: "recent", title: "Recent", updatedAt: "2026-07-01T00:00:00.000Z", chatType: "private", senderName: "x", platform: "telegram" }
      ]
    }],
    counts: { totalSessions: 2 }
  });
  assert.deepEqual(views.map((view) => view.id), ["recent", "old"]);
});

test("buildExternalChannelNav lists every configured Bot per channel with session counts", () => {
  const channels = {
    groups: [
      {
        channel: "telegram",
        total: 2,
        enabled: 2,
        instances: [
          { id: "tg-sales", name: "Sales Bot", enabled: true, agentId: "a", allowedChatCount: 0, allowedChatIds: [], permissionMode: null, fields: {}, configuredSecrets: [], display: null },
          { id: "tg-support", name: "Support Bot", enabled: true, agentId: "a", allowedChatCount: 0, allowedChatIds: [], permissionMode: null, fields: {}, configuredSecrets: [], display: null }
        ]
      }
    ],
    counts: { totalInstances: 2, enabledInstances: 2 }, defaults: {}
  };
  const external = {
    groups: [
      {
        channel: "telegram",
        total: 3,
        sessions: [
          { id: "a", title: "A", updatedAt: "2026-06-28T03:00:00.000Z", chatType: "group" as const, senderName: "x", botInstanceId: "tg-sales", platform: "telegram" },
          { id: "b", title: "B", updatedAt: "2026-06-28T02:00:00.000Z", chatType: "group" as const, senderName: "y", botInstanceId: "tg-sales", platform: "telegram" },
          { id: "c", title: "C", updatedAt: "2026-06-28T01:00:00.000Z", chatType: "group" as const, senderName: "z", botInstanceId: "tg-support", platform: "telegram" }
        ]
      }
    ],
    counts: { totalSessions: 3 }
  };
  const nav = buildExternalChannelNav(channels, external);
  assert.equal(nav.length, 1);
  assert.equal(nav[0].channel, "telegram");
  assert.deepEqual(nav[0].bots.map((b) => [b.name, b.count, b.configured]), [["Sales Bot", 2, true], ["Support Bot", 1, true]]);
  assert.equal(nav[0].total, 3);
});

test("buildExternalChannelNav keeps configured Bots with zero sessions and appends unconfigured ids", () => {
  const channels = {
    groups: [
      {
        channel: "telegram",
        total: 1,
        enabled: 1,
        instances: [
          { id: "tg-idle", name: "Idle Bot", enabled: true, agentId: "a", allowedChatCount: 0, allowedChatIds: [], permissionMode: null, fields: {}, configuredSecrets: [], display: null }
        ]
      }
    ],
    counts: { totalInstances: 1, enabledInstances: 1 }, defaults: {}
  };
  const external = {
    groups: [
      {
        channel: "telegram",
        total: 1,
        sessions: [{ id: "x", title: "X", updatedAt: "2026-06-28T00:00:00.000Z", chatType: "group" as const, senderName: "x", botInstanceId: "tg-ghost", platform: "telegram" }]
      }
    ],
    counts: { totalSessions: 1 }
  };
  const nav = buildExternalChannelNav(channels, external);
  assert.deepEqual(nav[0].bots.map((b) => [b.instanceId, b.count, b.configured]), [["tg-idle", 0, true], ["tg-ghost", 1, false]]);
});

test("buildExternalChannelNav buckets sessions with no recoverable Bot id under the unknown entry", () => {
  const external = {
    groups: [
      {
        channel: "weixin",
        total: 1,
        sessions: [{ id: "w", title: "W", updatedAt: "2026-06-28T00:00:00.000Z", chatType: "channel" as const, senderName: "", platform: "weixin" }]
      }
    ],
    counts: { totalSessions: 1 }
  };
  const nav = buildExternalChannelNav(null, external);
  assert.equal(nav.length, 1);
  assert.equal(nav[0].channel, "weixin");
  assert.deepEqual(nav[0].bots.map((b) => [b.key, b.instanceId, b.count, b.configured]), [["weixin:__unknown__", "", 1, false]]);
});

test("externalSessionsForBot filters a flat view list by channel and Bot id", () => {
  const views = groupExternalSessionsForView({
    groups: [
      {
        channel: "telegram",
        total: 2,
        sessions: [
          { id: "a", title: "A", updatedAt: "2026-06-28T03:00:00.000Z", chatType: "group", senderName: "x", botInstanceId: "tg-sales", platform: "telegram" },
          { id: "b", title: "B", updatedAt: "2026-06-28T02:00:00.000Z", chatType: "group", senderName: "y", botInstanceId: "tg-support", platform: "telegram" }
        ]
      }
    ],
    counts: { totalSessions: 2 }
  });
  assert.deepEqual(externalSessionsForBot(views, "telegram", "tg-sales").map((v) => v.id), ["a"]);
  assert.deepEqual(externalSessionsForBot(views, "telegram", "tg-support").map((v) => v.id), ["b"]);
  assert.deepEqual(externalSessionsForBot(views, "telegram", "").map((v) => v.id), []);
});

test("formatExternalSessionPreview joins bot instance, thread, and sender with a separator", () => {
  const [first] = groupExternalSessionsForView(externalSummary());
  assert.equal(formatExternalSessionPreview(first), "Sales Bot · Engineering · Alice");

  const views = groupExternalSessionsForView(externalSummary());
  const support = views.find((v) => v.id === "tg-2")!;
  assert.equal(formatExternalSessionPreview(support), "12345678…");

  const wechat = views.find((v) => v.id === "wx-1")!;
  assert.equal(formatExternalSessionPreview(wechat), "");
});

test("groupExternalTranscriptByRole counts user and assistant messages", () => {
  const messages = [
    { id: "m1", role: "user" as const, content: "a", createdAt: "t1" },
    { id: "m2", role: "assistant" as const, content: "b", createdAt: "t2" },
    { id: "m3", role: "user" as const, content: "c", createdAt: "t3" }
  ];
  assert.deepEqual(groupExternalTranscriptByRole(messages), { userCount: 2, assistantCount: 1 });
  assert.deepEqual(groupExternalTranscriptByRole([]), { userCount: 0, assistantCount: 0 });
});

test("missingRuntimeDependencies returns only non-installed dependencies", () => {
  const summary: DesktopRuntimeEnvSummary = {
    dependencies: [
      { id: "ffmpeg", name: "ffmpeg", purpose: "media", status: "installed", version: "7", source: "homebrew", estimatedSize: "~90 MB", installCommand: "brew install ffmpeg", installSource: "homebrew" },
      { id: "git", name: "git", purpose: "vcs", status: "missing", version: "", source: "system", estimatedSize: "~60 MB", installCommand: "brew install git", installSource: "homebrew" },
      { id: "python3", name: "python3", purpose: "skills", status: "unknown", version: "", source: "system", estimatedSize: "~120 MB", installCommand: "brew install python@3.12", installSource: "homebrew" }
    ],
    counts: { total: 3, installed: 1, missing: 1 }
  };
  const missing = missingRuntimeDependencies(summary);
  assert.deepEqual(missing.map((d) => d.id), ["git", "python3"]);
});

test("validateProviderDraft accepts a complete draft and rejects each missing field", () => {
  const valid = validateProviderDraft({
    name: "Acme",
    protocol: "openai-compatible",
    baseUrl: "https://api.acme.com/v1",
    model: "gpt-4o",
    apiKeyPresent: true
  });
  assert.equal(valid.valid, true);
  assert.deepEqual(valid.errors, []);

  const empty = validateProviderDraft({
    name: "",
    protocol: "openai-compatible",
    baseUrl: "",
    model: "",
    apiKeyPresent: false
  });
  assert.equal(empty.valid, false);
  assert.deepEqual(empty.errors.map((e) => e.field), ["name", "baseUrl", "model", "apiKeyPresent"]);

  const badUrl = validateProviderDraft({
    name: "Acme",
    protocol: "anthropic",
    baseUrl: "api.acme.com",
    model: "claude",
    apiKeyPresent: true
  });
  assert.equal(badUrl.valid, false);
  assert.equal(badUrl.errors[0].field, "baseUrl");

  const localOptional = validateProviderDraft({
    name: "Ollama",
    protocol: "openai-compatible",
    baseUrl: "http://127.0.0.1:11434/v1",
    model: "qwen2.5:14b",
    apiKeyPresent: false,
    apiKeyOptional: true
  });
  assert.equal(localOptional.valid, true);
});

test("ONBOARDING_STEPS is ordered provider → ready (2-step flow)", () => {
  assert.deepEqual([...ONBOARDING_STEPS], ["provider", "ready"]);
});

test("summarizeOnboardingChannels projects ordered rows and counts connected", () => {
  const summary: DesktopChannelsSummary = {
    groups: [
      {
        channel: "telegram",
        total: 2,
        enabled: 1,
        instances: [
          { id: "t1", name: "Bot 1", enabled: true, agentId: "default", allowedChatCount: 3, allowedChatIds: ["1", "2", "3"], permissionMode: null, fields: {}, configuredSecrets: [], display: null },
          { id: "t2", name: "Bot 2", enabled: false, agentId: "default", allowedChatCount: 0, allowedChatIds: [], permissionMode: null, fields: {}, configuredSecrets: [], display: null }
        ]
      },
      {
        channel: "feishu",
        total: 1,
        enabled: 0,
        instances: [
          { id: "f1", name: "FS", enabled: false, agentId: "default", allowedChatCount: 1, allowedChatIds: ["chat-1"], permissionMode: null, fields: {}, configuredSecrets: [], display: null }
        ]
      }
    ],
    counts: { totalInstances: 3, enabledInstances: 1 }, defaults: {}
  };
  const view = summarizeOnboardingChannels(summary);
  assert.deepEqual(view.rows, [
    { channel: "telegram", enabled: 1, total: 2 },
    { channel: "feishu", enabled: 0, total: 1 }
  ]);
  assert.equal(view.connectedCount, 1);
});

test("summarizeOnboardingChannels handles a null summary", () => {
  const view = summarizeOnboardingChannels(null);
  assert.deepEqual(view.rows, []);
  assert.equal(view.connectedCount, 0);
});

test("summarizeOnboardingDiagnostics reports service + dependency status with missing names", () => {
  const runtimeEnv: DesktopRuntimeEnvSummary = {
    dependencies: [
      { id: "ffmpeg", name: "FFmpeg", purpose: "media", status: "installed", version: "6", source: "homebrew", estimatedSize: "70 MB", installCommand: "brew install ffmpeg", installSource: "homebrew" },
      { id: "git", name: "Git", purpose: "vcs", status: "missing", version: "", source: "system", estimatedSize: "0 MB", installCommand: "brew install git", installSource: "homebrew" }
    ],
    counts: { total: 2, installed: 1, missing: 1 }
  };
  const view = summarizeOnboardingDiagnostics(runtimeEnv, true);
  assert.equal(view.serviceReady, true);
  assert.equal(view.depsInstalled, 1);
  assert.equal(view.depsTotal, 2);
  assert.deepEqual(view.missingDependencyNames, ["Git"]);
});

test("summarizeOnboardingDiagnostics handles a null runtime summary", () => {
  const view = summarizeOnboardingDiagnostics(null, false);
  assert.equal(view.serviceReady, false);
  assert.equal(view.depsInstalled, 0);
  assert.equal(view.depsTotal, 0);
  assert.deepEqual(view.missingDependencyNames, []);
});

test("advanceOnboardingStep moves forward and returns null at the end", () => {
  assert.equal(advanceOnboardingStep("provider"), "ready");
  assert.equal(advanceOnboardingStep("ready"), null);
});

test("resolveOnboardingStartStep sends profile-only repair directly to the ready step", () => {
  assert.equal(
    resolveOnboardingStartStep({ hasModel: true, modelLabel: "Claude", profileCount: 0, hasProfile: false }),
    "ready"
  );
  assert.equal(
    resolveOnboardingStartStep({ hasModel: false, modelLabel: "", profileCount: 1, hasProfile: true }),
    "provider"
  );
  assert.equal(
    resolveOnboardingStartStep({ hasModel: false, modelLabel: "", profileCount: 0, hasProfile: false }),
    "provider"
  );
});

test("resolveOnboardingRepairTarget records the initially missing prerequisite", () => {
  assert.equal(
    resolveOnboardingRepairTarget({ hasModel: true, modelLabel: "Claude", profileCount: 0, hasProfile: false }),
    "profile"
  );
  assert.equal(
    resolveOnboardingRepairTarget({ hasModel: false, modelLabel: "", profileCount: 1, hasProfile: true }),
    "model"
  );
  assert.equal(
    resolveOnboardingRepairTarget({ hasModel: true, modelLabel: "Claude", profileCount: 1, hasProfile: true }),
    null
  );
});

test("resolveOnboardingAgentSelection prefers the active profile's enabled linked agent", () => {
  const profiles: DesktopWebProfile[] = [
    { id: "one", name: "One", enabled: true, agentId: "agent-1", agentName: "One", permissionMode: "manual" },
    { id: "two", name: "Two", enabled: false, agentId: "agent-2", agentName: "Two", permissionMode: "manual" }
  ];
  const agents: DesktopAgentItem[] = [
    { id: "agent-1", name: "Agent One", description: "", enabled: true, canExecute: true, permissionMode: null, modelOverrides: 0, modelRouting: { textModelKey: "", sttModelKey: "" } },
    { id: "agent-2", name: "Agent Two", description: "", enabled: true, canExecute: true, permissionMode: null, modelOverrides: 0, modelRouting: { textModelKey: "", sttModelKey: "" } }
  ];

  assert.deepEqual(resolveOnboardingAgentSelection(profiles, agents, "two"), {
    profileId: "two",
    agentId: "agent-2",
    canConfirm: true
  });
});

test("resolveOnboardingAgentSelection falls back to usable entries and reports incomplete data", () => {
  const profiles: DesktopWebProfile[] = [
    { id: "one", name: "One", enabled: false, agentId: "disabled", agentName: "", permissionMode: "manual" }
  ];
  const agents: DesktopAgentItem[] = [
    { id: "disabled", name: "Disabled", description: "", enabled: false, canExecute: false, permissionMode: null, modelOverrides: 0, modelRouting: { textModelKey: "", sttModelKey: "" } },
    { id: "usable", name: "Usable", description: "", enabled: true, canExecute: true, permissionMode: null, modelOverrides: 0, modelRouting: { textModelKey: "", sttModelKey: "" } }
  ];

  assert.deepEqual(resolveOnboardingAgentSelection(profiles, agents, "missing"), {
    profileId: "one",
    agentId: "usable",
    canConfirm: true
  });
  assert.deepEqual(resolveOnboardingAgentSelection([], agents, ""), {
    profileId: "",
    agentId: "usable",
    canConfirm: false
  });
});

test("buildOnboardingHealthCheck reports ready with model + profile lines, and not-ready when either is missing", () => {
  const labels = {
    modelReady: "Text model",
    modelMissing: "Not configured",
    profileReady: (count: number) => `${count} enabled`,
    profileMissing: "Not enabled"
  };
  const ready = buildOnboardingHealthCheck(
    { hasModel: true, modelLabel: "GPT-4o", profileCount: 2, hasProfile: true },
    labels
  );
  assert.equal(ready.ready, true);
  assert.equal(ready.modelStatus, "ready");
  assert.equal(ready.profileStatus, "ready");
  assert.deepEqual(ready.lines, ["Text model: GPT-4o", "2 enabled"]);

  const noModel = buildOnboardingHealthCheck(
    { hasModel: false, modelLabel: "", profileCount: 1, hasProfile: true },
    labels
  );
  assert.equal(noModel.ready, false);
  assert.equal(noModel.modelStatus, "missing");
  assert.deepEqual(noModel.lines, ["Text model: Not configured", "1 enabled"]);

  const noProfile = buildOnboardingHealthCheck(
    { hasModel: true, modelLabel: "Claude", profileCount: 0, hasProfile: false },
    labels
  );
  assert.equal(noProfile.ready, false);
  assert.equal(noProfile.profileStatus, "missing");
  assert.deepEqual(noProfile.lines, ["Text model: Claude", "Not enabled"]);
});

test("submitDesktopProvider calls POST /api/desktop/providers with mapped fields", async () => {
  const original = globalThis.fetch;
  let capturedUrl: unknown = null;
  let capturedInit: any = undefined;

  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    capturedUrl = url;
    capturedInit = init;
    return new Response(JSON.stringify({ ok: true, providerId: "desktop-123" }), {
      headers: { "content-type": "application/json" }
    });
  }) as typeof globalThis.fetch;

  try {
    const draft = {
      name: "Custom API",
      protocol: "openai-compatible" as const,
      baseUrl: "https://api.example.com/v1",
      model: "gpt-4o",
      apiKeyPresent: true
    };
    const res = await submitDesktopProvider("http://127.0.0.1:3000", draft, "sk-secret-key");
    expect(res).toEqual({ ok: true, providerId: "desktop-123" });
    expect(capturedUrl).toBe("http://127.0.0.1:3000/api/desktop/providers");
    expect(capturedInit?.method).toBe("POST");
    expect((capturedInit?.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
    
    const parsedBody = JSON.parse(capturedInit?.body as string);
    expect(parsedBody.name).toBe("Custom API");
    expect(parsedBody.protocol).toBe("openai-compatible");
    expect(parsedBody.baseUrl).toBe("https://api.example.com/v1");
    assert.match(parsedBody.id, /^desktop-\d+$/);
    expect(parsedBody.models.length).toBe(1);
    expect(parsedBody.models[0].id).toBe("gpt-4o");
    expect(parsedBody.models[0].tags).toEqual(["text"]);
    expect(parsedBody.defaultModel).toBe("gpt-4o");
    expect(parsedBody.apiKey).toBe("sk-secret-key");
  } finally {
    globalThis.fetch = original;
  }
});

test("testDesktopProvider calls POST /api/desktop/provider-test with providerId", async () => {
  const original = globalThis.fetch;
  let capturedUrl: unknown = null;
  let capturedInit: any = undefined;

  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    capturedUrl = url;
    capturedInit = init;
    return new Response(JSON.stringify({ ok: true, message: "Connected successfully" }), {
      headers: { "content-type": "application/json" }
    });
  }) as typeof globalThis.fetch;

  try {
    const res = await testDesktopProvider("http://127.0.0.1:3000", "desktop-123");
    expect(res).toEqual({ ok: true, message: "Connected successfully" });
    expect(capturedUrl).toBe("http://127.0.0.1:3000/api/desktop/provider-test");
    expect(capturedInit?.method).toBe("POST");
    expect((capturedInit?.headers as Record<string, string>)["Content-Type"]).toBe("application/json");

    const parsedBody = JSON.parse(capturedInit?.body as string);
    expect(parsedBody.providerId).toBe("desktop-123");
  } finally {
    globalThis.fetch = original;
  }
});

test("desktop provider management uses fine-grained methods without requesting a saved key", async () => {
  const original = globalThis.fetch;
  const calls: Array<{ url: string; method: string; body: unknown }> = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : null });
    if (String(url).includes("provider-models")) {
      return new Response(JSON.stringify({ ok: true, models: ["m1", "m2"] }), { status: 200 });
    }
    return new Response(JSON.stringify({
      ok: true,
      summary: { providerMode: "custom", piProvider: "", piModel: "", defaultCustomProviderId: "p1", customProviders: [] }
    }), { status: 200 });
  }) as typeof globalThis.fetch;
  try {
    await updateDesktopProvider("http://127.0.0.1:3000", {
      id: "p1", name: "P1", enabled: true, protocol: "openai-compatible", baseUrl: "https://example.com",
      models: [], defaultModel: "", path: "/v1/chat/completions", thinkingFormat: null
    });
    await updateDesktopProviderGlobals("http://127.0.0.1:3000", {
      providerMode: "custom", piProvider: "anthropic", piModel: "claude", defaultCustomProviderId: "p1"
    });
    await deleteDesktopProvider("http://127.0.0.1:3000", "p1");
    assert.deepEqual(await discoverDesktopProviderModels("http://127.0.0.1:3000", "p1"), { models: ["m1", "m2"], items: undefined });
    assert.deepEqual(calls.map((call) => call.method), ["PATCH", "PUT", "DELETE", "POST"]);
    assert.equal(JSON.stringify(calls).includes("apiKey"), false);
  } finally {
    globalThis.fetch = original;
  }
});

test("desktop advanced model routing uses the narrow GET and PATCH endpoint", async () => {
  const original = globalThis.fetch;
  const calls: Array<{ url: string; method: string; body: unknown }> = [];
  const routing = {
    compactionModelKey: "",
    subagentHaikuModelKey: "",
    subagentSonnetModelKey: "",
    subagentOpusModelKey: "",
    subagentThinkingModelKey: "",
    modelFallback: { mode: "same-provider" as const, firstTokenTimeoutMs: 30000 },
    defaultThinkingLevel: "medium" as const,
    compaction: { enabled: true, thresholdPercent: 80, reserveTokens: 4096, keepRecentTokens: 8192, defaultContextWindow: 128000 },
    timezone: "Asia/Shanghai",
    textOptions: []
  };
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : null });
    return new Response(JSON.stringify({ ok: true, routing }), { status: 200 });
  }) as typeof globalThis.fetch;
  try {
    assert.equal((await loadDesktopModelRouting("http://127.0.0.1:3000")).timezone, "Asia/Shanghai");
    const { textOptions: _textOptions, ...update } = routing;
    assert.equal((await saveDesktopModelRouting("http://127.0.0.1:3000", update)).defaultThinkingLevel, "medium");
    assert.deepEqual(calls.map((call) => call.method), ["GET", "PATCH"]);
    assert.equal(calls.every((call) => call.url.endsWith("/api/desktop/model-routing")), true);
  } finally {
    globalThis.fetch = original;
  }
});

test("desktop tool settings use narrow PATCH, test, and media-task endpoints", async () => {
  const original = globalThis.fetch;
  const calls: Array<{ url: string; method: string; body: any }> = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : null });
    if (String(url).includes("media-tasks")) return new Response(JSON.stringify({ ok: true, tasks: [] }), { status: 200 });
    if (String(url).includes("/test")) return new Response(JSON.stringify({ ok: true, result: { success: true } }), { status: 200 });
    if (String(url).includes("tts-generate")) return new Response(JSON.stringify({ ok: true, summary: { enabled: true, defaultProvider: "macos", providers: [] } }), { status: 200 });
    return new Response(JSON.stringify({ ok: true, summary: { enabled: true, defaultEngine: "auto", defaultRoute: "auto", engineSelectionStrategy: "priority", maxResults: 5, timeoutMs: 5000, retryTimeoutMs: 2000, engines: [], counts: { totalEngines: 0, enabledEngines: 0, configuredEngines: 0 } } }), { status: 200 });
  }) as typeof globalThis.fetch;
  const search = { enabled: true, defaultRoute: "auto", defaultEngine: "auto", engineSelectionStrategy: "priority", maxResults: 5, timeoutMs: 5000, retryTimeoutMs: 2000, engines: [{ id: "tavily", enabled: true, baseUrl: "", apiKey: "fresh-key" }] };
  const media = { enabled: true, defaultEngine: "auto", engines: [{ id: "agnes", enabled: true, baseUrl: "", model: "agnes", apiKey: "fresh-key" }] };
  const persistedSearch = { ...search, engines: [{ id: "tavily", enabled: true, baseUrl: "", apiKey: "" }] };
  const persistedMedia = { ...media, engines: [{ id: "agnes", enabled: true, baseUrl: "", model: "agnes", apiKey: "" }] };
  const tts = { enabled: true, defaultProvider: "macos", providers: [{ id: "macos", enabled: true, voice: "Samantha", format: "m4a", baseUrl: "", model: "" }] };
  try {
    await saveDesktopWebSearch("http://127.0.0.1:3000", search);
    await saveDesktopImageGenerate("http://127.0.0.1:3000", media);
    await saveDesktopVideoGenerate("http://127.0.0.1:3000", media);
    await saveDesktopTts("http://127.0.0.1:3000", tts);
    await testDesktopWebSearchSettings("http://127.0.0.1:3000", search, "query", "auto");
    await testDesktopImageGenerateSettings("http://127.0.0.1:3000", media, "prompt", "auto", "1024x1024");
    await testDesktopVideoGenerateSettings("http://127.0.0.1:3000", media, "prompt", "auto");
    await testDesktopWebSearchSettings("http://127.0.0.1:3000", persistedSearch, "query", "tavily");
    await testDesktopImageGenerateSettings("http://127.0.0.1:3000", persistedMedia, "prompt", "agnes");
    await testDesktopVideoGenerateSettings("http://127.0.0.1:3000", persistedMedia, "prompt", "agnes");
    await testDesktopTtsSettings("http://127.0.0.1:3000", tts, "hello", "macos");
    await loadDesktopMediaTasks("http://127.0.0.1:3000", "image");
    await deleteDesktopMediaTask("http://127.0.0.1:3000", "image", "opaque-task-id");
    assert.deepEqual(calls.slice(0, 4).map((call) => call.method), ["PATCH", "PATCH", "PATCH", "PATCH"]);
    assert.equal(calls.slice(4, 8).every((call) => call.method === "POST" && call.url.includes("/api/settings/")), true);
    assert.equal("apiKey" in calls[7].body.webSearch.engines.tavily, false);
    assert.equal("apiKey" in calls[8].body.imageGenerate.engines.agnes, false);
    assert.equal("apiKey" in calls[9].body.videoGenerate.engines.agnes, false);
    assert.deepEqual(calls.slice(11).map((call) => call.method), ["GET", "DELETE"]);
    assert.equal(calls[12].url.includes("taskId=opaque-task-id"), true);
  } finally {
    globalThis.fetch = original;
  }
});

test("desktopTtsAudioUrl exposes only the guarded test-audio route", () => {
  const url = desktopTtsAudioUrl("http://127.0.0.1:3000/", {
    ok: true,
    result: { details: { filePath: "/private/runtime/settings-tts-tests/test-audio/sample voice.m4a" } }
  });
  assert.equal(url, "http://127.0.0.1:3000/api/settings/tts-generate/audio?file=test-audio%2Fsample%20voice.m4a");
  assert.equal(desktopTtsAudioUrl("http://127.0.0.1:3000", { ok: true, result: { details: { filePath: "/private/outside.wav" } } }), "");
});

test("desktop image recognition uses its narrow projection and multipart unsaved-config test", async () => {
  const original = globalThis.fetch;
  const calls: Array<{ url: string; method: string; body: BodyInit | null | undefined; signal: AbortSignal | null | undefined }> = [];
  const summary = {
    enabled: true,
    maxImageSizeKiB: 2048,
    defaultEngine: "auto",
    engines: [{ id: "vision-1", enabled: true, name: "Vision 1", modelKey: "pi|openai|gpt-4.1" }],
    models: [],
    adapterTypes: ["api"] as ["api"],
    plannedAdapterTypes: ["cli"] as ["cli"]
  };
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), method: init?.method ?? "GET", body: init?.body, signal: init?.signal });
    if (String(url).endsWith("/test")) return new Response(JSON.stringify({ ok: true, result: { text: "recognized" } }), { status: 200 });
    return new Response(JSON.stringify({ ok: true, summary }), { status: 200 });
  }) as typeof globalThis.fetch;
  try {
    assert.equal((await loadDesktopImageRecognition("http://127.0.0.1:3000")).engines[0].id, "vision-1");
    await saveDesktopImageRecognition("http://127.0.0.1:3000", summary);
    const file = new File([new Uint8Array([1, 2, 3])], "sample.png", { type: "image/png" });
    await testDesktopImageRecognitionSettings("http://127.0.0.1:3000", summary, file, "Read text", "auto");
    assert.deepEqual(calls.map((call) => call.method), ["GET", "PATCH", "POST"]);
    assert.equal(calls[0].url.endsWith("/api/desktop/image-recognition"), true);
    assert.equal(calls[0].signal instanceof AbortSignal, true);
    assert.equal(calls[1].url.endsWith("/api/desktop/image-recognition"), true);
    assert.equal(calls[2].url.endsWith("/api/settings/image-recognition/test"), true);
    assert.equal(calls[2].body instanceof FormData, true);
    const form = calls[2].body as FormData;
    const value = JSON.parse(String(form.get("value")));
    assert.equal(value.maxImageSizeKiB, 2048);
    assert.deepEqual(value.engineOrder, ["vision-1"]);
    assert.equal((form.get("image") as File).name, "sample.png");
  } finally {
    globalThis.fetch = original;
  }
});

test("provider editor draft is detached from the credential-safe source item", () => {
  const source = {
    id: "p1", name: "Provider", enabled: true, isDefault: true, protocol: "openai-compatible" as const,
    baseUrl: "https://example.com", hasApiKey: true, modelCount: 1, defaultModel: "m1", path: "/v1/chat/completions",
    thinkingFormat: null,
    models: [{ id: "m1", tags: ["text" as const], supportedRoles: ["system" as const], enabled: true, verification: {} }]
  };
  const draft = providerItemToUpdateRequest(source);
  draft.models[0].tags.push("vision");
  assert.deepEqual(source.models[0].tags, ["text"]);
  assert.equal(JSON.stringify(draft).includes("apiKey"), false);
});

// The inline editor is rebuilt from the saved item after every save, so a model
// field this projection forgets vanishes from the pane immediately and from the
// database on the next write — which is how the alias was lost (issue #28).
test("provider editor draft carries every saved model field, including sampling parameters", () => {
  const draft = providerItemToUpdateRequest({
    id: "p1", name: "Provider", enabled: true, isDefault: true, protocol: "openai-compatible" as const,
    baseUrl: "https://example.com", hasApiKey: true, modelCount: 1, defaultModel: "m1", path: "/v1/chat/completions",
    thinkingFormat: null,
    models: [{ id: "m1", alias: "Gateway DeepSeek", tags: ["text" as const], supportedRoles: ["system" as const], contextWindow: 128000, samplingParams: { top_p: 0.9 }, enabled: true, verification: {} }]
  });
  assert.equal(draft.models[0].alias, "Gateway DeepSeek");
  assert.equal(draft.models[0].contextWindow, 128000);
  assert.deepEqual(draft.models[0].samplingParams, { top_p: 0.9 });
});

test("desktop memory actions and rejections use the narrow memory endpoint", async () => {
  const original = globalThis.fetch;
  const calls: Array<{ url: string; method: string; body: unknown }> = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : null });
    return new Response(JSON.stringify(String(url).includes("view=rejections") ? { ok: true, items: [], counts: { total: 0, add: 0, update: 0 } } : { ok: true, items: [] }), { status: 200 });
  }) as typeof globalThis.fetch;
  try {
    await runDesktopMemoryAction("http://127.0.0.1:3000", { action: "search", allScopes: true, query: "project", limit: 200 });
    await loadDesktopMemoryRejections("http://127.0.0.1:3000");
    assert.deepEqual(calls.map((call) => call.method), ["POST", "GET"]);
    assert.equal(calls[0].url, "http://127.0.0.1:3000/api/desktop/memory");
    assert.deepEqual(calls[0].body, { action: "search", allScopes: true, query: "project", limit: 200 });
    assert.equal(calls[1].url, "http://127.0.0.1:3000/api/desktop/memory?view=rejections");
  } finally {
    globalThis.fetch = original;
  }
});

test("desktop memory trace loads lazily and submits scoped feedback", async () => {
  const original = globalThis.fetch;
  const calls: Array<{ url: string; method: string; body: unknown }> = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : null });
    return new Response(JSON.stringify(init?.method === "POST"
      ? { ok: true }
      : { ok: true, trace: { id: "trace/1", query: "macOS", injectedItems: [], writeReceipts: [], createdAt: "now" } }));
  }) as typeof globalThis.fetch;
  try {
    assert.equal((await loadDesktopMemoryTrace("http://127.0.0.1:3000", "trace/1")).id, "trace/1");
    await submitDesktopMemoryTraceFeedback("http://127.0.0.1:3000", "trace/1", "memory-1", "irrelevant", "feedback-1");
    assert.deepEqual(calls, [
      { url: "http://127.0.0.1:3000/api/desktop/memory-trace/trace%2F1", method: "GET", body: null },
      { url: "http://127.0.0.1:3000/api/desktop/memory-trace/trace%2F1", method: "POST", body: { memoryId: "memory-1", value: "irrelevant", idempotencyKey: "feedback-1" } }
    ]);
  } finally {
    globalThis.fetch = original;
  }
});

test("desktop task actions submit opaque ids to the narrow tasks endpoint", async () => {
  const original = globalThis.fetch;
  let captured: { url: string; method: string; body: unknown } | null = null;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    captured = { url: String(url), method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : null };
    return new Response(JSON.stringify({ ok: true, summary: { items: [], counts: { total: 0, byType: { "one-shot": 0, periodic: 0, immediate: 0 }, byStatus: { pending: 0, running: 0, completed: 0, skipped: 0, error: 0 }, byScope: { workspace: 0, chatScratch: 0 }, byChannel: {} } }, affected: ["opaque-id"], failed: [] }), { status: 200 });
  }) as typeof globalThis.fetch;
  try {
    await runDesktopTaskAction("http://127.0.0.1:3000", { action: "trigger", ids: ["opaque-id"] });
    assert.deepEqual(captured, { url: "http://127.0.0.1:3000/api/desktop/tasks", method: "POST", body: { action: "trigger", ids: ["opaque-id"] } });
  } finally {
    globalThis.fetch = original;
  }
});

test("desktop reminder badge uses the lightweight task summary and mark-read action stays one-shot scoped", async () => {
  const original = globalThis.fetch;
  const calls: Array<{ url: string; method: string; body: unknown }> = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : null });
    return new Response(JSON.stringify(init?.method === "POST"
      ? { ok: true, summary: { items: [], targets: [], counts: { total: 0, byType: { "one-shot": 0, periodic: 0, immediate: 0 }, byStatus: { pending: 0, running: 0, completed: 0, skipped: 0, error: 0 }, byScope: { workspace: 0, chatScratch: 0 }, byChannel: {}, unreadOneShot: 0 } }, affected: ["reminder-id"], failed: [] }
      : { ok: true, summary: { items: [], targets: [], counts: { total: 1, byType: { "one-shot": 1, periodic: 0, immediate: 0 }, byStatus: { pending: 0, running: 0, completed: 1, skipped: 0, error: 0 }, byScope: { workspace: 1, chatScratch: 0 }, byChannel: { web: 1 }, unreadOneShot: 1 } } }));
  }) as typeof globalThis.fetch;
  try {
    assert.equal(await loadDesktopTaskUnreadCount("http://127.0.0.1:3000"), 1);
    await runDesktopTaskAction("http://127.0.0.1:3000", { action: "mark_one_shot_read", ids: ["reminder-id"] });
    assert.deepEqual(calls, [
      { url: "http://127.0.0.1:3000/api/desktop/tasks?view=badge", method: "GET", body: null },
      { url: "http://127.0.0.1:3000/api/desktop/tasks", method: "POST", body: { action: "mark_one_shot_read", ids: ["reminder-id"] } }
    ]);
  } finally {
    globalThis.fetch = original;
  }
});

test("desktop task history requests a server-paginated execution page", async () => {
  const original = globalThis.fetch;
  let body: unknown;
  globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    body = init?.body ? JSON.parse(String(init.body)) : null;
    return new Response(JSON.stringify({ ok: true, summary: { items: [], targets: [], counts: { total: 0, byType: { "one-shot": 0, periodic: 0, immediate: 0 }, byStatus: { pending: 0, running: 0, completed: 0, skipped: 0, error: 0 }, byScope: { workspace: 0, chatScratch: 0 }, byChannel: {} } }, affected: [], failed: [], history: { items: [], page: 2, pageSize: 10, total: 14 } }), { status: 200 });
  }) as typeof globalThis.fetch;
  try {
    const { loadDesktopTaskHistory } = await import("./api");
    const page = await loadDesktopTaskHistory("http://127.0.0.1:3000", "opaque-id", 2, 10);
    assert.deepEqual(body, { action: "history", id: "opaque-id", page: 2, pageSize: 10 });
    assert.equal(page.total, 14);
  } finally {
    globalThis.fetch = original;
  }
});

test("desktop task loading tolerates an older runtime response without execution history", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({
    ok: true,
    summary: {
      items: [
        { id: "once", type: "one-shot", status: "completed", scope: "workspace", channel: "telegram", reminderUnread: true },
        { id: "cron", type: "periodic", status: "pending", scope: "workspace", channel: "telegram" }
      ],
      counts: {
        total: 2,
        byType: { "one-shot": 1, periodic: 1, immediate: 0 },
        byStatus: { pending: 1, running: 0, completed: 1, skipped: 0, error: 0 },
        byScope: { workspace: 2, chatScratch: 0 },
        byChannel: { telegram: 2 }
      }
    }
  }), { status: 200 })) as typeof globalThis.fetch;
  try {
    const summary = await loadDesktopTasks("http://127.0.0.1:3000");
    assert.deepEqual(summary.items.map((item) => item.id), ["once", "cron"]);
    assert.equal(summary.items[0].enabled, true);
    assert.deepEqual(summary.items[0].executions, []);
    assert.equal(summary.counts.total, 2);
    assert.equal(summary.counts.byType.periodic, 1);
    assert.equal(summary.counts.byType["one-shot"], 1);
    assert.equal(summary.counts.unreadOneShot, 1);
    assert.deepEqual(summary.counts.executions, { total: 0, completed: 0, failed: 0 });
  } finally {
    globalThis.fetch = original;
  }
});

test("desktop project API uses granular project routes and preserves delete-session choice", async () => {
  const original = globalThis.fetch;
  const calls: Array<{ url: string; method: string; body?: unknown }> = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url.endsWith("/api/settings/projects") && init?.method === "POST") {
      return new Response(JSON.stringify({ ok: true, project: { id: "wiki", name: "Wiki", rootPath: "/tmp/wiki", createdAt: "now", updatedAt: "now" } }));
    }
    if (url.includes("/sessions")) return new Response(JSON.stringify({ ok: true, sessions: [] }));
    if (init?.method === "DELETE") return new Response(JSON.stringify({ ok: true }));
    return new Response(JSON.stringify({ ok: true, projects: [] }));
  }) as typeof globalThis.fetch;
  try {
    assert.deepEqual(await loadDesktopProjects("http://localhost:3000"), []);
    assert.equal((await createDesktopProject("http://localhost:3000", { name: "Wiki", createDirectory: true })).id, "wiki");
    assert.deepEqual(await loadDesktopProjectSessions("http://localhost:3000", "wiki"), []);
    await deleteDesktopProject("http://localhost:3000", "wiki", true);
    assert.equal(calls[1].method, "POST");
    assert.deepEqual(calls[1].body, { name: "Wiki", createDirectory: true });
    assert.match(calls[3].url, /removeSessions=true$/);
  } finally {
    globalThis.fetch = original;
  }
});

test("Project composer suggestions include the server-owned project context", async () => {
  const original = globalThis.fetch;
  let requestedUrl = "";
  globalThis.fetch = (async (input: string | URL | Request) => {
    requestedUrl = String(input);
    return new Response(JSON.stringify({ ok: true, suggestions: [] }));
  }) as typeof globalThis.fetch;
  try {
    await loadDesktopComposerSuggestions("http://localhost:3000", "momo-agent");
    assert.match(requestedUrl, /\/api\/desktop\/composer-suggestions\?projectId=momo-agent&profileId=personal$/);
  } finally {
    globalThis.fetch = original;
  }
});

// Helper for expect-style assertions in node:test
function expect<T>(actual: T) {
  return {
    toBe(expected: T) {
      assert.equal(actual, expected);
    },
    toEqual(expected: unknown) {
      assert.deepEqual(actual, expected);
    }
  };
}

test("truncateDesktopMessages DELETEs the session's transcript tail with profileId in the body", async () => {
  const original = globalThis.fetch;
  let capturedUrl: unknown = null;
  let capturedInit: RequestInit | undefined;
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    capturedUrl = url;
    capturedInit = init;
    return new Response(JSON.stringify({ ok: true, removed: 3 }), {
      headers: { "content-type": "application/json" }
    });
  }) as typeof globalThis.fetch;

  try {
    const result = await truncateDesktopMessages(
      "http://127.0.0.1:3210",
      "personal",
      "session-1",
      "msg-1"
    );
    assert.deepEqual(result, { removed: 3 });
    assert.equal(
      capturedUrl,
      "http://127.0.0.1:3210/api/sessions/session-1/messages?fromMessageId=msg-1"
    );
    const init = capturedInit as RequestInit;
    assert.equal(init.method, "DELETE");
    assert.equal(init.body, JSON.stringify({ profileId: "personal" }));
  } finally {
    globalThis.fetch = original;
  }
});

test("forkDesktopSession POSTs an idempotent non-destructive edit request", async () => {
  const original = globalThis.fetch;
  let capturedUrl: unknown = null;
  let capturedInit: RequestInit | undefined;
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    capturedUrl = url;
    capturedInit = init;
    return new Response(JSON.stringify({
      ok: true,
      reused: false,
      session: {
        id: "fork-1",
        title: "Session",
        createdAt: "2026-07-26T00:00:00.000Z",
        updatedAt: "2026-07-26T00:00:00.000Z",
        parentSessionId: "session-1",
        forkedFromMessageId: "msg-1"
      }
    }), { headers: { "content-type": "application/json" } });
  }) as typeof globalThis.fetch;

  try {
    const result = await forkDesktopSession(
      "http://127.0.0.1:3210",
      "personal",
      "session-1",
      "msg-1",
      "request-1"
    );
    assert.equal(capturedUrl, "http://127.0.0.1:3210/api/sessions/session-1/fork");
    const init = capturedInit as RequestInit;
    assert.equal(init.method, "POST");
    assert.equal(init.body, JSON.stringify({
      profileId: "personal",
      fromMessageId: "msg-1",
      requestId: "request-1"
    }));
    assert.equal(result.parentSessionId, "session-1");
    assert.equal(result.reused, false);
  } finally {
    globalThis.fetch = original;
  }
});

test("the session artifact token matches the server's decoder byte for byte", async () => {
  // The client encodes and the service decodes; if these two drift, every
  // Session HTML preview silently 404s and falls back to the pathless blob.
  const { sessionArtifactToken, artifactPreviewUrl } = await import("./api");
  const { decodeSessionArtifactToken } = await import("@molibot/shared/artifactToken");

  const token = sessionArtifactToken({ profileId: "p1", sessionId: "s-20260806-abcd", projectId: "proj-1" });
  assert.deepEqual(decodeSessionArtifactToken(token), {
    profileId: "p1",
    sessionId: "s-20260806-abcd",
    projectId: "proj-1"
  });

  const plain = sessionArtifactToken({ profileId: "p1", sessionId: "s-20260806-abcd" });
  assert.deepEqual(decodeSessionArtifactToken(plain), { profileId: "p1", sessionId: "s-20260806-abcd" });

  // The token is one URL segment: base64url only, no padding or slashes.
  assert.match(token, /^[A-Za-z0-9_-]+$/);

  // A Session preview URL names the session scope and keeps the workspace path.
  const url = artifactPreviewUrl("session", token, "attachments/page.html", "en", "dark");
  assert.match(url, new RegExp(`^molibot-artifact://artifact/session/${token}/attachments/page\\.html\\?`));
});

test("a session artifact token survives CJK and spaces in the ids", async () => {
  const { sessionArtifactToken } = await import("./api");
  const { decodeSessionArtifactToken } = await import("@molibot/shared/artifactToken");
  const token = sessionArtifactToken({ profileId: "默认 配置", sessionId: "s-1" });
  assert.deepEqual(decodeSessionArtifactToken(token), { profileId: "默认 配置", sessionId: "s-1" });
});

test("loadDesktopRunHistory requests the run history endpoint with custom limit", async () => {
  const original = globalThis.fetch;
  let requestedUrl = "";
  globalThis.fetch = (async (input: string | URL | Request) => {
    requestedUrl = String(input);
    return new Response(JSON.stringify({
      ok: true,
      items: [{
        runId: "run-1",
        createdAt: "2026-08-18T12:00:00.000Z",
        botId: "personal",
        chatId: "web-anonymous",
        stopReason: "stop",
        durationMs: 1500,
        toolNames: ["bash"],
        failedToolNames: [],
        reflectionOutcome: "success",
        reflectionSummary: "Done",
        nextAction: "",
        memorySelectedCount: 0,
        usedFallbackModel: false
      }],
      counts: { total: 1, success: 1, partial: 0, failed: 0 }
    }));
  }) as typeof globalThis.fetch;

  try {
    const items = await loadDesktopRunHistory("http://127.0.0.1:3000", 50);
    assert.equal(items.length, 1);
    assert.equal(items[0]?.runId, "run-1");
    assert.equal(requestedUrl, "http://127.0.0.1:3000/api/desktop/run-history?limit=50");
  } finally {
    globalThis.fetch = original;
  }
});

// --- Session management adapter (owner-scoped query-param auth, no requester fields) ---

function jsonOk(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

test("loadDesktopManagedSessions projects every filter into the shared managed-list URL", async () => {
  const original = globalThis.fetch;
  let requestedUrl = "";
  globalThis.fetch = (async (input: string | URL | Request) => {
    requestedUrl = String(input);
    return jsonOk({
      ok: true,
      items: [{
        conversationId: "conv-1",
        title: "清理计划",
        source: "external",
        channel: "telegram",
        botId: "personal",
        ownerExternalUserId: null,
        createdAt: "2026-09-01T00:00:00.000Z",
        updatedAt: "2026-09-02T00:00:00.000Z",
        lastActivityAt: "2026-09-02T00:00:00.000Z",
        userTurnCount: 3,
        assistantTurnCount: 4,
        state: "active",
        version: 5,
        retain: false,
        archivedAt: null,
        trashedAt: null,
        extractionStatus: "partially-processed",
        extractionRevision: "rev-2",
        processedThroughId: "m-1",
        savedMemoryIds: ["mem-1"],
        savedDocRefs: [{ docId: "doc-1", title: "Notes" }],
        pendingCandidateIds: ["c-1"]
      }],
      total: 41,
      counts: { active: 30, archived: 9, trashed: 2 },
      limit: 20,
      offset: 40
    });
  }) as typeof globalThis.fetch;
  try {
    const result = await loadDesktopManagedSessions("http://127.0.0.1:3000", {
      state: "archived",
      botIds: "personal, work",
      sources: "external",
      keyword: "清理",
      inactiveDays: "30",
      activityFromDate: "2026-08-01",
      activityToDate: "2026-08-31",
      lengths: "empty,short",
      extractionState: "failed",
      processedNotArchived: true,
      limit: 20,
      offset: 40
    });
    const url = new URL(requestedUrl);
    assert.equal(url.pathname, "/api/sessions/managed");
    assert.equal(url.searchParams.get("state"), "archived");
    assert.equal(url.searchParams.get("botIds"), "personal, work");
    assert.equal(url.searchParams.get("sources"), "external");
    assert.equal(url.searchParams.get("keyword"), "清理");
    assert.equal(url.searchParams.get("inactiveDays"), "30");
    assert.equal(url.searchParams.get("activityFromDate"), "2026-08-01");
    assert.equal(url.searchParams.get("activityToDate"), "2026-08-31");
    assert.equal(url.searchParams.get("lengths"), "empty,short");
    assert.equal(url.searchParams.get("extraction"), "failed");
    assert.equal(url.searchParams.get("processedNotArchived"), "true");
    assert.equal(url.searchParams.get("limit"), "20");
    assert.equal(url.searchParams.get("offset"), "40");
    assert.ok(!url.searchParams.has("userId") && !url.searchParams.has("profileId"));
    assert.equal(result.total, 41);
    assert.deepEqual(result.counts, { active: 30, archived: 9, trashed: 2 });
    assert.equal(result.items[0]?.extractionStatus, "partially-processed");
    assert.deepEqual(result.items[0]?.savedDocRefs, [{ docId: "doc-1", title: "Notes" }]);
  } finally {
    globalThis.fetch = original;
  }
});

test("loadDesktopManagedSessions omits unset filters and defaults paging", async () => {
  const original = globalThis.fetch;
  let requestedUrl = "";
  globalThis.fetch = (async (input: string | URL | Request) => {
    requestedUrl = String(input);
    return jsonOk({ ok: true, items: [], total: 0, counts: { active: 0, archived: 0, trashed: 0 }, limit: 20, offset: 0 });
  }) as typeof globalThis.fetch;
  try {
    await loadDesktopManagedSessions("http://127.0.0.1:3000", { state: "active" });
    const url = new URL(requestedUrl);
    assert.equal(`${url.pathname}?${url.searchParams.toString()}`, "/api/sessions/managed?state=active&limit=20&offset=0");
  } finally {
    globalThis.fetch = original;
  }
});

test("managed list 400 responses surface the server error message", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = (async () => jsonOk({ ok: false, error: "Invalid state: nope" })) as typeof globalThis.fetch;
  try {
    await assert.rejects(
      () => loadDesktopManagedSessions("http://127.0.0.1:3000", { state: "nope" as never }),
      /Invalid state: nope/
    );
  } finally {
    globalThis.fetch = original;
  }
});

test("managed preview loads the transcript and extraction status reads the derived receipt", async () => {
  const original = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    urls.push(url);
    if (url.includes("/api/sessions/managed/preview")) {
      return jsonOk({
        ok: true,
        preview: { conversationId: "conv-1", title: "T", state: "archived", readOnly: true, messages: [{ role: "user", content: "hi", createdAt: "2026-09-01T00:00:00.000Z" }] }
      });
    }
    return jsonOk({
      ok: true,
      extraction: {
        status: "saved",
        conversationId: "conv-1",
        messageRevision: "rev-9",
        processedThroughId: "m-9",
        savedMemoryIds: ["mem-1", "mem-2"],
        savedDocRefs: [{ docId: "doc-1" }],
        pendingCandidateIds: [],
        failureReasons: []
      }
    });
  }) as typeof globalThis.fetch;
  try {
    const preview = await loadDesktopManagedPreview("http://127.0.0.1:3000", "conv 1");
    assert.equal(preview.readOnly, true);
    assert.equal(preview.messages.length, 1);
    assert.equal(urls[0], "http://127.0.0.1:3000/api/sessions/managed/preview?conversationId=conv%201");
    const detail = await loadDesktopExtractionStatus("http://127.0.0.1:3000", "conv-1");
    assert.equal(detail.status, "saved");
    assert.deepEqual(detail.savedMemoryIds, ["mem-1", "mem-2"]);
  } finally {
    globalThis.fetch = original;
  }
});

test("createDesktopManagedSelection posts current-page ids and returns the snapshot", async () => {
  const original = globalThis.fetch;
  let captured: { url: string; method: string; body: unknown } | null = null;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    captured = { url: String(input), method: init?.method ?? "GET", body: JSON.parse(String(init?.body)) };
    return jsonOk({ ok: true, selectionId: "sel-1", count: 3 });
  }) as typeof globalThis.fetch;
  try {
    const snapshot = await createDesktopManagedSelection("http://127.0.0.1:3000", ["a", "b", "c"]);
    assert.deepEqual(captured, {
      url: "http://127.0.0.1:3000/api/sessions/managed/selections",
      method: "POST",
      body: { targets: ["a", "b", "c"] }
    });
    assert.deepEqual(snapshot, { selectionId: "sel-1", count: 3 });
  } finally {
    globalThis.fetch = original;
  }
});

test("executeDesktopManagedBulk sends targets or a selectionId with the idempotency key", async () => {
  const original = globalThis.fetch;
  const calls: Array<{ body: unknown }> = [];
  globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
    calls.push({ body: JSON.parse(String(init?.body)) });
    return jsonOk({
      ok: true,
      operationId: "op-1",
      kind: "archive",
      counts: { total: 2, succeeded: 1, skipped: 1, failed: 0 },
      items: [
        { conversationId: "a", expectedVersion: 1, status: "succeeded", state: "archived", version: 2 },
        { conversationId: "b", expectedVersion: 1, status: "skipped", reason: "protected" }
      ]
    });
  }) as typeof globalThis.fetch;
  try {
    const byTargets = await executeDesktopManagedBulk("http://127.0.0.1:3000", {
      kind: "archive",
      targets: [{ conversationId: "a", expectedVersion: 1 }, { conversationId: "b", expectedVersion: 1 }],
      idempotencyKey: "idem-1"
    });
    assert.deepEqual(calls[0]?.body, {
      kind: "archive",
      targets: [{ conversationId: "a", expectedVersion: 1 }, { conversationId: "b", expectedVersion: 1 }],
      idempotencyKey: "idem-1"
    });
    assert.equal(byTargets.operationId, "op-1");
    assert.equal(byTargets.items[1]?.reason, "protected");

    await executeDesktopManagedBulk("http://127.0.0.1:3000", {
      kind: "delete",
      selectionId: "sel-1",
      idempotencyKey: "idem-2"
    });
    assert.deepEqual(calls[1]?.body, { kind: "delete", selectionId: "sel-1", idempotencyKey: "idem-2" });
  } finally {
    globalThis.fetch = original;
  }
});

test("bulk retry and durable operation reads target their dedicated routes", async () => {
  const original = globalThis.fetch;
  const urls: Array<{ url: string; method: string }> = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    urls.push({ url: String(input), method: init?.method ?? "GET" });
    if (String(input).includes("/retry")) {
      assert.equal(String(init?.body), JSON.stringify({ operationId: "op-1" }));
    }
    return jsonOk({ ok: true, operationId: "op-1", kind: "delete", counts: { total: 1, succeeded: 0, skipped: 0, failed: 1 }, items: [] });
  }) as typeof globalThis.fetch;
  try {
    await retryDesktopManagedBulk("http://127.0.0.1:3000", "op-1");
    const operation = await loadDesktopBulkOperation("http://127.0.0.1:3000", "op 1");
    assert.equal(operation.counts.failed, 1);
    assert.deepEqual(urls, [
      { url: "http://127.0.0.1:3000/api/sessions/managed/bulk/retry", method: "POST" },
      { url: "http://127.0.0.1:3000/api/sessions/managed/bulk/operations/op%201", method: "GET" }
    ]);
  } finally {
    globalThis.fetch = original;
  }
});

test("describeDesktopDelete returns the recovery facts for the confirmation dialog", async () => {
  const original = globalThis.fetch;
  let requestedUrl = "";
  globalThis.fetch = (async (input: string | URL | Request) => {
    requestedUrl = String(input);
    return jsonOk({
      ok: true,
      count: 12,
      retentionDays: 30,
      retainsMemoriesAndArtifacts: true,
      searchRemovedImmediately: true,
      retainedItemsPath: "/settings/memory"
    });
  }) as typeof globalThis.fetch;
  try {
    const facts = await describeDesktopDelete("http://127.0.0.1:3000", 12);
    assert.equal(requestedUrl, "http://127.0.0.1:3000/api/sessions/managed/bulk/describe-delete?count=12");
    assert.equal(facts.retentionDays, 30);
    assert.equal(facts.retainsMemoriesAndArtifacts, true);
  } finally {
    globalThis.fetch = original;
  }
});

test("executeDesktopManagedExtraction posts the gated mode and projects per-item outcomes", async () => {
  const original = globalThis.fetch;
  const calls: Array<{ url: string; body: unknown }> = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), body: JSON.parse(String(init?.body)) });
    return jsonOk({
      ok: true,
      mode: "extract-and-archive",
      idempotencyKey: "idem-9",
      counts: { total: 2, archived: 1, failed: 1 },
      items: [
        { conversationId: "a", status: "saved", archived: true, messageRevision: "rev-1", processedThroughId: "m-1", failureReasons: [] },
        { conversationId: "b", status: "failed", archived: false, archiveReason: "pending review", messageRevision: "rev-2", processedThroughId: null, failureReasons: ["model output malformed"] }
      ]
    });
  }) as typeof globalThis.fetch;
  try {
    const result = await executeDesktopManagedExtraction("http://127.0.0.1:3000", {
      mode: "extract-and-archive",
      targets: [{ conversationId: "a", expectedVersion: 3 }, { conversationId: "b" }],
      idempotencyKey: "idem-9"
    });
    assert.equal(calls[0]?.url, "http://127.0.0.1:3000/api/sessions/managed/extraction");
    assert.deepEqual(calls[0]?.body, {
      mode: "extract-and-archive",
      targets: [{ conversationId: "a", expectedVersion: 3 }, { conversationId: "b" }],
      idempotencyKey: "idem-9"
    });
    assert.equal(result.counts.archived, 1);
    assert.equal(result.items[1]?.archiveReason, "pending review");
  } finally {
    globalThis.fetch = original;
  }
});

test("session auto-archive policy routes map to fine-grained settings operations", async () => {
  const original = globalThis.fetch;
  const calls: Array<{ url: string; method: string; body: unknown }> = [];
  const overview = {
    ok: true,
    policy: { enabled: true, inactiveDays: 30, bots: { personal: { mode: "custom", inactiveDays: 7 } } },
    previewCount: 4,
    lastRun: { runId: "r1", startedAt: "2026-09-07T00:00:00.000Z", finishedAt: "2026-09-07T00:01:00.000Z", status: "completed", candidateCount: 5, archivedCount: 4, skippedCount: 1, failedCount: 0 }
  };
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : null });
    if (calls.length === 1) return jsonOk(overview);
    return jsonOk(overview);
  }) as typeof globalThis.fetch;
  try {
    const loaded = await loadDesktopSessionAutoArchive("http://127.0.0.1:3000");
    assert.equal(loaded.previewCount, 4);
    assert.equal(loaded.lastRun?.archivedCount, 4);

    const previewCount = await previewDesktopSessionAutoArchive("http://127.0.0.1:3000", {
      enabled: false, inactiveDays: 14, bots: {}
    });
    assert.equal(previewCount, 4);

    await saveDesktopSessionAutoArchiveGlobal("http://127.0.0.1:3000", { enabled: true, inactiveDays: 30 });
    await saveDesktopSessionAutoArchiveBot("http://127.0.0.1:3000", "work", { mode: "custom", inactiveDays: 90 });
    await deleteDesktopSessionAutoArchiveBot("http://127.0.0.1:3000", "work");

    assert.deepEqual(calls.map((call) => [call.method, call.body]), [
      ["GET", null],
      ["POST", { policy: { enabled: false, inactiveDays: 14, bots: {} } }],
      ["PUT", { global: { enabled: true, inactiveDays: 30 } }],
      ["PUT", { botId: "work", bot: { mode: "custom", inactiveDays: 90 } }],
      ["DELETE", { botId: "work" }]
    ]);
  } finally {
    globalThis.fetch = original;
  }
});


test("Desktop System transport reads configuration and submits only the requested field patch", async () => {
  const original = globalThis.fetch;
  const requests: Array<{ url: string; method: string; body?: unknown }> = [];
  const config = { budget: { maxToolCalls: 100, maxToolFailures: 6, maxModelAttempts: 12 } };
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    requests.push({ url: String(url), method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return new Response(JSON.stringify({ ok: true, config }), { status: 200 });
  }) as typeof globalThis.fetch;
  try {
    assert.deepEqual(await loadDesktopSystem("http://127.0.0.1:3000"), config);
    assert.deepEqual(await saveDesktopSystem("http://127.0.0.1:3000", { budget: { maxModelAttempts: 12 } }), config);
    assert.deepEqual(requests, [
      { url: "http://127.0.0.1:3000/api/desktop/system", method: "GET", body: undefined },
      { url: "http://127.0.0.1:3000/api/desktop/system", method: "PATCH", body: { budget: { maxModelAttempts: 12 } } }
    ]);
  } finally { globalThis.fetch = original; }
});

test("shared Agent rules read the global scope and save only AGENTS.md", async () => {
  const original = globalThis.fetch;
  const requests: Array<{ url: string; body: unknown }> = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    requests.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : null });
    return new Response(JSON.stringify({ ok: true, files: { "AGENTS.md": "shared rules" } }), { status: 200 });
  }) as typeof globalThis.fetch;
  try {
    assert.equal(await loadDesktopSharedAgentRules("http://localhost:3040"), "shared rules");
    assert.equal(await saveDesktopSharedAgentRules("http://localhost:3040", "new rules"), "shared rules");
    assert.equal(requests[0].url, "http://localhost:3040/api/desktop/profile-files?scope=global");
    assert.equal(requests[1].url, "http://localhost:3040/api/desktop/profile-files");
    assert.deepEqual(requests[1].body, { scope: "global", files: { "AGENTS.md": "new rules" } });
  } finally { globalThis.fetch = original; }
});

test("desktop notifications API preserves default unread endpoint and forwards history filters", async () => {
  const original = globalThis.fetch;
  const requests: Array<{ url: string; method: string; body: unknown }> = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    requests.push({ url: String(url), method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : null });
    return new Response(JSON.stringify({ ok: true, notifications: [] }), { status: 200 });
  }) as typeof globalThis.fetch;
  try {
    await loadDesktopNotifications("http://localhost:3040");
    await loadDesktopNotifications("http://localhost:3040", { status: "all", type: "plan-completed", limit: 150 });
    await markDesktopNotificationsRead("http://localhost:3040", ["n1"]);
    await markDesktopNotificationsRead("http://localhost:3040", undefined, { status: "all", limit: 200 });
    assert.deepEqual(requests, [
      { url: "http://localhost:3040/api/desktop/notifications", method: "GET", body: null },
      { url: "http://localhost:3040/api/desktop/notifications?status=all&type=plan-completed&limit=150", method: "GET", body: null },
      { url: "http://localhost:3040/api/desktop/notifications", method: "POST", body: { action: "mark_read", ids: ["n1"] } },
      { url: "http://localhost:3040/api/desktop/notifications", method: "POST", body: { action: "mark_all_read", status: "all", limit: 200 } }
    ]);
  } finally {
    globalThis.fetch = original;
  }
});

test("loadDesktopServiceHealth fetches /health without caching and degrades to null", async () => {
  const original = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    urls.push(`${String(url)} cache=${init?.cache ?? "default"}`);
    return new Response(JSON.stringify({ status: "ok", buildId: "abc123", gitSha: "abc123", startedAt: "2026-12-28T00:00:00.000Z", sourceStale: false }), { status: 200 });
  }) as typeof globalThis.fetch;
  try {
    const health = await loadDesktopServiceHealth("http://localhost:3040/");
    assert.equal(health?.buildId, "abc123");
    assert.equal(urls[0], "http://localhost:3040/health cache=no-store");
    globalThis.fetch = (async () => {
      throw new Error("offline");
    }) as typeof globalThis.fetch;
    assert.equal(await loadDesktopServiceHealth("http://localhost:3040"), null);
    assert.equal(await loadDesktopServiceHealth(""), null);
  } finally {
    globalThis.fetch = original;
  }
});
