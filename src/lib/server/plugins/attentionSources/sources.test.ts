import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { defaultRuntimeSettings } from "$lib/server/settings/defaults.js";
import {
  parseMailLedger,
  pollEnterpriseMail,
  resolveEnterpriseMailLedgerFile
} from "./enterpriseMail.js";
import { pollGithubActions } from "./githubActions.js";
import { emptyAttentionSourceState, isAttentionWorthyMail } from "./types.js";
import { getRecentAttentionSignals, syncAttentionSources } from "./service.js";

function writeLedger(root: string, messages: Record<string, unknown>[]): string {
  const file = path.join(root, "data", "mail", "ledger.json");
  mkdirSync(path.dirname(file), { recursive: true });
  const map = Object.fromEntries(messages.map(message => [String(message.id), message]));
  writeFileSync(file, JSON.stringify({ uidvalidity: "1", last_uid: 10, messages: map }), "utf8");
  return root;
}

test("GitHub Actions first poll establishes cursor; later failures surface once", async () => {
  const state = emptyAttentionSourceState();
  const runs = [
    { id: 10, name: "Verify", conclusion: "success", status: "completed", created_at: "2027-01-01T08:00:00Z", html_url: "https://github.test/a/b/actions/runs/10" },
    { id: 11, name: "Verify", conclusion: "failure", status: "completed", created_at: "2027-01-01T09:00:00Z", html_url: "https://github.test/a/b/actions/runs/11" }
  ];
  const deps = {
    execFileImpl: async () => ({ stdout: JSON.stringify(runs), stderr: "" })
  };
  const first = await pollGithubActions({ repos: ["a/b"], onlyFailures: true, state, deps });
  assert.equal(first.items.length, 0);
  assert.equal(state.githubActions.lastRunIdByRepo["a/b"], 11);

  runs.push({ id: 12, name: "Desktop Release", conclusion: "failure", status: "completed", created_at: "2027-01-01T10:00:00Z", html_url: "https://github.test/a/b/actions/runs/12" });
  const second = await pollGithubActions({ repos: ["a/b"], onlyFailures: true, state, deps });
  assert.equal(second.items.length, 1);
  assert.equal(second.items[0].severity, "error");
  assert.match(second.items[0].title, /Desktop Release 失败/);
  assert.equal(state.githubActions.lastRunIdByRepo["a/b"], 12);
});

test("enterprise mail reads the onlinestool ledger read-only: important surfaces, info/spam stays silent", t => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-attention-mail-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const projectRoot = writeLedger(root, [
    { id: "<important@x>", uid: 1, from: "HProxy Team <ceo@hproxy.com>", subject: "Re: Listing request", date: "Thu, 31 Dec 2026 09:30:45 -0800", status: "processed", category: "important", reason: "免费收录请求跟进，待用户定夺", processed_at: "2027-01-01T06:30:33+08:00" },
    { id: "<info@x>", uid: 2, from: "SaaSHub <stan@saashub.com>", subject: "Approved", date: "Tue, 29 Dec 2026 17:40:24 +0000", status: "processed", category: "info", reason: "目录收录通知", processed_at: "2026-12-30T06:31:12+08:00" },
    { id: "<spam@x>", uid: 3, from: "promo@zoom.us", subject: "urgent webinar", date: "Wed, 30 Dec 2026 03:01:56 +0000", status: "processed", category: "spam", reason: "推广", processed_at: "2026-12-30T12:31:23+08:00" },
    { id: "<pending@x>", uid: 4, from: "Billing <billing@onlinestool.com>", subject: "账单到期提醒", date: "2027-01-01T09:00:00+08:00", body: "本月账单即将到期，需要确认", status: "pending" },
    { id: "<pending-noise@x>", uid: 5, from: "news@example.com", subject: "周报", date: "2027-01-01T09:10:00+08:00", body: "一切正常", status: "pending" }
  ]);
  const ledgerFile = resolveEnterpriseMailLedgerFile("onlinestool", () => [
    { name: "Onlinestool", rootPath: path.join(root, "parent-workspace") },
    { name: "onlinestool 内容管理", rootPath: projectRoot }
  ]);
  assert.equal(ledgerFile, path.join(projectRoot, "data", "mail", "ledger.json"));
  assert.equal(parseMailLedger(JSON.stringify({ messages: [{ id: "a", subject: "s" }] })).length, 1);

  const now = new Date("2027-01-01T04:00:00.000Z");
  const result = pollEnterpriseMail({
    ledgerFile,
    importantSenders: ["@onlinestool.com"],
    keywords: ["需要确认"],
    maxItemsPerPoll: 10,
    now: () => now
  });
  assert.equal(result.error, undefined);
  assert.deepEqual(result.items.map(item => item.refId), ["<pending@x>", "<important@x>"]);
  assert.match(result.items[0].title, /账单到期提醒/);
  assert.match(result.items[1].summary, /待用户定夺/);
  assert.equal(isAttentionWorthyMail({ id: "m4", from: "x@example.com", subject: "OK" }, [], ["告警"]), false);
});

test("missing mailbox ledger is reported once per day and throttled", async t => {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-attention-sources-"));
  const stateFile = path.join(root, "state.json");
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const settings = {
    ...defaultRuntimeSettings,
    attentionDigest: {
      ...defaultRuntimeSettings.attentionDigest,
      sources: {
        ...defaultRuntimeSettings.attentionDigest.sources,
        githubActions: { ...defaultRuntimeSettings.attentionDigest.sources.githubActions, enabled: false },
        enterpriseMail: { ...defaultRuntimeSettings.attentionDigest.sources.enterpriseMail, enabled: true }
      }
    }
  };
  let lookups = 0;
  const deps = {
    stateFile,
    projects: () => {
      lookups += 1;
      return [{ name: "onlinestool 内容管理", rootPath: path.join(root, "empty-project") }];
    }
  };
  const first = await syncAttentionSources(settings, deps);
  assert.equal(first.errors.length, 1);
  assert.match(first.errors[0], /邮箱台账/);
  const second = await syncAttentionSources(settings, deps);
  assert.equal(second.errors.length, 0);
  assert.equal(lookups, 2);
  assert.deepEqual(getRecentAttentionSignals(stateFile), []);
});
