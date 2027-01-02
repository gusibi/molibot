/**
 * Shared shape of the daily attention-digest settings, consumed by both the
 * runtime settings schema and the Desktop settings page.
 */
export interface AttentionDigestSourcesConfig {
  githubActions: {
    enabled: boolean;
    /** "owner/repo" identifiers to watch for workflow runs. */
    repos: string[];
    pollIntervalMinutes: number;
    onlyFailures: boolean;
  };
  enterpriseMail: {
    /** Read-only digest source over the onlinestool project's mailbox ledger. */
    enabled: boolean;
    /** Registered project (name or directory basename substring) that owns the onlinestool skill. */
    projectName: string;
    pollIntervalMinutes: number;
    /** Exact addresses or @domain suffixes that always count as attention-worthy. */
    importantSenders: string[];
    /** Subject/body keywords that mark an unclassified message as attention-worthy. */
    keywords: string[];
    maxItemsPerPoll: number;
  };
}

export interface AttentionDigestConfig {
  /** Filter scheduled-task results and roll attention-worthy items into one daily digest. */
  enabled: boolean;
  /** Include finished scheduled/system task outcomes in the digest. */
  includeTaskResults: boolean;
  /** Quiet window in the configured timezone, local hours [start, end); start === end disables it. */
  quietHoursStart: number;
  quietHoursEnd: number;
  /** Maximum conditional attention deliveries per local day (PRD §5.3 default: 2). */
  maxConditionalPerDay: number;
  /** Minimum hours between deliveries for the same attention source (PRD §5.3 default: 24). */
  sourceCooldownHours: number;
  sources: AttentionDigestSourcesConfig;
}
