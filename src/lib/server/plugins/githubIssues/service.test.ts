import assert from "node:assert/strict";
import fs from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { DurableExecutionStore } from "$lib/server/agent/durable/store.js";
import { PlanService } from "$lib/server/agent/plans/service.js";
import { SessionStore } from "$lib/server/sessions/store.js";
import { defaultRuntimeSettings } from "$lib/server/settings/defaults.js";
import { ensureOwnerGithubIssuesPollEvent } from "$lib/server/agent/taskScheduler.js";
import { getPluginConfigStore } from "$lib/server/plugins/contract/configStore.js";
import { storagePaths } from "$lib/server/infra/db/storage.js";
import { readMolibotPluginManifest } from "$lib/server/plugins/contract/manifest.js";
import { checkGithubAuth, fetchGithubIssueLabelEvents, fetchOpenGithubIssues } from "$lib/server/plugins/githubIssues/client.js";
import { handleGithubIssuesPluginAction, syncGithubIssues } from "$lib/server/plugins/githubIssues/service.js";
import {
  buildCronFromPollMinutes,
  buildGithubIssueExternalId,
  GITHUB_ISSUES_PLUGIN_ID,
  GITHUB_ISSUES_SOURCE_TYPE,
  issueMatchesRuleLabels,
  resolveActiveLabelActors,
  verifyIssueLabelActors,
  type GithubIssuesPluginConfig
} from "$lib/server/plugins/githubIssues/types.js";

function createTestHarness() {
  const root = mkdtempSync(path.join(tmpdir(), "molibot-github-issues-"));
  const originalPaths = {
    dataDir: storagePaths.dataDir,
    sessionsDir: storagePaths.sessionsDir,
    projectsDir: storagePaths.projectsDir,
    pluginsConfigDir: storagePaths.pluginsConfigDir
  };
  storagePaths.dataDir = root;
  storagePaths.sessionsDir = path.join(root, "sessions");
  storagePaths.projectsDir = path.join(root, "projects");
  storagePaths.pluginsConfigDir = path.join(root, "plugins-config");
  fs.mkdirSync(storagePaths.sessionsDir, { recursive: true });
  fs.mkdirSync(storagePaths.projectsDir, { recursive: true });
  fs.mkdirSync(storagePaths.pluginsConfigDir, { recursive: true });

  const durableStore = new DurableExecutionStore(path.join(root, "durable.sqlite"));
  const plans = new PlanService(durableStore);
  const sessions = new SessionStore();
  const settings = structuredClone(defaultRuntimeSettings);
  settings.agents = [
    { id: "momo", name: "Momo", description: "Default assistant", enabled: true },
    { id: "coder", name: "Coder", description: "Implements changes", enabled: true },
    { id: "reviewer", name: "Reviewer", description: "Reviews PRs", enabled: true }
  ];
  settings.defaultAgentId = "momo";
  settings.plugins.entries = {
    ...(settings.plugins.entries ?? {}),
    [GITHUB_ISSUES_PLUGIN_ID]: { enabled: true }
  };

  return {
    root,
    durableStore,
    plans,
    sessions,
    settings,
    cleanup: () => {
      storagePaths.dataDir = originalPaths.dataDir;
      storagePaths.sessionsDir = originalPaths.sessionsDir;
      storagePaths.projectsDir = originalPaths.projectsDir;
      storagePaths.pluginsConfigDir = originalPaths.pluginsConfigDir;
      rmSync(root, { recursive: true, force: true });
    }
  };
}

test("package/github-issues passes strict Molibot plugin manifest validation", () => {
  const pkgDir = path.resolve(process.cwd(), "package/github-issues");
  const validated = readMolibotPluginManifest(pkgDir, GITHUB_ISSUES_PLUGIN_ID);
  assert.equal(validated.ok, true, validated.ok ? "" : validated.error);
  if (validated.ok) {
    assert.equal(validated.value.manifest.id, GITHUB_ISSUES_PLUGIN_ID);
    assert.equal(validated.value.manifest.settings?.mode, "custom");
    assert.ok(validated.value.runtimeEntryPath);
    assert.ok(validated.value.settingsUiEntryPath);
    assert.ok(validated.value.settingsValidator);
  }
});

test("issueMatchesRuleLabels enforces fail-closed empty labels, any/all modes, and case-insensitive matching", () => {
  assert.equal(issueMatchesRuleLabels(["bug", "ai-task"], [], "any"), false);
  assert.equal(issueMatchesRuleLabels(["bug", "ai-task"], [], "all"), false);

  assert.equal(issueMatchesRuleLabels(["AI-Task", "bug"], ["ai-task", "auto-fix"], "any"), true);
  assert.equal(issueMatchesRuleLabels(["bug"], ["ai-task", "auto-fix"], "any"), false);

  assert.equal(issueMatchesRuleLabels(["AI-Task", "P1"], ["ai-task", "p1"], "all"), true);
  assert.equal(issueMatchesRuleLabels(["AI-Task"], ["ai-task", "p1"], "all"), false);
});

test("buildCronFromPollMinutes produces valid 5-field cron expressions", () => {
  assert.equal(buildCronFromPollMinutes(1), "* * * * *");
  assert.equal(buildCronFromPollMinutes(5), "*/5 * * * *");
  assert.equal(buildCronFromPollMinutes(60), "0 * * * *");
  assert.equal(buildCronFromPollMinutes(180), "0 */3 * * *");
  assert.equal(buildCronFromPollMinutes(1440), "0 0 * * *");
});

test("checkGithubAuth and fetchOpenGithubIssues prefer token REST API and fall back to gh CLI when token is absent", async () => {
  const restAuth = await checkGithubAuth("ghp_test_token", {
    fetchImpl: async () => new Response(JSON.stringify({ login: "alice" }), { status: 200 })
  });
  assert.deepEqual(restAuth, { ok: true, method: "token", login: "alice" });

  const ghAuth = await checkGithubAuth(undefined, {
    execFileImpl: async (file, args) => {
      assert.equal(file, "gh");
      assert.deepEqual(args, ["api", "user", "--jq", ".login"]);
      return { stdout: "bob\n", stderr: "" };
    }
  });
  assert.deepEqual(ghAuth, { ok: true, method: "gh-cli", login: "bob" });

  // REST API excludes pull requests
  const restFetched = await fetchOpenGithubIssues("acme/app", "ghp_test_token", {
    fetchImpl: async () => new Response(JSON.stringify([
      { number: 1, title: "Real issue", body: "Fix bug", html_url: "https://github.com/acme/app/issues/1", labels: [{ name: "ai-task" }], user: { login: "alice" }, created_at: "2026-12-10T00:00:00Z", updated_at: "2026-12-11T00:00:00Z" },
      { number: 2, title: "A PR", body: "", html_url: "https://github.com/acme/app/pull/2", labels: [{ name: "ai-task" }], pull_request: { url: "https://api.github.com/repos/acme/app/pulls/2" } }
    ]), { status: 200 })
  });
  assert.equal(restFetched.authMethod, "token");
  assert.equal(restFetched.issues.length, 1);
  assert.equal(restFetched.issues[0].number, 1);

  // gh CLI fallback
  const ghFetched = await fetchOpenGithubIssues("acme/app", "", {
    execFileImpl: async (file, args) => {
      assert.equal(file, "gh");
      assert.equal(args[0], "issue");
      assert.equal(args[1], "list");
      return {
        stdout: JSON.stringify([
          { number: 7, title: "CLI issue", body: "From gh", url: "https://github.com/acme/app/issues/7", labels: [{ name: "auto-fix" }], author: { login: "bob" }, createdAt: "2026-12-10T00:00:00Z", updatedAt: "2026-12-11T00:00:00Z" }
        ]),
        stderr: ""
      };
    }
  });
  assert.equal(ghFetched.authMethod, "gh-cli");
  assert.equal(ghFetched.issues.length, 1);
  assert.equal(ghFetched.issues[0].number, 7);
});

test("syncGithubIssues filters by configurable labels, supports multi-rule single/team targets, and deduplicates by externalId", async () => {
  const h = createTestHarness();
  try {
    const config: GithubIssuesPluginConfig = {
      pollIntervalMinutes: 5,
      rules: [
        {
          id: "rule-single",
          enabled: true,
          repo: "acme/app",
          labels: ["ai-task", "auto-fix"],
          labelMatchMode: "any",
          allowedLabelActors: [],
          projectId: "proj-1",
          workDir: "",
          form: "single",
          agentId: "coder",
          coordinatorAgentId: "",
          memberAgentIds: [],
          autoStart: true,
          humanAcceptance: false
        },
        {
          id: "rule-team",
          enabled: true,
          repo: "acme/docs",
          labels: ["ai-task", "ready"],
          labelMatchMode: "all",
          allowedLabelActors: [],
          projectId: "proj-2",
          workDir: "",
          form: "team",
          agentId: "",
          coordinatorAgentId: "momo",
          memberAgentIds: ["momo", "coder", "reviewer"],
          autoStart: false,
          humanAcceptance: true
        }
      ]
    };

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("/repos/acme/app/issues")) {
        return new Response(JSON.stringify([
          { number: 42, title: "Fix login timeout", body: "Repro steps...", html_url: "https://github.com/acme/app/issues/42", labels: [{ name: "AI-Task" }], user: { login: "alice" } },
          { number: 43, title: "General discussion", body: "Not a task", html_url: "https://github.com/acme/app/issues/43", labels: [{ name: "question" }], user: { login: "alice" } },
          { number: 44, title: "Unlabeled issue", body: "Skip me", html_url: "https://github.com/acme/app/issues/44", labels: [], user: { login: "alice" } }
        ]), { status: 200 });
      }
      if (url.includes("/repos/acme/docs/issues")) {
        return new Response(JSON.stringify([
          { number: 10, title: "Only one label", body: "Should not match all", html_url: "https://github.com/acme/docs/issues/10", labels: [{ name: "ai-task" }], user: { login: "bob" } },
          { number: 11, title: "Rewrite API guide", body: "Matches both labels", html_url: "https://github.com/acme/docs/issues/11", labels: [{ name: "ai-task" }, { name: "ready" }], user: { login: "bob" } }
        ]), { status: 200 });
      }
      return new Response("Not found", { status: 404 });
    };

    const deps = {
      settings: h.settings,
      sessions: h.sessions,
      plans: h.plans,
      client: { fetchImpl: mockFetch },
      getExistingByExternalId: (id: string) => h.durableStore.kanban.getTaskByExternalId(id),
      hasProject: (id: string) => id === "proj-1" || id === "proj-2",
      readConfig: () => config,
      readToken: () => "ghp_test_token",
      dataDir: path.join(h.root, "plugin-data"),
      now: () => new Date("2026-12-11T10:00:00.000Z")
    };

    const first = await syncGithubIssues(deps);
    assert.equal(first.authMethod, "token");
    assert.equal(first.totalCreated, 2);
    assert.equal(first.totalSkipped, 0);
    assert.equal(first.rules[0].matched, 1);
    assert.equal(first.rules[0].created, 1);
    assert.equal(first.rules[1].matched, 1);
    assert.equal(first.rules[1].created, 1);

    // Verify persisted Kanban task for single-agent rule
    const task42 = h.durableStore.kanban.getTaskByExternalId(buildGithubIssueExternalId("acme/app", 42));
    assert.ok(task42);
    assert.equal(task42.sourceType, GITHUB_ISSUES_SOURCE_TYPE);
    assert.equal(task42.sourceUrl, "https://github.com/acme/app/issues/42");
    assert.equal(task42.projectId, "proj-1");
    assert.equal(task42.form, "single");
    assert.equal(task42.autoStart, true);
    const exec42 = h.durableStore.getById(task42.executionId);
    assert.equal(exec42?.status, "queued");
    assert.ok(exec42?.sourceUiSessionId);

    // Verify persisted Kanban task for team rule
    const task11 = h.durableStore.kanban.getTaskByExternalId(buildGithubIssueExternalId("acme/docs", 11));
    assert.ok(task11);
    assert.equal(task11.form, "team");
    assert.equal(task11.coordinatorAgentId, "momo");
    assert.equal(task11.members.length, 3);
    assert.equal(task11.humanAcceptance, true);
    assert.equal(task11.autoStart, false);
    const exec11 = h.durableStore.getById(task11.executionId);
    assert.equal(exec11?.status, "planned");
    assert.equal(h.durableStore.kanban.listMemberSessions(task11.executionId).length, 2);

    // Second sync must deduplicate and create zero new tasks
    const second = await syncGithubIssues(deps);
    assert.equal(second.totalCreated, 0);
    assert.equal(second.totalSkipped, 2);

    // testRule action marks already-imported issues
    const preview = await handleGithubIssuesPluginAction("testRule", config.rules[0], deps);
    assert.equal(preview.ok, true);
    const previewData = preview.result as { matchedCount: number; issues: Array<{ number: number; alreadyImported: boolean }> };
    assert.equal(previewData.matchedCount, 1);
    assert.equal(previewData.issues[0].number, 42);
    assert.equal(previewData.issues[0].alreadyImported, true);

    // syncState persisted on disk
    assert.ok(fs.existsSync(path.join(h.root, "plugin-data", "sync-state.json")));
  } finally {
    h.cleanup();
  }
});

test("handleGithubIssuesPluginAction refuses syncNow when plugin is disabled", async () => {
  const h = createTestHarness();
  try {
    h.settings.plugins.entries = { [GITHUB_ISSUES_PLUGIN_ID]: { enabled: false } };
    const res = await handleGithubIssuesPluginAction("syncNow", {}, {
      settings: h.settings,
      sessions: h.sessions,
      plans: h.plans
    });
    assert.equal(res.ok, false);
    assert.match(res.error ?? "", /disabled/i);
  } finally {
    h.cleanup();
  }
});

test("ensureOwnerGithubIssuesPollEvent writes periodic watched event when enabled with rules and disables when turned off", async () => {
  const h = createTestHarness();
  const originalConfigDir = storagePaths.pluginsConfigDir;
  const eventsDir = path.join(h.root, "events");
  fs.mkdirSync(eventsDir, { recursive: true });
  try {
    storagePaths.pluginsConfigDir = path.join(h.root, "plugins-config");
    await getPluginConfigStore().writeConfig(GITHUB_ISSUES_PLUGIN_ID, 1, {
      pollIntervalMinutes: 10,
      rules: [
        {
          id: "r1",
          enabled: true,
          repo: "acme/app",
          labels: ["ai-task"],
          labelMatchMode: "any",
          projectId: "proj-1",
          workDir: "",
          form: "single",
          agentId: "momo",
          coordinatorAgentId: "",
          memberAgentIds: [],
          autoStart: true,
          humanAcceptance: false
        }
      ]
    });

    const written = ensureOwnerGithubIssuesPollEvent(eventsDir, h.settings);
    assert.ok(written);
    const eventJson = JSON.parse(fs.readFileSync(written, "utf8")) as {
      type: string;
      enabled: boolean;
      schedule: string;
      execution: string;
      internal?: { kind?: string };
    };
    assert.equal(eventJson.type, "periodic");
    assert.equal(eventJson.enabled, true);
    assert.equal(eventJson.schedule, "*/10 * * * *");
    assert.equal(eventJson.execution, "internal");
    assert.equal(eventJson.internal?.kind, "github-issues-poll");

    // Turning off the plugin disables the watched event
    h.settings.plugins.entries = { [GITHUB_ISSUES_PLUGIN_ID]: { enabled: false } };
    ensureOwnerGithubIssuesPollEvent(eventsDir, h.settings);
    const disabledJson = JSON.parse(fs.readFileSync(written, "utf8")) as { enabled: boolean };
    assert.equal(disabledJson.enabled, false);
  } finally {
    storagePaths.pluginsConfigDir = originalConfigDir;
    h.cleanup();
  }
});

test("resolveActiveLabelActors and verifyIssueLabelActors enforce latest active actor and fail-closed on missing history", () => {
  // Stranger labeled first, unlabeled, then owner re-labeled -> authorized
  const reapplied = resolveActiveLabelActors([
    { event: "labeled", label: "AI task", actor: "stranger" },
    { event: "unlabeled", label: "AI task", actor: "owner-user" },
    { event: "labeled", label: "AI task", actor: "Owner-User" }
  ]);
  const okCheck = verifyIssueLabelActors(["AI task"], ["ai task"], "any", ["@owner-user"], reapplied);
  assert.equal(okCheck.authorized, true);
  assert.equal(okCheck.matchedLabelActors[0].actor, "Owner-User");

  // Owner labeled first, unlabeled, then stranger re-labeled -> rejected
  const hijacked = resolveActiveLabelActors([
    { event: "labeled", label: "AI task", actor: "owner-user" },
    { event: "unlabeled", label: "AI task", actor: "stranger" },
    { event: "labeled", label: "AI task", actor: "stranger" }
  ]);
  const badCheck = verifyIssueLabelActors(["AI task"], ["AI task"], "any", ["owner-user"], hijacked);
  assert.equal(badCheck.authorized, false);

  // `all` mode requires every trigger label to be applied by an allowed actor
  const mixed = resolveActiveLabelActors([
    { event: "labeled", label: "AI task", actor: "owner-user" },
    { event: "labeled", label: "approved", actor: "stranger" }
  ]);
  assert.equal(
    verifyIssueLabelActors(["AI task", "approved"], ["AI task", "approved"], "all", ["owner-user"], mixed).authorized,
    false
  );

  // Missing event history fails closed when allowedLabelActors is configured
  assert.equal(
    verifyIssueLabelActors(["AI task"], ["AI task"], "any", ["owner-user"], new Map()).authorized,
    false
  );
});

test("syncGithubIssues and testRule only import issues whose trigger label was applied by an allowed actor", async () => {
  const h = createTestHarness();
  try {
    const config: GithubIssuesPluginConfig = {
      pollIntervalMinutes: 5,
      rules: [
        {
          id: "rule-guarded",
          enabled: true,
          repo: "acme/app",
          labels: ["AI task"],
          labelMatchMode: "any",
          allowedLabelActors: ["@owner-user"],
          projectId: "proj-1",
          workDir: "",
          form: "single",
          agentId: "coder",
          coordinatorAgentId: "",
          memberAgentIds: [],
          autoStart: true,
          humanAcceptance: false
        }
      ]
    };

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("/repos/acme/app/issues/101/events")) {
        // Issue authored by contributor, labeled by owner-user -> ALLOWED
        return new Response(JSON.stringify([
          { event: "labeled", label: { name: "AI task" }, actor: { login: "owner-user" } }
        ]), { status: 200 });
      }
      if (url.includes("/repos/acme/app/issues/102/events")) {
        // Issue labeled by untrusted contributor -> BLOCKED
        return new Response(JSON.stringify([
          { event: "labeled", label: { name: "AI task" }, actor: { login: "other-person" } }
        ]), { status: 200 });
      }
      if (url.includes("/repos/acme/app/issues/103/events")) {
        // Events API fails -> FAIL-CLOSED BLOCKED
        return new Response("Internal error", { status: 500 });
      }
      if (url.includes("/repos/acme/app/issues")) {
        return new Response(JSON.stringify([
          { number: 101, title: "Contributor request approved by owner", body: "Please fix", html_url: "https://github.com/acme/app/issues/101", labels: [{ name: "AI task" }], user: { login: "contributor" } },
          { number: 102, title: "Self-labeled by someone else", body: "Unauthorized", html_url: "https://github.com/acme/app/issues/102", labels: [{ name: "AI task" }], user: { login: "other-person" } },
          { number: 103, title: "Events unavailable", body: "Fail closed", html_url: "https://github.com/acme/app/issues/103", labels: [{ name: "AI task" }], user: { login: "contributor" } }
        ]), { status: 200 });
      }
      return new Response("Not found", { status: 404 });
    };

    const deps = {
      settings: h.settings,
      sessions: h.sessions,
      plans: h.plans,
      client: { fetchImpl: mockFetch },
      getExistingByExternalId: (id: string) => h.durableStore.kanban.getTaskByExternalId(id),
      hasProject: (id: string) => id === "proj-1",
      readConfig: () => config,
      readToken: () => "ghp_test_token",
      dataDir: path.join(h.root, "plugin-data")
    };

    const preview = await handleGithubIssuesPluginAction("testRule", config.rules[0], deps);
    assert.equal(preview.ok, true);
    const previewData = preview.result as {
      matchedCount: number;
      unauthorizedCount: number;
      issues: Array<{ number: number; authorized: boolean; labelActors: Array<{ actor?: string }> }>;
    };
    assert.equal(previewData.matchedCount, 1);
    assert.equal(previewData.unauthorizedCount, 2);
    assert.equal(previewData.issues.find((i) => i.number === 101)?.authorized, true);
    assert.equal(previewData.issues.find((i) => i.number === 102)?.authorized, false);
    assert.equal(previewData.issues.find((i) => i.number === 102)?.labelActors[0]?.actor, "other-person");
    assert.equal(previewData.issues.find((i) => i.number === 103)?.authorized, false);

    const synced = await syncGithubIssues(deps);
    assert.equal(synced.totalCreated, 1);
    assert.equal(synced.rules[0].skippedUnauthorizedActor, 2);
    assert.ok(h.durableStore.kanban.getTaskByExternalId(buildGithubIssueExternalId("acme/app", 101)));
    assert.equal(h.durableStore.kanban.getTaskByExternalId(buildGithubIssueExternalId("acme/app", 102)), null);
    assert.equal(h.durableStore.kanban.getTaskByExternalId(buildGithubIssueExternalId("acme/app", 103)), null);
  } finally {
    h.cleanup();
  }
});

test("fetchGithubIssueLabelEvents parses gh CLI paginated output when token is absent", async () => {
  const events = await fetchGithubIssueLabelEvents("acme/app", 55, undefined, {
    execFileImpl: async (file, args) => {
      assert.equal(file, "gh");
      assert.deepEqual(args, ["api", "--paginate", "repos/acme/app/issues/55/events?per_page=100"]);
      // Simulate two concatenated pages from `gh api --paginate`
      return {
        stdout: '[{"event":"labeled","label":{"name":"AI task"},"actor":{"login":"stranger"}}][{"event":"unlabeled","label":{"name":"AI task"},"actor":{"login":"owner"}},{"event":"labeled","label":{"name":"AI task"},"actor":{"login":"owner"}}]',
        stderr: ""
      };
    }
  });
  const active = resolveActiveLabelActors(events);
  assert.equal(active.get("ai task"), "owner");
});
