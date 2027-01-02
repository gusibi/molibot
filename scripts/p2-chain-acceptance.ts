/**
 * Real-chain acceptance checks for MOMO routing decisions and routing profiles.
 * Read-only against owner settings; writes only to a throwaway temp store.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { SettingsStore } from "$lib/server/settings/store.js";
import { createDecisionModelProvider } from "$lib/server/agent/decision/adaptiveThinking.js";
import type { DecisionProvider } from "$lib/server/agent/decision/contracts.js";
import {
  classifySuperMomoRoute,
  resolveSuperMomoRouteProviders
} from "$lib/server/superMomo/routeClassifier.js";
import { routeSuperMomoRequest, type ModelClassifyInput, type RouterContext } from "$lib/server/superMomo/router.js";
import { SuperMomoService } from "$lib/server/superMomo/service.js";
import { SuperMomoStore } from "$lib/server/superMomo/store.js";
import type { SuperMomoAccess, SuperMomoScopeContext } from "$lib/server/superMomo/config.js";
import type { SuperMomoScope } from "$lib/shared/superMomo.js";

const settings = new SettingsStore().load();

const input: ModelClassifyInput = {
  text: "智元是哪个公司",
  defaultAgentId: "default",
  allowedTargets: [
    { kind: "agent", agentId: "default" },
    { kind: "agent", agentId: "agent-tech-expert" }
  ],
  agentOptions: [
    { id: "default", name: "Momo", description: "默认助手" },
    { id: "agent-tech-expert", name: "Linus", description: "技术专家" }
  ],
  projectOptions: []
};

function providerList(providers: DecisionProvider[]) {
  return providers.map((provider) => {
    const value = provider as unknown as { model?: { id?: string; provider?: string }; providerId?: string };
    return {
      class: provider.constructor.name,
      provider: value.providerId ?? value.model?.provider,
      model: value.model?.id
    };
  });
}

console.log("== provider chain ==");
console.log("route", JSON.stringify(providerList(await resolveSuperMomoRouteProviders(settings))));
console.log("generation", JSON.stringify(providerList(await resolveSuperMomoRouteProviders(settings, true))));

console.log("== failover: auth 401 primary -> real secondary ==");
{
  const attempts: string[] = [];
  const decisions: unknown[] = [];
  const failing: DecisionProvider = {
    async decide() { throw new Error("Jev request failed (HTTP 401)"); }
  };
  const llmConfig = settings.adaptiveThinking.decisionModels.find((model) => model.id === "llm");
  const realSecondary = llmConfig ? await createDecisionModelProvider(settings, llmConfig) : null;
  const providers = [failing, ...(realSecondary ? [realSecondary] : [])];
  const started = Date.now();
  const result = await classifySuperMomoRoute(input, {
    providers,
    timeoutMs: 8000,
    onAttempt: (outcome) => attempts.push(outcome),
    onDecision: (value) => decisions.push(value)
  });
  console.log(JSON.stringify({ elapsedMs: Date.now() - started, attempts, result, decision: decisions.at(-1) }));
}

console.log("== failover: real network failure on primary JEV -> next configured provider ==");
{
  const broken = structuredClone(settings);
  const first = broken.adaptiveThinking.decisionModels.find((model) => model.id === "jev");
  if (first) first.baseUrl = "http://127.0.0.1:9";
  const attempts: string[] = [];
  const decisions: unknown[] = [];
  const started = Date.now();
  const result = await classifySuperMomoRoute(input, {
    settings: broken,
    timeoutMs: 8000,
    onAttempt: (outcome) => attempts.push(outcome),
    onDecision: (value) => decisions.push(value)
  });
  console.log(JSON.stringify({ elapsedMs: Date.now() - started, attempts, result, decision: decisions.at(-1) }));
}

console.log("== all providers fail -> focus retained ==");
{
  const attempts: string[] = [];
  const failing: DecisionProvider = { async decide() { throw new Error("all failed"); } };
  const started = Date.now();
  const nullResult = await classifySuperMomoRoute(input, {
    providers: [failing, failing],
    timeoutMs: 500,
    onAttempt: (outcome) => attempts.push(outcome)
  });
  const focus = { kind: "agent" as const, agentId: "default", conversationId: "conv-latest", sessionId: "conv-latest" };
  const access: SuperMomoAccess = {
    enabled: true, agentIds: ["default", "agent-tech-expert"], projectIds: [], defaultAgentId: "default", timezone: "Asia/Shanghai"
  };
  const context: RouterContext = {
    text: "大巴为什么这么便宜？",
    scope: "app",
    access,
    projects: [],
    agents: [{ id: "default", name: "Momo" }, { id: "agent-tech-expert", name: "Linus" }],
    focus,
    recentRequests: [{
      id: "req-1", scopeKey: "s", operatorId: "owner", text: "大巴从哪里买票？", action: "start", routeKind: "agent",
      target: { kind: "agent", agentId: "default" }, status: "completed", agentId: "default",
      conversationId: "conv-latest", sessionId: "conv-latest",
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), completedAt: new Date().toISOString(), firstSendSeq: 1
    }],
    recentSessions: [],
    activeRequests: [],
    operatorId: "owner",
    classifyWithModel: () => classifySuperMomoRoute(input, { providers: [failing, failing], timeoutMs: 500, onAttempt: (outcome) => attempts.push(outcome) })
  };
  const decision = await routeSuperMomoRequest(context);
  console.log(JSON.stringify({ elapsedMs: Date.now() - started, attempts, classifierReturned: nullResult, decision: {
    action: decision.action, target: decision.target, session: decision.session, reason: decision.reason, usedModel: decision.usedModel, newSession: decision.newSession
  } }));
}

console.log("== explicitly unavailable target not substituted ==");
{
  const access: SuperMomoAccess = {
    enabled: true, agentIds: ["default"], projectIds: [], defaultAgentId: "default", timezone: "Asia/Shanghai"
  };
  const decision = await routeSuperMomoRequest({
    text: "让审计助手核对这份报表",
    scope: "telegram" as unknown as RouterContext["scope"],
    access,
    projects: [],
    agents: [{ id: "default", name: "Momo" }],
    recentSessions: [],
    activeRequests: [],
    operatorId: "owner",
    explicitTarget: { kind: "agent", agentId: "audit-agent" }
  });
  console.log(JSON.stringify({ action: decision.action, reason: decision.reason, blockedReason: decision.blockedReason, target: decision.target }));
}

console.log("== profile real generation / cache / refresh ==");
{
  const dir = mkdtempSync(path.join(tmpdir(), "p2-profile-acceptance-"));
  const dbPath = path.join(dir, "super-momo.sqlite");
  const store = new SuperMomoStore(dbPath);
  try {
    const scenario = structuredClone(settings);
    const tech = {
      id: "p2-profile-agent",
      name: "验收技术助手",
      description: "帮助用户排查本地工程问题并总结技术方案。",
      enabled: true,
      permissionMode: "manual" as const
    };
    scenario.agents = [
      { id: "default", name: "Momo", description: "默认助手", enabled: true, permissionMode: "manual" as const },
      tech
    ];
    scenario.defaultAgentId = "default";
    const access: SuperMomoAccess = {
      enabled: true, agentIds: ["default", "p2-profile-agent"], projectIds: ["p1"],
      defaultAgentId: "default", timezone: "Asia/Shanghai"
    };
    const project = { id: "p1", name: "Market Digest", instructions: "市场周报与财报摘要", customCommands: [] };
    let currentSettings = scenario;
    const resolveScopeContext = (scope: SuperMomoScope): SuperMomoScopeContext => ({
      scopeKey: `app:owner:ws-acceptance`,
      access,
      workspaceId: "ws-acceptance",
      settings: currentSettings
    });
    const service = new SuperMomoService({
      store,
      resolveScopeContext,
      getProject: (id: string) => id === project.id ? project : undefined,
      routeClassifier: null,
      preferences: null
    });
    const appScope: SuperMomoScope = { kind: "app", operatorId: "owner", workspaceId: "ws-acceptance" };

    let started = Date.now();
    const [first, concurrent] = await Promise.all([
      service.initializeAppRoutingProfile(appScope, "p2-profile-agent"),
      service.initializeAppRoutingProfile(appScope, "p2-profile-agent")
    ]);
    const firstMs = Date.now() - started;
    const startedCached = Date.now();
    const cached = await service.initializeAppRoutingProfile(appScope, "p2-profile-agent", false);
    const cachedMs = Date.now() - startedCached;
    await new Promise((resolve) => setTimeout(resolve, 5));
    started = Date.now();
    const refreshed = await service.initializeAppRoutingProfile(appScope, "p2-profile-agent", true);
    const refreshMs = Date.now() - started;
    console.log("agent", JSON.stringify({
      firstMs, cachedMs, refreshMs,
      concurrentSameUpdatedAt: first.updatedAt === concurrent.updatedAt,
      cachedSameUpdatedAt: cached.updatedAt === first.updatedAt,
      refreshedChanged: refreshed.updatedAt !== first.updatedAt,
      profile: refreshed
    }));

    started = Date.now();
    const projectFirst = await service.initializeProjectRoutingProfile(appScope, "p1");
    const projectFirstMs = Date.now() - started;
    started = Date.now();
    const projectCached = await service.initializeProjectRoutingProfile(appScope, "p1");
    const projectCachedMs = Date.now() - started;
    await new Promise((resolve) => setTimeout(resolve, 5));
    started = Date.now();
    const projectRefreshed = await service.initializeProjectRoutingProfile(appScope, "p1", true);
    const projectRefreshMs = Date.now() - started;
    console.log("project", JSON.stringify({
      firstMs: projectFirstMs, cachedMs: projectCachedMs, refreshMs: projectRefreshMs,
      cachedSameUpdatedAt: projectCached.updatedAt === projectFirst.updatedAt,
      refreshedChanged: projectRefreshed.updatedAt !== projectFirst.updatedAt,
      profile: projectRefreshed
    }));

    // Refresh failure with unusable generation configuration must keep the previous profile.
    const broken = structuredClone(scenario);
    for (const model of broken.adaptiveThinking.decisionModels) model.enabled = false;
    broken.customProviders = [
      ...(broken.customProviders ?? []),
      {
        id: "broken-provider", name: "Broken", enabled: true, protocol: "openai-compatible",
        baseUrl: "http://127.0.0.1:9", apiKey: "local-invalid-key", defaultModel: "x", models: [{ id: "x", enabled: true, tags: ["text"] }]
      } as typeof broken.customProviders[number]
    ];
    broken.modelRouting.textModelKey = "custom|broken-provider|x";
    broken.modelFallback = { ...broken.modelFallback, mode: "off" };
    currentSettings = broken;
    let refreshError = "";
    try {
      await service.initializeAppRoutingProfile(appScope, "p2-profile-agent", true);
    } catch (error) {
      refreshError = error instanceof Error ? error.message : String(error);
    }
    currentSettings = scenario;
    const afterFailure = store.listAppAgentRoutingProfiles("app:owner:ws-acceptance").get("p2-profile-agent");
    console.log("agentRefreshFailure", JSON.stringify({
      error: refreshError,
      previousProfileKept: afterFailure?.updatedAt === refreshed.updatedAt && afterFailure?.name === refreshed.name
    }));

    const reloaded = new SuperMomoStore(dbPath);
    try {
      const savedAgent = reloaded.listAppAgentRoutingProfiles("app:owner:ws-acceptance").get("p2-profile-agent");
      const savedProject = reloaded.listProjectRoutingProfiles("ws-acceptance").get("p1");
      console.log("persisted", JSON.stringify({
        agentUpdatedAt: savedAgent?.updatedAt,
        projectUpdatedAt: savedProject?.updatedAt,
        agentMatches: savedAgent?.updatedAt === refreshed.updatedAt,
        projectMatches: savedProject?.updatedAt === projectRefreshed.updatedAt
      }));
    } finally {
      reloaded.close();
    }
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
}
