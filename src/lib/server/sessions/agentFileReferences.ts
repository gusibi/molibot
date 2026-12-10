import { parseSessionEntries } from "$lib/server/agent/session/session.js";
import { contentText, messageContent } from "$lib/server/agent/session/metadata.js";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { isAgentWorkspace, type SessionSource } from "./agentStorage.js";
import { LEGACY_CHANNEL_ROOTS } from "$lib/server/agent/commands/taskChannels.js";
import type { AgentStoragePreparation } from "./agentStorageMigration.js";

interface CachedManifest {
  fingerprint: string;
  manifest: AgentStoragePreparation;
}

interface CachedJsonlRows {
  fingerprint: string;
  rows: Array<Record<string, unknown>>;
}

const manifestCache = new Map<string, CachedManifest>();
const runSummaryFileCache = new Map<string, CachedJsonlRows>();
const RUN_SUMMARY_CACHE_LIMIT = 128;

function fileFingerprint(filePath: string): string | null {
  try {
    const stat = statSync(filePath);
    return `${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
  } catch {
    return null;
  }
}

function readCachedManifest(manifestFile: string): AgentStoragePreparation | null {
  const fp = fileFingerprint(manifestFile);
  if (!fp) {
    manifestCache.delete(manifestFile);
    return null;
  }
  const cached = manifestCache.get(manifestFile);
  if (cached && cached.fingerprint === fp) return cached.manifest;
  const manifest = JSON.parse(readFileSync(manifestFile, "utf8")) as AgentStoragePreparation;
  manifestCache.set(manifestFile, { fingerprint: fp, manifest });
  return manifest;
}

function readCachedRunSummaryRows(filePath: string): Array<Record<string, unknown>> {
  const fp = fileFingerprint(filePath);
  if (!fp) {
    runSummaryFileCache.delete(filePath);
    return [];
  }
  const cached = runSummaryFileCache.get(filePath);
  if (cached && cached.fingerprint === fp) return cached.rows;
  const rows: Array<Record<string, unknown>> = [];
  for (const line of readFileSync(filePath, "utf8").split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line) as Record<string, unknown>;
      if (row && typeof row === "object") rows.push(row);
    } catch { /* Ignore malformed historical lines. */ }
  }
  if (runSummaryFileCache.size >= RUN_SUMMARY_CACHE_LIMIT) {
    const oldest = runSummaryFileCache.keys().next().value;
    if (oldest !== undefined) runSummaryFileCache.delete(oldest);
  }
  runSummaryFileCache.set(filePath, { fingerprint: fp, rows });
  return rows;
}

/** Historical bodies remain unchanged; only verified, published file mappings resolve. */
export function agentFileAliases(workspaceDir: string, source?: Partial<SessionSource>): Array<{ reference: string; local: string }> {
  if (!isAgentWorkspace(workspaceDir)) return [];
  const root = dirname(dirname(resolve(workspaceDir)));
  const file = join(root, "runtime", "agent-storage-migration", "manifest.json");
  const manifest = readCachedManifest(file);
  if (!manifest || manifest.phase !== "completed") return [];
  const agentId = relative(join(root, "sessions"), workspaceDir);
  const channelRootByChannel = new Map<string, string>(LEGACY_CHANNEL_ROOTS.map(channel => [channel.channel, channel.dir]));
  // Multiple historical sessions share the same (channel, botId, chatId) scope;
  // deduplicate scopes up front so alias lists stay O(files) instead of O(files * sessions).
  const uniqueScopes: Array<{ channelRoot: string; botId: string; chatId: string; chatMarker: string; botMarker: string }> = [];
  const seenScopes = new Set<string>();
  for (const item of manifest.sessions) {
    if (item.agentId !== agentId) continue;
    if (source && !Object.entries(source).every(([key, value]) => value === undefined || item.source[key as keyof SessionSource] === value)) continue;
    const channelRoot = channelRootByChannel.get(item.source.channel);
    if (!channelRoot) continue;
    const scopeKey = `${channelRoot}\0${item.source.botId}\0${item.source.chatId}`;
    if (seenScopes.has(scopeKey)) continue;
    seenScopes.add(scopeKey);
    uniqueScopes.push({
      channelRoot,
      botId: item.source.botId,
      chatId: item.source.chatId,
      chatMarker: `/${channelRoot}/bots/${item.source.botId}/${item.source.chatId}/`,
      botMarker: `/${channelRoot}/bots/${item.source.botId}/`
    });
  }
  const out: Array<{ reference: string; local: string }> = [];
  const seenPairs = new Set<string>();
  const pushUnique = (reference: string, local: string): void => {
    const key = `${reference}\0${local}`;
    if (seenPairs.has(key)) return;
    seenPairs.add(key);
    out.push({ reference, local });
  };
  for (const item of manifest.files) {
    if (!item.source || !manifest.published?.[item.target]) continue;
    const target = resolve(root, item.target);
    const local = relative(workspaceDir, target);
    if (!/^(attachments|scratch|run-details|skill-drafts)[/\\]/.test(local) || local.startsWith("..")) continue;
    const absSource = join(root, item.source);
    pushUnique(absSource, local);
    if (!uniqueScopes.length) continue;
    const normal = `/${item.source.replaceAll(sep, "/")}`;
    for (const scope of uniqueScopes) {
      const start = normal.indexOf(scope.chatMarker);
      const botStart = start >= 0 ? -1 : normal.indexOf(scope.botMarker);
      if (start < 0 && (botStart < 0 || !/^(attachments|scratch|run-details)\//.test(normal.slice(botStart + scope.botMarker.length)))) continue;
      const chatLocal = start >= 0 ? normal.slice(start + scope.chatMarker.length) : normal.slice(botStart + scope.botMarker.length);
      pushUnique(chatLocal, local);
      pushUnique(`${scope.chatId}/${chatLocal}`, local);
    }
  }
  return out;
}
/** Resolve a batch against one migration snapshot; ambiguity still requires a source. */
export function createAgentFileReferenceResolver(workspaceDir: string, source?: Partial<SessionSource>): (reference: string) => string {
  const aliases = new Map<string, Set<string>>();
  for (const item of agentFileAliases(workspaceDir, source)) {
    const paths = aliases.get(item.reference) ?? new Set<string>();
    paths.add(item.local);
    aliases.set(item.reference, paths);
  }
  return reference => {
    const matches = aliases.get(reference);
    if (matches && matches.size > 1) throw new Error("Ambiguous historical file reference; include the Session source");
    const mapped = matches?.values().next().value;
    return mapped ? resolve(workspaceDir, mapped) : isAbsolute(reference) ? resolve(reference) : resolve(workspaceDir, reference);
  };
}
export function resolveAgentFileReference(workspaceDir: string, reference: string, source?: Partial<SessionSource>): string {
  return createAgentFileReferenceResolver(workspaceDir, source)(reference);
}
export function sessionReferencesFile(workspaceDir: string, local: string, body: string, source?: Partial<SessionSource>): boolean {
  return body.includes(local) || createSessionFileReferenceMatcher(workspaceDir, body, source)(local);
}

const WORKSPACE_DIR_ANCHOR_GLOBAL = /(?:scratch|attachments|run-details|skill-drafts)[/\\]/g;
const WORKSPACE_DIR_ANCHOR = /(?:scratch|attachments|run-details|skill-drafts)[/\\]/;
const ANCHOR_BUCKET_THRESHOLD = 64;
const ANCHOR_BUCKET_SUFFIX_LEN = 3;

/**
 * Indexes workspace directory anchor offsets in a single pass over `body` so
 * checking thousands of candidate file paths against multi-megabyte session
 * transcripts stays O(|body| + |files|) instead of O(|body| * |files|), while
 * remaining byte-for-byte equivalent to `body.includes(needle)`.
 */
function createBodySubstringMatcher(body: string): (needle: string) => boolean {
  const positionsByAnchor = new Map<string, number[]>();
  for (const match of body.matchAll(WORKSPACE_DIR_ANCHOR_GLOBAL)) {
    const token = match[0];
    let positions = positionsByAnchor.get(token);
    if (!positions) {
      positions = [];
      positionsByAnchor.set(token, positions);
    }
    positions.push(match.index);
  }
  const bucketsByAnchor = new Map<string, Map<string, number[]>>();
  const getBuckets = (anchor: string, positions: number[]): Map<string, number[]> => {
    let buckets = bucketsByAnchor.get(anchor);
    if (buckets) return buckets;
    buckets = new Map<string, number[]>();
    const anchorLen = anchor.length;
    for (let i = 0; i < positions.length; i++) {
      const pos = positions[i];
      const suffix = body.slice(pos + anchorLen, pos + anchorLen + ANCHOR_BUCKET_SUFFIX_LEN);
      if (suffix.length < ANCHOR_BUCKET_SUFFIX_LEN) continue;
      let bucket = buckets.get(suffix);
      if (!bucket) {
        bucket = [];
        buckets.set(suffix, bucket);
      }
      bucket.push(pos);
    }
    bucketsByAnchor.set(anchor, buckets);
    return buckets;
  };
  return needle => {
    const match = WORKSPACE_DIR_ANCHOR.exec(needle);
    if (!match) return body.includes(needle);
    const anchor = match[0];
    const positions = positionsByAnchor.get(anchor);
    if (!positions) return false;
    const offset = match.index;
    const suffixStart = offset + anchor.length;
    const candidates = positions.length > ANCHOR_BUCKET_THRESHOLD && needle.length - suffixStart >= ANCHOR_BUCKET_SUFFIX_LEN
      ? getBuckets(anchor, positions).get(needle.slice(suffixStart, suffixStart + ANCHOR_BUCKET_SUFFIX_LEN))
      : positions;
    if (!candidates) return false;
    for (let i = 0; i < candidates.length; i++) {
      const start = candidates[i] - offset;
      if (start >= 0 && body.startsWith(needle, start)) return true;
    }
    return false;
  };
}

/** Builds migration aliases once for a file listing, retaining source-scoped visibility. */
export function createSessionFileReferenceMatcher(workspaceDir: string, body: string, source?: Partial<SessionSource>): (local: string) => boolean {
  const bodyIncludes = createBodySubstringMatcher(body);
  const referenced = new Set(agentFileAliases(workspaceDir, source).filter(item => bodyIncludes(item.reference)).map(item => item.local));
  return local => bodyIncludes(local) || referenced.has(local);
}

/** Read copied summaries through their source scope without rewriting historical bytes. */
export function readAgentRunSummaries(
  workspaceDir: string,
  source: Partial<SessionSource>,
  sessionId?: string
): Array<Record<string, unknown>> {
  const root = dirname(dirname(resolve(workspaceDir)));
  const manifestFile = join(root, "runtime", "agent-storage-migration", "manifest.json");
  const manifest = readCachedManifest(manifestFile);
  if (!manifest || manifest.phase !== "completed") return [];
  const agentId = relative(join(root, "sessions"), workspaceDir);
  const sessions = manifest.sessions.filter(item =>
    item.agentId === agentId
    && (!sessionId || item.targetId === sessionId)
    && Object.entries(source).every(([key, value]) => value === undefined || item.source[key as keyof SessionSource] === value)
  );
  if (!sessions.length) return [];
  const rows: Array<Record<string, unknown>> = [];
  for (const file of manifest.files) {
    if (!file.source || !file.target.startsWith(join("sessions", agentId, "run-history") + sep) || !file.target.endsWith("run-summaries.jsonl") || !manifest.published?.[file.target]) continue;
    const owners = sessions.filter(item => {
      const channel = LEGACY_CHANNEL_ROOTS.find(channel => channel.channel === item.source.channel);
      return channel && file.source === join(channel.dir, "bots", item.source.botId, item.source.chatId, "run-summaries.jsonl");
    });
    if (!owners.length) continue;
    const targetPath = join(root, file.target);
    if (!existsSync(targetPath)) continue;
    const ownerBySourceSessionId = new Map(owners.map(item => [item.source.sessionId, item]));
    for (const row of readCachedRunSummaryRows(targetPath)) {
      const owner = ownerBySourceSessionId.get(String(row.sessionId ?? ""));
      if (owner) rows.push({ ...row, sessionId: owner.targetId, source: owner.source });
    }
  }
  return rows;
}

/** Uses message evidence for provenance; unclassified historical attachments remain unknown. */
export function createSessionFileEvidenceMatcher(workspaceDir: string, body: string, source?: Partial<SessionSource>): (local: string) => { origin: "generated" | "uploaded" | "unknown"; createdAt: string } | null {
  const bodyIncludes = createBodySubstringMatcher(body);
  const referencesByLocal = new Map<string, Set<string>>();
  for (const item of agentFileAliases(workspaceDir, source)) {
    let refs = referencesByLocal.get(item.local);
    if (!refs) {
      refs = new Set<string>();
      referencesByLocal.set(item.local, refs);
    }
    refs.add(item.reference);
  }
  const uploadEntries: Array<{ uploads: string; timestamp: string }> = [];
  const outputEntries: Array<{ outputs: string; timestamp: string }> = [];
  for (const entry of parseSessionEntries(body)) {
    if (entry.type !== "message" || !entry.message) continue;
    const message = entry.message;
    const timestamp = entry.timestamp ?? "";
    if (message.role === "user") {
      const text = contentText(messageContent(message));
      const uploads = JSON.stringify((message as { attachments?: unknown }).attachments ?? [])
        + (text.match(/<channel_attachments>[\s\S]*?<\/channel_attachments>/)?.[0] ?? "");
      if (uploads !== "[]") uploadEntries.push({ uploads, timestamp });
    } else if (message.role === "toolResult" && !message.isError && ["write", "edit", "imageGenerate", "videoGenerate", "attach"].includes(message.toolName)) {
      outputEntries.push({ outputs: JSON.stringify(message), timestamp });
    }
  }
  const cache = new Map<string, { origin: "generated" | "uploaded" | "unknown"; createdAt: string } | null>();
  return local => {
    if (cache.has(local)) return cache.get(local)!;
    const aliasRefs = referencesByLocal.get(local);
    const references = aliasRefs ? [local, ...aliasRefs] : [local];
    // Short-circuit unreferenced workspace files via the anchor index before scanning per-turn evidence.
    if (!references.some(bodyIncludes)) {
      cache.set(local, null);
      return null;
    }
    const contains = (text: string) => references.some(reference => text.includes(reference));
    const upload = uploadEntries.find(entry => contains(entry.uploads));
    const output = upload ? undefined : outputEntries.find(entry => contains(entry.outputs));
    const result = upload
      ? { origin: "uploaded" as const, createdAt: upload.timestamp }
      : output ? { origin: "generated" as const, createdAt: output.timestamp }
      : { origin: /(^|[/\\])scratch[/\\]/.test(local) ? "generated" as const : "unknown" as const, createdAt: "" };
    cache.set(local, result);
    return result;
  };
}
