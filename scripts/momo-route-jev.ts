/**
 * Rebuild the exact MOMO routing state for one message and render (or send) the
 * real TypeSafe JEV System One request.
 *
 * Default is a dry run: the real provider code builds the wire body against a
 * fake fetch, so you can verify exactly what would be sent without network or
 * cost. Add `--send` to call the configured JEV decision model for real.
 *
 * Examples:
 *   # Rebuild the state that was sent for WeChat request seq 24 (2027-01-02 00:09)
 *   node --import ./scripts/register-loader.js --import tsx scripts/momo-route-jev.ts --seq 24
 *
 *   # Send the same request to the configured JEV model
 *   node --import ./scripts/register-loader.js --import tsx scripts/momo-route-jev.ts --seq 24 --send
 *
 *   # Test another message against the current scope/focus (quote the scope key)
 *   node --import ./scripts/register-loader.js --import tsx scripts/momo-route-jev.ts \
 *     --scope 'bot:weixin:weixin-momo-2:...' --text '那算了 我不试用了' --send
 *
 * Options:
 *   --seq <n>         Rebuild state as it was just before request first_send_seq n
 *   --request <id>    Same as --seq, using a request id
 *   --scope <key>     MOMO scope key (defaults to the --seq request's scope;
 *                     otherwise the scope of the latest request)
 *   --text <text>     Message text override (defaults to the --seq request text)
 *   --send            Actually call the configured JEV model
 *   --out <file>      Also write the full JSON output to a file
 *   --body-only       Print only the request body JSON to stdout
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseSuperMomoScopeKey, SuperMomoStore } from "$lib/server/superMomo/store.js";
import { buildSuperMomoRouteQuestion, classifySuperMomoRoute, type RouteAttemptOutcome, type RouteClassificationTrace } from "$lib/server/superMomo/routeClassifier.js";
import {
  buildSuperMomoAgentCandidates,
  buildSuperMomoProjectCandidates,
  buildSuperMomoRoutingContext,
  superMomoRoutingProfileScope
} from "$lib/server/superMomo/routingContext.js";
import { routeSuperMomoRequest, type ModelClassifyInput, type RouterDecision } from "$lib/server/superMomo/router.js";
import { TypeSafeJevProvider } from "$lib/server/agent/decision/jev/typesafe.js";
import type { DecisionProvider, DecisionProviderResult } from "$lib/server/agent/decision/contracts.js";
import { formatIsoInTimeZone } from "$lib/server/time.js";
import type { SuperMomoAccess } from "$lib/server/superMomo/config.js";
import type { SuperMomoConversationRef, SuperMomoRequest, SuperMomoTarget } from "$lib/shared/superMomo.js";

interface Args {
  seq?: number;
  request?: string;
  scope?: string;
  text?: string;
  send: boolean;
  out?: string;
  bodyOnly: boolean;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { send: false, bodyOnly: false };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const next = () => {
      const value = argv[++i];
      if (value === undefined) throw new Error(`missing value for ${flag}`);
      return value;
    };
    if (flag === "--seq") args.seq = Number(next());
    else if (flag === "--request") args.request = next();
    else if (flag === "--scope") args.scope = next();
    else if (flag === "--text") args.text = next();
    else if (flag === "--send") args.send = true;
    else if (flag === "--out") args.out = next();
    else if (flag === "--body-only") args.bodyOnly = true;
    else if (flag === "--help" || flag === "-h") {
      console.error("See the header of scripts/momo-route-jev.ts for usage.");
      process.exit(0);
    } else throw new Error(`unknown option: ${flag}`);
  }
  if (args.seq !== undefined && (!Number.isFinite(args.seq) || args.seq <= 0)) throw new Error("--seq must be a positive integer");
  return args;
}

interface SettingsAgentRow { id: string; name: string; description: string; enabled: number }
interface SettingsChannelRow { id: string; agent_id: string; super_momo_json: string | null }
interface SettingsProjectRow { id: string; name: string; description?: string | null }

function dataDir(): string {
  return process.env.MOLIBOT_DATA_DIR || path.join(homedir(), ".molibot");
}

function targetKey(target: SuperMomoTarget): string {
  return target.kind === "project" ? `project:${target.projectId}` : `agent:${target.agentId}`;
}

function targetFromSession(session: SuperMomoConversationRef): SuperMomoTarget | undefined {
  if (session.kind === "project" && session.projectId) return { kind: "project", projectId: session.projectId };
  if (session.kind === "agent" && session.agentId) return { kind: "agent", agentId: session.agentId };
  return undefined;
}

function sessionRefFromRequest(request: Pick<SuperMomoRequest, "conversationId" | "sessionId" | "target">): SuperMomoConversationRef | undefined {
  if (!request.target || !request.conversationId) return undefined;
  return request.target.kind === "project"
    ? { kind: "project", projectId: request.target.projectId, conversationId: request.conversationId, sessionId: request.sessionId ?? request.conversationId }
    : { kind: "agent", agentId: request.target.agentId, conversationId: request.conversationId, sessionId: request.sessionId ?? request.conversationId };
}

function loadSettingsJson(dir: string): Record<string, any> {
  try {
    return JSON.parse(readFileSync(path.join(dir, "settings.json"), "utf8")) as Record<string, any>;
  } catch {
    return {};
  }
}

function loadScopeAccess(input: {
  settingsDb: DatabaseSync;
  fileSettings: Record<string, any>;
  scopeKey: string;
  operatorId: string;
  nowIso: string;
  store: SuperMomoStore;
}): { scope: NonNullable<ReturnType<typeof parseSuperMomoScopeKey>>; access: SuperMomoAccess; workspaceId: string; timezone: string } {
  const scope = parseSuperMomoScopeKey(input.scopeKey);
  if (!scope) throw new Error(`invalid scope key: ${input.scopeKey}`);
  const timezone = (scope.timezone && isValidTimeZone(scope.timezone) ? scope.timezone : undefined)
    ?? (typeof input.fileSettings.timezone === "string" && isValidTimeZone(input.fileSettings.timezone) ? input.fileSettings.timezone : undefined)
    ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? "UTC";
  const agents = input.settingsDb.prepare("SELECT id, name, description, enabled FROM settings_agents ORDER BY id ASC").all() as unknown as SettingsAgentRow[];
  const legalAgents = new Set(agents.filter((agent) => agent.enabled !== 0).map((agent) => agent.id));
  const projects = input.settingsDb.prepare("SELECT id, name FROM projects ORDER BY id ASC").all() as unknown as SettingsProjectRow[];
  if (scope.kind === "app") {
    const agentIds = agents.filter((agent) => legalAgents.has(agent.id)).map((agent) => agent.id);
    const configuredDefault = typeof input.fileSettings.defaultAgentId === "string" ? input.fileSettings.defaultAgentId : "";
    const defaultAgentId = agentIds.includes(configuredDefault) ? configuredDefault : agentIds.includes("default") ? "default" : undefined;
    return {
      scope,
      workspaceId: scope.workspaceId,
      timezone,
      access: { enabled: true, agentIds, defaultAgentId, projectIds: projects.map((project) => project.id), timezone }
    };
  }
  const instance = input.settingsDb.prepare("SELECT id, agent_id, super_momo_json FROM settings_channel_instances WHERE channel_key = ? AND id = ?")
    .get(scope.channel, scope.instanceId) as unknown as SettingsChannelRow | undefined;
  const raw = instance?.super_momo_json ? JSON.parse(instance.super_momo_json) as { enabled?: boolean; allowedAgentIds?: unknown; allowedProjectIds?: unknown } : undefined;
  if (!instance || raw?.enabled !== true) throw new Error(`MOMO is not enabled for ${scope.channel}:${scope.instanceId}`);
  const boundAgent = String(instance.agent_id || "");
  if (!legalAgents.has(boundAgent)) throw new Error(`bound agent ${boundAgent || "(empty)"} is unavailable`);
  const configuredAgents = Array.isArray(raw.allowedAgentIds) ? raw.allowedAgentIds.map((id) => String(id ?? "").trim()).filter(Boolean) : [];
  const requestedAgents = configuredAgents.length > 0 ? configuredAgents : [boundAgent];
  const agentIds = requestedAgents.filter((id) => legalAgents.has(id));
  const projectIds = (Array.isArray(raw.allowedProjectIds) ? raw.allowedProjectIds.map((id) => String(id ?? "").trim()).filter(Boolean) : [])
    .filter((id) => projects.some((project) => project.id === id));
  return {
    scope,
    workspaceId: `bot:${scope.channel}:${scope.instanceId}`,
    timezone,
    access: {
      enabled: true, channel: scope.channel, instanceId: scope.instanceId,
      agentIds, defaultAgentId: agentIds.includes(boundAgent) ? boundAgent : undefined,
      projectIds, timezone
    }
  };
}

function isValidTimeZone(value: string): boolean {
  try { new Intl.DateTimeFormat("en-US", { timeZone: value }).format(new Date()); return true; } catch { return false; }
}

function resolveJevConfig(fileSettings: Record<string, any>): { provider: string; baseUrl: string; apiKey: string; modelId: string } {
  const adaptive = fileSettings.adaptiveThinking ?? {};
  const models = Array.isArray(adaptive.decisionModels) ? adaptive.decisionModels as Array<Record<string, any>> : [];
  const preferredIds = [
    String(fileSettings.searchRouting?.decisionModelId ?? "").trim(),
    String(adaptive.selectedDecisionModelId ?? "").trim()
  ].filter(Boolean);
  const ordered = [
    ...preferredIds.map((id) => models.find((model) => model?.id === id)),
    ...models
  ];
  const configured = ordered.find((model) => model && model.enabled !== false
    && ["jev", "siliconflow", "custom-jev"].includes(String(model.provider)));
  if (!configured) throw new Error("no enabled JEV decision model in adaptiveThinking.decisionModels");
  const apiKey = String(configured.apiKey ?? "").trim();
  if (!apiKey) throw new Error(`decision model ${String(configured.id ?? "(unknown)")} has no API key`);
  const baseUrl = String(configured.baseUrl ?? "").trim() || "https://api.typesafe.ai";
  const modelId = String(configured.modelId ?? "").trim() || "jev-latest";
  return { provider: String(configured.provider), baseUrl, apiKey, modelId };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const dir = dataDir();
  const momoDbFile = path.join(dir, "db", "super-momo.sqlite");
  const settingsDbFile = path.join(dir, "db", "settings.sqlite");
  const fileSettings = loadSettingsJson(dir);
  const tempDir = mkdtempSync(path.join(tmpdir(), "momo-route-jev-"));
  const copyDbPath = path.join(tempDir, "super-momo.sqlite");
  let store: SuperMomoStore | undefined;
  let settingsDb: DatabaseSync | undefined;
  try {
    execFileSync("sqlite3", ["-readonly", momoDbFile, `.backup '${copyDbPath.replaceAll("'", "''")}'`], { stdio: "pipe" });
    store = new SuperMomoStore(copyDbPath);
    settingsDb = new DatabaseSync(settingsDbFile, { readOnly: true });
    const copyRead = new DatabaseSync(copyDbPath, { readOnly: true });

    const lookupRow = (sql: string, ...params: any[]) => copyRead.prepare(sql).get(...params) as Record<string, any> | undefined;
    let targetRequest = args.request ? lookupRow("SELECT id, scope_key, operator_id, text, created_at, first_send_seq FROM entry_requests WHERE id = ?", args.request) : undefined;
    if (args.request && !targetRequest) throw new Error(`request not found: ${args.request}`);
    if (args.seq !== undefined && !targetRequest) {
      targetRequest = args.scope
        ? lookupRow("SELECT id, scope_key, operator_id, text, created_at, first_send_seq FROM entry_requests WHERE scope_key = ? AND first_send_seq = ? ORDER BY created_at DESC LIMIT 1", args.scope, args.seq)
        : lookupRow("SELECT id, scope_key, operator_id, text, created_at, first_send_seq FROM entry_requests WHERE first_send_seq = ? ORDER BY created_at DESC LIMIT 1", args.seq);
      if (!targetRequest) {
        targetRequest = args.scope
          ? lookupRow("SELECT id, scope_key, operator_id, text, created_at, first_send_seq FROM entry_requests WHERE scope_key = ? AND first_send_seq <= ? ORDER BY first_send_seq DESC, created_at DESC LIMIT 1", args.scope, args.seq)
          : lookupRow("SELECT id, scope_key, operator_id, text, created_at, first_send_seq FROM entry_requests WHERE first_send_seq <= ? ORDER BY first_send_seq DESC, created_at DESC LIMIT 1", args.seq);
      }
      if (!targetRequest) throw new Error(`request with seq ${args.seq} not found`);
    }
    const scopeKey = args.scope ?? targetRequest?.scope_key ?? lookupRow("SELECT scope_key FROM entry_requests ORDER BY created_at DESC LIMIT 1")?.scope_key;
    if (!scopeKey) throw new Error("no requests found; pass --scope explicitly");
    const scopeInfo = loadScopeAccess({
      settingsDb, fileSettings, scopeKey,
      operatorId: String(targetRequest?.operator_id ?? ""),
      nowIso: new Date().toISOString(), store
    });
    const scope = scopeInfo.scope;
    const operatorId = String(
      targetRequest?.operator_id
      ?? (scope.kind === "bot" ? scope.senderId : scope.operatorId)
      ?? lookupRow("SELECT operator_id FROM entry_requests WHERE scope_key = ? ORDER BY first_send_seq DESC LIMIT 1", scopeKey)?.operator_id
      ?? "owner"
    );
    const agents = settingsDb.prepare("SELECT id, name, description, enabled FROM settings_agents ORDER BY id ASC").all() as unknown as SettingsAgentRow[];
    const projects = settingsDb.prepare("SELECT id, name FROM projects ORDER BY id ASC").all() as unknown as SettingsProjectRow[];
    const latestSeq = Number(lookupRow("SELECT COALESCE(MAX(first_send_seq), 0) AS seq FROM entry_requests WHERE scope_key = ?", scopeKey)?.seq ?? 0);
    const beforeSeq = targetRequest ? Number(targetRequest.first_send_seq) : latestSeq + 1;
    const nowIso = targetRequest?.created_at ? String(targetRequest.created_at) : new Date().toISOString();
    let focus: SuperMomoConversationRef | undefined;
    if (targetRequest) {
      // Reconstruct the focus that existed right before this request was routed.
      const rows = copyRead.prepare(`SELECT conversation_id, session_id, target_json FROM entry_requests
        WHERE scope_key = ? AND operator_id = ? AND first_send_seq < ? AND conversation_id IS NOT NULL
          AND target_json IS NOT NULL AND action NOT IN ('query', 'steer', 'supplement')
        ORDER BY first_send_seq DESC LIMIT 1`).all(scopeKey, operatorId, beforeSeq) as Array<{ conversation_id: string; session_id: string | null; target_json: string }>;
      const previous = rows[0];
      if (previous) {
        const target = JSON.parse(previous.target_json) as SuperMomoTarget;
        focus = target.kind === "project"
          ? { kind: "project", projectId: target.projectId, conversationId: previous.conversation_id, sessionId: previous.session_id ?? previous.conversation_id }
          : { kind: "agent", agentId: target.agentId, conversationId: previous.conversation_id, sessionId: previous.session_id ?? previous.conversation_id };
      }
    } else {
      focus = store.getFocus(scopeKey).current;
    }
    const storeFocus = store.getFocus(scopeKey);
    const activeRequests = store.listRequests({ scopeKey, statuses: ["queued", "running", "waiting_approval"], limit: 100 })
      .filter((request) => request.firstSendSeq < beforeSeq && request.operatorId === operatorId
        && !(request.parentRequestId && (request.action === "supplement" || request.action === "steer")));
    const text = args.text ?? String(targetRequest?.text ?? "").trim();
    if (!text) throw new Error("no text; pass --text or --seq/--request");

    // Reuse the production routing-context builder so the replay sees exactly the
    // candidates, profiles and history the live service would send.
    const profileScope = superMomoRoutingProfileScope({
      scopeKind: scope.kind, scopeKey, workspaceId: scopeInfo.workspaceId
    });
    const routingContext = buildSuperMomoRoutingContext({
      store, scope, access: scopeInfo.access, scopeKey, operatorId, timezone: scopeInfo.timezone,
      text, firstSendSeq: beforeSeq,
      focus: { current: focus, recentSessions: storeFocus.recentSessions },
      activeRequests,
      pending: store.listPendingClarifications(scopeKey, nowIso),
      projects: buildSuperMomoProjectCandidates({
        store, projects,
        workspaceId: profileScope.workspaceId,
        allowedProjectIds: scope.kind === "app" ? undefined : scopeInfo.access.projectIds
      }),
      agents: buildSuperMomoAgentCandidates({
        store, agents,
        agentIds: scopeInfo.access.agentIds,
        profileScopeKey: profileScope.agentProfileScopeKey
      }),
      useModel: true, nowIso
    });

    const jev = resolveJevConfig(fileSettings);
    const modelId = jev.modelId;
    let captured: { url?: string; body?: any; status?: number; responseBody?: any } | undefined;
    let capturedInput: ModelClassifyInput | undefined;
    let builtQuestion: ReturnType<typeof buildSuperMomoRouteQuestion> | undefined;
    let decisionTrace: RouteClassificationTrace | undefined;
    let errorMessage: string | undefined;
    const attempts: RouteAttemptOutcome[] = [];
    const fakeResponseBody = () => {
      const keys = Object.keys(builtQuestion!.question.criteria);
      const choice = keys[0];
      return JSON.stringify({
        model: modelId,
        usage: { input_tokens: 1, output_tokens: 1 },
        answers: { [builtQuestion!.question.id]: { type: "choice", choice, confidence: 0.5, probabilities: { [choice]: 0.5 } } }
      });
    };
    const fetchForProvider: typeof fetch = async (url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (!args.send) {
        captured = { url: String(url), body };
        return new Response(fakeResponseBody(), { status: 200, headers: { "content-type": "application/json" } });
      }
      const response = await fetch(url, init);
      captured = { url: String(url), body, status: response.status };
      if (response.ok) {
        const raw = await response.clone().text();
        try { captured.responseBody = JSON.parse(raw); } catch { captured.responseBody = raw; }
      }
      return response;
    };
    const rawProvider = new TypeSafeJevProvider(jev.baseUrl, jev.apiKey, fetchForProvider, modelId, "typesafe");
    const provider: DecisionProvider = {
      async decide(input): Promise<DecisionProviderResult> {
        try {
          return await rawProvider.decide(input);
        } catch (error) {
          errorMessage = error instanceof Error ? error.message : String(error);
          throw error;
        }
      }
    };
    const routed = await routeSuperMomoRequest({
      ...routingContext,
      classifyWithModel: async (input) => {
        capturedInput = input;
        builtQuestion = buildSuperMomoRouteQuestion(input);
        return classifySuperMomoRoute(input, {
          provider,
          timeoutMs: 10_000,
          onAttempt: outcome => attempts.push(outcome),
          onDecision: value => { decisionTrace = value; }
        });
      }
    });
    if (!builtQuestion || !capturedInput) throw new Error("routing context was not classified");
    const { context, question, choices } = builtQuestion;
    const input = capturedInput;
    if (!decisionTrace && !errorMessage) errorMessage = `no decision (${attempts.join(",") || "no attempt"})`;
    const result = decisionTrace;
    const body = captured?.body;
    const expectedState = JSON.parse(context.state);
    const checks: Array<{ name: string; ok: boolean; detail?: string }> = [];
    const check = (name: string, ok: boolean, detail?: string) => checks.push({ name, ok, detail });
    check("wire body has model", body?.model === modelId, String(body?.model));
    check("state is a structured object (not a JSON string)", Boolean(body?.state) && typeof body.state === "object" && !Array.isArray(body.state), typeof body?.state);
    check("state.request matches test text", body?.state?.request === text, JSON.stringify(body?.state?.request));
    check("questions.route_target is a choice question", body?.questions?.[question.id]?.type === "choice");
    check("criteria keys match built choices",
      JSON.stringify(Object.keys(body?.questions?.[question.id]?.criteria ?? {})) === JSON.stringify(Object.keys(question.criteria)));
    check("targets count matches authorized targets",
      Array.isArray(body?.state?.targets) && body.state.targets.length === input.allowedTargets.length,
      `${body?.state?.targets?.length ?? "?"}/${input.allowedTargets.length}`);
    const focusTarget = focus ? targetFromSession(focus) : undefined;
    const focusBodyTargetId = focusTarget
      ? [...choices.entries()].find(([, target]) => targetKey(target) === targetKey(focusTarget))?.[0]?.replace(/^new_/, "")
      : undefined;
    const focusSession = focusBodyTargetId
      ? body?.state?.targets?.find((t: any) => t.id === focusBodyTargetId)
        ?.sessions?.find((s: any) => s.current === true)
      : undefined;
    if (focus) {
      check("focused session present and marked current", Boolean(focusSession), focusSession ? focusSession.id : "missing");
      check("currentSession names the focused session", body?.state?.currentSession === focusSession?.id, String(body?.state?.currentSession ?? "missing"));
      check("focused turns included", Boolean(focusSession && focusSession.turns?.length > 0), String(focusSession?.turns?.length ?? 0));
    }
    const stats = {
      stateChars: context.state.length,
      estimatedTokens: context.estimatedTokens,
      serializedBytes: context.serializedBytes,
      truncated: context.truncated,
      focusedTurns: input.focusedTurns?.length ?? 0,
      historySessions: input.history?.length ?? 0,
      choices: Object.keys(question.criteria).length,
      targets: input.allowedTargets.length
    };
    const output = {
      meta: {
        mode: args.send ? "send" : "dry-run",
        dataDir: dir,
        scopeKey,
        text,
        rebuiltBeforeSeq: targetRequest ? beforeSeq : undefined,
        requestId: targetRequest?.id,
        requestCreatedAt: targetRequest?.created_at,
        focus: focus ? {
          target: focusTarget,
          conversationId: focus.conversationId,
          agentId: focus.kind === "agent" ? focus.agentId : undefined,
          projectId: focus.kind === "project" ? focus.projectId : undefined,
          sessionLabel: focusSession?.id
        } : null,
        model: { provider: jev.provider, modelId, baseUrl: jev.baseUrl },
        decision: {
          action: routed.action, reason: routed.reason, target: routed.target ?? null,
          session: routed.session ?? null, newSession: routed.newSession ?? false
        },
        attempts,
        activeTasks: expectedState.activeTasks?.length ?? 0,
        stats,
        checks,
        checksPassed: checks.every((item) => item.ok),
        ...(errorMessage ? { error: errorMessage } : {})
      },
      requestBody: body,
      ...(args.send ? { response: { result, raw: captured?.responseBody, status: captured?.status } } : {})
    };
    if (!args.bodyOnly) {
      console.error("=== MOMO JEV route request ===");
      console.error(`mode: ${output.meta.mode}`);
      console.error(`scope: ${scopeKey}`);
      console.error(`text: ${text}`);
      console.error(`rebuilt before seq: ${output.meta.rebuiltBeforeSeq ?? "(current state)"}${targetRequest ? ` (${targetRequest.id})` : ""}`);
      console.error(`model: ${jev.provider}/${modelId}`);
      console.error(`focus: ${focus ? `${focusTarget?.kind}:${(focusTarget as any)?.agentId ?? (focusTarget as any)?.projectId} / ${focus.conversationId} -> body session ${focusSession?.id ?? "missing"}` : "(none)"}`);
      console.error(`state: ${stats.stateChars} chars, ~${stats.estimatedTokens} tokens, truncated=${stats.truncated}, focusedTurns=${stats.focusedTurns}, historySessions=${stats.historySessions}, choices=${stats.choices}`);
      for (const item of checks) console.error(`  [${item.ok ? "ok" : "FAIL"}] ${item.name}${item.detail ? ` (${item.detail})` : ""}`);
      if (errorMessage) console.error(`error: ${errorMessage}`);
      console.error(`route: ${routed.action} (${routed.reason}) target=${JSON.stringify(routed.target ?? null)} session=${routed.session?.conversationId ?? "none"}`);
      if (!args.send) console.error("dry-run: no network call made (add --send to get a real decision)");
      else if (result) console.error(`decision: ${JSON.stringify(result)}`);
    }
    const json = JSON.stringify(output, null, 2);
    if (args.out) writeFileSync(args.out, json + "\n");
    if (args.bodyOnly) console.log(JSON.stringify(body, null, 2));
    else console.log(json);
    if (!checks.every((item) => item.ok) || errorMessage) process.exitCode = 1;
    copyRead.close();
  } finally {
    settingsDb?.close();
    store?.close();
    rmSync(tempDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
