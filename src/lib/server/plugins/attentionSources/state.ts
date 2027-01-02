import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { storagePaths } from "$lib/server/infra/db/storage.js";
import { emptyAttentionSourceState, type AttentionSourceState } from "./types.js";

const STATE_FILENAME = "attention-sources.json";
const RECENT_SIGNAL_TTL_MS = 24 * 60 * 60 * 1000;

export function attentionSourceStateFile(): string {
  return path.join(storagePaths.pluginsDataDir, STATE_FILENAME);
}

export function loadAttentionSourceState(stateFile = attentionSourceStateFile()): AttentionSourceState {
  const base = emptyAttentionSourceState();
  if (!existsSync(stateFile)) return base;
  try {
    const parsed = JSON.parse(readFileSync(stateFile, "utf8")) as Partial<AttentionSourceState>;
    return {
      githubActions: {
        lastRunIdByRepo: parsed.githubActions?.lastRunIdByRepo && typeof parsed.githubActions.lastRunIdByRepo === "object"
          ? parsed.githubActions.lastRunIdByRepo
          : {}
      },
      enterpriseMail: {
        ...(typeof parsed.enterpriseMail?.lastErrorAt === "string" ? { lastErrorAt: parsed.enterpriseMail.lastErrorAt } : {}),
        ...(typeof parsed.enterpriseMail?.lastError === "string" ? { lastError: parsed.enterpriseMail.lastError } : {})
      },
      recentSignals: Array.isArray(parsed.recentSignals) ? parsed.recentSignals : []
    };
  } catch {
    return base;
  }
}

export function saveAttentionSourceState(
  state: AttentionSourceState,
  now = new Date(),
  stateFile = attentionSourceStateFile()
): void {
  mkdirSync(path.dirname(stateFile), { recursive: true });
  const cutoff = now.getTime() - RECENT_SIGNAL_TTL_MS;
  const pruned: AttentionSourceState = {
    ...state,
    recentSignals: state.recentSignals
      .filter(signal => Date.parse(signal.at) >= cutoff)
      .slice(-200)
  };
  writeFileSync(stateFile, `${JSON.stringify(pruned, null, 2)}\n`, "utf8");
}
