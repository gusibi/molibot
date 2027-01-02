import { formatIsoInTimeZone } from "$lib/server/time.js";
import { SUPER_MOMO_CONTINUE_DEFAULT_OPTION } from "$lib/shared/superMomo.js";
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
  routingProfile?: { useWhen: string; avoidWhen: string };
}

export interface RouterAgentCandidate {
  id: string;
  name: string;
  description?: string;
  useWhen?: string;
  avoidWhen?: string;
  aliases?: string[];
}

export interface RouterContext {
  text: string;
  scope: "app" | "bot";
  access: SuperMomoAccess;
  projects: RouterProjectCandidate[];
  agents: RouterAgentCandidate[];
  focus?: SuperMomoConversationRef;
  history?: ModelClassifyInput["history"];
  readReply?: (request: SuperMomoRequest) => string | undefined;
  recentSessions: SuperMomoConversationRef[];
  /** Requests queued/running/waiting approval/needs verification for this scope. */
  activeRequests: SuperMomoRequest[];
  pendingClarifications?: Array<{ id: string; requestId: string; options: Array<{ id: string; label: string; target?: SuperMomoTarget; session?: SuperMomoConversationRef }>; expiresAt: string }>;
  explicitTarget?: SuperMomoTarget;
  explicitConversationId?: string;
  explicitSession?: string;
  explicitTaskId?: string;
  correction?: { requestId: string; target: SuperMomoTarget };
  selectedClarificationOptionId?: string;
  operatorId: string;
  now?: string;
  recentRequests?: SuperMomoRequest[];
  classifyWithModel?: (input: ModelClassifyInput) => Promise<ModelClassifyResult | null>;
}

export interface RoutingTurn {
  time: string;
  user: string;
  assistant?: string;
}

export interface ModelClassifyInput {
  text: string;
  localTime?: string;
  defaultAgentId?: string;
  history?: Array<{
    target: SuperMomoTarget; requestId: string; lastActiveAt: string;
    turns: RoutingTurn[];
  }>;
  focusedTurns?: Array<RoutingTurn & { id: string; secondsAgo?: number }>;
  /** Prior requests for this scope/operator, ordered by ascending send sequence. */
  requests?: Array<Pick<SuperMomoRequest, "id" | "text" | "status" | "target" | "waitingReason" | "firstSendSeq" | "conversationId">
    & { receivedAt?: string; startedAt?: string }>;
  clarifications?: RouterContext["pendingClarifications"];
  allowedTargets: SuperMomoTarget[];
  projectOptions: RouterProjectCandidate[];
  agentOptions: Array<Omit<RouterAgentCandidate, "aliases">>;
}

export interface ModelClassifyResult {
  intent: "new_task" | "follow_up" | "query" | "correct" | "independent" | "clarify" | "generic"
    | "supplement" | "dependent" | "new_session" | "stop" | "approve" | "reject_approval"
    | "unavailable" | "select" | "preference" | "unknown_agent" | "unknown_project" | "ambiguous_session" | "private_project";
  requestId?: string;
  clarificationId?: string;
  optionId?: string;
  queryKind?: RouterDecision["queryKind"];
  day?: "today" | "yesterday";
  target?: SuperMomoTarget;
  sessionId?: string;
  confidence?: number;
  /** Low-confidence project selection that needs the default-Agent continue clarification. */
  clarifySource?: "project_ambiguity";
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
  /** A dependent request whose source task already ended without a reliable result. */
  blockedDependency?: "failed" | "cancelled" | "unknown";
  queryKind?: "status" | "history" | "task_progress" | "completion" | "subject";
  clarify?: {
    prompt: string;
    options: SuperMomoClarificationOption[];
    candidateTargets: SuperMomoTarget[];
  };
  usedModel?: boolean;
  control?: ModelClassifyResult;
  sourceRequestId?: string;
  savePreference?: boolean;
  day?: "today" | "yesterday";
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
  reason: string,
  matches?: { targets?: SuperMomoTarget[]; sessions?: SuperMomoConversationRef[] }
): { prompt: string; options: SuperMomoClarificationOption[]; candidateTargets: SuperMomoTarget[] } {
  const useDefault = !matches?.sessions && [
    "semantic_routing_unavailable", "semantic_routing_ambiguous", "conflicting_targets", "generic_project_question"
  ].includes(reason);
  const defaultId = context.access.defaultAgentId;
  const defaultTarget = defaultId ? { kind: "agent" as const, agentId: defaultId } : undefined;
  const continueTarget = useDefault && isTargetAllowed(context.access, defaultTarget) ? defaultTarget : undefined;
  const permitted = allowedTargets(context.access);
  const candidates = matches?.targets ?? (["private_project_requires_authorized_target", "project_data_target_unresolved"].includes(reason)
    ? permitted.filter((target) => target.kind === "project")
    : permitted.filter((target) => target.kind === "agent"));
  const visible = candidates.filter((target) => !continueTarget || targetKey(target) !== targetKey(continueTarget)).slice(0, 2);
  const options: SuperMomoClarificationOption[] = matches?.sessions
    ? matches.sessions.slice(0, 3).map((session, index) => {
      const target = targetFromSession(session)!;
      return {
        id: `opt_${index + 1}`, target, session, action: "start",
        label: `${targetLabel(target, context.projects, context.agents)} · 会话 ${index + 1}`
      };
    })
    : visible.map((target, index) => ({
    id: `opt_${index + 1}`,
    label: target.kind === "project"
      ? `项目：${targetLabel(target, context.projects, context.agents)}`
      : `Agent：${targetLabel(target, context.projects, context.agents)}`,
    target,
    action: "start"
  }));
  if (continueTarget) {
    options.push({
      id: SUPER_MOMO_CONTINUE_DEFAULT_OPTION,
      label: "交给默认 Agent 继续",
      target: continueTarget,
      action: "start"
    });
  }
  options.push({ id: "cancel", label: "取消", description: "不创建请求，也不改变当前会话", action: "reject" });
  const prompt = matches?.sessions
    ? matches.sessions.length === 1
      ? "你想接着下面这段对话吗？如果指的是其他对象，请补充名称和问题。"
      : "你想继续哪段对话？"
    : reason === "project_not_authorized_or_unknown"
    ? "当前入口找不到你指定且有权使用的项目。请核对项目名称，或取消这条请求。"
    : reason === "generic_project_question"
    ? "可以把这个问题交给默认 Agent 继续处理。"
    : reason === "agent_not_authorized_or_unknown"
    ? "当前 MOMO 入口无法使用你点名的 Agent。请选择可用目标，或取消。"
    : reason === "semantic_routing_unavailable"
    ? "MOMO 暂时无法自动确定执行目标。请选择可用目标，或取消。"
    : reason === "private_project_requires_authorized_target" || reason === "project_data_target_unresolved"
    ? "这个请求需要项目数据。请选择一个已授权项目，或取消。"
    : "这个请求可能对应多个入口目标或缺少足够的指代信息，请选择要使用的目标，或取消。";
  return { prompt, options, candidateTargets: options.filter((option) => option.target).map((option) => option.target!) };
}

function targetFromSession(session: SuperMomoConversationRef): SuperMomoTarget | undefined {
  if (session.kind === "project" && session.projectId) return { kind: "project", projectId: session.projectId };
  if (session.kind === "agent" && session.agentId) return { kind: "agent", agentId: session.agentId };
  return undefined;
}

function activeSessionRef(request: SuperMomoRequest): SuperMomoConversationRef | undefined {
  if (!request.conversationId || !request.target) return undefined;
  return request.target.kind === "project"
    ? { kind: "project", projectId: request.target.projectId, conversationId: request.conversationId, sessionId: request.sessionId ?? request.conversationId }
    : { kind: "agent", agentId: request.target.agentId, conversationId: request.conversationId, sessionId: request.sessionId ?? request.conversationId };
}

export async function routeSuperMomoRequest(context: RouterContext): Promise<RouterDecision> {
  const { access, explicitTarget, focus } = context;
  const reject = (reason: string, blockedReason: string): RouterDecision =>
    ({ action: "reject", routeKind: "reject", reason, blockedReason });
  if (!access.enabled) return reject("super_momo_disabled", "MOMO 未启用。");
  if (access.bindingError) return reject("binding_error:" + access.bindingError,
    access.bindingError === "no_legal_agents" ? "没有可用 Agent，请检查绑定。" : "入口绑定的 Agent 不可用，请检查绑定。");
  if (!context.text.trim()) return reject("empty_request", "消息内容为空。");
  if (explicitTarget && !isTargetAllowed(access, explicitTarget)) return reject("target_not_authorized", "指定目标不可用。");
  if (context.correction) {
    const target = explicitTarget ?? context.correction.target;
    if (!isTargetAllowed(access, target)) return reject("correction_target_unauthorized", "无法使用指定的纠正目标。");
    return { action: "correct", routeKind: target.kind, target, correctionOfRequestId: context.correction.requestId, reason: "explicit_request_correction" };
  }
  if (explicitTarget && context.explicitSession === "new" && !context.explicitTaskId &&
      !context.explicitConversationId && !context.selectedClarificationOptionId && !context.pendingClarifications?.length) {
    return { action: "new_session", target: explicitTarget, routeKind: explicitTarget.kind,
      newSession: true, reason: "explicit_new_session" };
  }
  const recent = [...new Map([...context.activeRequests, ...context.recentRequests ?? []]
    .filter(r => r.operatorId === context.operatorId && (isTargetAllowed(access, r.target) || r.waitingReason === "routing"))
    .map(r => [r.id, r])).values()];
  const permitted = allowedTargets(access);
  const focusTarget = focus && targetFromSession(focus);
  const focusId = focus?.conversationId ?? focus?.sessionId;
  const canContinue = context.explicitSession !== "new" && focusTarget && isTargetAllowed(access, focusTarget)
    && (!explicitTarget || targetKey(explicitTarget) === targetKey(focusTarget))
    && (!context.explicitConversationId || context.explicitConversationId === focusId);
  const modelRequests = recent.filter(r => r.status === "queued" || r.status === "running"
    || r.status === "waiting_approval" || (canContinue && r.conversationId === focusId))
    .sort((a, b) => a.firstSendSeq - b.firstSendSeq);
  const focusedTurns = canContinue && focusId && context.classifyWithModel
    ? recent.filter(r => r.conversationId === focusId && r.target && targetKey(r.target) === targetKey(focusTarget)
        && (r.status === "completed" || r.status === "running" || r.status === "waiting_approval"))
      .sort((a, b) => b.firstSendSeq - a.firstSendSeq).slice(0, 3).reverse()
      .map(r => ({
        id: r.id, time: formatIsoInTimeZone(new Date(r.createdAt), access.timezone), user: r.text,
        assistant: r.status === "completed" ? context.readReply?.(r) : undefined,
        secondsAgo: context.now && r.completedAt
          ? Math.max(0, Math.floor((Date.parse(context.now) - Date.parse(r.completedAt)) / 1000)) : undefined
      }))
    : [];
  let result: ModelClassifyResult | null = null;
  if (context.classifyWithModel) {
    try {
      result = await context.classifyWithModel({
        text: context.text,
        defaultAgentId: access.defaultAgentId,
        localTime: context.now ? formatIsoInTimeZone(new Date(context.now), access.timezone) : undefined,
        history: context.explicitSession === "new" || explicitTarget || context.explicitConversationId ? undefined : context.history,
        focusedTurns: focusedTurns.length ? focusedTurns : undefined,
        requests: modelRequests.map(({ id, text, status, target, waitingReason, firstSendSeq, conversationId, createdAt, timings }) => ({
          id, text, status, target, waitingReason, firstSendSeq, conversationId,
          receivedAt: formatIsoInTimeZone(new Date(timings?.receivedAt ?? createdAt), access.timezone),
          startedAt: timings?.startedAt ? formatIsoInTimeZone(new Date(timings.startedAt), access.timezone) : undefined
        })),
        clarifications: context.pendingClarifications,
        allowedTargets: permitted,
        projectOptions: context.projects.filter(p => access.projectIds.includes(p.id)).map(p => ({
          id: p.id, name: p.name, description: p.routingDescription ?? p.description, aliases: p.aliases, routingProfile: p.routingProfile
        })),
        agentOptions: context.agents.filter(a => access.agentIds.includes(a.id))
          .map(({ id, name, description, useWhen, avoidWhen }) => ({ id, name, description, useWhen, avoidWhen }))
      });
    } catch {
      result = null;
    }
  }
  const usedModel = result ? true : undefined;
  const clarify = (reason: string, matches?: Parameters<typeof buildClarificationOptions>[2]): RouterDecision =>
    ({ action: "clarify", routeKind: "clarify", reason, usedModel, clarify: buildClarificationOptions(context, reason, matches) });
  const intent = result?.intent;
  if (intent === "unavailable") return reject("requested_target_unavailable", "当前入口无法使用指定的助手或项目，未转交其他助手。");
  if (!result && context.classifyWithModel && !explicitTarget && !context.explicitConversationId && (context.activeRequests.length || context.pendingClarifications?.length)) return clarify("decision_unavailable");
  if (intent === "select" || intent === "stop" || intent === "approve" || intent === "reject_approval") {
    return { action: "query", routeKind: "default_agent", control: result!, reason: "model_control", usedModel };
  }
  const requestId = context.explicitTaskId ?? result?.requestId;
  const parent = requestId ? recent.find(r => r.id === requestId) : undefined;
  if (requestId && !parent) return clarify("missing_referent");
  if (intent === "query") {
    return { action: "query", routeKind: parent?.target?.kind ?? "default_agent", target: parent?.target,
      sourceRequestId: parent?.id, session: parent && activeSessionRef(parent), queryKind: result?.queryKind ?? "history",
      day: result?.day, reason: "read_only_query", usedModel };
  }
  if (!explicitTarget && !context.explicitConversationId) {
    if (intent === "unknown_project") return clarify("project_not_authorized_or_unknown", { targets: [] });
    if (intent === "unknown_agent") return clarify("agent_not_authorized_or_unknown");
    if (intent === "private_project") return clarify("private_project_requires_authorized_target");
    if (intent === "clarify" && result?.target?.kind === "project") {
      return clarify("project_data_target_unresolved", {
        targets: isTargetAllowed(access, result.target) ? [result.target] : []
      });
    }
    if (intent === "clarify" && result?.clarifySource === "project_ambiguity") {
      return clarify("semantic_routing_ambiguous");
    }
    if (intent === "clarify") return clarify("semantic_routing_ambiguous",
      focusedTurns.length && focus && !context.activeRequests.length && !context.pendingClarifications?.length
        ? { sessions: [focus] } : undefined);
    if (intent === "ambiguous_session") return clarify("missing_referent_multiple_sessions", {
      sessions: context.recentSessions.filter(ref => isTargetAllowed(access, targetFromSession(ref)))
    });
  }
  const newSession = context.explicitSession === "new" || (!context.explicitConversationId && !context.explicitTaskId && intent === "new_session");
  if (parent && !newSession && intent === "dependent"
    && (parent.status === "failed" || parent.status === "cancelled" || parent.status === "needs_verification")) {
    const blocked = parent.status === "failed" ? "failed" : parent.status === "cancelled" ? "cancelled" : "unknown";
    return {
      action: "start", routeKind: parent.target?.kind ?? "default_agent", target: parent.target,
      blockedDependency: blocked, reason: `dependency_${blocked}`, usedModel
    };
  }
  let session = parent && activeSessionRef(parent);
  let continuedByRoutingFallback = false;
  if (context.explicitConversationId) {
    session = [focus, ...context.recentSessions, ...recent.map(activeSessionRef)].find(ref =>
      ref && (ref.conversationId === context.explicitConversationId || ref.sessionId === context.explicitConversationId));
    if (!session && explicitTarget) session = { ...explicitTarget, conversationId: context.explicitConversationId };
    if (!session) return clarify("session_target_ambiguous");
  } else if (!parent && canContinue && (intent === "follow_up" || intent === "dependent" || intent === "supplement")) {
    session = focus;
  } else if (!parent && canContinue && !result && context.classifyWithModel && focusTarget?.kind === "agent"
    && !context.activeRequests.length && !context.pendingClarifications?.length) {
    session = focus;
    continuedByRoutingFallback = true;
  }
  if (!newSession && !explicitTarget && !context.explicitConversationId && parent?.waitingReason === "routing" &&
      (intent === "dependent" || intent === "follow_up")) {
    return { action: "start", routeKind: "default_agent", waitForRequestId: parent.id,
      waitingReason: "waiting_for_session", reason: "depend_during_routing", usedModel };
  }
  if (!newSession && !explicitTarget && !context.explicitConversationId && intent === "supplement" && parent?.waitingReason === "routing") {
    return { action: "supplement", routeKind: "default_agent", mergesIntoRequestId: parent.id, reason: "merge_during_routing", usedModel };
  }
  const source = session ? targetFromSession(session) : parent?.target;
  if (source && explicitTarget && targetKey(source) !== targetKey(explicitTarget)) return clarify("conflicting_targets");
  if (result?.target && !isTargetAllowed(access, result.target)) return clarify("semantic_target_not_authorized");
  const defaultId = access.defaultAgentId ?? (context.scope === "bot" && access.agentIds.length === 1 ? access.agentIds[0] : undefined);
  const target = explicitTarget ?? source ?? result?.target ?? (defaultId ? { kind: "agent" as const, agentId: defaultId } : undefined);
  if (!target) return allowedTargets(access).length ? clarify("ambiguous_default_agent") : reject("no_authorized_target", "当前入口没有可用的 Agent 或项目。");
  if (!isTargetAllowed(access, target)) return clarify("target_not_authorized");
  const base = { target, routeKind: target.kind, usedModel, savePreference: intent === "preference" };
  if (intent === "correct") {
    if (!parent) return clarify("correction_without_target_request");
    return { ...base, action: "correct", correctionOfRequestId: parent.id, reason: "correction_of_active_request" };
  }
  if (newSession) return { ...base, action: "new_session", newSession: true,
    reason: context.explicitSession === "new" ? "explicit_new_session" : "semantic_new_session" };
  const active = context.activeRequests.filter(r => r.target && targetKey(r.target) === targetKey(target));
  const busy = (parent && active.find(r => r.id === parent.id)) ?? (session ? active.find(r => r.conversationId === (session?.conversationId ?? session?.sessionId))
    : undefined);
  if (intent === "supplement" && busy && (!parent || busy.id === parent.id) && busy.status !== "waiting_approval") {
    return { ...base, action: busy.status === "running" ? "steer" : "supplement", session,
      mergesIntoRequestId: busy.id, reason: "same_request_supplement" };
  }
  if (busy) return { ...base, action: "start", session, waitForRequestId: busy.id,
    waitingReason: "waiting_for_session", reason: "wait_for_dependent_request" };
  if (session) return { ...base, action: "start", session,
    reason: continuedByRoutingFallback ? "routing_failed_continue_focus" : "follow_up_existing_session" };
  if (intent === "dependent" || intent === "follow_up" || intent === "supplement") return clarify("missing_referent");
  if (active.length || intent === "independent" || (intent === "generic" && canContinue && !explicitTarget)) return { ...base, action: "independent", independent: true,
    newSession: true, reason: "busy_implicit_session_independent" };
  const specialized = result?.target?.kind === "agent" && !explicitTarget;
  return { ...base, action: specialized ? "new_session" : "start", newSession: true,
    reason: specialized ? "semantic_agent_routed" : intent === "generic" ? "semantic_generic_request"
      : !result && context.classifyWithModel ? "semantic_routing_default" : "agent_routed" };
}
