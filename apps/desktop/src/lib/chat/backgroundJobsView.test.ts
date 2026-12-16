import assert from "node:assert/strict";
import test from "node:test";
import type { DesktopBackgroundJobItem } from "@molibot/desktop-contract";
import {
  backgroundJobDurationMs,
  filterBackgroundJobs,
  formatBackgroundJobLog,
  isBackgroundJobActive,
  summarizeBackgroundJobs
} from "./backgroundJobsView";

function job(overrides: Partial<DesktopBackgroundJobItem> = {}): DesktopBackgroundJobItem {
  return {
    id: "job-1",
    sessionId: "session-a",
    sessionTitle: "Session A",
    projectId: null,
    roomId: null,
    agentId: null,
    channel: "web",
    status: "running",
    command: "pnpm install",
    cwd: "/tmp/project",
    executionTarget: "host",
    sandboxApplied: false,
    pid: 42,
    exitCode: null,
    signal: null,
    startedAt: "2026-01-01T00:00:00.000Z",
    finishedAt: null,
    error: null,
    continuationStatus: "none",
    ...overrides
  };
}

test("summarizeBackgroundJobs splits active and finished counts", () => {
  const items = [
    job({ id: "a", status: "running" }),
    job({ id: "b", status: "starting" }),
    job({ id: "c", status: "completed" }),
    job({ id: "d", status: "failed" })
  ];
  assert.deepEqual(summarizeBackgroundJobs(items), { total: 4, active: 2, finished: 2 });
  assert.equal(isBackgroundJobActive("killed"), false);
});

test("filterBackgroundJobs filters by status and searches session, command and pid", () => {
  const items = [
    job({ id: "a", sessionTitle: "Deploy script", status: "running", command: "sh install.sh" }),
    job({ id: "b", sessionId: "session-b", sessionTitle: "Notes", status: "failed", command: "make test", pid: 777 }),
    job({ id: "c", status: "completed", command: "echo done" })
  ];
  assert.deepEqual(filterBackgroundJobs(items, "active").map((item) => item.id), ["a"]);
  assert.deepEqual(filterBackgroundJobs(items, "finished").map((item) => item.id), ["b", "c"]);
  assert.deepEqual(filterBackgroundJobs(items, "all", "deploy").map((item) => item.id), ["a"]);
  assert.deepEqual(filterBackgroundJobs(items, "all", "777").map((item) => item.id), ["b"]);
  assert.deepEqual(filterBackgroundJobs(items, "all", "SESSION-B").map((item) => item.id), ["b"]);
  assert.equal(filterBackgroundJobs(items, "all", "missing").length, 0);
});

test("backgroundJobDurationMs only reports finished jobs with valid timestamps", () => {
  assert.equal(
    backgroundJobDurationMs({
      startedAt: "2026-01-01T00:00:00.000Z",
      finishedAt: "2026-01-01T00:00:05.000Z"
    }),
    5000
  );
  assert.equal(
    backgroundJobDurationMs({
      startedAt: "2026-01-01T00:00:00.000Z",
      finishedAt: null
    }),
    0
  );
  assert.equal(
    backgroundJobDurationMs({
      startedAt: "invalid",
      finishedAt: "2026-01-01T00:00:05.000Z"
    }),
    0
  );
});

test("formatBackgroundJobLog collapses carriage-return overwrites and strips ANSI codes", () => {
  const view = formatBackgroundJobLog(
    "\u001b[32mstart\u001b[0m\n\r 10%\r 42%\n\tindented\n"
  );
  assert.deepEqual(view, { text: "start\n 42%\n\tindented", progress: null });
});

test("formatBackgroundJobLog turns curl progress rows into clean progress state", () => {
  const raw = [
    "  % Total    % Received % Xferd  Average Speed   Time    Time     Time  Current",
    "                                 Dload  Upload   Total   Spent    Left  Speed",
    "\r 10  144M   10 14.4M    0     0  1200k      0  0:02:04  0:00:12  0:01:52  1400k",
    "\r 62  144M   62 89.9M    0     0   335k      0  0:07:18  0:04:33  0:02:45  285k",
    "done 101785600 bytes in 433s",
    ""
  ].join("\n");
  const view = formatBackgroundJobLog(raw);
  assert.equal(view.text, "done 101785600 bytes in 433s");
  assert.deepEqual(view.progress, {
    percent: 62,
    total: "144M",
    received: "89.9M",
    speed: "285k",
    remaining: "0:02:45"
  });
});

test("formatBackgroundJobLog marks completed curl transfers without a remaining time", () => {
  const view = formatBackgroundJobLog(
    "\r100  144M  100  144M    0     0   360k      0  0:06:50  0:06:50 --:--:--     0"
  );
  assert.equal(view.text, "");
  assert.deepEqual(view.progress, {
    percent: 100,
    total: "144M",
    received: "144M",
    speed: "360k",
    remaining: ""
  });
});

test("formatBackgroundJobLog leaves ordinary logs readable", () => {
  const view = formatBackgroundJobLog("line one\n\n\n\nline two\n");
  assert.deepEqual(view, { text: "line one\n\nline two", progress: null });
  assert.deepEqual(formatBackgroundJobLog(""), { text: "", progress: null });
});
