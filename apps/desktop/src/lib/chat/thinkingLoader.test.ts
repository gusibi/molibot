import assert from "node:assert/strict";
import test from "node:test";
import {
  advanceThinkingStep,
  DEFAULT_THINKING_INTERVAL,
  formatThoughtDuration,
  normalizeThinkingInterval,
  normalizeThinkingPhases,
  resolveThinkingLabel,
  thinkingPhaseIndex
} from "./thinkingLoader";

test("invalid intervals fall back and tiny values are clamped", () => {
  assert.equal(normalizeThinkingInterval(undefined), DEFAULT_THINKING_INTERVAL);
  assert.equal(normalizeThinkingInterval(0), DEFAULT_THINKING_INTERVAL);
  assert.equal(normalizeThinkingInterval(Number.NaN), DEFAULT_THINKING_INTERVAL);
  assert.equal(normalizeThinkingInterval(-50), DEFAULT_THINKING_INTERVAL);
  assert.equal(normalizeThinkingInterval(10), 200);
  assert.equal(normalizeThinkingInterval(900), 900);
});

test("phase lists normalize missing values to strings", () => {
  assert.deepEqual(normalizeThinkingPhases(undefined), []);
  assert.deepEqual(normalizeThinkingPhases(["Thinking", null as unknown as string, 3 as unknown as string]), ["Thinking", "", "3"]);
});

test("the timer walk holds the last phase unless loop is on", () => {
  assert.equal(advanceThinkingStep(0, 3, false), 1);
  assert.equal(advanceThinkingStep(1, 3, false), 2);
  assert.equal(advanceThinkingStep(2, 3, false), 2);
  assert.equal(advanceThinkingStep(2, 3, true), 0);
  assert.equal(advanceThinkingStep(0, 1, true), 0);
});

test("controlled phase indexes clamp into the list", () => {
  assert.equal(thinkingPhaseIndex(undefined, 4), 0);
  assert.equal(thinkingPhaseIndex(Number.NaN, 4), 0);
  assert.equal(thinkingPhaseIndex(-2, 4), 0);
  assert.equal(thinkingPhaseIndex(9, 4), 3);
  assert.equal(thinkingPhaseIndex(2.8, 4), 2);
  assert.equal(thinkingPhaseIndex(0, 0), 0);
});

test("a controlled label wins over the phase list, and done wins over both", () => {
  const base = {
    phases: ["Thinking", "Reading"],
    step: 1,
    label: "正在执行命令…",
    done: false,
    doneLabel: "Done",
    elapsedSeconds: 4
  };
  assert.equal(resolveThinkingLabel(base), "正在执行命令…");
  assert.equal(resolveThinkingLabel({ ...base, label: undefined }), "Reading");
  assert.equal(resolveThinkingLabel({ ...base, label: undefined, phase: 0 }), "Thinking");
  assert.equal(resolveThinkingLabel({ ...base, done: true }), "Done");
  assert.equal(resolveThinkingLabel({ ...base, done: true, doneLabel: (seconds) => `思考了 ${seconds} 秒` }), "思考了 4 秒");
  assert.equal(resolveThinkingLabel({ ...base, label: undefined, phases: [] }), "");
});

test("done labels read seconds as short durations at any scale", () => {
  assert.equal(formatThoughtDuration(1), "1s");
  assert.equal(formatThoughtDuration(59), "59s");
  assert.equal(formatThoughtDuration(75), "1m 15s");
  assert.equal(formatThoughtDuration(7_500), "2h 05m");
  assert.equal(formatThoughtDuration(270_000), "3d 3h");
  assert.equal(formatThoughtDuration(Number.NaN), "0s");
});
