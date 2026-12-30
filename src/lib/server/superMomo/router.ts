import type {
  SuperMomoAction,
  SuperMomoClarificationOption,
  SuperMomoConversationRef,
  SuperMomoRequest,
  SuperMomoRouteKind,
  SuperMomoTarget
} from "$lib/shared/superMomo.js";
import type { SuperMomoAccess } from "./config.js";
import { isTargetAllowed, allowedTargets } from "./config.js";

export interface RouterProjectCandidate {
  id: string;
  name: string;
  description?: string;
  aliases?: string[];
  /** Public routing description only; full project instructions are never sent to the classifier. */
  routingDescription?: string;
}

export interface RouterAgentCandidate {
  id: string;
  name: string;
  description?: string;
}

export interface RouterContext {
  text: string;
  scope: "app" | "bot";
  access: SuperMomoAccess;
  projects: RouterProjectCandidate[];
  agents: RouterAgentCandidate[];
  focus?: SuperMomoConversationRef;
  recentSessions: SuperMomoConversationRef[];
  /** Requests queued/running/waiting approval/needs verification for this scope. */
  activeRequests: SuperMomoRequest[];
  pendingClarifications?: Array<{ id: string; requestId: string; options: Array<{ id: string; label: string; target?: SuperMomoTarget; session?: SuperMomoConversationRef }>; expiresAt: string }>;
  explicitTarget?: SuperMomoTarget;
  explicitConversationId?: string;
  explicitSession?: string;
  explicitTaskId?: string;
  selectedClarificationOptionId?: string;
  operatorId: string;
  now?: string;
  /** Optional single structured classifier seam. Deterministic rules run first. */
  classifyWithModel?: (input: ModelClassifyInput) => Promise<ModelClassifyResult | null>;
}

export interface ModelClassifyInput {
  text: string;
  allowedTargets: SuperMomoTarget[];
  projectOptions: Array<{ id: string; name: string; description?: string; aliases?: string[] }>;
  agentOptions: Array<{ id: string; name: string; description?: string }>;
}

export interface ModelClassifyResult {
  intent: "new_task" | "follow_up" | "query" | "correct" | "independent" | "clarify";
  target?: SuperMomoTarget;
  sessionId?: string;
  confidence?: number;
}

export interface RouterDecision {
  action: SuperMomoAction;
  routeKind: SuperMomoRouteKind;
  target?: SuperMomoTarget;
  session?: SuperMomoConversationRef;
  newSession?: boolean;
  independent?: boolean;
  linkedFromSessionId?: string;
  reason: string;
  waitingReason?: string;
  blockedReason?: string;
  mergesIntoRequestId?: string;
  correctionOfRequestId?: string;
  stopRequestId?: string;
  waitForRequestId?: string;
  queryKind?: "status" | "history" | "task_progress" | "completion";
  clarify?: {
    prompt: string;
    options: SuperMomoClarificationOption[];
    candidateTargets: SuperMomoTarget[];
  };
  usedModel?: boolean;
}

export type ControlIntent =
  | { kind: "stop"; requestId?: string }
  | { kind: "approve"; requestId?: string }
  | { kind: "reject_approval"; requestId?: string }
  | { kind: "cancel_clarification" };

const NEW_SESSION_PATTERN = /(新开|新建|另开|单独开|新会话|全新的?会话|new\s+(?:chat|session|task)|start\s+(?:a\s+)?new)/i;
const SUPPLEMENT_PATTERN = /(^|[\s，,。.!！?？])(补充|补一句|还有一点|再加一点|顺便说|顺便补充|再补充|另外补充|修改一下|再加个|再加上)/i;
const STEER_PATTERN = /(改成|换成|重来|停止当前|停止现在|马上改|立刻改|先别|不要做|只做|只看)/i;
const CORRECTION_PATTERN = /(不对|不是这样|你理解错了|错了|纠正|更正|改一下刚才|刚才的?不对|取消刚才|撤销刚才|重新做|重做)/i;
const QUERY_PATTERN = /(处理完了吗|完成了吗|做完了吗|进度|做到哪|结果是|怎么样了|查一下.*(记录|历史|任务|完成)|搜索.*(历史|记录)|昨天|上周|之前.*(做了什么|聊了什么|任务)|历史.*(查询|记录|活动)|找一下.*(之前|以前|上次))/i;
const STATUS_QUERY_PATTERN = /(处理完了吗|完成了吗|做完了吗|进度|做到哪|怎么样了|状态如何|结果呢)/i;
const DAY_QUERY_PATTERN = /(昨天|今天|上周|本周|最近)/;
const REFERENCE_PATTERN = /(继续|接着|刚才|刚刚|上面|前面|这个|那个|它|该任务|该会话|同一|一样|还是|基于|在这个基础上|基于刚才|前面的)/;
const INDEPENDENT_PATTERN = /(另外一件事|另一个任务|独立任务|并行|同时帮我|顺便帮我|顺便查|顺便整理|新开一?个?任务|再开一个|再做一件)/;
const PRIVATE_PROJECT_PATTERN = /(私有项目|那个私有|私密项目|内部项目)/;
const STOP_PATTERN = /^(停止|停下|别做了|取消任务|取消这个任务|停止任务|stop)([\s，,。.!！]*)(.*)$/i;
const APPROVE_PATTERN = /^(同意|批准|允许|approve|yes)([\s，,。.!！]*)(.*)$/i;
const REJECT_APPROVAL_PATTERN = /^(拒绝|不同意|不允许|reject|no)([\s，,。.!！]*)(.*)$/i;
const PROJECT_MARKER = /(?:在|打开|进入|用)\s*([^\s，,。.!！?？]{1,40}?)\s*(?:项目|project)(?:里|中|内)?/i;
const PROJECT_SUFFIX = /([^\s，,。.!！?？]{1,40}?)\s*(?:项目|project)/i;
const AGENT_MARKER = /(?:用|切到|切换到|让|找|交给|由)\s*([^\s，,。.!！?？]{1,40}?)\s*(?:agent|助手|代理)/i;
const TASK_ID_PATTERN = /(?:任务|task)\s*[#:]?\s*([a-zA-Z0-9_-]{4,})/i;

function normalizeText(value: string): string {
  return String(value ?? "").trim();
}

function lower(value: string): string {
  return normalizeText(value).toLowerCase();
}

export function detectControlIntent(text: string, pendingClarification = false): ControlIntent | null {
  const value = normalizeText(text);
  if (!value) return null;
  if (/^(取消|不用了|算了|cancel)$/i.test(value) && pendingClarification) return { kind: "cancel_clarification" };
  if (STOP_PATTERN.test(value)) return { kind: "stop" };
  if (APPROVE_PATTERN.test(value) && value.length <= 20) return { kind: "approve" };
  if (REJECT_APPROVAL_PATTERN.test(value) && value.length <= 20) return { kind: "reject_approval" };
  return null;
}

export function isCorrectionIntent(text: string): boolean {
  return CORRECTION_PATTERN.test(normalizeText(text));
}

export function isQueryIntent(text: string): boolean {
  return QUERY_PATTERN.test(normalizeText(text));
}

export function isIndependentIntent(text: string): boolean {
  return INDEPENDENT_PATTERN.test(normalizeText(text));
}

function matchProjectByText(
  text: string,
  projects: RouterProjectCandidate[]
): { matches: RouterProjectCandidate[]; explicit: boolean; marker?: string } {
  const value = normalizeText(text);
  const lowered = lower(value);
  const marker = PROJECT_MARKER.exec(value)?.[1] ?? PROJECT_SUFFIX.exec(value)?.[1];
  const explicit = Boolean(marker);
  const matches: RouterProjectCandidate[] = [];
  const query = marker ? lower(marker) : lowered;
  for (const project of projects) {
    const names = [project.id, project.name, ...(project.aliases ?? [])].map(lower).filter(Boolean);
    const description = lower(project.routingDescription ?? project.description ?? "");
    const direct = names.some((name) => name && (query === name || query.includes(name) || lowered.includes(name)));
    // Description words only qualify a project when the phrase explicitly says 项目/project
    // or uses the "在 X 项目" marker; plain words must not claim ownership.
    const descHit = Boolean(marker) && description.length > 0 && description.split(/[\s,，。;；]+/).some((word) => word.length >= 2 && query.includes(word));
    if (direct || descHit) matches.push(project);
  }
  if (matches.length > 1) {
    // Prefer the longest exact name/alias match to avoid "项目A" matching "项目AB".
    const queryNorm = lower(marker ?? value);
    const exact = matches.filter((project) => [project.id, project.name, ...(project.aliases ?? [])].some((name) => {
      const n = lower(name);
      return n && (queryNorm === n || queryNorm === `${n}项目` || queryNorm === `${n} project`);
    }));
    if (exact.length === 1) return { matches: exact, explicit, marker };
  }
  return { matches, explicit, marker };
}

function matchAgentByText(text: string, agents: RouterAgentCandidate[]): { matches: RouterAgentCandidate[]; explicit: boolean; marker?: string } {
  const value = normalizeText(text);
  const lowered = lower(value);
  const marker = AGENT_MARKER.exec(value)?.[1];
  const explicit = Boolean(marker);
  const query = marker ? lower(marker) : lowered;
  const matches: RouterAgentCandidate[] = [];
  for (const agent of agents) {
    const names = [agent.id, agent.name].map(lower).filter(Boolean);
    if (names.some((name) => name && (query === name || (explicit && query.includes(name)) || (name.length >= 2 && lowered.includes(name))))) {
      matches.push(agent);
    }
  }
  if (matches.length > 1) {
    const queryNorm = lower(marker ?? value);
    const exact = matches.filter((agent) => [agent.id, agent.name].some((name) => lower(name) === queryNorm));
    if (exact.length === 1) return { matches: exact, explicit, marker };
  }
  return { matches, explicit, marker };
}

function targetLabel(target: SuperMomoTarget, projects: RouterProjectCandidate[], agents: RouterAgentCandidate[]): string {
  if (target.kind === "project") {
    return projects.find((project) => project.id === target.projectId)?.name ?? target.projectId;
  }
  return agents.find((agent) => agent.id === target.agentId)?.name ?? target.agentId;
}

function targetKey(target: SuperMomoTarget): string {
  return target.kind === "project" ? `project:${target.projectId}` : `agent:${target.agentId}`;
}

export function buildClarificationOptions(
  context: RouterContext,
  reason: string
): { prompt: string; options: SuperMomoClarificationOption[]; candidateTargets: SuperMomoTarget[] } {
  const permitted = allowedTargets(context.access);
  // Prefer project candidates when the phrase refers to a project; otherwise include legal default(s).
  const wantsProject = /项目|project/i.test(context.text);
  const candidates: SuperMomoTarget[] = [];
  if (wantsProject) {
    for (const projectId of context.access.projectIds) candidates.push({ kind: "project", projectId });
  }
  if (candidates.length === 0) {
    for (const target of permitted) candidates.push(target);
  }
  // At most two target options + cancel (spec: 2–3 visible options + cancel).
  const visible = candidates.slice(0, 2);
  const options: SuperMomoClarificationOption[] = visible.map((target, index) => ({
    id: `opt_${index + 1}`,
    label: target.kind === "project"
      ? `项目：${targetLabel(target, context.projects, context.agents)}`
      : `Agent：${targetLabel(target, context.projects, context.agents)}`,
    description: target.kind === "project" ? `路由到项目 ${target.projectId}` : `路由到 Agent ${target.agentId}`,
    target,
    action: "start"
  }));
  if (options.length === 0 && context.access.defaultAgentId && context.access.agentIds.includes(context.access.defaultAgentId)) {
    const target: SuperMomoTarget = { kind: "agent", agentId: context.access.defaultAgentId };
    options.push({
      id: "opt_1", label: `Agent：${targetLabel(target, context.projects, context.agents)}`,
      target, action: "start"
    });
  }
  options.push({ id: "cancel", label: "取消", description: "不创建请求，也不改变当前会话", action: "reject" });
  const prompt = reason === "private_project_requires_authorized_target"
    ? "这个请求涉及私有项目，但当前入口无法确定你有权限访问哪个项目。请选择一个已授权项目，或取消。"
    : "这个请求可能对应多个入口目标或缺少足够的指代信息，请选择要使用的目标，或取消。";
  return { prompt, options, candidateTargets: options.filter((option) => option.target).map((option) => option.target!) };
}

function targetFromSession(session: SuperMomoConversationRef): SuperMomoTarget | undefined {
  if (session.kind === "project" && session.projectId) return { kind: "project", projectId: session.projectId };
  if (session.kind === "agent" && session.agentId) return { kind: "agent", agentId: session.agentId };
  return undefined;
}

function activeForTarget(activeRequests: SuperMomoRequest[], target: SuperMomoTarget | undefined): SuperMomoRequest[] {
  if (!target) return [];
  return activeRequests.filter((request) => {
    if (request.target?.kind !== target.kind) return false;
    if (target.kind === "agent") return (request.target as { agentId?: string }).agentId === target.agentId;
    return (request.target as { projectId?: string }).projectId === target.projectId;
  });
}

function activeSameSession(activeRequests: SuperMomoRequest[], session: SuperMomoConversationRef | undefined): SuperMomoRequest | undefined {
  if (!session) return undefined;
  return activeRequests.find((request) => {
    if (session.kind === "project") {
      return request.projectId === session.projectId && (request.conversationId === session.conversationId || request.sessionId === session.sessionId);
    }
    return request.agentId === session.agentId && (request.conversationId === session.conversationId || request.sessionId === session.sessionId);
  });
}

function parseExplicitTaskTarget(text: string, activeRequests: SuperMomoRequest[]): { request?: SuperMomoRequest; ambiguity?: boolean } {
  const match = TASK_ID_PATTERN.exec(text);
  if (!match) return {};
  const id = match[1];
  const found = activeRequests.filter((request) => request.id === id || request.id.startsWith(id));
  if (found.length === 1) return { request: found[0] };
  if (found.length > 1) return { ambiguity: true };
  return {};
}

export async function routeSuperMomoRequest(context: RouterContext): Promise<RouterDecision> {
  const text = normalizeText(context.text);
  const now = context.now ?? new Date().toISOString();
  const activeRequests = context.activeRequests ?? [];
  const access = context.access;

  if (!access.enabled) {
    return { action: "reject", routeKind: "reject", reason: "super_momo_disabled", blockedReason: "MOMO 未启用。" };
  }
  if (access.bindingError) {
    return {
      action: "reject", routeKind: "reject", reason: `binding_error:${access.bindingError}`,
      blockedReason: access.bindingError.startsWith("invalid_agent_binding")
        ? `入口绑定的 Agent 不可用（${access.bindingError}）。请在实例设置中修复绑定后再使用 MOMO。`
        : access.bindingError === "no_legal_agents"
          ? "实例允许的 Agent 列表中没有可用 Agent，请在实例设置中修复后再使用 MOMO。"
          : "入口配置无效，请在实例设置中修复后再使用 MOMO。"
    };
  }
  if (!text && !context.selectedClarificationOptionId) {
    return { action: "reject", routeKind: "reject", reason: "empty_request", blockedReason: "消息内容为空。" };
  }

  // 1) Clarification selection is itself the request, bound by the service;
  // router only validates explicit inputs supplied here.
  // 2) Resolve explicit target from API or phrase.
  let conflict = false;
  let mentionedTargets: SuperMomoTarget[] = [];
  if (context.explicitTarget) mentionedTargets.push(context.explicitTarget);

  const projects = context.projects.filter((project) => access.projectIds.includes(project.id));
  const agents = context.agents.filter((agent) => access.agentIds.includes(agent.id));
  const projectMatch = matchProjectByText(text, projects);
  const agentMatch = matchAgentByText(text, agents);
  if (projectMatch.matches.length === 1) {
    mentionedTargets.push({ kind: "project", projectId: projectMatch.matches[0].id });
  } else if (projectMatch.matches.length > 1) {
    conflict = true;
  }
  if (agentMatch.matches.length === 1) {
    mentionedTargets.push({ kind: "agent", agentId: agentMatch.matches[0].id });
  } else if (agentMatch.matches.length > 1) {
    conflict = true;
  }
  // Private-project references always require an explicit authorized target;
  // never infer one from a marker phrase like "那个私有项目".
  if (PRIVATE_PROJECT_PATTERN.test(text) && projectMatch.matches.length === 0) {
    return {
      action: "clarify", routeKind: "clarify", reason: "private_project_requires_authorized_target",
      clarify: buildClarificationOptions(context, "private_project_requires_authorized_target")
    };
  }
  // Detect references to any project marker whose named project is not authorized.
  if (projectMatch.explicit && projectMatch.matches.length === 0) {
    // Could be an unauthorized project or a generic phrase like "这个项目".
    return {
      action: "clarify", routeKind: "clarify", reason: "project_not_authorized_or_unknown",
      clarify: buildClarificationOptions(context, "project_not_authorized_or_unknown")
    };
  }

  const uniqueTargets = Array.from(new Map(mentionedTargets.map((target) => [targetKey(target), target])).values());
  if (uniqueTargets.length > 1) {
    return {
      action: "clarify", routeKind: "clarify", reason: "conflicting_targets",
      clarify: buildClarificationOptions(context, "conflicting_targets")
    };
  }
  let target: SuperMomoTarget | undefined = uniqueTargets[0];

  // Explicit conversation selection (Desktop): derive target and session.
  let session: SuperMomoConversationRef | undefined;
  if (context.explicitConversationId) {
    const projectId = context.projects.find((project) => access.projectIds.includes(project.id) && text.includes(project.id))?.id;
    if (projectId) {
      session = { kind: "project", projectId, conversationId: context.explicitConversationId };
    } else if (target?.kind === "project") {
      session = { kind: "project", projectId: target.projectId, conversationId: context.explicitConversationId };
    } else if (target?.kind === "agent") {
      session = { kind: "agent", agentId: target.agentId, sessionId: context.explicitConversationId };
    } else if (context.focus && (context.focus.conversationId === context.explicitConversationId || context.focus.sessionId === context.explicitConversationId)) {
      session = context.focus;
      target = targetFromSession(session);
    } else {
      // Caller supplied an explicit session id for the default agent scope.
      const defaultAgent = access.defaultAgentId ?? access.agentIds[0];
      if (defaultAgent) {
        target = { kind: "agent", agentId: defaultAgent };
        session = { kind: "agent", agentId: defaultAgent, sessionId: context.explicitConversationId };
      }
    }
    if (!target) {
      return {
        action: "clarify", routeKind: "clarify", reason: "session_target_ambiguous",
        clarify: buildClarificationOptions(context, "session_target_ambiguous")
      };
    }
    const explicitRef = session;
    if (!isTargetAllowed(access, target)) {
      return {
        action: "clarify", routeKind: "clarify", reason: "session_target_not_authorized",
        clarify: buildClarificationOptions(context, "session_target_not_authorized")
      };
    }
    const active = activeSameSession(activeRequests, explicitRef);
    const isNew = NEW_SESSION_PATTERN.test(text) || context.explicitSession === "new";
    if (active && !isNew) {
      if (CORRECTION_PATTERN.test(text)) {
        return {
          action: "correct", routeKind: target.kind === "project" ? "project" : "agent", target, session,
          correctionOfRequestId: active.id, reason: "correction_of_active_request"
        };
      }
      const mergeIntent = SUPPLEMENT_PATTERN.test(text) || STEER_PATTERN.test(text);
      if (mergeIntent) {
        return {
          action: active.status === "queued" ? "supplement" : "steer",
          routeKind: target.kind === "project" ? "project" : "agent", target, session,
          mergesIntoRequestId: active.id, reason: "explicit_session_busy_merge"
        };
      }
      if (active.status === "running" || active.status === "waiting_approval" || active.status === "queued") {
        return {
          action: "start", routeKind: target.kind === "project" ? "project" : "agent", target, session,
          waitForRequestId: active.id, waitingReason: "waiting_for_session",
          reason: "explicit_same_session_wait"
        };
      }
    }
    return {
      action: isNew ? "new_session" : "start",
      routeKind: target.kind === "project" ? "project" : "agent", target, session: isNew ? undefined : session,
      newSession: isNew, reason: "explicit_session"
    };
  }

  // Explicit task reference.
  const taskRef = parseExplicitTaskTarget(text, activeRequests);
  if (taskRef.ambiguity) {
    return {
      action: "clarify", routeKind: "clarify", reason: "multiple_task_matches",
      clarify: buildClarificationOptions(context, "multiple_task_matches")
    };
  }
  if (taskRef.request) {
    const taskTarget = taskRef.request.target;
    if (!isTargetAllowed(access, taskTarget)) {
      return {
        action: "clarify", routeKind: "clarify", reason: "task_target_not_authorized",
        clarify: buildClarificationOptions(context, "task_target_not_authorized")
      };
    }
    if (STATUS_QUERY_PATTERN.test(text)) {
      return {
        action: "query", routeKind: taskTarget!.kind === "project" ? "project" : "agent",
        target: taskTarget, session: taskRef.request.conversationId ? {
          kind: taskTarget!.kind === "project" ? "project" : "agent",
          projectId: taskTarget!.kind === "project" ? taskTarget!.projectId : undefined,
          agentId: taskTarget!.kind === "agent" ? taskTarget!.agentId : undefined,
          conversationId: taskRef.request.conversationId
        } : undefined,
        queryKind: "status", reason: "explicit_task_status_query"
      };
    }
    if (CORRECTION_PATTERN.test(text)) {
      return {
        action: "correct", routeKind: taskTarget!.kind === "project" ? "project" : "agent",
        target: taskTarget, correctionOfRequestId: taskRef.request.id, reason: "explicit_task_correction"
      };
    }
    if (NEW_SESSION_PATTERN.test(text)) {
      return {
        action: "new_session", routeKind: taskTarget!.kind === "project" ? "project" : "agent",
        target: taskTarget, newSession: true, reason: "explicit_task_new_session"
      };
    }
    return {
      action: text && STEER_PATTERN.test(text) ? "steer" : "supplement",
      routeKind: taskTarget!.kind === "project" ? "project" : "agent",
      target: taskTarget, mergesIntoRequestId: taskRef.request.id,
      reason: "explicit_task_follow_up"
    };
  }

  // 3) Resolve target when not explicit: focus reference -> focus session target;
  // task id references resolved above; else default agent.
  const reference = REFERENCE_PATTERN.test(text);
  if (!target) {
    const focusTarget = context.focus ? targetFromSession(context.focus) : undefined;
    if (reference && context.focus && focusTarget && isTargetAllowed(access, focusTarget)) {
      target = focusTarget;
      session = context.focus;
    } else if (reference && !context.focus) {
      // Could refer to recent session; if exactly one recent distinct session, reuse.
      const allowedRecent = context.recentSessions.map(targetFromSession).filter((item): item is SuperMomoTarget => Boolean(item) && isTargetAllowed(access, item));
      const uniqueRecent = Array.from(new Map(allowedRecent.map((item) => [targetKey(item), item])).values());
      if (uniqueRecent.length === 1) {
        target = uniqueRecent[0];
        session = context.recentSessions.find((ref) => {
          const derived = targetFromSession(ref);
          return derived ? targetKey(derived) === targetKey(uniqueRecent[0]) : false;
        });
      } else if (uniqueRecent.length > 1) {
        return {
          action: "clarify", routeKind: "clarify", reason: "missing_referent_multiple_sessions",
          clarify: buildClarificationOptions(context, "missing_referent_multiple_sessions")
        };
      }
    }
  }
  let usedModel = false;
  if (!target) {
    // Missing referent with explicit "那个/它/刚才" should clarify instead of guessing.
    if (!isQueryIntent(text) && REFERENCE_PATTERN.test(text) && /(那个|它|刚才那个|上面那个|该任务|该会话)/.test(text) && !/(这个项目|项目)/.test(text)) {
      return {
        action: "clarify", routeKind: "clarify", reason: "missing_referent",
        clarify: buildClarificationOptions(context, "missing_referent")
      };
    }
    // Rules above cover explicit targets, references and active requests. When
    // no deterministic rule has picked a target, ask the bounded structured
    // classifier once using only authorized public candidate descriptions.
    const permitted = allowedTargets(access);
    if (context.classifyWithModel && permitted.length > 1) {
      let classified: ModelClassifyResult | null = null;
      try {
        classified = await context.classifyWithModel({
          text,
          allowedTargets: permitted,
          projectOptions: projects.map((project) => ({
            id: project.id,
            name: project.name,
            description: project.routingDescription ?? project.description,
            aliases: project.aliases
          })),
          agentOptions: agents.map((agent) => ({
            id: agent.id,
            name: agent.name,
            description: agent.description
          }))
        });
      } catch {
        classified = null;
      }
      if (classified?.intent === "clarify") {
        return {
          action: "clarify", routeKind: "clarify", reason: "semantic_routing_ambiguous",
          usedModel: true,
          clarify: buildClarificationOptions(context, "semantic_routing_ambiguous")
        };
      }
      if (classified?.target) {
        if (!isTargetAllowed(access, classified.target)) {
          return {
            action: "clarify", routeKind: "clarify", reason: "semantic_target_not_authorized",
            usedModel: true,
            clarify: buildClarificationOptions(context, "semantic_target_not_authorized")
          };
        }
        target = classified.target;
        usedModel = true;
      }
    }
    if (!target) {
      const fallbackAgent = access.defaultAgentId
        ?? (context.scope === "app" && access.agentIds.length === 1 ? access.agentIds[0] : undefined);
      if (!fallbackAgent) {
        // Generic ambiguous fallback across multiple agents without a bound/default.
        if (access.agentIds.length > 1 && context.scope === "bot") {
          return {
            action: "clarify", routeKind: "clarify", reason: "ambiguous_default_agent",
            clarify: buildClarificationOptions(context, "ambiguous_default_agent")
          };
        }
        if (access.agentIds.length > 0) {
          target = { kind: "agent", agentId: access.agentIds[0] };
        } else {
          return {
            action: "reject", routeKind: "reject", reason: "no_authorized_target",
            blockedReason: "当前入口没有可用的 Agent 或项目，请先在设置中授权。"
          };
        }
      } else {
        target = { kind: "agent", agentId: fallbackAgent };
      }
    }
  }
  if (!isTargetAllowed(access, target)) {
    return {
      action: "clarify", routeKind: "clarify", reason: "target_not_authorized",
      clarify: buildClarificationOptions(context, "target_not_authorized")
    };
  }
  const routeKind: SuperMomoRouteKind = target.kind === "project" ? "project" : "agent";

  // 4) Query intent: history / status queries don't start execution.
  if (isQueryIntent(text)) {
    return {
      action: "query", routeKind, target,
      queryKind: STATUS_QUERY_PATTERN.test(text) ? "status" : "history",
      reason: STATUS_QUERY_PATTERN.test(text) ? "status_query" : "history_query",
      ...(usedModel ? { usedModel: true } : {})
    };
  }

  // 5) Supplemental/correction/steer against existing active requests.
  const sameTargetActive = activeForTarget(activeRequests, target);
  const activeOnFocus = context.focus ? activeSameSession(activeRequests, context.focus) : undefined;
  const active = activeOnFocus ?? sameTargetActive.find((item) => item.action !== "independent") ?? sameTargetActive[0];

  if (CORRECTION_PATTERN.test(text)) {
    if (!active) {
      return {
        action: "clarify", routeKind: "clarify", reason: "correction_without_target_request",
        clarify: buildClarificationOptions(context, "correction_without_target_request")
      };
    }
    return {
      action: "correct", routeKind, target, session,
      correctionOfRequestId: active.id, reason: "correction_of_active_request",
      ...(usedModel ? { usedModel: true } : {})
    };
  }

  const explicitNew = NEW_SESSION_PATTERN.test(text) || context.explicitSession === "new";
  const independentIntent = INDEPENDENT_PATTERN.test(text);
  if (explicitNew) {
    // Cross-project follow-up that references an existing project session starts a new linked session.
    const linkedFrom = context.focus?.conversationId;
    return {
      action: "new_session", routeKind, target, newSession: true,
      linkedFromSessionId: reference ? linkedFrom : undefined,
      reason: "explicit_new_session",
      ...(usedModel ? { usedModel: true } : {})
    };
  }

  const activeSessionRef = (request: SuperMomoRequest): SuperMomoConversationRef | undefined => {
    if (!request.conversationId) return undefined;
    return request.target?.kind === "project"
      ? { kind: "project", projectId: request.target.projectId, conversationId: request.conversationId, sessionId: request.sessionId ?? request.conversationId }
      : { kind: "agent", agentId: request.target?.kind === "agent" ? request.target.agentId : request.agentId, conversationId: request.conversationId, sessionId: request.sessionId ?? request.conversationId };
  };
  if (active) {
    const mergeIntent = SUPPLEMENT_PATTERN.test(text) || STEER_PATTERN.test(text);
    // Merge queued request before start (version-checked by service).
    if (active.status === "queued") {
      if (mergeIntent && !independentIntent) {
        return {
          action: "supplement", routeKind, target, session,
          mergesIntoRequestId: active.id, reason: "merges_into_pending_request",
          ...(usedModel ? { usedModel: true } : {})
        };
      }
      return {
        action: "independent", routeKind, target, independent: true,
        newSession: true, reason: "independent_request_while_pending",
        ...(usedModel ? { usedModel: true } : {})
      };
    }
    // A busy implicit session with no history dependency starts an independent session;
    // an explicit same-session / history dependency waits only for that request.
    if (active.status === "running" || active.status === "waiting_approval") {
      const dependency = reference || mergeIntent || Boolean(session && activeSameSession([active], session));
      if (dependency && !independentIntent) {
        if (active.status === "running" && mergeIntent) {
          return {
            action: "steer", routeKind, target, session: activeSessionRef(active) ?? session,
            mergesIntoRequestId: active.id, reason: "steer_running_same_target",
            ...(usedModel ? { usedModel: true } : {})
          };
        }
        return {
          action: "start", routeKind, target, session: activeSessionRef(active) ?? session,
          waitForRequestId: active.id, waitingReason: "waiting_for_session",
          reason: "wait_for_dependent_request",
          ...(usedModel ? { usedModel: true } : {})
        };
      }
      return {
        action: "independent", routeKind, target, independent: true,
        newSession: true, reason: "busy_implicit_session_independent",
        ...(usedModel ? { usedModel: true } : {})
      };
    }
  }

  if (reference && session) {
    return { action: "start", routeKind, target, session, reason: "follow_up_existing_session", ...(usedModel ? { usedModel: true } : {}) };
  }
  if (SUPPLEMENT_PATTERN.test(text) && active) {
    return { action: "supplement", routeKind, target, mergesIntoRequestId: active.id, reason: "supplement_request", ...(usedModel ? { usedModel: true } : {}) };
  }

  // 6) Optional single structured classifier only when deterministic rules are genuinely ambiguous.
  // (Deterministic rules above cover explicit targets, references, active request state.)
  // 7) Default: start new task on resolved target (reusing explicit/default session for same target).
  const defaultSession = context.focus && targetFromSession(context.focus)
    && targetKey(targetFromSession(context.focus)!) === targetKey(target) && reference
    ? context.focus : session;
  return {
    action: defaultSession ? "start" : "start",
    routeKind, target, session: defaultSession,
    newSession: !defaultSession,
    reason: target.kind === "project" ? "project_routed" : (usedModel && target.kind === "agent" ? "semantic_agent_routed" : "agent_routed"),
    ...(usedModel ? { usedModel: true } : {})
  };
}

export { routeKindForTarget };

function routeKindForTarget(target: SuperMomoTarget | undefined): SuperMomoRouteKind {
  if (!target) return "default_agent";
  return target.kind === "project" ? "project" : "agent";
}
