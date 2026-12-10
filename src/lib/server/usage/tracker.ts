import { addImageCost, type ImageCostTotals } from "$lib/shared/usageCosts";
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import path from "node:path";
import { storagePaths } from "$lib/server/infra/db/storage.js";

export interface AiUsageRecord {
  ts: string;
  channel: string;
  botId: string;
  agentId?: string;
  roomId?: string;
  provider: string;
  model: string;
  api: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  totalTokens: number;
  appId?: string;
  capability?: "text" | "transcription" | "image";
  estimatedCostUsd?: number;
  requestId?: string;
  status?: "success" | "error";
  durationMs?: number;
  audioSeconds?: number;
  errorCode?: string;
  /**
   * Owning conversation id (the `s-…` session the desktop UI knows) for calls
   * made inside a chat session; absent for non-session AI calls (Mini Apps,
   * assistant helpers). The session-dimension breakdown groups on this.
   */
  sessionId?: string;
}

export interface UsageTotals extends ImageCostTotals {
  requests: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  totalTokens: number;
}

interface BucketSummary {
  bucket: string;
  startDate?: string;
  endDate?: string;
  totals: UsageTotals;
  models: ModelUsageSummary[];
  bots: BotUsageSummary[];
}

interface ModelUsageSummary extends UsageTotals {
  provider: string;
  model: string;
  api: string;
}

interface WindowSummary {
  startDate: string;
  endDate: string;
  totals: UsageTotals;
  models: ModelUsageSummary[];
  bots: BotUsageSummary[];
}

interface BotUsageSummary extends UsageTotals {
  botId: string;
}

export interface UsageStatsResponse {
  timezone: string;
  generatedAt: string;
  records: AiUsageRecord[];
  totals: UsageTotals;
  windows: {
    today: WindowSummary;
    yesterday: WindowSummary;
    last7Days: WindowSummary;
    last30Days: WindowSummary;
  };
  breakdowns: {
    daily: BucketSummary[];
    weekly: BucketSummary[];
    monthly: BucketSummary[];
  };
}

export interface MiniAppUsageSummary {
  appId: string;
  requests: number;
  successes: number;
  failures: number;
  textRequests: number;
  transcriptionRequests: number;
  totalTokens: number;
  audioSeconds: number;
  durationMs: number;
}

/**
 * Cumulative usage attributed to one session: every ledger record carrying
 * that session id, summed per token kind. `coverageStart` is the earliest
 * included record's timestamp (null with no records) — the explicit boundary
 * of what the ledger can prove for sessions that predate per-session
 * attribution.
 */
export interface SessionUsageSummary extends UsageTotals {
  coverageStart: string | null;
}

function emptyTotals(): UsageTotals {
  return {
    requests: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    totalTokens: 0
  };
}

function addTotals(target: UsageTotals, record: Pick<AiUsageRecord, "inputTokens" | "outputTokens" | "cacheReadTokens" | "cacheWriteTokens" | "totalTokens" | "capability" | "estimatedCostUsd">): void {
  target.requests += 1;
  target.inputTokens += record.inputTokens;
  target.outputTokens += record.outputTokens;
  target.cacheReadTokens += record.cacheReadTokens;
  target.cacheWriteTokens += record.cacheWriteTokens;
  target.totalTokens += record.totalTokens;
  addImageCost(target, record);
}

function toInt(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
}

function localDateParts(date: Date, timeZone: string): { year: number; month: number; day: number } {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });
  const parts = fmt.formatToParts(date);
  const year = Number(parts.find((part) => part.type === "year")?.value ?? "0");
  const month = Number(parts.find((part) => part.type === "month")?.value ?? "0");
  const day = Number(parts.find((part) => part.type === "day")?.value ?? "0");
  return { year, month, day };
}

function dateKeyFromParts(parts: { year: number; month: number; day: number }): string {
  return `${String(parts.year).padStart(4, "0")}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

function localDateKey(date: Date, timeZone: string): string {
  return dateKeyFromParts(localDateParts(date, timeZone));
}

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [year, month, day] = dateKey.split("-").map((value) => Number(value));
  const shifted = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return shifted.toISOString().slice(0, 10);
}

function buildDateRange(endDate: string, days: number): string[] {
  const out: string[] = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    out.push(shiftDateKey(endDate, -i));
  }
  return out;
}

function isoWeekStart(dateKey: string): string {
  const [year, month, day] = dateKey.split("-").map((value) => Number(value));
  const current = new Date(Date.UTC(year, month - 1, day));
  const weekday = current.getUTCDay();
  const diff = weekday === 0 ? -6 : 1 - weekday;
  current.setUTCDate(current.getUTCDate() + diff);
  return current.toISOString().slice(0, 10);
}

function monthKey(dateKey: string): string {
  return dateKey.slice(0, 7);
}

function summarizeRecords(records: AiUsageRecord[]): { totals: UsageTotals; models: ModelUsageSummary[]; bots: BotUsageSummary[] } {
  const totals = emptyTotals();
  const modelMap = new Map<string, ModelUsageSummary>();
  const botMap = new Map<string, BotUsageSummary>();

  for (const record of records) {
    addTotals(totals, record);
    const key = `${record.provider}::${record.model}::${record.api}`;
    let row = modelMap.get(key);
    if (!row) {
      row = {
        provider: record.provider,
        model: record.model,
        api: record.api,
        ...emptyTotals()
      };
      modelMap.set(key, row);
    }
    addTotals(row, record);

    const normalizedBotId = String(record.botId ?? "").trim() || "unknown";
    let botRow = botMap.get(normalizedBotId);
    if (!botRow) {
      botRow = {
        botId: normalizedBotId,
        ...emptyTotals()
      };
      botMap.set(normalizedBotId, botRow);
    }
    addTotals(botRow, record);
  }

  const models = Array.from(modelMap.values()).sort((a, b) => {
    if (b.totalTokens !== a.totalTokens) return b.totalTokens - a.totalTokens;
    return `${a.provider}/${a.model}`.localeCompare(`${b.provider}/${b.model}`);
  });

  const bots = Array.from(botMap.values()).sort((a, b) => {
    if (b.totalTokens !== a.totalTokens) return b.totalTokens - a.totalTokens;
    return a.botId.localeCompare(b.botId);
  });

  return { totals, models, bots };
}

function bucketize(
  records: AiUsageRecord[],
  keys: string[],
  getBucket: (record: AiUsageRecord) => string,
  meta?: (bucket: string) => { startDate?: string; endDate?: string }
): BucketSummary[] {
  const grouped = new Map<string, AiUsageRecord[]>();
  for (const key of keys) {
    grouped.set(key, []);
  }
  for (const record of records) {
    const bucket = getBucket(record);
    if (!grouped.has(bucket)) grouped.set(bucket, []);
    grouped.get(bucket)?.push(record);
  }

  return Array.from(grouped.entries()).map(([bucket, bucketRecords]) => {
    const summary = summarizeRecords(bucketRecords);
    const info = meta ? meta(bucket) : {};
    return {
      bucket,
      startDate: info.startDate,
      endDate: info.endDate,
      totals: summary.totals,
      models: summary.models,
      bots: summary.bots
    };
  });
}

export class AiUsageTracker {
  private readonly usageDir: string;
  private readonly usageFile: string;
  private ledgerFingerprint = "";
  private ledgerCache: AiUsageRecord[] = [];
  private ledgerSessionUsage = new Map<string, SessionUsageSummary>();
  private receiptFileSize = -1;
  private readonly receipts = new Map<string, string>();

  private receiptKey(record: AiUsageRecord): string {
    return JSON.stringify([record.channel, record.botId, record.agentId, record.roomId, record.sessionId, record.requestId]);
  }

  private receiptFact(record: AiUsageRecord): string {
    const { ts: _ts, ...fact } = record;
    return JSON.stringify(Object.entries(fact).sort(([a], [b]) => a.localeCompare(b)));
  }

  private refreshReceipts(): void {
    const size = existsSync(this.usageFile) ? statSync(this.usageFile).size : 0;
    if (size === this.receiptFileSize) return;
    let raw = "";
    if (this.receiptFileSize > 0 && size > this.receiptFileSize) {
      const deltaBytes = size - this.receiptFileSize;
      const buf = Buffer.allocUnsafe(deltaBytes);
      const fd = openSync(this.usageFile, "r");
      let bytesRead = 0;
      try {
        while (bytesRead < deltaBytes) {
          const n = readSync(fd, buf, bytesRead, deltaBytes - bytesRead, this.receiptFileSize + bytesRead);
          if (n <= 0) break;
          bytesRead += n;
        }
      } finally {
        closeSync(fd);
      }
      raw = buf.subarray(0, bytesRead).toString("utf8");
    } else {
      this.receipts.clear();
      raw = size ? readFileSync(this.usageFile, "utf8") : "";
    }
    for (const line of raw.split("\n")) {
      if (!line.trim()) continue;
      let record: AiUsageRecord;
      try { record = JSON.parse(line); } catch { continue; }
      if (!record.requestId) continue;
      const key = this.receiptKey(record);
      const fact = this.receiptFact(record);
      const existing = this.receipts.get(key);
      if (existing !== undefined && existing !== fact) throw new Error("Usage receipt has conflicting committed facts.");
      this.receipts.set(key, fact);
    }
    this.receiptFileSize = size;
  }

  constructor(private readonly options: { usageDir?: string; imageUsageSource?: () => AiUsageRecord[] } = {}) {
    this.usageDir = options.usageDir ?? path.join(storagePaths.dataDir, "usage");
    this.usageFile = path.join(this.usageDir, "ai-usage.jsonl");
  }

  record(input: {
    channel: string;
    botId?: string;
    agentId?: string;
    roomId?: string;
    provider: string;
    model: string;
    api?: string;
    inputTokens?: number;
    outputTokens?: number;
    cacheReadTokens?: number;
    cacheWriteTokens?: number;
    totalTokens?: number;
    appId?: string;
    capability?: "text" | "transcription" | "image";
    estimatedCostUsd?: number;
    status?: "success" | "error";
    durationMs?: number;
    audioSeconds?: number;
    errorCode?: string;
    sessionId?: string;
    requestId?: string;
  }): void {
    const record: AiUsageRecord = {
      ts: new Date().toISOString(),
      ...(input.requestId ? { requestId: input.requestId } : {}),
      channel: String(input.channel ?? "").trim() || "unknown",
      botId: String(input.botId ?? "").trim() || "unknown",
      ...(input.agentId ? { agentId: input.agentId } : {}),
      ...(input.roomId ? { roomId: input.roomId } : {}),
      provider: String(input.provider ?? "").trim() || "unknown",
      model: String(input.model ?? "").trim() || "unknown",
      api: String(input.api ?? "").trim() || "unknown",
      inputTokens: toInt(input.inputTokens),
      outputTokens: toInt(input.outputTokens),
      cacheReadTokens: toInt(input.cacheReadTokens),
      cacheWriteTokens: toInt(input.cacheWriteTokens),
      totalTokens: toInt(input.totalTokens),
      ...(input.appId ? { appId: String(input.appId).trim() } : {}),
      ...(input.capability ? { capability: input.capability } : {}),
      ...(typeof input.estimatedCostUsd === "number" && Number.isFinite(input.estimatedCostUsd) && input.estimatedCostUsd >= 0 ? { estimatedCostUsd: input.estimatedCostUsd } : {}),
      ...(input.status ? { status: input.status } : {}),
      ...(input.durationMs !== undefined ? { durationMs: toInt(input.durationMs) } : {}),
      ...(input.audioSeconds !== undefined ? { audioSeconds: Math.max(0, Number(input.audioSeconds) || 0) } : {}),
      ...(input.errorCode ? { errorCode: String(input.errorCode).trim() } : {}),
      ...(String(input.sessionId ?? "").trim() ? { sessionId: String(input.sessionId).trim() } : {})
    };

    if (record.totalTokens === 0) {
      record.totalTokens =
        record.inputTokens +
        record.outputTokens +
        record.cacheReadTokens +
        record.cacheWriteTokens;
    }

    if (record.requestId) {
      this.refreshReceipts();
      const existing = this.receipts.get(this.receiptKey(record));
      if (existing !== undefined) {
        if (existing !== this.receiptFact(record)) throw new Error("Usage receipt has conflicting committed facts.");
        return;
      }
    }
    mkdirSync(this.usageDir, { recursive: true });
    appendFileSync(this.usageFile, `${JSON.stringify(record)}\n`, "utf8");
    const nextStat = statSync(this.usageFile);
    if (record.requestId) {
      this.receipts.set(this.receiptKey(record), this.receiptFact(record));
      this.receiptFileSize = nextStat.size;
    }
    if (this.ledgerFingerprint) {
      this.ledgerCache.push(record);
      this.accumulateSessionUsage(this.ledgerSessionUsage, record);
      this.ledgerFingerprint = `${nextStat.ino}:${nextStat.size}:${nextStat.mtimeMs}:${nextStat.ctimeMs}`;
    }
  }

  private accumulateSessionUsage(index: Map<string, SessionUsageSummary>, record: AiUsageRecord): void {
    const sid = String(record.sessionId ?? "").trim();
    if (!sid) return;
    let entry = index.get(sid);
    if (!entry) {
      entry = { ...emptyTotals(), coverageStart: record.ts };
      index.set(sid, entry);
    } else if (entry.coverageStart === null || record.ts < entry.coverageStart) {
      entry.coverageStart = record.ts;
    }
    addTotals(entry, record);
  }

  private ensureLedgerCache(): void {
    const stat = existsSync(this.usageFile) ? statSync(this.usageFile) : null;
    const fingerprint = stat ? `${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}` : "missing";
    if (fingerprint !== this.ledgerFingerprint) {
      this.ledgerCache = this.readLedger();
      const index = new Map<string, SessionUsageSummary>();
      for (const record of this.ledgerCache) {
        this.accumulateSessionUsage(index, record);
      }
      this.ledgerSessionUsage = index;
      this.ledgerFingerprint = fingerprint;
    }
  }

  list(): AiUsageRecord[] {
    this.ensureLedgerCache();
    // Image accounting is live; callers receive owned rows rather than the cached ledger.
    return [...this.ledgerCache, ...(this.options.imageUsageSource?.() ?? [])]
      .map(record => ({ ...record })).sort((a, b) => a.ts.localeCompare(b.ts));
  }

  private readLedger(): AiUsageRecord[] {
    const raw = existsSync(this.usageFile) ? readFileSync(this.usageFile, "utf8") : "";
    const rows = raw
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);

    const out: AiUsageRecord[] = [];
    for (const line of rows) {
      try {
        const parsed = JSON.parse(line) as Partial<AiUsageRecord>;
        if (!parsed.ts || !parsed.provider || !parsed.model) continue;
        out.push({
          ts: String(parsed.ts),
          ...(parsed.requestId ? { requestId: String(parsed.requestId) } : {}),
          ...(parsed.agentId ? { agentId: String(parsed.agentId) } : {}),
          ...(parsed.roomId ? { roomId: String(parsed.roomId) } : {}),
          channel: String(parsed.channel ?? "unknown"),
          botId: String((parsed as { botId?: string }).botId ?? "unknown"),
          provider: String(parsed.provider),
          model: String(parsed.model),
          api: String(parsed.api ?? "unknown"),
          ...(typeof parsed.estimatedCostUsd === "number" && Number.isFinite(parsed.estimatedCostUsd) && parsed.estimatedCostUsd >= 0 ? { estimatedCostUsd: parsed.estimatedCostUsd } : {}),
          inputTokens: toInt(parsed.inputTokens),
          outputTokens: toInt(parsed.outputTokens),
          cacheReadTokens: toInt(parsed.cacheReadTokens),
          cacheWriteTokens: toInt(parsed.cacheWriteTokens),
          totalTokens: toInt(parsed.totalTokens),
          ...((parsed as { appId?: unknown }).appId ? { appId: String((parsed as { appId?: unknown }).appId) } : {}),
          ...((parsed as { capability?: unknown }).capability === "text" || (parsed as { capability?: unknown }).capability === "transcription" || (parsed as { capability?: unknown }).capability === "image"
            ? { capability: (parsed as { capability: "text" | "transcription" | "image" }).capability }
            : {}),
          ...((parsed as { status?: unknown }).status === "success" || (parsed as { status?: unknown }).status === "error"
            ? { status: (parsed as { status: "success" | "error" }).status }
            : {}),
          ...((parsed as { durationMs?: unknown }).durationMs !== undefined ? { durationMs: toInt((parsed as { durationMs?: unknown }).durationMs) } : {}),
          ...((parsed as { audioSeconds?: unknown }).audioSeconds !== undefined ? { audioSeconds: Math.max(0, Number((parsed as { audioSeconds?: unknown }).audioSeconds) || 0) } : {}),
          ...((parsed as { errorCode?: unknown }).errorCode ? { errorCode: String((parsed as { errorCode?: unknown }).errorCode) } : {}),
          ...((parsed as { sessionId?: unknown }).sessionId ? { sessionId: String((parsed as { sessionId?: unknown }).sessionId) } : {})
        });
      } catch {
        // ignore malformed lines
      }
    }
    return out;
  }

  getStats(timeZone: string): UsageStatsResponse {
    const records = this.list();
    const enriched = records.map((record) => ({
      ...record,
      localDate: localDateKey(new Date(record.ts), timeZone)
    }));

    const today = localDateKey(new Date(), timeZone);
    const yesterday = shiftDateKey(today, -1);
    const last7Keys = buildDateRange(today, 7);
    const last30Keys = buildDateRange(today, 30);

    const allSummary = summarizeRecords(records);

    const byDate = (keys: string[]): AiUsageRecord[] => {
      const allowed = new Set(keys);
      return enriched.filter((record) => allowed.has(record.localDate)).map(({ localDate: _localDate, ...record }) => record);
    };

    const todaySummary = summarizeRecords(byDate([today]));
    const yesterdaySummary = summarizeRecords(byDate([yesterday]));
    const last7Summary = summarizeRecords(byDate(last7Keys));
    const last30Summary = summarizeRecords(byDate(last30Keys));

    const daily = bucketize(records, last30Keys, (record) => localDateKey(new Date(record.ts), timeZone));

    const weekKeys = Array.from(new Set(last30Keys.map((key) => isoWeekStart(key))));
    const weekly = bucketize(
      records.filter((record) => last30Keys.includes(localDateKey(new Date(record.ts), timeZone))),
      weekKeys,
      (record) => isoWeekStart(localDateKey(new Date(record.ts), timeZone)),
      (bucket) => ({ startDate: bucket, endDate: shiftDateKey(bucket, 6) })
    );

    const monthKeys = Array.from(new Set(last30Keys.map((key) => monthKey(key))));
    const monthly = bucketize(
      records.filter((record) => last30Keys.includes(localDateKey(new Date(record.ts), timeZone))),
      monthKeys,
      (record) => monthKey(localDateKey(new Date(record.ts), timeZone))
    );

    return {
      timezone: timeZone,
      generatedAt: new Date().toISOString(),
      records: byDate(last30Keys),
      totals: allSummary.totals,
      windows: {
        today: {
          startDate: today,
          endDate: today,
          totals: todaySummary.totals,
          models: todaySummary.models,
          bots: todaySummary.bots
        },
        yesterday: {
          startDate: yesterday,
          endDate: yesterday,
          totals: yesterdaySummary.totals,
          models: yesterdaySummary.models,
          bots: yesterdaySummary.bots
        },
        last7Days: {
          startDate: last7Keys[0],
          endDate: last7Keys[last7Keys.length - 1],
          totals: last7Summary.totals,
          models: last7Summary.models,
          bots: last7Summary.bots
        },
        last30Days: {
          startDate: last30Keys[0],
          endDate: last30Keys[last30Keys.length - 1],
          totals: last30Summary.totals,
          models: last30Summary.models,
          bots: last30Summary.bots
        }
      },
      breakdowns: {
        daily,
        weekly,
        monthly
      }
    };
  }

  /**
   * Sums every record attributed to `sessionId`. Zero-token error records only
   * bump `requests`; records without the session id (Mini Apps, assistant
   * helpers) never match, so cross-session leakage is impossible by construction.
   */
  getSessionUsage(sessionId: string): SessionUsageSummary {
    const wanted = String(sessionId ?? "").trim();
    const totals = emptyTotals();
    if (!wanted) return { ...totals, coverageStart: null };
    this.ensureLedgerCache();
    const cached = this.ledgerSessionUsage.get(wanted);
    let coverageStart: string | null = cached?.coverageStart ?? null;
    if (cached) {
      const { coverageStart: _ignored, ...cachedTotals } = cached;
      Object.assign(totals, cachedTotals);
    }
    for (const record of this.options.imageUsageSource?.() ?? []) {
      if (record.sessionId !== wanted) continue;
      addTotals(totals, record);
      if (coverageStart === null || record.ts < coverageStart) coverageStart = record.ts;
    }
    return { ...totals, coverageStart };
  }

  getMiniAppUsageLast30Days(timeZone: string): MiniAppUsageSummary[] {
    const allowedDates = new Set(buildDateRange(localDateKey(new Date(), timeZone), 30));
    const grouped = new Map<string, MiniAppUsageSummary>();
    for (const record of this.list()) {
      if (record.channel !== "miniapp" || !allowedDates.has(localDateKey(new Date(record.ts), timeZone))) continue;
      const appId = record.appId?.trim() || "unknown";
      let row = grouped.get(appId);
      if (!row) {
        row = { appId, requests: 0, successes: 0, failures: 0, textRequests: 0, transcriptionRequests: 0, totalTokens: 0, audioSeconds: 0, durationMs: 0 };
        grouped.set(appId, row);
      }
      row.requests += 1;
      if (record.status === "error") row.failures += 1;
      else row.successes += 1;
      if (record.capability === "transcription") row.transcriptionRequests += 1;
      else row.textRequests += 1;
      row.totalTokens += record.totalTokens;
      row.audioSeconds += record.audioSeconds ?? 0;
      row.durationMs += record.durationMs ?? 0;
    }
    return [...grouped.values()].sort((a, b) => b.requests - a.requests || a.appId.localeCompare(b.appId));
  }
}
