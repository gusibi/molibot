import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import {
  parseRoutingCaseMarkdown,
  readRoutingCaseMarkdown,
  runRoutingCases
} from "./routeCases.js";

const CATALOG_PATH = path.resolve("tests/routing/super-momo-route-cases.md");

test("routing case table parses and covers every supported channel", () => {
  const cases = readRoutingCaseMarkdown(CATALOG_PATH);
  assert.ok(cases.length >= 20);
  const channels = new Set(cases.map((item) => item.channel));
  for (const channel of ["app", "weixin", "feishu", "telegram"]) assert.ok(channels.has(channel as never), `missing channel ${channel}`);
  for (const item of cases) {
    assert.ok(item.turns.length > 0);
    item.turns.forEach((turn, index) => assert.equal(turn.turn, index + 1));
  }
});

test("routing case table rejects malformed or inconsistent expectations", () => {
  const header = "| 用例 | 端 | 场景 | 轮次 | 间隔 | 用户消息 | 预期路由 | 预期目标 | 预期会话 | 任务状态 | 模拟响应 | 说明 |\n|---|---|---|---|---|---|---|---|---|---|---|---|\n";
  assert.throws(() => parseRoutingCaseMarkdown(header + "| bad | app | 场景 | 1 | — | 你好 | 不存在 | default | 新 S1 | — | — | — |\n"), /unknown route/);
  assert.throws(() => parseRoutingCaseMarkdown(header + "| bad | app | 场景 | 1 | — | 你好 | 继续 | default | S1 | — | — | — |\n"), /unknown session/);
  assert.throws(() => parseRoutingCaseMarkdown(header + "| bad | app | 场景 | 1 | — | 你好 | 新开 | default | 新 S2 | — | — | — |\n"), /expected S1/);
  assert.throws(() => parseRoutingCaseMarkdown(header + "| bad | app | 场景 | 1 | — | 你好 | 新开 | default | 新 S1 | — | — | — |\n| bad | app | 场景 | 3 | — | 再见 | 继续 | default | S1 | — | — | — |\n"), /expected turn 2/);
});

test("every routing case matches its expected route through the real classifier and router", async () => {
  const cases = readRoutingCaseMarkdown(CATALOG_PATH);
  const summary = await runRoutingCases(cases);
  assert.equal(summary.totalCases, cases.length);
  assert.equal(summary.failedTurns, 0, JSON.stringify(
    summary.results.flatMap((result) => result.turns.filter((turn) => !turn.ok)
      .map((turn) => ({ case: result.id, turn: turn.turn.turn, text: turn.turn.text, actual: turn.actual, mismatches: turn.mismatches }))),
    null,
    2
  ));
  assert.equal(summary.passedCases, cases.length);
});

test("a wrong expectation is reported as a failed turn", async () => {
  const cases = readRoutingCaseMarkdown(CATALOG_PATH);
  const boiling = cases.find((item) => item.id === "app-boiling");
  assert.ok(boiling);
  const mutated = {
    ...boiling,
    turns: boiling.turns.map((turn, index) => index === 1 ? { ...turn, expectTarget: "agent-smart-momo" } : turn)
  };
  const summary = await runRoutingCases([mutated]);
  assert.equal(summary.failedTurns, 1);
  assert.equal(summary.results[0].passed, false);
  assert.match(summary.results[0].turns[1].mismatches.join("; "), /target expected agent-smart-momo, got default/);
});

test("provider errors cannot pass as successful default routing or continuation", async () => {
  const boiling = readRoutingCaseMarkdown(CATALOG_PATH).find(item => item.id === "app-boiling")!;
  const summary = await runRoutingCases([boiling], {
    provider: () => ({ async decide() { throw new Error("offline"); } })
  });
  assert.equal(summary.failedTurns, boiling.turns.length);
  for (const turn of summary.results[0].turns) assert.match(turn.mismatches.join(" "), /provider: error/);
});

test("a simulated reply enters only subsequent turns and never exposes the case note", async () => {
  const boiling = readRoutingCaseMarkdown(CATALOG_PATH).find(item => item.id === "app-boiling")!;
  const turns = boiling.turns.slice(0, 2).map(turn => ({ ...turn, note: "hidden-note", assistant: "mock-reply" }));
  const states: string[] = [];
  await runRoutingCases([{ ...boiling, turns }], {
    provider: () => ({ async decide({ context }) {
      states.push(context.state);
      return { level: states.length === 1 ? "new_A1" : "continue_S1", confidence: 0.95 };
    } })
  });
  assert.doesNotMatch(states[0], /mock-reply/);
  assert.match(states[1], /mock-reply/);
  assert.doesNotMatch(states.join(""), /hidden-note/);
});

test("alternative owners never relax the session or admit an unrelated specialist", async () => {
  const header = "| 用例 | 端 | 场景 | 轮次 | 间隔 | 用户消息 | 预期路由 | 预期目标 | 预期会话 | 任务状态 | 模拟响应 | 说明 |\n";
  const rows = "| tech | app | 问答 | 1 | — | 工程问题 | 新开 | default/agent-tech-expert | 新 S1 | — | — | — |\n"
    + "| tech | app | | 2 | 1m | 再解释一下 | 继续 | default/agent-tech-expert | S1 | — | — | — |\n";
  const cases = parseRoutingCaseMarkdown(header + rows);
  const run = (choices: string[]) => runRoutingCases(cases, {
    provider: () => ({ async decide() { return { level: choices.shift()!, confidence: 0.95 }; } })
  });
  assert.equal((await run(["new_A3", "continue_S1"])).failedTurns, 0);
  assert.equal((await run(["new_A3", "new_A1"])).failedTurns, 1);
  assert.equal((await run(["new_A5", "continue_S1"])).failedTurns, 2);
  assert.throws(() => parseRoutingCaseMarkdown(header + rows.replaceAll("agent-tech-expert", "p1")), /unknown target/);
});
