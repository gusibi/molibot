import fs from "node:fs";
import path from "node:path";
import { getPluginConfigStore } from "$lib/server/plugins/contract/configStore.js";
import { pluginDataDir } from "$lib/server/plugins/contract/paths.js";
import { getProjectStore } from "$lib/server/projects/store.js";
import { getDurableExecutionStore } from "$lib/server/agent/durable/store.js";
import { PlanService } from "$lib/server/agent/plans/service.js";
import { submitTriggeredKanbanTask } from "$lib/server/app/kanbanTrigger.js";
import type { SessionStore } from "$lib/server/sessions/store.js";
import type { RuntimeSettings } from "$lib/server/settings/schema.js";
import type { KanbanMemberSnapshot } from "$lib/server/agent/durable/types.js";
import {
  checkGithubAuth,
  fetchGithubIssueLabelEvents,
  fetchOpenGithubIssues,
  type GithubClientDeps
} from "$lib/server/plugins/githubIssues/client.js";
import {
  buildGithubIssueExternalId,
  GITHUB_ISSUES_PLUGIN_ID,
  GITHUB_ISSUES_SCHEMA_VERSION,
  GITHUB_ISSUES_SOURCE_TYPE,
  issueMatchesRuleLabels,
  isValidGithubRepo,
  normalizeGithubIssueRule,
  normalizeGithubIssuesConfig,
  resolveActiveLabelActors,
  verifyIssueLabelActors,
  type GithubIssueRecord,
  type GithubIssuesPluginConfig,
  type GithubIssueWatchRule,
  type GithubRuleSyncSummary,
  type GithubSyncState
} from "$lib/server/plugins/githubIssues/types.js";

const MAX_ISSUE_BODY_CHARS = 12_000;
const SYNC_STATE_FILENAME = "sync-state.json";

export interface GithubIssuesServiceDeps {
  settings: RuntimeSettings;
  sessions: SessionStore;
  plans?: PlanService;
  client?: GithubClientDeps;
  getExistingByExternalId?: (externalId: string) => { executionId: string } | null;
  listProjects?: () => Array<{ id: string; name: string }>;
  hasProject?: (projectId: string) => boolean;
  readConfig?: () => GithubIssuesPluginConfig;
  readToken?: () => string | undefined;
  dataDir?: string;
  now?: () => Date;
}

export function isGithubIssuesPluginEnabled(settings?: RuntimeSettings): boolean {
  return settings?.plugins?.entries?.[GITHUB_ISSUES_PLUGIN_ID]?.enabled === true;
}

export function readGithubIssuesConfig(): GithubIssuesPluginConfig {
  const store = getPluginConfigStore();
  const res = store.readConfig(GITHUB_ISSUES_PLUGIN_ID, GITHUB_ISSUES_SCHEMA_VERSION);
  if (res.status !== "ok") return normalizeGithubIssuesConfig({});
  return normalizeGithubIssuesConfig(res.values);
}

export function readGithubIssuesToken(): string | undefined {
  const secrets = getPluginConfigStore().readSecretValues(GITHUB_ISSUES_PLUGIN_ID);
  const token = secrets.githubToken?.trim();
  return token || undefined;
}

function resolveSyncStatePath(overrideDataDir?: string): string | null {
  const dir = overrideDataDir ?? pluginDataDir(GITHUB_ISSUES_PLUGIN_ID);
  if (!dir) return null;
  return path.join(dir, SYNC_STATE_FILENAME);
}

export function readGithubSyncState(overrideDataDir?: string): GithubSyncState | null {
  const filePath = resolveSyncStatePath(overrideDataDir);
  if (!filePath || !fs.existsSync(filePath)) return null;
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as GithubSyncState;
    if (!parsed || typeof parsed !== "object") return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeGithubSyncState(state: GithubSyncState, overrideDataDir?: string): void {
  const filePath = resolveSyncStatePath(overrideDataDir);
  if (!filePath) return;
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  } catch { /* best-effort state persistence */ }
}

export function buildGithubIssueTaskTitle(repo: string, issue: GithubIssueRecord): string {
  return `[${repo.trim()}#${issue.number}] ${issue.title.trim()}`;
}

export function buildGithubIssueTaskGoal(repo: string, issue: GithubIssueRecord): string {
  const lines = [
    `GitHub Issue: ${repo.trim()}#${issue.number}`,
    `Title: ${issue.title.trim()}`,
    `URL: ${issue.url}`
  ];
  if (issue.labels.length > 0) lines.push(`Labels: ${issue.labels.join(", ")}`);
  if (issue.author) lines.push(`Author: @${issue.author}`);
  const body = issue.body.trim();
  if (body) {
    const truncated = body.length > MAX_ISSUE_BODY_CHARS
      ? `${body.slice(0, MAX_ISSUE_BODY_CHARS)}\n\n[...truncated]`
      : body;
    lines.push("", "Issue Description:", truncated);
  }
  return lines.join("\n");
}

function resolveRuleExecutionTarget(
  rule: GithubIssueWatchRule,
  settings: RuntimeSettings,
  hasProject: (projectId: string) => boolean
): {
  form: "single" | "team";
  agentId?: string;
  coordinatorAgentId?: string;
  members?: KanbanMemberSnapshot[];
  projectId?: string;
  workDir?: string;
} {
  const projectId = rule.projectId.trim();
  const workDir = rule.workDir.trim();
  if (projectId && !hasProject(projectId)) {
    throw new Error(`Project "${projectId}" does not exist.`);
  }
  if (!projectId && !workDir) {
    throw new Error(`Rule "${rule.id}" (${rule.repo}) must bind a Project or working directory.`);
  }

  const enabledAgents = new Map(
    (settings.agents ?? [])
      .filter((agent) => agent.enabled)
      .map((agent) => [agent.id, agent])
  );

  if (rule.form === "team") {
    const coordinatorId = rule.coordinatorAgentId.trim();
    if (!coordinatorId || !enabledAgents.has(coordinatorId)) {
      throw new Error(`Rule "${rule.id}" coordinator agent "${coordinatorId || "(empty)"}" is missing or disabled.`);
    }
    const memberIds = Array.from(new Set([coordinatorId, ...rule.memberAgentIds.map((id) => id.trim()).filter(Boolean)]));
    const members: KanbanMemberSnapshot[] = [];
    for (const memberId of memberIds) {
      const agent = enabledAgents.get(memberId);
      if (!agent) {
        throw new Error(`Rule "${rule.id}" team member "${memberId}" is missing or disabled.`);
      }
      members.push({
        agentId: agent.id,
        name: agent.name || agent.id,
        ...(agent.description ? { role: agent.description } : {})
      });
    }
    if (members.length < 2) {
      throw new Error(`Rule "${rule.id}" team mode requires at least 2 members.`);
    }
    return {
      form: "team",
      coordinatorAgentId: coordinatorId,
      members,
      ...(projectId ? { projectId } : {}),
      ...(workDir ? { workDir } : {})
    };
  }

  const fallbackAgentId = settings.defaultAgentId?.trim() || Array.from(enabledAgents.keys())[0] || "";
  const agentId = rule.agentId.trim() || fallbackAgentId;
  if (!agentId || !enabledAgents.has(agentId)) {
    throw new Error(`Rule "${rule.id}" executor agent "${agentId || "(empty)"}" is missing or disabled.`);
  }
  return {
    form: "single",
    agentId,
    ...(projectId ? { projectId } : {}),
    ...(workDir ? { workDir } : {})
  };
}

/**
 * Runs one poll cycle across all enabled GitHub Issue watch rules and submits
 * matching issues into the shared Kanban task creation pipeline (idempotent by
 * `github:<owner>/<repo>#<number>`).
 */
export async function syncGithubIssues(deps: GithubIssuesServiceDeps): Promise<GithubSyncState> {
  const now = (deps.now ?? (() => new Date()))();
  const config = (deps.readConfig ?? readGithubIssuesConfig)();
  const token = (deps.readToken ?? readGithubIssuesToken)();
  const hasProject = deps.hasProject ?? ((id: string) => Boolean(getProjectStore().get(id)));
  const enabledRules = config.rules.filter((rule) => rule.enabled);

  let authMethod: "token" | "gh-cli" | "none" = token ? "token" : "none";
  let totalCreated = 0;
  let totalSkipped = 0;
  const ruleSummaries: GithubRuleSyncSummary[] = [];

  const lookupExisting = deps.getExistingByExternalId
    ?? ((id: string) => getDurableExecutionStore().kanban.getTaskByExternalId(id));

  for (const rule of enabledRules) {
    const summary: GithubRuleSyncSummary = {
      ruleId: rule.id,
      repo: rule.repo,
      scanned: 0,
      matched: 0,
      created: 0,
      skippedExisting: 0,
      skippedUnauthorizedActor: 0
    };

    try {
      if (!isValidGithubRepo(rule.repo)) {
        throw new Error(`Invalid repository "${rule.repo}". Expected "owner/repo".`);
      }
      if (rule.labels.length === 0) {
        throw new Error(`Rule "${rule.id}" has no trigger labels configured.`);
      }
      const target = resolveRuleExecutionTarget(rule, deps.settings, hasProject);
      const fetched = await fetchOpenGithubIssues(rule.repo, token, deps.client);
      authMethod = fetched.authMethod;
      summary.scanned = fetched.issues.length;

      for (const issue of fetched.issues) {
        if (!issueMatchesRuleLabels(issue.labels, rule.labels, rule.labelMatchMode)) continue;

        const externalId = buildGithubIssueExternalId(rule.repo, issue.number);
        if (lookupExisting(externalId)) {
          summary.matched += 1;
          summary.skippedExisting += 1;
          totalSkipped += 1;
          continue;
        }

        if (rule.allowedLabelActors.length > 0) {
          let authorized = false;
          try {
            const events = await fetchGithubIssueLabelEvents(rule.repo, issue.number, token, deps.client);
            const activeActors = resolveActiveLabelActors(events);
            const check = verifyIssueLabelActors(
              issue.labels,
              rule.labels,
              rule.labelMatchMode,
              rule.allowedLabelActors,
              activeActors
            );
            authorized = check.authorized;
          } catch {
            // Fail-closed: if we cannot verify who applied the label, refuse to trigger.
            authorized = false;
          }
          if (!authorized) {
            summary.skippedUnauthorizedActor += 1;
            continue;
          }
        }

        summary.matched += 1;

        const submitted = submitTriggeredKanbanTask({
          ownerId: "owner",
          botId: "default",
          form: target.form,
          title: buildGithubIssueTaskTitle(rule.repo, issue),
          goal: buildGithubIssueTaskGoal(rule.repo, issue),
          ...(target.agentId ? { agentId: target.agentId } : {}),
          ...(target.coordinatorAgentId ? { coordinatorAgentId: target.coordinatorAgentId } : {}),
          ...(target.members ? { members: target.members } : {}),
          ...(target.projectId ? { projectId: target.projectId } : {}),
          ...(target.workDir ? { workDir: target.workDir } : {}),
          approvalPolicy: "suspend",
          humanAcceptance: rule.humanAcceptance,
          autoStart: rule.autoStart,
          sourceType: GITHUB_ISSUES_SOURCE_TYPE,
          externalId,
          sourceUrl: issue.url
        }, {
          sessions: deps.sessions,
          plans: deps.plans,
          hasProject,
          getExistingByExternalId: lookupExisting
        });

        if (submitted.created) {
          summary.created += 1;
          totalCreated += 1;
        } else {
          summary.skippedExisting += 1;
          totalSkipped += 1;
        }
      }
    } catch (error) {
      summary.error = error instanceof Error ? error.message : String(error);
    }

    ruleSummaries.push(summary);
  }

  const state: GithubSyncState = {
    lastSyncAt: now.toISOString(),
    authMethod,
    totalCreated,
    totalSkipped,
    rules: ruleSummaries
  };
  writeGithubSyncState(state, deps.dataDir);
  return state;
}

export interface GithubPluginActionResult {
  ok: boolean;
  result?: unknown;
  error?: string;
}

/**
 * Host-side handler for `github-issues` custom settings UI actions.
 */
export async function handleGithubIssuesPluginAction(
  action: string,
  input: unknown,
  deps: GithubIssuesServiceDeps
): Promise<GithubPluginActionResult> {
  const token = (deps.readToken ?? readGithubIssuesToken)();

  if (action === "getOptions") {
    const listProjects = deps.listProjects ?? (() => getProjectStore().list());
    const projects = listProjects().map((project) => ({
      id: project.id,
      name: project.name
    }));
    const agents = (deps.settings.agents ?? [])
      .filter((agent) => agent.enabled)
      .map((agent) => ({
        id: agent.id,
        name: agent.name || agent.id,
        description: agent.description || ""
      }));
    const syncState = readGithubSyncState(deps.dataDir);
    return {
      ok: true,
      result: {
        projects,
        agents,
        defaultAgentId: deps.settings.defaultAgentId || agents[0]?.id || "",
        syncState
      }
    };
  }

  if (action === "checkAuth") {
    const auth = await checkGithubAuth(token, deps.client);
    return { ok: true, result: auth };
  }

  if (action === "testRule") {
    const rule = normalizeGithubIssueRule(input, 0);
    if (!isValidGithubRepo(rule.repo)) {
      return { ok: false, error: `Invalid repository "${rule.repo}". Expected "owner/repo".` };
    }
    if (rule.labels.length === 0) {
      return { ok: false, error: "Please configure at least one trigger label before testing." };
    }
    try {
      const fetched = await fetchOpenGithubIssues(rule.repo, token, deps.client);
      const lookup = deps.getExistingByExternalId ?? ((id: string) => getDurableExecutionStore().kanban.getTaskByExternalId(id));
      const labelMatched = fetched.issues.filter((issue) =>
        issueMatchesRuleLabels(issue.labels, rule.labels, rule.labelMatchMode)
      );

      const previewItems: Array<{
        number: number;
        title: string;
        url: string;
        labels: string[];
        alreadyImported: boolean;
        executionId?: string;
        authorized: boolean;
        labelActors: Array<{ label: string; actor?: string; authorized: boolean }>;
      }> = [];

      let authorizedCount = 0;
      let unauthorizedCount = 0;

      for (const issue of labelMatched.slice(0, 20)) {
        const externalId = buildGithubIssueExternalId(rule.repo, issue.number);
        const existing = lookup(externalId);
        let authorized = true;
        let labelActors: Array<{ label: string; actor?: string; authorized: boolean }> = [];

        if (rule.allowedLabelActors.length > 0) {
          try {
            const events = await fetchGithubIssueLabelEvents(rule.repo, issue.number, token, deps.client);
            const activeActors = resolveActiveLabelActors(events);
            const check = verifyIssueLabelActors(
              issue.labels,
              rule.labels,
              rule.labelMatchMode,
              rule.allowedLabelActors,
              activeActors
            );
            authorized = check.authorized;
            labelActors = check.matchedLabelActors;
          } catch {
            authorized = false;
            labelActors = [];
          }
        }

        if (authorized) authorizedCount += 1;
        else unauthorizedCount += 1;

        previewItems.push({
          number: issue.number,
          title: issue.title,
          url: issue.url,
          labels: issue.labels,
          alreadyImported: Boolean(existing),
          ...(existing ? { executionId: existing.executionId } : {}),
          authorized,
          labelActors
        });
      }

      return {
        ok: true,
        result: {
          authMethod: fetched.authMethod,
          scanned: fetched.issues.length,
          matchedCount: authorizedCount,
          unauthorizedCount,
          issues: previewItems
        }
      };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  if (action === "syncNow") {
    if (!isGithubIssuesPluginEnabled(deps.settings)) {
      return { ok: false, error: 'Plugin "github-issues" is disabled. Enable it before syncing.' };
    }
    const state = await syncGithubIssues(deps);
    return { ok: true, result: state };
  }

  return { ok: false, error: `Unknown github-issues action "${action}".` };
}
