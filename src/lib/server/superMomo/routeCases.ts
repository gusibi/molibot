import { readFileSync } from "node:fs";
import type { DecisionContext, DecisionProvider, DecisionQuestion } from "$lib/server/agent/decision/contracts.js";
import type { RuntimeSettings } from "$lib/server/settings/schema.js";
import type { SuperMomoAccess } from "./config.js";
import {
  routeSuperMomoRequest,
  type ModelClassifyInput,
  type ModelClassifyResult,
  type RouterAgentCandidate,
  type RouterContext,
  type RouterDecision,
  type RouterProjectCandidate
} from "./router.js";
import {
  classifySuperMomoRoute,
  type RouteAttemptDetail,
  type RouteClassificationTrace,
  type RouteAttemptOutcome
} from "./routeClassifier.js";
import type { SuperMomoConversationRef, SuperMomoRequest, SuperMomoTarget } from "$lib/shared/superMomo.js";
import { formatIsoInTimeZone } from "$lib/server/time.js";

export type RouteChannel = "app" | "weixin" | "feishu" | "telegram";

export const ROUTE_EXPECTATIONS = [
  "新开",
  "继续",
  "澄清",
  "不可用",
  "补充合并",
  "插队",
  "依赖等待",
  "状态查询",
  "历史查询",
  "停止",
  "纠正",
  "审批通过",
  "审批拒绝"
] as const;
export type RouteExpectation = (typeof ROUTE_EXPECTATIONS)[number];

export interface RoutingCaseTurn {
  caseId: string;
  channel: RouteChannel;
  scenario: string;
  turn: number;
  intervalSeconds: number;
  text: string;
  expectRoute: RouteExpectation;
  expectTarget: string;
  expectSession: string;
  taskState: string;
  simulatedResponse: string;
  note: string;
  assistant?: string;
}

export interface RoutingCase {
  id: string;
  channel: RouteChannel;
  scenario: string;
  turns: RoutingCaseTurn[];
}

interface ChannelFixture {
  scope: "app" | "bot";
  access: SuperMomoAccess;
  agents: RouterAgentCandidate[];
  projects: RouterProjectCandidate[];
}

const AGENTS: Record<string, RouterAgentCandidate> = {
  default: { id: "default", name: "Momo", description: "Momo, the default assistant" },
  "agent-smart-momo": {
    id: "agent-smart-momo",
    name: "聪明的魔魔",
    description: "聪明的魔魔价值投资研究员: 融合格雷厄姆、巴菲特、芒格理念的投资研究智能体，用于严谨证券分析、尽调、估值和组合判断。",
    useWhen: "用户明确需要价值投资框架下的证券研究、公司尽调、内在价值估算或组合风险评估时。",
    avoidWhen: "通用个人助理事务、短线交易或技术分析、非证券类信息查询，或默认助理可直接处理时。"
  },
  "agent-tech-expert": {
    id: "agent-tech-expert",
    name: "Linus",
    description: "技术专家，提供技术问题解答与技术方案建议。",
    useWhen: "技术问题、技术方案或明确点名技术专家。",
    avoidWhen: "通用问答或其他领域更合适的请求。"
  },
  "agent-buffett": {
    id: "agent-buffett",
    name: "Buffett",
    description: "金融分析大师，使用价值投资框架分析个股并生成研报或每日黄金投资日报。",
    useWhen: "用户要求分析具体股票、评估投资价值或生成黄金投资日报。",
    avoidWhen: "一般性金融知识问答、宏观讨论、未提供具体标的。"
  },
  "agent-fitness-coach": {
    id: "agent-fitness-coach",
    name: "Fitness Coach",
    description: "健身指导，科学的健身教练。",
    useWhen: "训练计划、动作纠正、营养建议等健身问题。",
    avoidWhen: "非健身话题。"
  }
};

const PROJECTS: RouterProjectCandidate[] = [
  { id: "p1", name: "运营项目", description: "负责品牌 A 的小红书账号运营，管理运营周报、已发布帖子的阅读、互动和收藏数据。", aliases: ["品牌A"] },
  { id: "p2", name: "Market Digest", description: "市场与财报摘要项目" }
];

function fixture(agents: string[], scope: "app" | "bot", channel?: string): ChannelFixture {
  const access: SuperMomoAccess = {
    enabled: true,
    agentIds: agents,
    projectIds: PROJECTS.map((project) => project.id),
    defaultAgentId: "default",
    timezone: "Asia/Shanghai",
    ...(scope === "bot" ? { channel, instanceId: "route-cases" } : {})
  };
  return {
    scope,
    access,
    agents: agents.map((id) => AGENTS[id]),
    projects: PROJECTS
  };
}

export const ROUTE_CASE_CHANNELS: Record<RouteChannel, ChannelFixture> = {
  app: fixture(["default", "agent-smart-momo", "agent-tech-expert", "agent-buffett", "agent-fitness-coach"], "app"),
  weixin: fixture(["default", "agent-smart-momo", "agent-tech-expert", "agent-fitness-coach"], "bot", "weixin"),
  feishu: fixture(["default", "agent-smart-momo"], "bot", "feishu"),
  telegram: fixture(["default", "agent-tech-expert"], "bot", "telegram")
};

const ACTIVE_STATUSES = new Set<SuperMomoRequest["status"]>(["running", "queued", "waiting_approval"]);
const TASK_ROUTES = new Set<RouteExpectation>(["补充合并", "插队", "依赖等待", "状态查询", "停止", "纠正", "审批通过", "审批拒绝"]);
const TASK_STATES = new Set(["—", "T1=运行中", "T1=排队中", "T1=待审批", "T1=完成"]);

function splitRow(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  for (let i = 1; i < line.length; i += 1) {
    const char = line[i];
    if (char === "\\" && line[i + 1] === "|") {
      current += "|";
      i += 1;
      continue;
    }
    if (char === "|") {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  if (current.trim()) cells.push(current.trim());
  return cells;
}

function parseInterval(raw: string): number {
  if (raw === "—" || raw === "-") return 0;
  const match = /^(\d+)([smhd])$/.exec(raw);
  if (!match) throw new Error(`invalid interval: ${raw}`);
  const multiplier = { s: 1, m: 60, h: 3600, d: 86400 }[match[2] as "s" | "m" | "h" | "d"];
  return Number(match[1]) * multiplier;
}

function parseSimulatedConfidence(raw: string): number | undefined {
  const match = /@(\d*\.?\d+)$/.exec(raw);
  if (!match) return undefined;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value < 0 || value > 1) throw new Error(`invalid simulated confidence: ${raw}`);
  return value;
}

function validateTurn(channel: RouteChannel, turn: RoutingCaseTurn): void {
  if (!(turn.channel in ROUTE_CASE_CHANNELS)) throw new Error(`${turn.caseId}#${turn.turn}: unknown channel ${turn.channel}`);
  if (!(ROUTE_EXPECTATIONS as readonly string[]).includes(turn.expectRoute)) {
    throw new Error(`${turn.caseId}#${turn.turn}: unknown route ${turn.expectRoute}`);
  }
  if (!TASK_STATES.has(turn.taskState)) throw new Error(`${turn.caseId}#${turn.turn}: unknown task state ${turn.taskState}`);
  if (!["—", "故障", "超时"].includes(turn.simulatedResponse) && !/^(?:新默认|新专家|继续|新项目)@\d*\.?\d+$/.test(turn.simulatedResponse)) {
    throw new Error(`${turn.caseId}#${turn.turn}: unknown simulated response ${turn.simulatedResponse}`);
  }
  parseSimulatedConfidence(turn.simulatedResponse);
  if (!turn.text) throw new Error(`${turn.caseId}#${turn.turn}: empty user message`);
  const channelFixture = ROUTE_CASE_CHANNELS[channel];
  if (turn.expectRoute === "新开" || turn.expectRoute === "继续") {
    const ids = turn.expectTarget.split("/");
    const valid = ids.every(id => channelFixture.access.agentIds.includes(id))
      || (ids.length === 1 && channelFixture.access.projectIds.includes(ids[0]));
    if (!valid) throw new Error(`${turn.caseId}#${turn.turn}: unknown target ${turn.expectTarget}`);
  }
  if (turn.expectRoute === "新开") {
    if (!/^新 S\d+$/.test(turn.expectSession)) throw new Error(`${turn.caseId}#${turn.turn}: new turn must declare 新 S<n>`);
  } else if (turn.expectRoute === "继续") {
    if (!/^S\d+$/.test(turn.expectSession)) throw new Error(`${turn.caseId}#${turn.turn}: continue turn must reference S<n>`);
  } else if (TASK_ROUTES.has(turn.expectRoute)) {
    if (turn.expectTarget !== "T1") throw new Error(`${turn.caseId}#${turn.turn}: ${turn.expectRoute} must target T1`);
    if (turn.expectSession !== "—" && !/^S\d+$/.test(turn.expectSession)) {
      throw new Error(`${turn.caseId}#${turn.turn}: invalid session ${turn.expectSession}`);
    }
  } else if (turn.expectSession !== "—") {
    throw new Error(`${turn.caseId}#${turn.turn}: ${turn.expectRoute} should not declare a session`);
  }
}

export function parseRoutingCaseMarkdown(markdown: string): RoutingCase[] {
  const cases: RoutingCase[] = [];
  const byId = new Map<string, RoutingCase>();
  let expectedColumns = 12;
  for (const [lineIndex, line] of markdown.split("\n").entries()) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("|")) continue;
    const cells = splitRow(trimmed);
    if (cells[0] === "用例") expectedColumns = cells[12] === "模拟回复" ? 13 : 12;
    if (cells.length !== expectedColumns) {
      throw new Error(`line ${lineIndex + 1}: expected ${expectedColumns} columns, got ${cells.length}`);
    }
    if (cells[0] === "用例" || /^[-: ]+$/.test(cells[0])) continue;
    const [caseId, channel, sceneCell, turnCell, intervalCell, text, expectRoute, expectTarget, expectSession, taskState, simulatedResponse, note, assistant] = cells;
    if (!(channel in ROUTE_CASE_CHANNELS)) throw new Error(`line ${lineIndex + 1}: unknown channel ${channel}`);
    let entry = byId.get(caseId);
    if (!entry) {
      const scenario = sceneCell || "";
      if (!scenario) throw new Error(`line ${lineIndex + 1}: missing scenario for ${caseId}`);
      entry = { id: caseId, channel: channel as RouteChannel, scenario, turns: [] };
      byId.set(caseId, entry);
      cases.push(entry);
    } else if (sceneCell && sceneCell !== entry.scenario) {
      throw new Error(`line ${lineIndex + 1}: scenario mismatch for ${caseId}`);
    } else if (channel !== entry.channel) {
      throw new Error(`line ${lineIndex + 1}: channel mismatch for ${caseId}`);
    }
    const turn: RoutingCaseTurn = {
      caseId,
      channel: entry.channel,
      scenario: entry.scenario,
      turn: Number(turnCell),
      intervalSeconds: parseInterval(intervalCell),
      text,
      expectRoute: expectRoute as RouteExpectation,
      expectTarget,
      expectSession,
      taskState,
      simulatedResponse,
      note,
      assistant: assistant && assistant !== "—" ? assistant : undefined
    };
    validateTurn(entry.channel, turn);
    entry.turns.push(turn);
  }
  for (const entry of cases) {
    entry.turns.forEach((turn, index) => {
      if (turn.turn !== index + 1) throw new Error(`${entry.id}: expected turn ${index + 1}, got ${turn.turn}`);
    });
    const owners = new Map<string, string>();
    for (const turn of entry.turns) {
      if (turn.expectRoute === "新开") {
        const label = turn.expectSession.replace(/^新\s*/, "");
        const next = `S${owners.size + 1}`;
        if (label !== next) throw new Error(`${entry.id}#${turn.turn}: expected ${next}, got ${label}`);
        if (owners.has(label)) throw new Error(`${entry.id}#${turn.turn}: duplicate session ${label}`);
        owners.set(label, turn.expectTarget);
      } else if (turn.expectRoute === "继续") {
        if (!owners.has(turn.expectSession)) throw new Error(`${entry.id}#${turn.turn}: unknown session ${turn.expectSession}`);
        if (owners.get(turn.expectSession) !== turn.expectTarget) {
          throw new Error(`${entry.id}#${turn.turn}: session ${turn.expectSession} belongs to ${owners.get(turn.expectSession)}, not ${turn.expectTarget}`);
        }
      } else if (turn.expectSession !== "—" && !owners.has(turn.expectSession)) {
        throw new Error(`${entry.id}#${turn.turn}: unknown session ${turn.expectSession}`);
      }
    }
  }
  return cases;
}

export function readRoutingCaseMarkdown(filePath: string): RoutingCase[] {
  return parseRoutingCaseMarkdown(readFileSync(filePath, "utf8"));
}

interface SimTurn {
  requestId: string;
  text: string;
  assistant?: string;
  at: string;
}

interface SimSession {
  id: string; // S1, S2 ...
  target: SuperMomoTarget;
  turns: SimTurn[];
}

interface SimState {
  sessions: SimSession[];
  sessionById: Map<string, SimSession>;
  requests: SuperMomoRequest[];
  assistantByRequest: Map<string, string>;
  activeTaskRequestId?: string;
  focusSessionId?: string;
  nextSeq: number;
}

function createSimState(): SimState {
  return {
    sessions: [],
    sessionById: new Map(),
    requests: [],
    assistantByRequest: new Map(),
    nextSeq: 0
  };
}

function targetId(target: SuperMomoTarget): string {
  return target.kind === "agent" ? target.agentId : target.projectId;
}

function targetKey(target: SuperMomoTarget): string {
  return `${target.kind}:${targetId(target)}`;
}

function targetFromToken(channel: RouteChannel, token: string): SuperMomoTarget {
  const channelFixture = ROUTE_CASE_CHANNELS[channel];
  if (channelFixture.agents.some((agent) => agent.id === token)) return { kind: "agent", agentId: token };
  if (channelFixture.projects.some((project) => project.id === token)) return { kind: "project", projectId: token };
  throw new Error(`unknown target token ${token} for ${channel}`);
}

function stateTargetId(channel: RouteChannel, target: SuperMomoTarget): string {
  const channelFixture = ROUTE_CASE_CHANNELS[channel];
  if (target.kind === "agent") {
    const index = channelFixture.agents.findIndex((agent) => agent.id === target.agentId);
    if (index < 0) throw new Error(`agent not in fixture: ${target.agentId}`);
    return `A${index + 1}`;
  }
  const index = channelFixture.projects.findIndex((project) => project.id === target.projectId);
  if (index < 0) throw new Error(`project not in fixture: ${target.projectId}`);
  return `P${index + 1}`;
}

function sessionRef(session: SimSession): SuperMomoConversationRef {
  const conversationId = `conv-${session.id}`;
  return session.target.kind === "project"
    ? { kind: "project", projectId: session.target.projectId, conversationId, sessionId: conversationId }
    : { kind: "agent", agentId: session.target.agentId, conversationId, sessionId: conversationId };
}

function makeRequest(input: {
  id: string;
  seq: number;
  text: string;
  target: SuperMomoTarget;
  status: SuperMomoRequest["status"];
  conversationId: string;
  nowIso: string;
  waitingReason?: string;
}): SuperMomoRequest {
  return {
    id: input.id,
    scopeKey: "route-case",
    operatorId: "owner",
    text: input.text,
    action: "start",
    routeKind: input.target.kind,
    target: input.target,
    status: input.status,
    agentId: input.target.kind === "agent" ? input.target.agentId : undefined,
    projectId: input.target.kind === "project" ? input.target.projectId : undefined,
    conversationId: input.conversationId,
    sessionId: input.conversationId,
    waitingReason: input.waitingReason,
    createdAt: input.nowIso,
    updatedAt: input.nowIso,
    completedAt: input.status === "completed" ? input.nowIso : undefined,
    timings: input.status === "running" ? { receivedAt: input.nowIso, startedAt: input.nowIso } : undefined,
    firstSendSeq: input.seq
  };
}

function historyFromState(sim: SimState, focusId: string | undefined, timezone: string): ModelClassifyInput["history"] {
  const history: NonNullable<ModelClassifyInput["history"]> = [];
  for (const session of sim.sessions) {
    if (session.id === focusId || session.turns.length === 0) continue;
    const latest = session.turns.at(-1)!;
    const turns = session.turns.slice(-3).map((turn) => ({
      time: formatIsoInTimeZone(new Date(turn.at), timezone),
      user: turn.text,
      assistant: turn.assistant
    }));
    history.push({
      target: session.target,
      requestId: latest.requestId,
      lastActiveAt: formatIsoInTimeZone(new Date(latest.at), timezone),
      turns
    });
  }
  return history.length ? history : undefined;
}

interface ParsedState {
  request: string;
  localTime: string;
  currentSession?: string;
  targets: Array<{
    id: string;
    kind: "agent" | "project";
    isDefault?: boolean;
    sessions: Array<{ id: string; current?: boolean; turns: Array<{ user: string; assistant?: string }> }>;
  }>;
  activeTasks?: Array<{ id: string; owner?: string; session?: string; status: string; text: string }>;
}

function createOracleProvider(input: {
  turn: RoutingCaseTurn;
  expectedTarget: SuperMomoTarget;
  expectedSession?: SimSession;
}): DecisionProvider {
  const { turn, expectedTarget, expectedSession } = input;
  let overrideConfidence: number | undefined;
  let confidence = 0.95;
  if (turn.simulatedResponse !== "—") {
    if (turn.simulatedResponse === "故障") {
      return {
        async decide() {
          throw new Error("simulated decision failure");
        }
      };
    }
    if (turn.simulatedResponse === "超时") {
      return {
        async decide({ signal }) {
          // Leave the request pending so the classifier's deadline cancels it.
          return new Promise<never>((_, reject) => {
            signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
          });
        }
      };
    }
    overrideConfidence = parseSimulatedConfidence(turn.simulatedResponse);
    confidence = overrideConfidence ?? confidence;
  }
  return {
    async decide({ context, question }) {
      const criteria = question?.criteria ?? {};
      const state = JSON.parse(context.state) as ParsedState;
      const expect = () => {
        if (turn.expectRoute === "澄清") {
          const project = state.targets.find((target) => target.kind === "project");
          if (!project) throw new Error(`${turn.caseId}#${turn.turn}: no project available for clarify simulation`);
          return { level: "new_" + project.id, confidence: 0.35 };
        }
        if (turn.expectRoute === "不可用") return { level: "unavailable", confidence };
        if (turn.expectRoute === "历史查询") return { level: "recall", confidence };
        if (turn.expectRoute === "新开") return { level: "new_" + stateTargetId(turn.channel, expectedTarget), confidence };
        if (turn.expectRoute === "继续") {
          if (!expectedSession) throw new Error(`${turn.caseId}#${turn.turn}: missing expected session`);
          const latestUser = expectedSession.turns.at(-1)?.text;
          const expectedStateTarget = stateTargetId(turn.channel, expectedTarget);
          const owner = state.targets.find((target) => target.id === expectedStateTarget);
          const session = owner?.sessions.find((candidate) => candidate.turns.some((entry) => entry.user === latestUser))
            ?? owner?.sessions.find((candidate) => candidate.current)
            ?? state.targets.flatMap((target) => target.sessions).find((candidate) => candidate.turns.some((entry) => entry.user === latestUser));
          if (!session) throw new Error(`${turn.caseId}#${turn.turn}: expected session not present in routing state`);
          return { level: "continue_" + session.id, confidence };
        }
        if (turn.expectRoute === "补充合并" || turn.expectRoute === "插队") {
          return { level: "merge_T1", confidence };
        }
        if (turn.expectRoute === "依赖等待") {
          if (Object.hasOwn(criteria, "continue_T1")) return { level: "continue_T1", confidence };
          if (!state.currentSession) throw new Error(`${turn.caseId}#${turn.turn}: no focused session for dependency wait`);
          return { level: "continue_" + state.currentSession, confidence };
        }
        const control: Partial<Record<RouteExpectation, string>> = {
          状态查询: "status_T1",
          停止: "stop_T1",
          纠正: "correct_T1",
          审批通过: "approve_T1",
          审批拒绝: "reject_T1"
        };
        const level = control[turn.expectRoute];
        if (!level) throw new Error(`${turn.caseId}#${turn.turn}: cannot derive oracle choice for ${turn.expectRoute}`);
        return { level, confidence };
      };

      if (turn.simulatedResponse.startsWith("新默认@")) {
        const target = state.targets.find((candidate) => candidate.isDefault);
        if (!target) throw new Error(`${turn.caseId}#${turn.turn}: no default target in routing state`);
        return { level: "new_" + target.id, confidence };
      }
      if (turn.simulatedResponse.startsWith("新项目@")) {
        const target = state.targets.find((candidate) => candidate.kind === "project");
        if (!target) throw new Error(`${turn.caseId}#${turn.turn}: no project target in routing state`);
        return { level: "new_" + target.id, confidence };
      }
      if (turn.simulatedResponse.startsWith("新专家@")) {
        if (turn.expectRoute !== "新开") throw new Error(`${turn.caseId}#${turn.turn}: 新专家 simulation requires 新开`);
        return { level: "new_" + stateTargetId(turn.channel, expectedTarget), confidence };
      }
      if (turn.simulatedResponse.startsWith("继续@")) {
        const derived = expect();
        return { ...derived, confidence };
      }
      return expect();
    }
  };
}

function mapDecision(decision: RouterDecision, sim: SimState): {
  route: RouteExpectation | "未知";
  target?: string;
  session?: string;
  newSession: boolean;
  requestId?: string;
} {
  const sessionFromDecision = () => {
    const conversationId = decision.session?.conversationId;
    if (!conversationId?.startsWith("conv-")) return undefined;
    return conversationId.slice("conv-".length);
  };
  const requestId = decision.mergesIntoRequestId ?? decision.correctionOfRequestId ?? decision.waitForRequestId
    ?? decision.sourceRequestId ?? decision.control?.requestId;
  let session = sessionFromDecision();
  if (!session && requestId) {
    const request = sim.requests.find((item) => item.id === requestId);
    if (request?.conversationId?.startsWith("conv-")) session = request.conversationId.slice("conv-".length);
  }
  const target = decision.target ? targetId(decision.target) : undefined;
  if (decision.action === "reject" && decision.reason === "requested_target_unavailable") {
    return { route: "不可用", newSession: false };
  }
  if (decision.action === "clarify") return { route: "澄清", newSession: false };
  if (decision.action === "query") {
    const controlIntent = decision.control?.intent;
    if (controlIntent === "stop") return { route: "停止", target: "T1", session, newSession: false, requestId };
    if (controlIntent === "approve") return { route: "审批通过", target: "T1", session, newSession: false, requestId };
    if (controlIntent === "reject_approval") return { route: "审批拒绝", target: "T1", session, newSession: false, requestId };
    if (decision.queryKind === "status") return { route: "状态查询", target: "T1", session, newSession: false, requestId };
    return { route: "历史查询", newSession: false, requestId };
  }
  if (decision.action === "correct") return { route: "纠正", target: "T1", session, newSession: false, requestId };
  if (decision.action === "supplement") return { route: "补充合并", target: "T1", session, newSession: false, requestId };
  if (decision.action === "steer") return { route: "插队", target: "T1", session, newSession: false, requestId };
  if (decision.action === "new_session" || (decision.newSession && decision.action !== "start")) {
    return { route: "新开", target, newSession: true };
  }
  if (decision.action === "start") {
    if (decision.waitForRequestId) return { route: "依赖等待", target: "T1", session, newSession: false, requestId };
    if (decision.newSession) return { route: "新开", target, newSession: true };
    if (decision.session) return { route: "继续", target, session, newSession: false };
  }
  return { route: "未知", target, session, newSession: Boolean(decision.newSession), requestId };
}

export interface RouteCaseTurnResult {
  turn: RoutingCaseTurn;
  ok: boolean;
  expected: { route: string; target: string; session: string };
  actual: {
    route: string;
    target?: string;
    session?: string;
    reason: string;
    choice?: string;
    confidence?: number;
    provider?: string;
    model?: string;
    probabilities?: Record<string, number>;
    fallback: boolean;
  };
  mismatches: string[];
}

export interface RouteCaseResult {
  id: string;
  channel: RouteChannel;
  scenario: string;
  turns: RouteCaseTurnResult[];
  passed: boolean;
}

export interface RouteCaseModelEvent {
  kind: "context" | "attempt";
  context?: DecisionContext;
  question?: DecisionQuestion;
  detail?: RouteAttemptDetail;
}

export interface RunRoutingCasesOptions {
  /**
   * "oracle" uses the deterministic simulated provider from the table;
   * "configured" uses the production provider chain resolved from settings;
   * a function builds one provider per turn (legacy direct-adapter mode).
   */
  provider?: "oracle" | "configured" | ((turn: RoutingCaseTurn) => DecisionProvider);
  /** Runtime settings for the "configured" production provider chain. */
  settings?: RuntimeSettings;
  timeoutMs?: number;
  fromNow?: string;
  /** Observed model context/attempt evidence (used by the acceptance replay script). */
  onModelEvent?: (turn: RoutingCaseTurn, event: RouteCaseModelEvent) => void;
}

export interface RouteCaseRunSummary {
  results: RouteCaseResult[];
  totalCases: number;
  passedCases: number;
  totalTurns: number;
  passedTurns: number;
  failedTurns: number;
}

function applySimulatedTaskState(sim: SimState, turn: RoutingCaseTurn, routedRequestId: string | undefined, nowIso: string): void {
  if (turn.taskState === "—") return;
  if (turn.taskState === "T1=完成") {
    if (sim.activeTaskRequestId) {
      const active = sim.requests.find((request) => request.id === sim.activeTaskRequestId);
      if (active) {
        active.status = "completed";
        active.updatedAt = nowIso;
        active.completedAt = nowIso;
        if (turn.assistant) sim.assistantByRequest.set(active.id, turn.assistant);
        const session = sim.sessions.find((candidate) => `conv-${candidate.id}` === active.conversationId);
        const turnEntry = session?.turns.find((entry) => entry.requestId === active.id);
        if (turnEntry && turn.assistant) turnEntry.assistant = turn.assistant;
      }
      sim.activeTaskRequestId = undefined;
    }
    return;
  }
  if (!routedRequestId) return;
  const status = turn.taskState === "T1=运行中" ? "running" : turn.taskState === "T1=排队中" ? "queued" : "waiting_approval";
  const request = sim.requests.find((item) => item.id === routedRequestId);
  if (!request) return;
  request.status = status;
  request.updatedAt = nowIso;
  request.completedAt = undefined;
  sim.activeTaskRequestId = request.id;
}

export async function runRoutingCases(
  cases: RoutingCase[],
  options: RunRoutingCasesOptions = {}
): Promise<RouteCaseRunSummary> {
  const results: RouteCaseResult[] = [];
  const providerOption = options.provider ?? "oracle";
  if (providerOption === "configured" && !options.settings) throw new Error("configured provider requires runtime settings");
  for (const item of cases) {
    const channelFixture = ROUTE_CASE_CHANNELS[item.channel];
    const sim = createSimState();
    const turnResults: RouteCaseTurnResult[] = [];
    let clockMs = Date.parse(options.fromNow ?? "2026-06-15T04:00:00.000Z");
    const timezone = channelFixture.access.timezone ?? "Asia/Shanghai";

    for (const turn of item.turns) {
      clockMs += turn.intervalSeconds * 1000;
      const nowIso = new Date(clockMs).toISOString();
      const focusSession = sim.focusSessionId ? sim.sessionById.get(sim.focusSessionId) : undefined;
      const focus: SuperMomoConversationRef | undefined = focusSession ? sessionRef(focusSession) : undefined;
      const activeRequests = sim.requests.filter((request) => ACTIVE_STATUSES.has(request.status));
      const traces: RouteClassificationTrace[] = [];
      let attempt: RouteAttemptOutcome | undefined;
      let provider: DecisionProvider | undefined;
      if (providerOption === "oracle") {
        provider = createOracleProvider({
          turn,
          expectedTarget: targetFromToken(item.channel, turn.expectRoute === "新开" || turn.expectRoute === "继续"
            ? turn.expectTarget.split("/")[0] : "default"),
          expectedSession: sim.sessionById.get(turn.expectSession)
        });
      } else if (typeof providerOption === "function") {
        provider = providerOption(turn);
      }
      const context: RouterContext = {
        text: turn.text,
        scope: channelFixture.scope,
        access: channelFixture.access,
        projects: channelFixture.projects,
        agents: channelFixture.agents,
        focus,
        history: historyFromState(sim, focusSession?.id, timezone),
        recentSessions: sim.sessions.map(sessionRef),
        activeRequests,
        recentRequests: sim.requests,
        readReply: (request) => sim.assistantByRequest.get(request.id),
        operatorId: "owner",
        now: nowIso,
        classifyWithModel: async (input: ModelClassifyInput): Promise<ModelClassifyResult | null> =>
          classifySuperMomoRoute(input, {
            ...(provider ? { provider } : { settings: options.settings }),
            onDecision: (trace) => traces.push(trace),
            onAttempt: (outcome) => { attempt = outcome; },
            onAttemptDetail: (detail) => options.onModelEvent?.(turn, { kind: "attempt", detail }),
            onContext: (decisionContext, question) => options.onModelEvent?.(turn, { kind: "context", context: decisionContext, question }),
            timeoutMs: providerOption === "oracle" && turn.simulatedResponse === "超时" ? 25 : options.timeoutMs
          })
      };
      const decision = await routeSuperMomoRequest(context);
      const actual = mapDecision(decision, sim);
      const trace = traces.at(-1);

      const expected = {
        route: turn.expectRoute,
        target: turn.expectTarget,
        session: turn.expectSession
      };
      const mismatches: string[] = [];
      const simulatedFailure = providerOption === "oracle" && ["故障", "超时"].includes(turn.simulatedResponse);
      if (!simulatedFailure && !trace) mismatches.push(`provider: ${attempt ?? "no decision"}`);
      if (actual.route !== turn.expectRoute) mismatches.push(`route expected ${turn.expectRoute}, got ${actual.route}`);
      if (providerOption === "oracle" && turn.simulatedResponse === "超时" && attempt !== "timeout") {
        mismatches.push("expected the classifier to time out");
      }
      if (turn.expectRoute === "新开") {
        const expectedSessionLabel = turn.expectSession.replace(/^新\s*/, "");
        const nextLabel = `S${sim.sessions.length + 1}`;
        if (!actual.target || !turn.expectTarget.split("/").includes(actual.target)) mismatches.push(`target expected ${turn.expectTarget}, got ${actual.target ?? "—"}`);
        if (!actual.newSession) mismatches.push("expected a new session");
        if (expectedSessionLabel !== nextLabel) mismatches.push(`session label expected ${expectedSessionLabel}, next logical session is ${nextLabel}`);
      } else if (turn.expectRoute === "继续") {
        if (!actual.target || !turn.expectTarget.split("/").includes(actual.target)) mismatches.push(`target expected ${turn.expectTarget}, got ${actual.target ?? "—"}`);
        if (actual.session !== turn.expectSession) mismatches.push(`session expected ${turn.expectSession}, got ${actual.session ?? "—"}`);
      } else if (TASK_ROUTES.has(turn.expectRoute)) {
        if (actual.target && actual.target !== turn.expectTarget) mismatches.push(`target expected ${turn.expectTarget}, got ${actual.target}`);
        if (turn.expectSession !== "—" && actual.session !== turn.expectSession) {
          mismatches.push(`session expected ${turn.expectSession}, got ${actual.session ?? "—"}`);
        }
      }
      const ok = mismatches.length === 0;
      turnResults.push({
        turn,
        ok,
        expected,
        actual: {
          route: actual.route,
          target: actual.target,
          session: actual.session,
          reason: decision.reason,
          ...(trace ? {
            choice: trace.choice,
            confidence: trace.confidence,
            provider: trace.provider,
            model: trace.model,
            probabilities: trace.probabilities
          } : {}),
          fallback: !trace || decision.reason === "routing_failed_continue_focus"
        },
        mismatches
      });

      // Advance the simulated scope using the actual routing outcome so later turns
      // see the same history a real conversation would have produced.
      if (actual.route === "新开") {
        const target = decision.target;
        if (target) {
          const label = `S${sim.sessions.length + 1}`;
          const session: SimSession = { id: label, target, turns: [] };
          sim.sessions.push(session);
          sim.sessionById.set(label, session);
          sim.nextSeq += 1;
          const requestId = `req-${sim.nextSeq}`;
          const status = turn.taskState === "T1=运行中" ? "running"
            : turn.taskState === "T1=排队中" ? "queued"
              : turn.taskState === "T1=待审批" ? "waiting_approval" : "completed";
          const request = makeRequest({
            id: requestId, seq: sim.nextSeq, text: turn.text, target, status,
            conversationId: `conv-${label}`, nowIso
          });
          sim.requests.push(request);
          const assistant = status === "completed" ? turn.assistant : undefined;
          if (assistant) sim.assistantByRequest.set(request.id, assistant);
          session.turns.push({ requestId, text: turn.text, assistant, at: nowIso });
          sim.focusSessionId = label;
          if (status !== "completed") sim.activeTaskRequestId = request.id;
        }
      } else if (actual.route === "继续") {
        const session = actual.session ? sim.sessionById.get(actual.session) : undefined;
        if (session) {
          sim.nextSeq += 1;
          const requestId = `req-${sim.nextSeq}`;
          const status = turn.taskState === "T1=运行中" ? "running"
            : turn.taskState === "T1=排队中" ? "queued"
              : turn.taskState === "T1=待审批" ? "waiting_approval" : "completed";
          const request = makeRequest({
            id: requestId, seq: sim.nextSeq, text: turn.text, target: session.target, status,
            conversationId: `conv-${session.id}`, nowIso
          });
          sim.requests.push(request);
          const assistant = status === "completed" ? turn.assistant : undefined;
          if (assistant) sim.assistantByRequest.set(request.id, assistant);
          session.turns.push({ requestId, text: turn.text, assistant, at: nowIso });
          sim.focusSessionId = session.id;
          if (status !== "completed") sim.activeTaskRequestId = request.id;
        }
      }
      if (turn.taskState === "T1=完成") {
        applySimulatedTaskState(sim, turn, undefined, nowIso);
      } else if (turn.taskState !== "—" && actual.route !== "新开" && actual.route !== "继续") {
        const active = sim.activeTaskRequestId ? sim.requests.find((request) => request.id === sim.activeTaskRequestId) : undefined;
        if (active) applySimulatedTaskState(sim, turn, active.id, nowIso);
      }
      if (actual.route === "补充合并" || actual.route === "插队") {
        const active = sim.activeTaskRequestId ? sim.requests.find((request) => request.id === sim.activeTaskRequestId) : undefined;
        if (active) active.text = `${active.text}\n${turn.text}`;
      }
    }
    results.push({
      id: item.id,
      channel: item.channel,
      scenario: item.scenario,
      turns: turnResults,
      passed: turnResults.every((turn) => turn.ok)
    });
  }
  const allTurns = results.flatMap((result) => result.turns);
  return {
    results,
    totalCases: results.length,
    passedCases: results.filter((result) => result.passed).length,
    totalTurns: allTurns.length,
    passedTurns: allTurns.filter((turn) => turn.ok).length,
    failedTurns: allTurns.filter((turn) => !turn.ok).length
  };
}
