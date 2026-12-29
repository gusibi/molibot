import { getRuntime } from "$lib/server/app/runtime.js";
import { storagePaths } from "$lib/server/infra/db/storage.js";
import { ConversationSearchIndex, tokenizeConversationSearch } from "$lib/server/sessions/conversationSearch.js";
import { listAuthorizedConversationSources } from "$lib/server/sessions/conversationAuthorization.js";
import { localDateKeyInTimeZone, normalizeTimeZone } from "$lib/server/time.js";
import { toWebExternalUserId } from "$lib/server/web/identity.js";
import type {
  SuperEntryRequest,
  SuperEntryScope,
  SuperEntrySearchHit,
  SuperEntrySearchQuery,
  SuperEntrySearchResult,
  SuperEntryTarget
} from "$lib/shared/superEntry.js";
import { resolveSuperEntryScope, type SuperEntryScopeContext } from "./config.js";
import { isSuperEntryEnabled } from "./config.js";
import { SuperEntryStore, superEntryScopeKey, isGroupScope } from "./store.js";
import { listDurableTasks, type DurableTaskSummary } from "./tasks.js";

const DATE_FILLER = /(昨天|今天|前天|上周|本周|最近|任务|进展|进度|完成情况|完成|情况|怎么样|如何|查询|查一下|帮我|搜索|找一下|记录|历史|的|了|吗|呢|一下|有哪些|什么)/g;

export function localMidnightUtc(dateKey: string, timeZone: string): Date {
  const [year, month, day] = dateKey.split("-").map(Number);
  const targetUtc = Date.UTC(year, month - 1, day, 0, 0, 0);
  const tz = normalizeTimeZone(timeZone);
  const offsetMs = (utcMs: number): number => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
    }).formatToParts(new Date(utcMs));
    const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
    const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
    return asUtc - utcMs;
  };
  let guess = targetUtc - offsetMs(targetUtc);
  guess = targetUtc - offsetMs(guess);
  return new Date(guess);
}

function shiftDateKey(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

export function resolveLocalDayRange(day: "today" | "yesterday", timeZone: string, now = new Date()): { from: string; to: string; fromMs: number; toMs: number } {
  const todayKey = localDateKeyInTimeZone(now, timeZone);
  const targetKey = day === "today" ? todayKey : shiftDateKey(todayKey, -1);
  const nextKey = shiftDateKey(targetKey, 1);
  const from = localMidnightUtc(targetKey, timeZone);
  const to = localMidnightUtc(nextKey, timeZone);
  return { from: from.toISOString(), to: to.toISOString(), fromMs: from.getTime(), toMs: to.getTime() };
}

export interface SuperEntrySearchDeps {
  store?: SuperEntryStore;
  now?: () => Date;
  resolveScopeContext?: (scope: SuperEntryScope) => SuperEntryScopeContext;
  tasks?: DurableTaskSummary[];
  ordinaryIndex?: { search: ConversationSearchIndex["search"]; close?: () => void } | null;
  listTasks?: (input: { ownerId: string; statuses?: string[] }) => DurableTaskSummary[];
}

function operatorIdOf(scope: SuperEntryScope): string {
  if (scope.kind === "app") return scope.operatorId;
  return scope.operatorId || scope.senderId || "owner";
}

function targetMatches(target: SuperEntryTarget | undefined, request: SuperEntryRequest | undefined): boolean {
  if (!target) return true;
  if (!request?.target) return false;
  if (target.kind !== request.target.kind) return false;
  return target.kind === "project"
    ? request.target.kind === "project" && target.projectId === request.target.projectId
    : request.target.kind === "agent" && target.agentId === request.target.agentId;
}

function taskVisible(task: DurableTaskSummary, scope: SuperEntryScope, projectIds: string[]): boolean {
  if (!task.projectId) return true;
  if (scope.kind === "app") return true;
  return projectIds.includes(task.projectId);
}

function tokenQueryMatches(query: string | undefined, text: string): boolean {
  if (!query?.trim()) return true;
  const tokens = tokenizeConversationSearch(query);
  if (tokens.length === 0) return true;
  const haystack = text.toLowerCase();
  return tokens.some((token) => haystack.includes(token.toLowerCase()));
}

export async function searchSuperEntry(input: SuperEntrySearchQuery, deps: SuperEntrySearchDeps = {}): Promise<SuperEntrySearchResult> {
  const scope = input.scope;
  if (scope.kind === "bot" && isGroupScope(scope)) {
    throw new Error("group_scope_cannot_search");
  }
  const resolved = deps.resolveScopeContext ? deps.resolveScopeContext(scope) : resolveSuperEntryScope(scope);
  const settings = resolved.settings;
  if (scope.kind === "bot" && (!isSuperEntryEnabled(settings, scope.channel, scope.instanceId) || !resolved.access.enabled)) {
    throw new Error("super_entry_disabled");
  }
  if (scope.kind === "bot" && !input.scope.timezone && !String(settings.timezone ?? "").trim()) {
    // resolveSuperEntryScope fills the timezone used by day ranges.
  }
  if (resolved.access.bindingError) throw new Error(resolved.access.bindingError);
  const scopeKey = resolved.scopeKey;
  const store = deps.store ?? new SuperEntryStore();
  const now = deps.now?.() ?? new Date();
  const timezone = input.timezone || resolved.access.timezone;

  const rawQuery = String(input.query ?? "").trim();
  let day = input.day;
  if (!day) {
    if (/昨天/.test(rawQuery)) day = "yesterday";
    else if (/今天/.test(rawQuery)) day = "today";
  }
  const range = day ? resolveLocalDayRange(day, timezone, now) : undefined;
  const from = range?.from ?? (input.from ? new Date(input.from).toISOString() : undefined);
  const to = range?.to ?? (input.to ? new Date(input.to).toISOString() : undefined);

  const wantsTask = input.type === "task" || /任务|进展|进度|完成/.test(rawQuery);
  const cleanedQuery = rawQuery.replace(DATE_FILLER, " ").replace(/\s+/g, " ").trim();
  const keywordQuery = cleanedQuery && !/^(任务|进展|进度|完成|完成情况)$/.test(cleanedQuery) ? cleanedQuery : "";
  const wantsSummary = Boolean(day || wantsTask) && /任务|进展|进度|完成|昨天|今天|历史|记录/.test(rawQuery);

  const requests = store.listRequests({ scopeKey, limit: 500 });
  const requestMap = new Map(requests.map((request) => [request.id, request]));
  const projectIds = resolved.access.projectIds;
  const scopeForTasks = scope.kind === "app" ? scope : { ...scope, kind: "bot" as const };
  void scopeForTasks;

  // ---- main dialog messages ----
  const messages = keywordQuery
    ? store.search({ scopeKeys: [scopeKey], query: keywordQuery, from, to, limit: 500 }).map((item) => item.message)
    : store.listMessagesInRange([scopeKey], { from, to, limit: 500 });
  const messageHits: Array<SuperEntrySearchHit & { score: number }> = [];
  for (const message of messages) {
    const request = message.requestId ? requestMap.get(message.requestId) : undefined;
    if (input.target && !targetMatches(input.target, request)) continue;
    if (input.type === "request" || input.type === "task" || input.type === "approval" || input.type === "artifact") continue;
    const body = message.content;
    let score = 0;
    if (rawQuery && body.toLowerCase().includes(rawQuery.toLowerCase())) score -= 100;
    if (rawQuery && body.includes(cleanedQuery)) score -= 50;
    messageHits.push({
      id: message.id,
      kind: "message",
      requestId: message.requestId,
      conversationId: message.conversationId,
      title: message.role === "assistant" ? "主对话回复" : "主对话消息",
      snippet: body.length > 300 ? `${body.slice(0, 297)}...` : body,
      createdAt: message.createdAt,
      target: request?.target,
      meta: { source: "main", role: message.role, ...(message.incomplete ? { incomplete: true } : {}) },
      score
    });
  }

  // ---- requests ----
  const requestHits: SuperEntrySearchHit[] = [];
  if (!input.type || input.type === "request" || input.type === "all") {
    for (const request of requests) {
      if (from && request.createdAt < from) continue;
      if (to && request.createdAt >= to) continue;
      if (input.target && !targetMatches(input.target, request)) continue;
      if (!tokenQueryMatches(keywordQuery || rawQuery.replace(DATE_FILLER, " ").trim(), request.text)) continue;
      if (input.taskId && request.id !== input.taskId) continue;
      requestHits.push({
        id: `request:${request.id}`,
        kind: "request",
        requestId: request.id,
        conversationId: request.conversationId,
        title: request.action,
        snippet: request.text.slice(0, 240),
        createdAt: request.createdAt,
        target: request.target,
        meta: { status: request.status, action: request.action }
      });
    }
  }

  // ---- tasks (durable/kanban + request-backed) ----
  const tasks: DurableTaskSummary[] = deps.tasks ?? (() => {
    try {
      const lister = deps.listTasks ?? ((args: { ownerId: string; statuses?: string[] }) => listDurableTasks(args));
      const ownerCandidates = Array.from(new Set([operatorIdOf(scope), "owner"]));
      const out: DurableTaskSummary[] = [];
      for (const ownerId of ownerCandidates) {
        try {
          for (const task of lister({ ownerId })) {
            if (!out.some((item) => item.id === task.id)) out.push(task);
          }
        } catch { /* durable store may be unavailable in tests */ }
      }
      return out;
    } catch {
      return [];
    }
  })();
  const visibleTasks = tasks
    .filter((task) => taskVisible(task, scope, projectIds))
    .filter((task) => !input.target || (input.target.kind === "project" ? !task.projectId || task.projectId === input.target.projectId : true));
  const taskHits: SuperEntrySearchHit[] = [];
  if (!input.type || input.type === "task" || input.type === "all") {
    for (const task of visibleTasks) {
      if (input.taskId && task.id !== input.taskId) continue;
      const createdInRange = (!from || task.createdAt >= from) && (!to || task.createdAt < to);
      const updatedInRange = (!from || task.updatedAt >= from) && (!to || task.updatedAt < to);
      if ((from || to) && !createdInRange && !updatedInRange) continue;
      if (!tokenQueryMatches(keywordQuery || rawQuery.replace(DATE_FILLER, " ").trim(), `${task.title} ${task.goal} ${task.status}`)) continue;
      taskHits.push({
        id: `task:${task.id}`,
        kind: "task",
        title: task.title,
        snippet: `${task.goal} · 状态 ${task.status}`,
        createdAt: task.updatedAt,
        target: task.projectId ? { kind: "project", projectId: task.projectId } : undefined,
        meta: { status: task.status, projectId: task.projectId, createdAt: task.createdAt, terminalAt: task.terminalAt }
      });
    }
  }

  // ---- approvals (from entry activities; pending approvals visible by scope) ----
  const approvalHits: SuperEntrySearchHit[] = [];
  if (!input.type || input.type === "approval" || input.type === "all") {
    const activities = store.listActivities(scopeKey, { from, to, limit: 500 })
      .filter((item) => item.kind === "approval_requested" || item.kind === "approval_resolved");
    for (const activity of activities) {
      if (input.taskId && activity.requestId !== input.taskId) continue;
      const request = activity.requestId ? requestMap.get(activity.requestId) : undefined;
      if (input.target && !targetMatches(input.target, request)) continue;
      if (!tokenQueryMatches(keywordQuery || rawQuery.replace(DATE_FILLER, " ").trim(), activity.summary)) continue;
      approvalHits.push({
        id: `approval:${activity.id}`,
        kind: "approval",
        requestId: activity.requestId,
        conversationId: activity.conversationId,
        title: "审批",
        snippet: activity.summary,
        createdAt: activity.createdAt,
        target: request?.target,
        meta: { activity: activity.kind, detail: activity.detail }
      });
    }
  }

  // ---- artifacts (controlled refs on entry messages) ----
  const artifactHits: SuperEntrySearchHit[] = [];
  if (!input.type || input.type === "artifact" || input.type === "all") {
    const all = messages;
    for (const message of all) {
      for (const attachment of message.attachments ?? []) {
        if (attachment.kind === "attachment" && input.type === "artifact") continue;
        if (input.artifactId && attachment.id !== input.artifactId) continue;
        const request = message.requestId ? requestMap.get(message.requestId) : undefined;
        if (input.target && !targetMatches(input.target, request)) continue;
        const label = `${attachment.name ?? attachment.id} ${attachment.mediaType ?? ""}`.trim();
        if (!tokenQueryMatches(keywordQuery || rawQuery.replace(DATE_FILLER, " ").trim(), label)) continue;
        artifactHits.push({
          id: `artifact:${attachment.id}`,
          kind: "artifact",
          requestId: message.requestId,
          conversationId: message.conversationId,
          title: attachment.name ?? attachment.id,
          snippet: label,
          createdAt: message.createdAt,
          target: request?.target,
          meta: { attachmentId: attachment.id, ref: attachment.ref, mediaType: attachment.mediaType }
        });
      }
    }
  }

  // ---- ordinary conversation search only for explicit "ordinary"/"all" ----
  const ordinaryHits: SuperEntrySearchHit[] = [];
  if (input.source === "ordinary" || input.source === "all") {
    try {
      const index = deps.ordinaryIndex ?? new ConversationSearchIndex(storagePaths.moryDbFile);
      const externalUserId = scope.kind === "app"
        ? toWebExternalUserId(scope.operatorId, scope.workspaceId)
        : `super-entry:${superEntryScopeKey(scope)}`;
      const sources = listAuthorizedConversationSources({
        botId: scope.kind === "app" ? "web" : scope.instanceId,
        channel: scope.kind === "app" ? "web" : scope.channel,
        chatId: externalUserId,
        ...(input.target?.kind === "project" ? { projectId: input.target.projectId } : {})
      });
      const ordinary = index.search({
        query: keywordQuery || rawQuery,
        authorizedSources: sources,
        from,
        to,
        limit: 50
      });
      for (const hit of ordinary) {
        ordinaryHits.push({
          id: `ordinary:${hit.conversationId}:${hit.conversationMessageId}`,
          kind: "message",
          conversationId: hit.conversationId,
          title: hit.role === "assistant" ? "普通对话回复" : "普通对话消息",
          snippet: hit.snippet,
          createdAt: hit.createdAt,
          target: hit.projectId ? { kind: "project", projectId: hit.projectId } : undefined,
          meta: { source: "ordinary", role: hit.role, conversationMessageId: hit.conversationMessageId }
        });
      }
      if (deps.ordinaryIndex === undefined) index.close?.();
    } catch {
      // Ordinary search index may not exist yet; return main-dialog hits only.
    }
  }

  const seen = new Set<string>();
  const merged: Array<SuperEntrySearchHit & { score?: number }> = [];
  for (const hit of [...messageHits, ...requestHits, ...taskHits, ...approvalHits, ...artifactHits, ...ordinaryHits]) {
    const key = `${hit.kind}:${hit.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(hit);
  }
  merged.sort((a, b) => {
    const scoreDiff = (a.score ?? 0) - (b.score ?? 0);
    if (scoreDiff !== 0) return scoreDiff;
    return b.createdAt.localeCompare(a.createdAt);
  });
  const total = merged.length;
  const limit = Math.max(1, Math.min(100, input.limit ?? 20));
  const offset = Math.max(0, Number(input.cursor ?? 0) || 0);
  const page = merged.slice(offset, offset + limit).map(({ score: _score, ...hit }) => hit);
  const nextCursor = offset + limit < total ? String(offset + limit) : undefined;

  let summary: SuperEntrySearchResult["summary"];
  if (wantsSummary) {
    const asksCompletion = /完成|做完|结束了/.test(rawQuery);
    const completionEvidence = visibleTasks.filter((task) => {
      if (!task.terminalAt) return false;
      if (from && task.terminalAt < from) return false;
      if (to && task.terminalAt >= to) return false;
      if (input.taskId && task.id !== input.taskId) return false;
      return true;
    });
    const progressEvidence = visibleTasks.filter((task) => {
      const updatedInRange = (!from || task.updatedAt >= from) && (!to || task.updatedAt < to);
      const createdInRange = (!from || task.createdAt >= from) && (!to || task.createdAt < to);
      if (!updatedInRange && !createdInRange) return false;
      if (input.taskId && task.id !== input.taskId) return false;
      return true;
    });
    const evidence = asksCompletion ? completionEvidence : progressEvidence;
    const label = day === "yesterday" ? "昨天" : day === "today" ? "今天" : "该时间段";
    const evidenceRequestIds = evidence
      .map((task) => requests.find((request) => request.id === task.id)?.id)
      .filter((id): id is string => Boolean(id));
    if (evidence.length > 0) {
      summary = {
        kind: asksCompletion ? "completion" : "task_progress",
        text: `${label}${asksCompletion ? "完成" : "有进度记录"}的已授权任务：${evidence.map((task) => `${task.title}（${task.status}）`).join("；")}`,
        evidenceRequestIds
      };
    } else {
      summary = {
        kind: asksCompletion ? "completion" : "task_progress",
        text: `${label}没有找到已授权任务的${asksCompletion ? "完成事件" : "进度记录"}，无法据此判断为已完成或没有进展（状态未知）。`,
        evidenceRequestIds: [],
        unknown: true
      };
    }
  }

  return {
    hits: page,
    total,
    from,
    to,
    ...(summary ? { summary } : {}),
    nextCursor,
    hasMore: Boolean(nextCursor)
  };
}
