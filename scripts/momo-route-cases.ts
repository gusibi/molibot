/**
 * Runs the SuperMomo routing conversation case table.
 *
 * Default is an offline self-check using the table's simulated decisions, which
 * validates the manifest, routing state construction, classifier confidence
 * rules and router outcomes without network calls.
 *
 * Add `--send` to run every turn through the production decision-provider chain
 * (configured decision models with failover, then the default text model) and
 * compare its real choice with the expected route. Credentials are read from
 * the runtime settings store and never printed.
 *
 * Examples:
 *   pnpm momo:route-cases
 *   pnpm momo:route-cases -- --channel weixin
 *   pnpm momo:route-cases -- --case weixin-rwkv --send
 *   pnpm momo:route-cases -- --send
 */
import path from "node:path";
import {
  readRoutingCaseMarkdown,
  runRoutingCases,
  type RouteChannel,
  type RoutingCase,
  type RoutingCaseTurn
} from "$lib/server/superMomo/routeCases.js";
import { SettingsStore } from "$lib/server/settings/store.js";

interface Args {
  send: boolean;
  file: string;
  caseIds: string[];
  channel?: RouteChannel;
  json: boolean;
  timeoutMs?: number;
  help: boolean;
}

const CHANNELS: RouteChannel[] = ["app", "weixin", "feishu", "telegram"];

function parseArgs(argv: string[]): Args {
  const args: Args = {
    send: false,
    file: path.resolve("tests/routing/super-momo-route-cases.md"),
    caseIds: [],
    json: false,
    help: false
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
    else if (flag === "--channel") {
      const value = next();
      if (!CHANNELS.includes(value as RouteChannel)) throw new Error(`--channel must be one of: ${CHANNELS.join(", ")}`);
      args.channel = value as RouteChannel;
    } else if (flag === "--json") args.json = true;
    else if (flag === "--timeout") {
      const value = Number(next());
      if (!Number.isFinite(value) || value <= 0) throw new Error("--timeout must be a positive number of milliseconds");
      args.timeoutMs = value;
    } else if (flag === "--help" || flag === "-h") args.help = true;
    else throw new Error(`unknown option: ${flag}`);
  }
  return args;
}

function filterCases(cases: RoutingCase[], args: Args): RoutingCase[] {
  return cases.filter((item) => {
    if (args.channel && item.channel !== args.channel) return false;
    if (args.caseIds.length && !args.caseIds.includes(item.id)) return false;
    return true;
  });
}

function formatActual(turn: RoutingCaseTurnResultLike): string {
  const actual = turn.actual;
  const parts = [actual.route];
  if (actual.target) parts.push(`target=${actual.target}`);
  if (actual.session) parts.push(`session=${actual.session}`);
  if (actual.choice) parts.push(`choice=${actual.choice}(${actual.confidence?.toFixed(2)})`);
  if (actual.model) parts.push(`${actual.provider ?? "model"}/${actual.model}`);
  if (actual.fallback) parts.push("fallback");
  parts.push(`reason=${actual.reason}`);
  return parts.join(" ");
}

type RoutingCaseTurnResultLike = {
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
};

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.error("Usage: pnpm momo:route-cases -- [--send] [--channel app|weixin|feishu|telegram] [--case id[,id]] [--file path] [--json] [--timeout ms]");
    console.error("Default runs the offline oracle self-check; --send uses the production decision-provider chain.");
    return;
  }
  const cases = filterCases(readRoutingCaseMarkdown(args.file), args);
  if (cases.length === 0) throw new Error("no matching cases");
  let provider: "oracle" | "configured";
  let modeLabel: string;
  let settings: ReturnType<SettingsStore["load"]> | undefined;
  if (args.send) {
    settings = new SettingsStore().load(false);
    const chain = settings.adaptiveThinking.decisionModels
      .filter((model) => model.enabled !== false)
      .map((model) => `${model.provider}:${model.id}`);
    modeLabel = `send (${chain.join(" -> ") || "default text model"})`;
    provider = "configured";
  } else {
    modeLabel = "offline (oracle)";
    provider = "oracle";
  }
  const summary = await runRoutingCases(cases, { provider, settings, timeoutMs: args.timeoutMs });
  if (args.json) {
    console.log(JSON.stringify({ mode: args.send ? "send" : "offline", summary }, null, 2));
  } else {
    console.log(`[momo-route-cases] ${modeLabel} — ${summary.totalCases} cases / ${summary.totalTurns} turns`);
    for (const result of summary.results) {
      console.log(`${result.passed ? "CASE PASS" : "CASE FAIL"} ${result.id} (${result.channel}) · ${result.scenario}`);
      for (const turn of result.turns) {
        const expected = `${turn.expected.route} ${turn.expected.target} ${turn.expected.session}`.replaceAll(" —", "").trim();
        console.log(`  ${turn.ok ? "PASS" : "FAIL"} #${turn.turn.turn} ${turn.turn.text} → 预期 ${expected} | 实际 ${formatActual(turn)}`);
        for (const mismatch of turn.mismatches) console.log(`       ! ${mismatch}`);
        if (turn.turn.note && !turn.ok) console.log(`       · ${turn.turn.note}`);
      }
    }
    console.log(`[momo-route-cases] ${summary.passedCases}/${summary.totalCases} cases passed; ${summary.passedTurns}/${summary.totalTurns} turns passed; ${summary.failedTurns} failed.`);
  }
  if (summary.failedTurns > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(`[momo-route-cases] ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
