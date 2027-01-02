import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { AttentionItem } from "$lib/server/app/attentionPolicy.js";
import { summarizeAttentionText } from "$lib/server/app/attentionPolicy.js";
import type { EnterpriseMailMessage } from "./types.js";
import { isAttentionWorthyMail } from "./types.js";

/** Relative location of the onlinestool skill mailbox ledger inside its project. */
export const ENTERPRISE_MAIL_LEDGER_RELATIVE_PATH = path.join("data", "mail", "ledger.json");

/** The digest window is at most 24h; keep a two-day raw lookback so late reads still cover it. */
const LEDGER_LOOKBACK_MS = 48 * 60 * 60 * 1000;

export interface EnterpriseMailProjectRef {
  name: string;
  rootPath: string;
}

export interface EnterpriseMailPollInput {
  /** Absolute path to `<onlinestool project>/data/mail/ledger.json`, resolved by the caller. */
  ledgerFile?: string;
  importantSenders: readonly string[];
  keywords: readonly string[];
  maxItemsPerPoll: number;
  now?: () => Date;
}

export interface EnterpriseMailPollResult {
  items: AttentionItem[];
  error?: string;
}

/**
 * Finds the onlinestool project root without hardcoding a machine path: the
 * configured project name matches either the registered project name or its
 * directory basename (case-insensitive substring).
 */
export function resolveEnterpriseMailLedgerFile(
  projectName: string,
  projects: () => readonly EnterpriseMailProjectRef[]
): string | undefined {
  const needle = projectName.trim().toLowerCase();
  if (!needle) return undefined;
  let candidates: readonly EnterpriseMailProjectRef[] = [];
  try { candidates = projects(); } catch { return undefined; }
  const matches = candidates.filter(project =>
    project.name.toLowerCase().includes(needle) ||
    path.basename(project.rootPath).toLowerCase().includes(needle)
  );
  const ledgerFor = (project: EnterpriseMailProjectRef) => path.join(project.rootPath, ENTERPRISE_MAIL_LEDGER_RELATIVE_PATH);
  // Several projects can share the name prefix (a workspace folder and its
  // skill repo); prefer the one that actually has a mailbox ledger.
  const chosen = matches.find(project => existsSync(ledgerFor(project))) ?? matches[0];
  return chosen ? ledgerFor(chosen) : undefined;
}

interface RawLedgerMessage {
  id?: unknown;
  uid?: unknown;
  from?: unknown;
  subject?: unknown;
  date?: unknown;
  body?: unknown;
  status?: unknown;
  category?: unknown;
  reason?: unknown;
  processed_at?: unknown;
}

/**
 * Reads the onlinestool `mail_check.py` ledger (written by the project's own
 * scheduled mail-check task). The ledger is read-only here: the Mailbot poll
 * never runs `fetch`/`mark`, so it cannot race the project task's writes or
 * change its cursor.
 */
export function parseMailLedger(rawText: string): EnterpriseMailMessage[] {
  let parsed: unknown;
  try { parsed = JSON.parse(rawText); } catch { return []; }
  const root = parsed && typeof parsed === "object" ? parsed as Record<string, unknown> : {};
  const container = root.messages && typeof root.messages === "object"
    ? root.messages as Record<string, RawLedgerMessage> | RawLedgerMessage[]
    : [];
  const entries: RawLedgerMessage[] = Array.isArray(container)
    ? container
    : Object.entries(container as Record<string, RawLedgerMessage>).map(([key, value]) => (
      value && typeof value === "object" ? { id: key, ...value } : { id: key }
    ));
  return entries.flatMap((entry): EnterpriseMailMessage[] => {
    const id = typeof entry.id === "string" ? entry.id.trim() : "";
    if (!id) return [];
    const subject = typeof entry.subject === "string" ? entry.subject.trim() : "";
    return [{
      id,
      from: typeof entry.from === "string" ? entry.from.trim() : "",
      subject: subject || "(无主题)",
      ...(typeof entry.date === "string" && entry.date ? { date: entry.date } : {}),
      ...(typeof entry.body === "string" && entry.body ? { snippet: entry.body.slice(0, 400) } : {}),
      ...(typeof entry.status === "string" && entry.status ? { status: entry.status } : {}),
      ...(typeof entry.category === "string" && entry.category ? { category: entry.category } : {}),
      ...(typeof entry.reason === "string" && entry.reason ? { reason: entry.reason } : {}),
      ...(typeof entry.processed_at === "string" && entry.processed_at ? { processedAt: entry.processed_at } : {})
    }];
  });
}

function validIso(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
}

/**
 * Turns the mailbox ledger into attention items without calling a model:
 * - messages the onlinestool task already classified `important` always surface;
 * - still-pending messages surface only when sender/keyword rules match.
 * Processed `info`/`spam` messages never surface.
 */
export function pollEnterpriseMail(input: EnterpriseMailPollInput): EnterpriseMailPollResult {
  if (!input.ledgerFile) {
    return { items: [], error: "未找到 onlinestool 项目，无法读取企业邮箱台账（检查 attentionDigest.sources.enterpriseMail.projectName）" };
  }
  if (!existsSync(input.ledgerFile)) {
    return { items: [], error: "未找到企业邮箱台账 data/mail/ledger.json（确认 onlinestool 项目的邮箱巡检任务已运行过）" };
  }
  let rawText: string;
  try { rawText = readFileSync(input.ledgerFile, "utf8"); } catch {
    return { items: [], error: "企业邮箱台账读取失败" };
  }
  const now = input.now?.() ?? new Date();
  const nowIso = now.toISOString();
  const limit = Math.max(1, Math.min(50, Math.round(input.maxItemsPerPoll)));
  const items: AttentionItem[] = [];

  for (const message of parseMailLedger(rawText)) {
    const processed = message.status === "processed";
    if (processed && message.category !== "important") continue;
    if (!processed && !isAttentionWorthyMail(message, input.importantSenders, input.keywords)) continue;

    const at = processed
      ? validIso(message.processedAt) ?? validIso(message.date) ?? nowIso
      : validIso(message.date) ?? nowIso;
    const atMs = Date.parse(at);
    if (atMs < now.getTime() - LEDGER_LOOKBACK_MS || atMs > now.getTime() + 5 * 60 * 1000) continue;

    const snippet = summarizeAttentionText(message.snippet ?? "", 120);
    const detail = processed ? (message.reason ?? snippet) : snippet;
    items.push({
      source: "mail",
      sourceKey: `mail:${message.id}`,
      title: summarizeAttentionText(`邮件 · ${message.subject}`, 80),
      summary: `${message.from}${detail ? ` · ${detail}` : ""}`.slice(0, 180),
      severity: "warn",
      at,
      refId: message.id
    });
  }

  items.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return { items: items.slice(0, limit) };
}
