export interface AttentionSourceState {
  githubActions: {
    /** Last seen run id per "owner/repo". */
    lastRunIdByRepo: Record<string, number>;
  };
  enterpriseMail: {
    /** Last ledger read error; repeated identical errors are reported once per 24h. */
    lastErrorAt?: string;
    lastError?: string;
  };
  /** Recent signals retained for the active digest window (≤24h). */
  recentSignals: Array<{
    sourceKey: string;
    at: string;
    item: import("$lib/server/app/attentionPolicy.js").AttentionItem;
  }>;
}

export function emptyAttentionSourceState(): AttentionSourceState {
  return {
    githubActions: { lastRunIdByRepo: {} },
    enterpriseMail: {},
    recentSignals: []
  };
}

export interface GithubActionsRun {
  id: number;
  name: string;
  conclusion: string | null;
  status: string;
  createdAt: string;
  htmlUrl: string;
  headBranch?: string;
  event?: string;
}

/** One message as recorded by the onlinestool `mail_check.py` ledger. */
export interface EnterpriseMailMessage {
  id: string;
  from: string;
  subject: string;
  date?: string;
  snippet?: string;
  /** `pending` until the project mail-check task classifies it. */
  status?: string;
  /** `important` | `info` | `spam` once processed. */
  category?: string;
  reason?: string;
  processedAt?: string;
}

export type EnterpriseMailState = AttentionSourceState["enterpriseMail"];

/** Deterministic salience rule for unread mail: important sender or keyword hit. */
export function isAttentionWorthyMail(
  message: EnterpriseMailMessage,
  importantSenders: readonly string[],
  keywords: readonly string[]
): boolean {
  const sender = message.from.trim().toLowerCase();
  for (const entry of importantSenders) {
    const normalized = entry.trim().toLowerCase();
    if (!normalized) continue;
    if (normalized.startsWith("@")) {
      if (sender.endsWith(normalized)) return true;
    } else if (sender === normalized || sender.includes(`<${normalized}>`)) {
      return true;
    }
  }
  const haystack = `${message.subject} ${message.snippet ?? ""}`.toLowerCase();
  return keywords.some(keyword => keyword.trim() && haystack.includes(keyword.trim().toLowerCase()));
}
