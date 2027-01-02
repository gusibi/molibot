/**
 * Acceptance replay for MOMO routing with full per-turn evidence.
 *
 * Runs the routing case table (or a supplemental file) through the real router
 * and classifier while capturing the exact context sent to the decision model,
 * the number of model calls, latency, usage and the resulting route. Offline and
 * `--send` modes use the same capture path.
 *
 * Examples:
 *   node --import ./scripts/register-loader.js --import tsx scripts/momo-route-acceptance.ts --send --out /tmp/routes.json
 *   node --import ./scripts/register-loader.js --import tsx scripts/momo-route-acceptance.ts --send \
 *     --case weixin-zhiyuan,weixin-zhuhai-boat --out /tmp/routes.json
 *   node --import ./scripts/register-loader.js --import tsx scripts/momo-route-acceptance.ts --file tests/routing/super-momo-route-long-context.md --send
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import type { DecisionContext, DecisionQuestion } from "$lib/server/agent/decision/contracts.js";
import {
  readRoutingCaseMarkdown,
  runRoutingCases,
  type RoutingCaseTurn
} from "$lib/server/superMomo/routeCases.js";
import type { RouteAttemptDetail } from "$lib/server/superMomo/routeClassifier.js";
import { SettingsStore } from "$lib/server/settings/store.js";

interface Args {
  send: boolean;
  file: string;
  caseIds: string[];
  out?: string;
  timeoutMs?: number;
}

function parseArgs(argv: string[]): Args {
  const args: Args = {
    send: false,
    file: path.resolve("tests/routing/super-momo-route-cases.md"),
    caseIds: []
  };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const next = () => {
      const value = argv[++i];
      if (value === undefined) throw new Error(`missing value for ${flag}`);
      return value;
    };
    if (flag === "--") continue;
    if (flag === "--send") args.send = true;
    else if (flag === "--file") args.file = path.resolve(next());
    else if (flag === "--case") args.caseIds.push(...next().split(",").map((item) => item.trim()).filter(Boolean));
    else if (flag === "--out") args.out = path.resolve(next());
    else if (flag === "--timeout") args.timeoutMs = Number(next());
    else throw new Error(`unknown option: ${flag}`);
  }
  return args;
}

interface ParsedContext {
  request?: string;
  localTime?: string;
  currentSession?: string;
  targets?: Array<{
    id: string;
    kind: string;
    name?: string;
    isDefault?: boolean;
    sessions?: Array<{
      id: string;
      current?: boolean;
      lastActiveAt?: string;
      secondsSinceLastReply?: number;
      turns?: Array<{ time?: string; user?: string; assistant?: string }>;
    }>;
  }>;
  activeTasks?: unknown[];
}

interface CapturedTurn {
  context?: DecisionContext;
  question?: DecisionQuestion;
  attempts: RouteAttemptDetail[];
}

const captured = new Map<string, CapturedTurn>();

function turnKey(turn: RoutingCaseTurn): string {
  return `${turn.caseId}#${turn.turn}`;
}

function summarizeContext(state: string) {
  let parsed: ParsedContext = {};
  try { parsed = JSON.parse(state) as ParsedContext; } catch { /* keep empty */ }
  return {
    request: parsed.request,
    localTime: parsed.localTime,
    currentSession: parsed.currentSession,
    targets: (parsed.targets ?? []).map((target) => ({
      id: target.id,
      kind: target.kind,
      isDefault: target.isDefault ?? false,
      sessions: (target.sessions ?? []).map((session) => ({
        id: session.id,
        current: session.current ?? false,
        lastActiveAt: session.lastActiveAt,
        secondsSinceLastReply: session.secondsSinceLastReply,
        turnCount: session.turns?.length ?? 0,
        turns: session.turns ?? []
      }))
    })),
    activeTasks: parsed.activeTasks ?? []
  };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const all = readRoutingCaseMarkdown(args.file);
  const cases = all.filter((item) => !args.caseIds.length || args.caseIds.includes(item.id));
  if (!cases.length) throw new Error("no matching cases");
  if (!args.send) {
    const summary = await runRoutingCases(cases, { provider: "oracle", timeoutMs: args.timeoutMs });
    const output = {
      mode: "offline",
      file: args.file,
      ranAt: new Date().toISOString(),
      summary,
      turns: summary.results.flatMap((result) => result.turns.map((turn) => ({
        caseId: result.id,
        channel: result.channel,
        turn: turn.turn.turn,
        input: turn.turn.text,
        interval: turn.turn.intervalSeconds,
        expected: turn.expected,
        actual: turn.actual,
        ok: turn.ok,
        mismatches: turn.mismatches
      })))
    };
    const text = JSON.stringify(output, null, 2);
    if (args.out) writeFileSync(args.out, text);
    console.log(JSON.stringify({ mode: "offline", totalCases: summary.totalCases, passedCases: summary.passedCases, totalTurns: summary.totalTurns, passedTurns: summary.passedTurns, failedTurns: summary.failedTurns, out: args.out ?? null }));
    return;
  }
  const settings = new SettingsStore().load(false);
  const chain = settings.adaptiveThinking.decisionModels
    .filter((model) => model.enabled !== false)
    .map((model) => `${model.provider}:${model.id}`);
  const started = Date.now();
  const summary = await runRoutingCases(cases, {
    provider: "configured",
    settings,
    timeoutMs: args.timeoutMs,
    onModelEvent: (turn, event) => {
      const key = turnKey(turn);
      const entry = captured.get(key) ?? { attempts: [] };
      if (event.kind === "context" && event.context && event.question) {
        entry.context = event.context;
        entry.question = event.question;
      } else if (event.kind === "attempt" && event.detail) {
        entry.attempts.push(event.detail);
      }
      captured.set(key, entry);
    }
  });
  const turns = summary.results.flatMap((result) => result.turns.map((turn) => {
    const key = turnKey(turn.turn);
    const entry = captured.get(key);
    const attempts = entry?.attempts ?? [];
    const selected = [...attempts].reverse().find((item) => item.outcome === "selected");
    const context = entry?.context;
    return {
      caseId: result.id,
      channel: result.channel,
      scenario: result.scenario,
      turn: turn.turn.turn,
      input: turn.turn.text,
      interval: turn.turn.intervalSeconds,
      expected: turn.expected,
      actual: {
        ...turn.actual,
        usage: selected?.usage,
        estimatedCost: selected?.estimatedCost,
        elapsedMs: attempts.reduce((sum, item) => sum + item.durationMs, 0),
        decideCalls: attempts.length,
        attempts,
        errors: attempts.filter((item) => item.outcome !== "selected")
          .map((item) => `${item.provider ?? "provider"}:${item.outcome}`)
      },
      context: context ? summarizeContext(context.state) : undefined,
      contextMeta: context && entry?.question ? {
        bytes: context.serializedBytes,
        estimatedTokens: context.estimatedTokens,
        truncated: context.truncated,
        criteriaKeys: Object.keys(entry.question.criteria)
      } : undefined,
      ok: turn.ok,
      mismatches: turn.mismatches
    };
  }));
  const caseMetrics = summary.results.map((result) => {
    const caseTurns = turns.filter((turn) => turn.caseId === result.id);
    return {
      id: result.id,
      channel: result.channel,
      scenario: result.scenario,
      passed: result.passed,
      turns: caseTurns.length,
      passedTurns: caseTurns.filter((turn) => turn.ok).length,
      newSessions: caseTurns.filter((turn) => turn.actual.route === "新开").length,
      clarifications: caseTurns.filter((turn) => turn.actual.route === "澄清").length,
      unavailable: caseTurns.filter((turn) => turn.actual.route === "不可用").length,
      decideCalls: caseTurns.reduce((sum, turn) => sum + (turn.actual.decideCalls ?? 0), 0)
    };
  });
  const output = {
    mode: "send",
    file: args.file,
    model: chain.join(" -> ") || "default text model",
    ranAt: new Date().toISOString(),
    totalElapsedMs: Date.now() - started,
    summary: {
      totalCases: summary.totalCases,
      passedCases: summary.passedCases,
      totalTurns: summary.totalTurns,
      passedTurns: summary.passedTurns,
      failedTurns: summary.failedTurns,
      decideCalls: turns.reduce((sum, turn) => sum + (turn.actual.decideCalls ?? 0), 0),
      inputTokens: turns.reduce((sum, turn) => sum + (turn.actual.usage?.inputTokens ?? 0), 0),
      outputTokens: turns.reduce((sum, turn) => sum + (turn.actual.usage?.outputTokens ?? 0), 0)
    },
    cases: caseMetrics,
    turns
  };
  const text = JSON.stringify(output, null, 2);
  if (args.out) writeFileSync(args.out, text);
  for (const turn of turns) {
    const actual = turn.actual;
    console.log(`${turn.ok ? "PASS" : "FAIL"} ${turn.caseId}#${turn.turn} 「${turn.input.slice(0, 40)}」 choice=${actual.choice ?? "—"}(${actual.confidence?.toFixed(2) ?? "—"}) → ${actual.route} target=${actual.target ?? "—"} session=${actual.session ?? "—"} reason=${actual.reason} calls=${actual.decideCalls} ${actual.elapsedMs}ms`);
    for (const mismatch of turn.mismatches) console.log(`     ! ${mismatch}`);
  }
  console.log(`[momo-route-acceptance] ${summary.passedCases}/${summary.totalCases} cases; ${summary.passedTurns}/${summary.totalTurns} turns; ${output.summary.decideCalls} decide calls; ${Date.now() - started}ms; out=${args.out ?? "none"}`);
}

main().catch((error) => {
  console.error(`[momo-route-acceptance] ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
