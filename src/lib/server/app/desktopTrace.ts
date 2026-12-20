import { dateKeys, shiftDateKey } from "$lib/server/usage/timeWindow";
import type { SessionStore } from "$lib/server/sessions/store";
import { botAgentId } from "$lib/server/sessions/executionIdentity.js";
import type { DesktopModelOutcomes } from "$lib/shared/desktop";
import type { TraceFactRecord } from "$lib/server/agent/hooks/traceStore.js";
import type {
  DesktopAgentActionKind,
  DesktopAgentActionStatus,
  DesktopAgentActionStepItem,
  DesktopAgentActivityItem,
  DesktopAgentActivityRunItem,
  DesktopMemoryExtractionTrigger,
  DesktopSubagentActivityItem,
  DesktopTraceEntityRow,
  DesktopTraceFact,
  DesktopTraceFactType,
  DesktopTraceModelRow,
  DesktopTraceRange,
  DesktopTraceSkillRow,
  DesktopTraceSummary,
  DesktopTraceToolRow,
  DesktopTraceTotals,
  DesktopTracePerformance,
  DesktopTraceTrendPoint
} from "$lib/shared/desktop";
import type { RuntimeSettings } from "$lib/server/settings/schema";

const KNOWN_RANGES: DesktopTraceRange[] = ["today", "yesterday", "last7Days", "last30Days"];
const KNOWN_FACT_TYPES: DesktopTraceFactType[] = ["all", "run", "model_call", "tool_call", "skill_usage", "subagent_task", "runtime_notice", "approval", "input_enrichment", "memory_extraction", "compaction"];
const KNOWN_MEMORY_TRIGGERS = new Set<DesktopMemoryExtractionTrigger>(["idle", "long_session", "daily", "daily_reflection", "manual"]);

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

export function sanitizeDesktopTraceRange(input: unknown): DesktopTraceRange {
  const value = String(input ?? "").trim();
  return KNOWN_RANGES.includes(value as DesktopTraceRange) ? value as DesktopTraceRange : "today";
}

export function sanitizeDesktopTraceQuery(input: Partial<Record<keyof DesktopTraceQuery, unknown>>): DesktopTraceQuery {
  const factType = String(input.factType ?? "all").trim() as DesktopTraceFactType;
  return {
    range: sanitizeDesktopTraceRange(input.range),
    factType: KNOWN_FACT_TYPES.includes(factType) ? factType : "all",
    botId: String(input.botId ?? "").trim(),
    channel: String(input.channel ?? "").trim(),
    chatId: String(input.chatId ?? "").trim(),
    sessionId: String(input.sessionId ?? "").trim(),
    runId: String(input.runId ?? "").trim(),
    agentId: String(input.agentId ?? "").trim(),
    modelId: String(input.modelId ?? "").trim(),
    page: Math.max(1, Math.round(Number(input.page) || 1)),
    pageSize: Math.max(10, Math.min(100, Math.round(Number(input.pageSize) || 20)))
  };
}

function safeString(value: string | undefined, fallback = "unknown"): string {
  return String(value ?? "").trim() || fallback;
}

export function resolveDesktopTraceWindow(range: DesktopTraceRange, timeZone: string): { startDate: string; endDate: string } {
  const today = dateKeys(timeZone)(new Date());
  if (range === "today") return { startDate: today, endDate: today };
  if (range === "yesterday") {
    const yesterday = shiftDateKey(today, -1);
    return { startDate: yesterday, endDate: yesterday };
  }
  return { startDate: shiftDateKey(today, range === "last7Days" ? -6 : -29), endDate: today };
}

function averageDuration(facts: TraceFactRecord[]): number {
  const durations = facts.map((fact) => fact.durationMs).filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  return durations.length > 0 ? Math.round(durations.reduce((sum, value) => sum + value, 0) / durations.length) : 0;
}

function skillLevel(fact: TraceFactRecord): "triggered" | "loaded" | "executed" {
  const level = String(fact.payload?.level ?? "").trim();
  if (level === "executed") return "executed";
  if (level === "loaded") return "loaded";
  return "triggered";
}

function countOutcomes(facts: TraceFactRecord[]): DesktopModelOutcomes {
  const counts: DesktopModelOutcomes = { success: 0, error: 0, pending: 0, aborted: 0, blocked: 0, other: 0 };
  for (const fact of facts) {
    const key = fact.status === "started" || fact.status === "waiting" ? "pending" : fact.status === "info" || fact.status === "warning" ? "other" : fact.status;
    counts[key] += 1;
  }
  return counts;
}

export function modelOutcomes(facts: TraceFactRecord[]): DesktopModelOutcomes {
  return countOutcomes(facts.filter(fact => fact.factType === "model_call"));
}

function tracePerformance(facts: TraceFactRecord[]): DesktopTracePerformance {
  const runs = new Map<string, TraceFactRecord>();
  const result: DesktopTracePerformance = { runOutcomes: modelOutcomes([]), estimatedCostUsd: null, pricedModelCalls: 0, inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  for (const fact of facts) {
    if (fact.factType === "run") {
      const previous = runs.get(fact.runId);
      if (!previous || previous.updatedAt < fact.updatedAt) runs.set(fact.runId, fact);
    }
    if (fact.factType !== "model_call") continue;
    result.inputTokens += fact.inputTokens ?? 0;
    result.cacheReadTokens += fact.cacheReadTokens ?? 0;
    result.cacheWriteTokens += fact.cacheWriteTokens ?? 0;
    const cost = fact.payload.estimatedCostUsd;
    if (typeof cost === "number" && Number.isFinite(cost) && cost >= 0) {
      result.estimatedCostUsd = (result.estimatedCostUsd ?? 0) + cost;
      result.pricedModelCalls += 1;
    }
  }
  result.runOutcomes = countOutcomes([...runs.values()]);
  return result;
}

function isMcpCall(fact: TraceFactRecord): boolean {
  return fact.factType === "tool_call" && Boolean(fact.name?.startsWith("mcp__"));
}

function buildTraceTrend(facts: TraceFactRecord[], window: { startDate: string; endDate: string }, timeZone: string): DesktopTraceTrendPoint[] {
  const hourly = window.startDate === window.endDate;
  const localDay = dateKeys(timeZone);
  const hour = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hourCycle: "h23" });
  const points = new Map<string, DesktopTraceTrendPoint>();
  if (hourly) {
    for (let h = 0; h < 24; h += 1) {
      const label = `${String(h).padStart(2, "0")}:00`;
      const key = `${window.startDate}T${label}`;
      points.set(key, { key, label, modelCalls: 0, toolCalls: 0, mcpCalls: 0 });
    }
  } else {
    for (let day = window.startDate; day <= window.endDate; day = shiftDateKey(day, 1)) points.set(day, { key: day, label: day.slice(5), modelCalls: 0, toolCalls: 0, mcpCalls: 0 });
  }
  for (const fact of facts) {
    const day = localDay(fact.createdAt);
    const point = points.get(hourly ? `${day}T${hour.format(new Date(fact.createdAt))}:00` : day);
    if (!point) continue;
    if (fact.factType === "model_call") point.modelCalls += 1;
    if (fact.factType === "tool_call") point[isMcpCall(fact) ? "mcpCalls" : "toolCalls"] += 1;
  }
  return [...points.values()];
}

export function computeDesktopTraceTotals(facts: TraceFactRecord[]): DesktopTraceTotals {
  const toolFacts = facts.filter((fact) => fact.factType === "tool_call");
  const modelFacts = facts.filter((fact) => fact.factType === "model_call");
  const skillFacts = facts.filter((fact) => fact.factType === "skill_usage");
  const executedToolFacts = toolFacts.filter((fact) => fact.status === "success" || fact.status === "error");
  return {
    ...tracePerformance(facts),
    mcpCalls: toolFacts.filter(isMcpCall).length,
    modelOutcomes: modelOutcomes(modelFacts),
    facts: facts.length,
    toolCalls: toolFacts.length,
    executedToolCalls: executedToolFacts.length,
    modelCalls: modelFacts.length,
    distinctTools: new Set(toolFacts.map((fact) => safeString(fact.name))).size,
    skillUsages: skillFacts.length,
    executedSkills: skillFacts.filter((fact) => skillLevel(fact) === "executed").length,
    distinctSkills: new Set(skillFacts.map((fact) => safeString(fact.name))).size,
    bots: new Set(facts.map((fact) => safeString(fact.botId))).size,
    channels: new Set(facts.map((fact) => fact.channel)).size,
    chats: new Set(facts.map((fact) => `${fact.channel}:${fact.chatId}`)).size,
    sessions: new Set(facts.map((fact) => fact.sessionId)).size,
    runs: new Set(facts.map((fact) => fact.runId)).size,
    failedTools: toolFacts.filter((fact) => fact.status === "error").length,
    blockedTools: toolFacts.filter((fact) => fact.status === "blocked").length,
    totalTokens: modelFacts.reduce((sum, fact) => sum + (fact.totalTokens ?? 0), 0),
    avgToolDurationMs: averageDuration(executedToolFacts),
    avgModelDurationMs: averageDuration(modelFacts.filter((fact) => fact.status === "success" || fact.status === "error"))
  };
}

function buildToolRows(facts: TraceFactRecord[]): DesktopTraceToolRow[] {
  const rows = new Map<string, DesktopTraceToolRow & { durationSum: number; durationCount: number }>();
  for (const fact of facts.filter((item) => item.factType === "tool_call")) {
    const name = safeString(fact.name);
    const row = rows.get(name) ?? { name, calls: 0, executedCalls: 0, success: 0, error: 0, blocked: 0, avgDurationMs: 0, durationSum: 0, durationCount: 0 };
    row.calls += 1;
    if (fact.status === "success" || fact.status === "error") row.executedCalls += 1;
    if (fact.status === "success") row.success += 1;
    if (fact.status === "error") row.error += 1;
    if (fact.status === "blocked") row.blocked += 1;
    if (typeof fact.durationMs === "number") { row.durationSum += fact.durationMs; row.durationCount += 1; }
    rows.set(name, row);
  }
  return [...rows.values()].map(({ durationSum, durationCount, ...row }) => ({ ...row, avgDurationMs: durationCount ? Math.round(durationSum / durationCount) : 0 })).sort((a, b) => b.calls - a.calls || a.name.localeCompare(b.name));
}

function buildSkillRows(facts: TraceFactRecord[]): DesktopTraceSkillRow[] {
  const rows = new Map<string, DesktopTraceSkillRow & { runIds: Set<string>; durationSum: number; durationCount: number }>();
  for (const fact of facts.filter((item) => item.factType === "skill_usage")) {
    const name = safeString(fact.name);
    const row = rows.get(name) ?? { name, scope: safeString(String(fact.payload?.scope ?? "")), calls: 0, triggered: 0, loaded: 0, executed: 0, runs: 0, avgDurationMs: 0, lastAt: fact.updatedAt, runIds: new Set(), durationSum: 0, durationCount: 0 };
    row.calls += 1;
    row[skillLevel(fact)] += 1;
    row.runIds.add(fact.runId);
    if (typeof fact.durationMs === "number") { row.durationSum += fact.durationMs; row.durationCount += 1; }
    if (fact.updatedAt > row.lastAt) row.lastAt = fact.updatedAt;
    rows.set(name, row);
  }
  return [...rows.values()].map(({ runIds, durationSum, durationCount, ...row }) => ({ ...row, runs: runIds.size, avgDurationMs: durationCount ? Math.round(durationSum / durationCount) : 0 })).sort((a, b) => b.calls - a.calls || a.name.localeCompare(b.name));
}

function buildModelRows(facts: TraceFactRecord[]): DesktopTraceModelRow[] {
  const rows = new Map<string, DesktopTraceModelRow & { durationSum: number; durationCount: number; apis: Set<string> }>();
  for (const fact of facts.filter((item) => item.factType === "model_call")) {
    const provider = safeString(fact.provider);
    const model = safeString(fact.model);
    const api = safeString(fact.api);
    const id = `${provider}::${model}`;
    const row = rows.get(id) ?? { id, outcomes: modelOutcomes([]), provider, model, api, apis: new Set<string>(), requests: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 0, avgDurationMs: 0, durationSum: 0, durationCount: 0 };
    const outcomes = modelOutcomes([fact]);
    for (const key of Object.keys(outcomes) as (keyof DesktopModelOutcomes)[]) row.outcomes[key] += outcomes[key];
    row.apis.add(api);
    row.requests += 1;
    row.inputTokens += fact.inputTokens ?? 0;
    row.outputTokens += fact.outputTokens ?? 0;
    row.cacheReadTokens += fact.cacheReadTokens ?? 0;
    row.cacheWriteTokens += fact.cacheWriteTokens ?? 0;
    row.totalTokens += fact.totalTokens ?? 0;
    const cost = fact.payload.estimatedCostUsd;
    if (typeof cost === "number" && Number.isFinite(cost) && cost >= 0) row.estimatedCostUsd = (row.estimatedCostUsd ?? 0) + cost;
    if (typeof fact.durationMs === "number") { row.durationSum += fact.durationMs; row.durationCount += 1; }
    rows.set(id, row);
  }
  // 成本视角：花销最大的模型排最前，与用量页的 token 排名口径一致。
  return [...rows.values()].map(({ durationSum, durationCount, apis, ...row }) => ({ ...row, api: [...apis].sort().join(", "), avgDurationMs: durationCount ? Math.round(durationSum / durationCount) : 0 })).sort((a, b) => b.totalTokens - a.totalTokens || b.requests - a.requests || a.model.localeCompare(b.model));
}

export interface TraceAttributionContext {
  settings?: RuntimeSettings;
  getConversationProjectId?: (sessionId: string) => string | null;
}

type ActorResolver = (fact: TraceFactRecord) => string;

function createActorResolver(context?: TraceAttributionContext): ActorResolver {
  const sessionProjectCache = new Map<string, string | null>();
  const lookupProjectId = (sessionId: string): string | null => {
    if (!sessionId || !context?.getConversationProjectId) return null;
    if (sessionProjectCache.has(sessionId)) return sessionProjectCache.get(sessionId) ?? null;
    const found = context.getConversationProjectId(sessionId) ?? null;
    sessionProjectCache.set(sessionId, found);
    return found;
  };
  return (fact: TraceFactRecord): string => {
    const rawAgentId = String(fact.payload?.agentId ?? "").trim();
    if (rawAgentId && rawAgentId !== "project") return rawAgentId;
    const payloadProjectId = String(fact.payload?.projectId ?? "").trim();
    const projectId = payloadProjectId || lookupProjectId(fact.sessionId);
    if (projectId) return `project:${projectId}`;
    if (rawAgentId === "project" || fact.channel === "project") return "project";
    if (context?.settings && fact.botId) {
      const boundAgentId = botAgentId(context.settings, fact.channel, fact.botId);
      if (boundAgentId) return boundAgentId;
    }
    return "unknown";
  };
}

type EntityAccumulator = DesktopTraceEntityRow & { facts: TraceFactRecord[]; runIds: Set<string>; tools: Set<string> };

function buildEntityRows(facts: TraceFactRecord[], kind: "agent" | "channel" | "bot" | "chat" | "session" | "run", resolveActor: ActorResolver): DesktopTraceEntityRow[] {
  const rows = new Map<string, EntityAccumulator>();
  for (const fact of facts) {
    const id = kind === "agent" ? resolveActor(fact) : kind === "channel" ? fact.channel : kind === "bot" ? safeString(fact.botId) : kind === "chat" ? `${fact.channel}:${fact.chatId}` : kind === "session" ? fact.sessionId : fact.runId;
    const label = kind === "chat" ? fact.chatId : id;
    const secondary = kind === "bot" ? fact.channel : kind === "chat" ? fact.channel : kind === "run" ? fact.sessionId : "";
    const row = rows.get(id) ?? { ...tracePerformance([]), facts: [], id, label, secondary, outcomes: modelOutcomes([]), runs: 0, toolCalls: 0, modelCalls: 0, distinctTools: 0, totalTokens: 0, lastAt: fact.updatedAt, runIds: new Set(), tools: new Set() };
    row.runIds.add(fact.runId);
    row.facts.push(fact);
    if (fact.factType === "tool_call") { row.toolCalls += 1; row.tools.add(safeString(fact.name)); }
    if (fact.factType === "model_call") {
      const outcomes = modelOutcomes([fact]);
      for (const key of Object.keys(outcomes) as (keyof DesktopModelOutcomes)[]) row.outcomes[key] += outcomes[key];
      row.modelCalls += 1; row.totalTokens += fact.totalTokens ?? 0; }
    if (fact.updatedAt > row.lastAt) row.lastAt = fact.updatedAt;
    rows.set(id, row);
  }
  return [...rows.values()].map(({ runIds, tools, facts, ...row }) => ({ ...row, ...tracePerformance(facts), runs: runIds.size, distinctTools: tools.size })).sort((a, b) => (kind === "agent" || kind === "channel" ? b.modelCalls - a.modelCalls : 0) || b.lastAt.localeCompare(a.lastAt));
}

function numberPayloadField(fact: TraceFactRecord, key: string): number | undefined {
  const value = fact.payload?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function memoryTriggerOf(fact: TraceFactRecord): DesktopMemoryExtractionTrigger | undefined {
  const raw = String(fact.payload?.memoryTrigger ?? fact.name ?? "").trim();
  return KNOWN_MEMORY_TRIGGERS.has(raw as DesktopMemoryExtractionTrigger)
    ? (raw as DesktopMemoryExtractionTrigger)
    : undefined;
}

function compactionTriggerOf(fact: TraceFactRecord): string | undefined {
  const raw = String(fact.payload?.compactionTrigger ?? fact.name ?? "").trim();
  return raw || undefined;
}

function matchesScopeFilters(fact: TraceFactRecord, query: DesktopTraceQuery, resolveActor: ActorResolver): boolean {
  if (query.agentId && resolveActor(fact) !== query.agentId) return false;
  if (query.modelId && `${safeString(fact.provider)}::${safeString(fact.model)}` !== query.modelId) return false;
  if (query.botId && fact.botId !== query.botId) return false;
  if (query.channel && fact.channel !== query.channel) return false;
  if (query.chatId && fact.chatId !== query.chatId) return false;
  if (query.sessionId && fact.sessionId !== query.sessionId) return false;
  if (query.runId && fact.runId !== query.runId) return false;
  return true;
}

function projectFact(fact: TraceFactRecord): DesktopTraceFact {
  const memoryTrigger = fact.factType === "memory_extraction" ? memoryTriggerOf(fact) : undefined;
  const scannedMessages = fact.factType === "memory_extraction" ? numberPayloadField(fact, "scannedMessages") : undefined;
  const committedMemories = fact.factType === "memory_extraction" ? numberPayloadField(fact, "committedMemories") : undefined;
  const createdCandidates = fact.factType === "memory_extraction" ? numberPayloadField(fact, "createdCandidates") : undefined;
  const scannedConversations = fact.factType === "memory_extraction" ? numberPayloadField(fact, "scannedConversations") : undefined;
  const idleExtractedConversations = fact.factType === "memory_extraction" ? numberPayloadField(fact, "idleExtractedConversations") : undefined;
  const fallbackExtractedConversations = fact.factType === "memory_extraction" ? numberPayloadField(fact, "fallbackExtractedConversations") : undefined;
  const compactionTrigger = fact.factType === "compaction" ? compactionTriggerOf(fact) : undefined;
  const beforeTokens = fact.factType === "compaction" ? numberPayloadField(fact, "beforeTokens") : undefined;
  const afterTokens = fact.factType === "compaction" ? numberPayloadField(fact, "afterTokens") : undefined;
  const summarizedMessages = fact.factType === "compaction" ? numberPayloadField(fact, "summarizedMessages") : undefined;
  const keptMessages = fact.factType === "compaction" ? numberPayloadField(fact, "keptMessages") : undefined;
  return {
    ...(fact.payload?.agentId ? { agentId: String(fact.payload.agentId) } : {}),
    id: fact.id,
    factType: fact.factType,
    runId: fact.runId,
    channel: fact.channel,
    botId: safeString(fact.botId),
    chatId: fact.chatId,
    sessionId: fact.sessionId,
    name: safeString(fact.name, ""),
    provider: safeString(fact.provider, ""),
    model: safeString(fact.model, ""),
    api: safeString(fact.api, ""),
    status: fact.status,
    durationMs: fact.durationMs ?? 0,
    inputTokens: fact.inputTokens ?? 0,
    outputTokens: fact.outputTokens ?? 0,
    cacheReadTokens: fact.cacheReadTokens ?? 0,
    cacheWriteTokens: fact.cacheWriteTokens ?? 0,
    totalTokens: fact.totalTokens ?? 0,
    updatedAt: fact.updatedAt,
    ...(memoryTrigger !== undefined ? { memoryTrigger } : {}),
    ...(scannedMessages !== undefined ? { scannedMessages } : {}),
    ...(committedMemories !== undefined ? { committedMemories } : {}),
    ...(createdCandidates !== undefined ? { createdCandidates } : {}),
    ...(scannedConversations !== undefined ? { scannedConversations } : {}),
    ...(idleExtractedConversations !== undefined ? { idleExtractedConversations } : {}),
    ...(fallbackExtractedConversations !== undefined ? { fallbackExtractedConversations } : {}),
    ...(compactionTrigger !== undefined ? { compactionTrigger } : {}),
    ...(beforeTokens !== undefined ? { beforeTokens } : {}),
    ...(afterTokens !== undefined ? { afterTokens } : {}),
    ...(summarizedMessages !== undefined ? { summarizedMessages } : {}),
    ...(keptMessages !== undefined ? { keptMessages } : {})
  };
}

export function buildDesktopTraceSummary(timeZone: string, rawQuery: Partial<DesktopTraceQuery>, sourceFacts: TraceFactRecord[], attribution?: TraceAttributionContext): DesktopTraceSummary {
  const query = sanitizeDesktopTraceQuery(rawQuery);
  const resolveActor = createActorResolver(attribution);
  const window = resolveDesktopTraceWindow(query.range, timeZone);
  const localDateKey = dateKeys(timeZone);
  const windowFacts = sourceFacts.filter((fact) => {
    const day = localDateKey(fact.createdAt);
    return day >= window.startDate && day <= window.endDate;
  });
  const scopedFacts = windowFacts
    .filter((fact) => matchesScopeFilters(fact, query, resolveActor))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const filtered = query.factType === "all"
    ? scopedFacts
    : scopedFacts.filter((fact) => fact.factType === query.factType);
  const memoryExtractions = scopedFacts
    .filter((fact) => fact.factType === "memory_extraction")
    .slice(0, 20)
    .map(projectFact);
  const compactions = scopedFacts
    .filter((fact) => fact.factType === "compaction")
    .slice(0, 20)
    .map(projectFact);
  const start = (query.page - 1) * query.pageSize;
  return {
    timezone: timeZone,
    generatedAt: new Date().toISOString(),
    range: query.range,
    window,
    filters: { factType: query.factType, agentId: query.agentId, modelId: query.modelId, botId: query.botId, channel: query.channel, chatId: query.chatId, sessionId: query.sessionId, runId: query.runId },
    options: {
      models: [...new Map(windowFacts.filter(fact => fact.factType === "model_call").map(fact => [`${safeString(fact.provider)}::${safeString(fact.model)}`, `${safeString(fact.provider)} / ${safeString(fact.model)}`])).entries()].map(([value, label]) => ({ value, label })),
      agents: [...new Set(windowFacts.map(fact => resolveActor(fact)))].sort().map(id => ({ id, label: id })),
      bots: [...new Set(windowFacts.map((fact) => safeString(fact.botId)))].sort(),
      channels: [...new Set(windowFacts.map((fact) => fact.channel))].sort()
    },
    totals: computeDesktopTraceTotals(filtered),
    trend: buildTraceTrend(filtered, window, timeZone),
    rankings: {
      tools: buildToolRows(filtered),
      skills: buildSkillRows(filtered),
      models: buildModelRows(filtered),
      agents: buildEntityRows(filtered, "agent", resolveActor),
      channels: buildEntityRows(filtered, "channel", resolveActor),
      bots: buildEntityRows(filtered, "bot", resolveActor),
      chats: buildEntityRows(filtered, "chat", resolveActor),
      sessions: buildEntityRows(filtered, "session", resolveActor),
      runs: buildEntityRows(filtered, "run", resolveActor)
    },
    facts: { items: filtered.slice(start, start + query.pageSize).map(projectFact), total: filtered.length, page: query.page, pageSize: query.pageSize },
    memoryExtractions,
    compactions
  };
}

const TERMINAL_ACTIVITY_WINDOW_MS = 10_000;
const ACTIVE_ACTIVITY_STALE_MS = 12 * 60_000;
const RECENT_ACTIVITY_HISTORY_MS = 24 * 60 * 60_000;
const RECENT_ACTIVITY_HISTORY_LIMIT = 8;
const ACTION_STEP_LIMIT = 12;

const ACTION_FACT_TYPES = new Set<DesktopAgentActionKind>([
  "tool_call",
  "model_call",
  "skill_usage",
  "subagent_task",
  "approval"
]);

function mapActionStatus(status: TraceFactRecord["status"]): DesktopAgentActionStatus {
  if (status === "waiting") return "waiting";
  if (status === "started") return "working";
  if (status === "blocked") return "blocked";
  if (status === "error" || status === "aborted") return "error";
  return "completed";
}

function actionStepName(fact: TraceFactRecord): string {
  if (fact.factType === "model_call") {
    return (fact.model || fact.name || fact.provider || "model").trim();
  }
  return (fact.name || fact.factType).trim();
}

function selectCurrentAction(steps: DesktopAgentActionStepItem[]): DesktopAgentActionStepItem | null {
  if (steps.length === 0) return null;
  const activePriority: Record<DesktopAgentActionKind, number> = {
    approval: 5,
    tool_call: 4,
    subagent_task: 3,
    skill_usage: 2,
    model_call: 1
  };
  const activeSteps = steps.filter((step) => step.status === "working" || step.status === "waiting");
  if (activeSteps.length > 0) {
    return [...activeSteps].sort((left, right) => {
      const priorityDelta = activePriority[right.kind] - activePriority[left.kind];
      if (priorityDelta !== 0) return priorityDelta;
      return Date.parse(right.startedAt) - Date.parse(left.startedAt);
    })[0] ?? null;
  }
  return steps[steps.length - 1] ?? null;
}

export function buildDesktopAgentActivity(settings: RuntimeSettings, facts: TraceFactRecord[], sessions: Pick<SessionStore, "getConversationProjectId">, nowMs = Date.now()): DesktopAgentActivityItem[] {
  const botDetails = new Map<string, { agentId?: string; name: string }>();
  for (const [channel, group] of Object.entries(settings.channels ?? {})) {
    for (const instance of group.instances ?? []) {
      botDetails.set(`${channel}:${instance.id}`, { agentId: botAgentId(settings, channel, instance.id), name: instance.name || instance.id });
    }
  }

  const subagentsByRun = new Map<string, DesktopSubagentActivityItem[]>();
  const stepsByRun = new Map<string, DesktopAgentActionStepItem[]>();
  const statsByRun = new Map<string, { toolCallCount: number; modelCallCount: number; skillCount: number; totalTokens: number; activeModel: string }>();
  for (const candidate of facts) {
    if (!candidate.runId) continue;
    const stats = statsByRun.get(candidate.runId) ?? {
      toolCallCount: 0,
      modelCallCount: 0,
      skillCount: 0,
      totalTokens: 0,
      activeModel: ""
    };
    if (candidate.factType === "tool_call") stats.toolCallCount += 1;
    if (candidate.factType === "model_call") {
      stats.modelCallCount += 1;
      stats.totalTokens += candidate.totalTokens ?? 0;
      const modelName = (candidate.model || candidate.name || "").trim();
      if (modelName) stats.activeModel = modelName;
    }
    if (candidate.factType === "skill_usage") stats.skillCount += 1;
    statsByRun.set(candidate.runId, stats);

    if (candidate.factType === "subagent_task") {
      const terminal = candidate.status !== "started" && candidate.status !== "waiting";
      const finishedAt = candidate.finishedAt ?? candidate.updatedAt;
      const item: DesktopSubagentActivityItem = {
        id: candidate.factId,
        name: candidate.name || "subagent",
        status: candidate.status === "started" || candidate.status === "waiting"
          ? "working"
          : candidate.status === "success" ? "completed" : "error",
        startedAt: candidate.startedAt ?? candidate.createdAt,
        finishedAt: terminal ? finishedAt : "",
        durationMs: typeof candidate.durationMs === "number" && Number.isFinite(candidate.durationMs)
          ? Math.max(0, Math.round(candidate.durationMs))
          : 0
      };
      const existing = subagentsByRun.get(candidate.runId) ?? [];
      existing.push(item);
      subagentsByRun.set(candidate.runId, existing);
    }
    if (ACTION_FACT_TYPES.has(candidate.factType as DesktopAgentActionKind)) {
      const kind = candidate.factType as DesktopAgentActionKind;
      const terminal = candidate.status !== "started" && candidate.status !== "waiting";
      const startedAt = candidate.startedAt ?? candidate.createdAt;
      const finishedAt = terminal ? (candidate.finishedAt ?? candidate.updatedAt) : "";
      const step: DesktopAgentActionStepItem = {
        id: candidate.factId || candidate.id,
        kind,
        name: actionStepName(candidate),
        status: mapActionStatus(candidate.status),
        startedAt,
        finishedAt,
        durationMs: typeof candidate.durationMs === "number" && Number.isFinite(candidate.durationMs)
          ? Math.max(0, Math.round(candidate.durationMs))
          : 0,
        ...(typeof candidate.totalTokens === "number" && candidate.totalTokens > 0 ? { totalTokens: candidate.totalTokens } : {}),
        ...(candidate.provider ? { provider: candidate.provider } : {})
      };
      const existingSteps = stepsByRun.get(candidate.runId) ?? [];
      existingSteps.push(step);
      stepsByRun.set(candidate.runId, existingSteps);
    }
  }

  const latestUpdateByRun = new Map<string, number>();
  for (const fact of facts) {
    if (!fact.runId) continue;
    const updated = Date.parse(fact.updatedAt);
    if (!Number.isFinite(updated)) continue;
    latestUpdateByRun.set(fact.runId, Math.max(latestUpdateByRun.get(fact.runId) ?? 0, updated));
  }

  const runsByAgent = new Map<string, DesktopAgentActivityRunItem[]>();
  const runFacts = facts
    .filter((fact) => fact.factType === "run" && fact.botId && !sessions.getConversationProjectId(fact.sessionId))
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));

  for (const fact of runFacts) {
    const bot = botDetails.get(`${fact.channel}:${fact.botId}`);
    const agentId = typeof fact.payload.agentId === "string" && fact.payload.agentId.trim()
      ? fact.payload.agentId.trim()
      : bot?.agentId;
    // A run on a Bot that no longer resolves to an Agent cannot be attributed.
    if (!agentId) continue;
    const terminal = fact.status !== "started" && fact.status !== "waiting";
    const finishedAt = fact.finishedAt ?? fact.updatedAt;
    const referenceAt = terminal ? Date.parse(finishedAt) : latestUpdateByRun.get(fact.runId) ?? Date.parse(fact.updatedAt);
    if (!Number.isFinite(referenceAt)) continue;
    if (!terminal && nowMs - referenceAt > ACTIVE_ACTIVITY_STALE_MS) continue;
    if (terminal && nowMs - referenceAt > RECENT_ACTIVITY_HISTORY_MS) continue;

    const orderedSteps = (stepsByRun.get(fact.runId) ?? [])
      .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt))
      .slice(-ACTION_STEP_LIMIT);
    const currentAction = selectCurrentAction(orderedSteps);
    const runStats = statsByRun.get(fact.runId);

    const run: DesktopAgentActivityRunItem = {
      status: fact.status === "started" || fact.status === "waiting" ? "working" : fact.status === "success" ? "completed" : "error",
      runId: fact.runId,
      sessionId: fact.sessionId,
      channel: fact.channel,
      botId: fact.botId ?? "",
      botName: bot?.name || fact.botId || "",
      taskPreview: typeof fact.payload.taskPreview === "string" ? fact.payload.taskPreview : "",
      startedAt: fact.startedAt ?? fact.createdAt,
      finishedAt: terminal ? finishedAt : "",
      subagents: (subagentsByRun.get(fact.runId) ?? []).sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt)),
      currentAction,
      steps: orderedSteps,
      toolCallCount: runStats?.toolCallCount ?? 0,
      modelCallCount: runStats?.modelCallCount ?? 0,
      skillCount: runStats?.skillCount ?? 0,
      totalTokens: runStats?.totalTokens ?? 0,
      activeModel: runStats?.activeModel ?? ""
    };
    const existing = runsByAgent.get(agentId) ?? [];
    if (!existing.some((item) => item.runId === run.runId)) existing.push(run);
    runsByAgent.set(agentId, existing);
  }

  const items: DesktopAgentActivityItem[] = [];
  for (const [agentId, allRuns] of runsByAgent) {
    const runs = allRuns
      .sort((left, right) => Date.parse(right.startedAt) - Date.parse(left.startedAt))
      .slice(0, RECENT_ACTIVITY_HISTORY_LIMIT);
    const current = runs.find((run) => run.status === "working")
      ?? runs.find((run) => run.finishedAt && nowMs - Date.parse(run.finishedAt) <= TERMINAL_ACTIVITY_WINDOW_MS);

    if (!current) {
      items.push({
        agentId,
        status: "idle",
        runId: "",
        channel: "",
        botId: "",
        botName: "",
        taskPreview: "",
        startedAt: "",
        finishedAt: "",
        subagents: [],
        currentAction: null,
        steps: [],
        toolCallCount: 0,
        modelCallCount: 0,
        skillCount: 0,
        totalTokens: 0,
        activeModel: "",
        runs
      });
      continue;
    }

    items.push({
      agentId,
      ...current,
      runs
    });
  }
  return items;
}
