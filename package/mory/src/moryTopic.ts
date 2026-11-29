/**
 * moryTopic.ts
 *
 * Topic/Wiki page helpers and compact Memory Index generation.
 */

import type { PersistedMemoryNode } from "./moryAdapter.js";
import { normalizeMoryPath } from "./moryPath.js";
import type { CanonicalMemory, MemoryVerificationStatus } from "./morySchema.js";

export interface TopicPageInput {
  slug: string;
  title: string;
  summary: string;
  detail: string;
  domain?: string;
  links?: string[];
  confidence?: number;
  importance?: number;
  utility?: number;
  verificationStatus?: MemoryVerificationStatus;
  evidenceSummary?: string;
  source?: string;
  observedAt?: string;
}

export interface MemoryIndexEntry {
  id: string;
  path: string;
  nodeKind: "atomic" | "topic";
  memoryType: string;
  title: string;
  summary: string;
  verificationStatus: MemoryVerificationStatus;
  links: string[];
  updatedAt: string;
}

export interface MemoryIndexOptions {
  maxTopics?: number;
  maxHighlights?: number;
  maxSummaryChars?: number;
  domains?: string[];
}

export interface MemoryIndexResult {
  topics: MemoryIndexEntry[];
  highlights: MemoryIndexEntry[];
  formatted: string;
}

export function slugifyTopic(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^mory:\/\/topic\//, "")
    .replace(/[^a-z0-9\u4e00-\u9fa5._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return cleaned || "general";
}

export function buildTopicPath(slug: string): string {
  return `mory://topic/${slugifyTopic(slug)}`;
}

export function normalizeTopicLinks(links?: string[]): string[] {
  if (!Array.isArray(links) || links.length === 0) return [];
  const normalized = new Set<string>();
  for (const raw of links) {
    const trimmed = String(raw ?? "").trim();
    if (!trimmed) continue;
    normalized.add(normalizeMoryPath(trimmed));
  }
  return [...normalized];
}

export function toTopicCanonicalMemory(input: TopicPageInput): CanonicalMemory {
  const slug = slugifyTopic(input.slug);
  const path = buildTopicPath(slug);
  return {
    path,
    domain: input.domain,
    type: "topic",
    subject: slug,
    title: input.title.trim() || slug,
    value: input.summary.replace(/\s+/g, " ").trim(),
    detail: input.detail.trim(),
    nodeKind: "topic",
    links: normalizeTopicLinks(input.links),
    confidence: input.confidence ?? 0.85,
    importance: input.importance ?? 0.8,
    utility: input.utility ?? 0.85,
    updatedPolicy: "overwrite",
    verificationStatus: input.verificationStatus ?? "confirmed",
    evidenceSummary: input.evidenceSummary?.trim() || undefined,
    source: input.source,
    observedAt: input.observedAt,
  };
}

function compactText(text: string, maxChars: number): string {
  const single = text.replace(/\s+/g, " ").trim();
  if (single.length <= maxChars) return single;
  return `${single.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

function toIndexEntry(node: PersistedMemoryNode, maxSummaryChars: number): MemoryIndexEntry {
  const nodeKind = node.nodeKind ?? (node.memoryType === "topic" ? "topic" : "atomic");
  return {
    id: node.id,
    path: node.path,
    nodeKind,
    memoryType: node.memoryType,
    title: node.title?.trim() || node.subject || node.path.split("/").pop() || "memory",
    summary: compactText(node.value, maxSummaryChars),
    verificationStatus: node.verificationStatus ?? "unverified",
    links: node.links ?? [],
    updatedAt: node.updatedAt,
  };
}

function indexRank(node: PersistedMemoryNode): number {
  const verifiedBoost = node.verificationStatus === "confirmed" ? 2 : 0;
  const usageBoost = Math.log1p(node.injectionCount + node.accessCount);
  const recencyMs = Date.parse(node.updatedAt) || 0;
  return (node.importance * 3) + verifiedBoost + usageBoost + (recencyMs / 1e14);
}

/**
 * Build a compact, Claude-Code-style Memory Index:
 *   - Topic pages first (pointer + one-line summary; full detail via read_memory)
 *   - High-signal atomic highlights (excluding disputed/archived/dormant)
 */
export function buildMemoryIndex(
  nodes: PersistedMemoryNode[],
  options: MemoryIndexOptions = {}
): MemoryIndexResult {
  const maxTopics = options.maxTopics ?? 12;
  const maxHighlights = options.maxHighlights ?? 12;
  const maxSummaryChars = options.maxSummaryChars ?? 110;
  const allowedDomains = options.domains?.length ? new Set(options.domains) : null;

  const active = nodes.filter((node) => {
    if (node.archivedAt || node.lifecycleState !== "active") return false;
    if (node.conflictFlag || node.verificationStatus === "disputed") return false;
    if (allowedDomains && (!node.domain || !allowedDomains.has(node.domain))) return false;
    return true;
  });

  const sortedTopics = active
    .filter((node) => node.nodeKind === "topic" || node.memoryType === "topic")
    .sort((a, b) => indexRank(b) - indexRank(a))
    .slice(0, maxTopics)
    .map((node) => toIndexEntry(node, maxSummaryChars));

  const sortedHighlights = active
    .filter((node) => node.nodeKind !== "topic" && node.memoryType !== "topic")
    .sort((a, b) => indexRank(b) - indexRank(a))
    .slice(0, maxHighlights)
    .map((node) => toIndexEntry(node, maxSummaryChars));

  const lines: string[] = [];
  if (sortedTopics.length > 0) {
    lines.push("Topic pages (call read_memory with path to inspect full details):");
    for (const item of sortedTopics) {
      const badge = item.verificationStatus === "confirmed" ? " [verified]" : "";
      lines.push(`- ${item.path} (${item.title})${badge}: ${item.summary}`);
    }
  }
  if (sortedHighlights.length > 0) {
    lines.push("Memory highlights:");
    for (const item of sortedHighlights) {
      lines.push(`- ${item.path}: ${item.summary}`);
    }
  }

  return {
    topics: sortedTopics,
    highlights: sortedHighlights,
    formatted: lines.join("\n").trim(),
  };
}
