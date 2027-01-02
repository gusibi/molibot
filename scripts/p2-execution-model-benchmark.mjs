#!/usr/bin/env node
/**
 * P2 execution-model comparison benchmark.
 *
 * Runs one desensitized task set through the real Agent runtime (scratch
 * service, real tools and persistence, external channels disabled) once per
 * candidate execution model. For every turn it records:
 *   - firstTokenMs: first non-empty streamed assistant text delta
 *   - firstToolMs: first tool activity reported by the runtime
 *   - firstUsefulMs: the earlier of the two (operational "first useful feedback")
 *   - elapsedMs: end-to-end turn completion
 * and after the task finishes: assertion pass/fail (task quality), follow-up
 * correctness for multi-turn tasks, and the observed tool call count (kept as
 * observation only, never scored).
 *
 * Usage:
 *   node scripts/p2-execution-model-benchmark.mjs \
 *     --models 'pi|opencode-go|deepseek-v4.1-flash,pi|opencode-go|minimax-m4,pi|opencode-go|hy4-flash' \
 *     --out /tmp/p2-execution-model-benchmark.json
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { evaluateTask } from "../evals/lib/assertions.mjs";
import { loadTasks } from "../evals/lib/tasks.mjs";
import {
  createScratchDataDir,
  findFreePort,
  removeScratchDataDir,
  startScratchService,
  stopScratchService
} from "../evals/lib/service.mjs";
import { buildFixtures } from "../evals/fixtures/build-fixtures.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..");
const PROFILE_ID = process.env.MOLIBOT_EVAL_PROFILE_ID?.trim() || "default";
const DEFAULT_MODELS = [
  "pi|opencode-go|deepseek-v4.1-flash",
  "pi|opencode-go|minimax-m4",
  "pi|opencode-go|hy4-flash"
];
const DEFAULT_IDS = ["A2", "A3", "E1", "E2", "F5", "Q1"];

function parseArgs(argv) {
  const options = {
    models: DEFAULT_MODELS,
    ids: DEFAULT_IDS,
    seedFrom: process.env.MOLIBOT_EVAL_SEED_FROM ?? path.join(process.env.HOME ?? "", ".molibot"),
    out: "/tmp/p2-execution-model-benchmark.json",
    keepDataDir: false
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => argv[++i];
    if (arg === "--models") options.models = next().split(",").map((v) => v.trim()).filter(Boolean);
    else if (arg === "--ids") options.ids = next().split(",").map((v) => v.trim()).filter(Boolean);
    else if (arg === "--seed-from") options.seedFrom = next();
    else if (arg === "--out") options.out = path.resolve(next());
    else if (arg === "--keep-data-dir") options.keepDataDir = true;
    else throw new Error(`unknown argument ${arg}`);
  }
  return options;
}

const customTasks = [
  {
    id: "Q1",
    title: "一句话改写",
    why: "",
    group: "Q",
    tags: [],
    baseline: "unknown",
    timeoutMs: 120_000,
    autoApprove: false,
    setupFiles: [],
    turns: [{
      prompt: "把这句话改写得更简洁，只输出改写后的句子，不要解释：我们需要尽快修复这个非常严重的登录问题。",
      files: [],
      newSession: false,
      waitAfterMs: 0
    }],
    assertions: [
      { reply_contains_any: ["登录"] },
      { reply_matches: "^[\\s\\S]{4,80}$" }
    ],
    source: "p2-benchmark"
  }
];

function sameOriginHeaders(endpoint) {
  return { origin: new URL(endpoint).origin };
}

async function createSession(endpoint, userId) {
  const response = await fetch(`${endpoint}/api/sessions`, {
    method: "POST",
    headers: { "content-type": "application/json", ...sameOriginHeaders(endpoint) },
    body: JSON.stringify({ userId, profileId: PROFILE_ID })
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || body?.ok !== true) throw new Error(`could not start a session: ${body?.error ?? `HTTP ${response.status}`}`);
  return String(body.session.id);
}

async function readToolTrace(endpoint, conversationId, userId) {
  const url = new URL(`${endpoint}/api/sessions/${encodeURIComponent(conversationId)}`);
  url.searchParams.set("userId", userId);
  url.searchParams.set("profileId", PROFILE_ID);
  const response = await fetch(url);
  const body = await response.json().catch(() => null);
  if (!response.ok || body?.ok !== true) return [];
  const tools = [];
  for (const message of body.session?.messages ?? []) {
    for (const activity of message.activities ?? []) {
      if (activity.kind !== "tool") continue;
      const tool = String(activity.tool ?? activity.toolName ?? "").trim();
      if (tool) tools.push(tool);
      else {
        const key = String(activity.key ?? "");
        const sep = key.lastIndexOf("-");
        tools.push(sep > 0 ? key.slice(0, sep) : key);
      }
    }
  }
  return tools;
}

async function streamTurn(endpoint, { prompt, userId, conversationId, modelKey, timeoutMs }) {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let firstTokenMs = null;
  let firstToolMs = null;
  const toolNames = [];
  let firstStatusMs = null;
  let firstTokenChars = 0;
  let done = null;
  let parseError = "";
  try {
    const response = await fetch(`${endpoint}/api/stream`, {
      method: "POST",
      headers: { "content-type": "application/json", ...sameOriginHeaders(endpoint) },
      body: JSON.stringify({
        profileId: PROFILE_ID,
        userId,
        message: prompt,
        ...(conversationId ? { conversationId } : {}),
        modelKey
      }),
      signal: controller.signal
    });
    if (!response.ok) {
      const text = await response.text().catch(() => "");
      throw new Error(`stream rejected: HTTP ${response.status} ${text.slice(0, 200)}`);
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { value, done: closed } = await reader.read();
      if (closed) break;
      buffer += decoder.decode(value, { stream: true });
      let sep;
      while ((sep = buffer.indexOf("\n\n")) >= 0) {
        const block = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);
        let event = "";
        let data = "";
        for (const line of block.split("\n")) {
          if (line.startsWith("event: ")) event = line.slice(7).trim();
          else if (line.startsWith("data: ")) data += line.slice(6);
        }
        if (!event) continue;
        let parsed;
        try { parsed = JSON.parse(data); } catch { continue; }
        const now = Date.now() - started;
        if (firstStatusMs === null && ["durable_start", "runner_event", "token"].includes(event)) firstStatusMs = now;
        if (event === "token") {
          const delta = String(parsed.delta ?? "");
          if (delta.trim()) {
            firstTokenChars += delta.trim().length;
            if (firstTokenMs === null) firstTokenMs = now;
          }
        } else if (event === "replace") {
          const text = String(parsed.text ?? "");
          if (text.trim()) {
            if (firstTokenMs === null) {
              firstTokenMs = now;
              firstTokenChars = text.trim().length;
            }
          }
        } else if (event === "runner_event") {
          const kind = parsed.activity?.kind;
          if (kind === "tool") {
            if (firstToolMs === null) firstToolMs = now;
            const name = String(parsed.activity?.tool ?? parsed.activity?.toolName ?? "").trim();
            if (name) toolNames.push(name);
          }
        } else if (event === "done") {
          done = parsed;
        }
      }
    }
  } catch (error) {
    parseError = controller.signal.aborted ? `timeout after ${timeoutMs}ms` : (error instanceof Error ? error.message : String(error));
  } finally {
    clearTimeout(timer);
  }
  const candidates = [firstTokenMs, firstToolMs].filter((v) => typeof v === "number");
  return {
    firstStatusMs,
    firstTokenMs,
    firstTokenChars,
    firstToolMs,
    firstUsefulMs: candidates.length ? Math.min(...candidates) : null,
    elapsedMs: Date.now() - started,
    reply: String(done?.response ?? ""),
    conversationId: String(done?.conversationId ?? conversationId ?? ""),
    stopReason: done?.stopReason ?? null,
    toolNames,
    error: parseError || (done ? null : "stream ended without done event")
  };
}

function median(values) {
  const sorted = values.filter((v) => typeof v === "number").sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

async function runTask(endpoint, task, dataDir, modelKey, fixtureDir, modelIndex) {
  const userId = `p2bench-${modelIndex}-${task.id.toLowerCase()}`;
  const replies = [];
  const turns = [];
  const conversationIds = new Set();
  let conversationId;
  for (const turn of task.turns) {
    if (turn.newSession) conversationId = await createSession(endpoint, userId);
    const result = await streamTurn(endpoint, {
      prompt: turn.prompt,
      userId,
      conversationId,
      modelKey,
      timeoutMs: task.timeoutMs
    });
    conversationId = result.conversationId || conversationId;
    if (conversationId) conversationIds.add(conversationId);
    replies.push(result.reply);
    turns.push({
      conversationId,
      firstStatusMs: result.firstStatusMs,
      firstTokenMs: result.firstTokenMs,
      firstTokenChars: result.firstTokenChars,
      firstToolMs: result.firstToolMs,
      firstUsefulMs: result.firstUsefulMs,
      elapsedMs: result.elapsedMs,
      stopReason: result.stopReason,
      streamTools: result.toolNames,
      error: result.error,
      replyPreview: result.reply.slice(0, 160)
    });
    if (turn.waitAfterMs > 0) await new Promise((resolve) => setTimeout(resolve, turn.waitAfterMs));
  }
  const sessionTools = [];
  for (const id of conversationIds) sessionTools.push(...await readToolTrace(endpoint, id, userId));
  const streamTools = turns.flatMap((turn) => turn.streamTools ?? []);
  const tools = sessionTools.length ? sessionTools : streamTools;
  const reply = replies.at(-1) ?? "";
  let evaluated;
  try {
    evaluated = await evaluateTask(task, { reply, tools, dataDir });
  } catch (error) {
    evaluated = { status: "error", checks: [{ ok: false, detail: error instanceof Error ? error.message : String(error) }] };
  }
  return {
    taskId: task.id,
    title: task.title,
    multiTurn: task.turns.length > 1,
    status: evaluated.status,
    checks: evaluated.checks,
    toolCount: tools.length,
    tools,
    turns,
    reply
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  buildFixtures(path.join(repoRoot, "evals", "fixtures"));
  const golden = loadTasks(path.join(repoRoot, "evals", "golden"));
  const selected = new Map([...golden, ...customTasks].map((task) => [task.id, task]));
  const tasks = options.ids.map((id) => {
    const task = selected.get(id);
    if (!task) throw new Error(`unknown task id ${id}`);
    return task;
  });
  const report = {
    ranAt: new Date().toISOString(),
    profileId: PROFILE_ID,
    seedFrom: options.seedFrom,
    buildNote: "uses repository build/index.js produced before this benchmark",
    tasks: tasks.map((task) => ({ id: task.id, title: task.title, turns: task.turns.length, multiTurn: task.turns.length > 1 })),
    models: []
  };
  for (const [modelIndex, modelKey] of options.models.entries()) {
    console.log(`\n=== model ${modelKey} ===`);
    const dataDir = createScratchDataDir({ seedFrom: options.seedFrom });
    const port = await findFreePort();
    let service;
    const modelReport = { modelKey, results: [], summary: null, serviceError: null };
    try {
      service = await startScratchService({ repoRoot, dataDir, port, onLog: () => {} });
      for (const task of tasks) {
        const started = Date.now();
        let result;
        try {
          result = await runTask(service.endpoint, task, dataDir, modelKey, path.join(repoRoot, "evals", "fixtures"), modelIndex);
        } catch (error) {
          result = {
            taskId: task.id, title: task.title, multiTurn: task.turns.length > 1,
            status: "error", checks: [], toolCount: 0, tools: [], turns: [], reply: "",
            error: error instanceof Error ? error.message : String(error)
          };
        }
        const record = { ...result, taskElapsedMs: Date.now() - started };
        modelReport.results.push(record);
        console.log(`${task.id} ${record.status.padEnd(5)} firstUseful=${record.turns.map((t) => t.firstUsefulMs ?? "—").join("/")}ms elapsed=${record.turns.map((t) => t.elapsedMs).join("/")}ms tools=${record.toolCount}${record.error ? ` error=${record.error}` : ""}`);
      }
    } catch (error) {
      modelReport.serviceError = error instanceof Error ? error.message : String(error);
      console.log(`service error: ${modelReport.serviceError}`);
    } finally {
      if (service) await stopScratchService(service);
      removeScratchDataDir(dataDir, { keep: options.keepDataDir });
    }
    const allTurns = modelReport.results.flatMap((r) => r.turns);
    const followUp = modelReport.results.filter((r) => r.multiTurn && r.taskId !== "E2");
    const isolation = modelReport.results.filter((r) => r.taskId === "E2");
    modelReport.summary = {
      tasks: modelReport.results.length,
      passed: modelReport.results.filter((r) => r.status === "pass").length,
      failed: modelReport.results.filter((r) => r.status === "fail").length,
      errored: modelReport.results.filter((r) => !["pass", "fail"].includes(r.status)).length,
      followUpTasks: followUp.length,
      followUpPassed: followUp.filter((r) => r.status === "pass").length,
      followUpAccuracy: followUp.length ? Math.round(100 * followUp.filter((r) => r.status === "pass").length / followUp.length) : null,
      isolationTaskPassed: isolation.length ? isolation.every((r) => r.status === "pass") : null,
      medianFirstUsefulMs: median(allTurns.map((t) => t.firstUsefulMs)),
      medianTurnElapsedMs: median(allTurns.map((t) => t.elapsedMs)),
      totalToolCallsObserved: modelReport.results.reduce((sum, r) => sum + r.toolCount, 0)
    };
    report.models.push(modelReport);
    mkdirSync(path.dirname(options.out), { recursive: true });
    writeFileSync(options.out, JSON.stringify(report, null, 2));
    console.log("summary", JSON.stringify(modelReport.summary));
  }
  console.log(`\nwrote ${options.out}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
