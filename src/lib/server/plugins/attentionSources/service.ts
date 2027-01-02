import type { AttentionItem } from "$lib/server/app/attentionPolicy.js";
import type { RuntimeSettings } from "$lib/server/settings/schema.js";
import { getProjectStore } from "$lib/server/projects/store.js";
import {
  pollEnterpriseMail,
  resolveEnterpriseMailLedgerFile,
  type EnterpriseMailProjectRef
} from "./enterpriseMail.js";
import { pollGithubActions, type GithubActionsDeps } from "./githubActions.js";
import { loadAttentionSourceState, saveAttentionSourceState } from "./state.js";

export interface AttentionSourcesDeps {
  github?: GithubActionsDeps;
  /** Project registry lookup used to resolve the onlinestool mailbox ledger. */
  projects?: () => readonly EnterpriseMailProjectRef[];
  stateFile?: string;
  now?: () => Date;
}

export interface AttentionSourcesSyncResult {
  items: AttentionItem[];
  errors: string[];
}

export async function syncAttentionSources(
  settings: RuntimeSettings,
  deps: AttentionSourcesDeps = {}
): Promise<AttentionSourcesSyncResult> {
  const config = settings.attentionDigest;
  if (!config.enabled) return { items: [], errors: [] };
  const now = deps.now?.() ?? new Date();
  const state = loadAttentionSourceState(deps.stateFile);
  const items: AttentionItem[] = [];
  const errors: string[] = [];

  if (config.sources.githubActions.enabled && config.sources.githubActions.repos.length > 0) {
    const result = await pollGithubActions({
      repos: config.sources.githubActions.repos,
      onlyFailures: config.sources.githubActions.onlyFailures,
      state,
      deps: deps.github,
      now: () => now
    });
    items.push(...result.items);
    errors.push(...result.errors);
  }

  if (config.sources.enterpriseMail.enabled) {
    // Reading the onlinestool mailbox ledger is local and side-effect free, so
    // every poll gets fresh important-mail classification from the project task.
    const ledgerFile = resolveEnterpriseMailLedgerFile(
      config.sources.enterpriseMail.projectName,
      deps.projects ?? (() => getProjectStore().list())
    );
    const result = pollEnterpriseMail({
      ledgerFile,
      importantSenders: config.sources.enterpriseMail.importantSenders,
      keywords: config.sources.enterpriseMail.keywords,
      maxItemsPerPoll: config.sources.enterpriseMail.maxItemsPerPoll,
      now: () => now
    });
    items.push(...result.items);
    if (result.error) {
      const lastAt = state.enterpriseMail.lastErrorAt ? Date.parse(state.enterpriseMail.lastErrorAt) : NaN;
      const repeated = result.error === state.enterpriseMail.lastError &&
        Number.isFinite(lastAt) && now.getTime() - lastAt < 24 * 60 * 60 * 1000;
      if (!repeated) {
        errors.push(result.error);
        state.enterpriseMail.lastErrorAt = now.toISOString();
        state.enterpriseMail.lastError = result.error;
      }
    } else {
      delete state.enterpriseMail.lastErrorAt;
      delete state.enterpriseMail.lastError;
    }
  }

  const seen = new Set(state.recentSignals.map(signal => signal.sourceKey));
  for (const item of items) {
    if (seen.has(item.sourceKey)) continue;
    seen.add(item.sourceKey);
    state.recentSignals.push({ sourceKey: item.sourceKey, at: item.at || now.toISOString(), item });
  }
  saveAttentionSourceState(state, now, deps.stateFile);
  return { items, errors };
}

/** Signals retained from recent polls, used by handover reads to flush deferred digests. */
export function getRecentAttentionSignals(stateFile?: string): AttentionItem[] {
  return loadAttentionSourceState(stateFile).recentSignals.map(signal => signal.item);
}
