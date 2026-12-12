import fs from "node:fs";
import path from "node:path";
import { storagePaths } from "$lib/server/infra/db/storage.js";
import { ensureGlobalProfileDefaults, getGlobalProfileDir } from "./profiles.js";

/**
 * The owner's display name lives in USER.md so it stays owner-readable and the
 * Agent can read the same file. Settings writes the marker block below, which
 * makes extraction deterministic. Older files that only carry a labelled line
 * (`- 昵称: …`, onboarding's `Preferred name: …`) still parse, but the block wins
 * whenever it exists — including when it is empty, so clearing the field in
 * Settings cannot resurrect a stale hand-written line.
 */
export const OWNER_PROFILE_BLOCK_START = "<!-- molibot:owner-profile:start -->";
export const OWNER_PROFILE_BLOCK_END = "<!-- molibot:owner-profile:end -->";

const OWNER_PROFILE_BLOCK = /<!-- molibot:owner-profile:start -->[\s\S]*?<!-- molibot:owner-profile:end -->/;

const OWNER_NAME_LABELS = new Set([
  "称呼",
  "昵称",
  "名字",
  "姓名",
  "preferred name",
  "display name",
  "nickname",
  "name",
  "call me"
]);

const EMPTY_VALUES = /^(?:not\s+specified|unknown|n\/?a|none|未填写|未设置|未命名|暂无|保密|待填写)$/i;

const WRAPPING_MARKS = /^[\s`*_"'“”‘’「」『』]+|[\s`*_"'“”‘’「」『』]+$/g;

export function ownerProfilePath(dataDir = storagePaths.dataDir): string {
  return path.join(getGlobalProfileDir(dataDir), "USER.md");
}

function normalizeLabel(raw: string): string {
  return raw
    .replace(/\*\*|__/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Keeps the stored value a single clean line so it cannot break the block or invent structure. */
export function normalizeOwnerDisplayName(raw: string): string {
  const value = String(raw ?? "")
    .replace(/[\r\n]+/g, " ")
    .replace(/<!--|-->/g, "")
    .replace(/\s+/g, " ")
    .replace(WRAPPING_MARKS, "")
    .trim();
  if (!value || EMPTY_VALUES.test(value)) return "";
  return value.slice(0, 40);
}

function labeledName(content: string): string | null {
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine
      .trim()
      .replace(/^(?:[-*+]|\d+[.)])\s+/, "")
      .replace(/^#{1,6}\s+/, "");
    const match = line.match(/^(?:\*\*|__)?(.{1,24}?)(?:\*\*|__)?\s*[:：]\s*(.+)$/);
    if (!match) continue;
    if (!OWNER_NAME_LABELS.has(normalizeLabel(match[1]))) continue;
    const name = normalizeOwnerDisplayName(match[2]);
    if (name) return name;
  }
  return null;
}

/** Returns the owner's display name from USER.md content, or null when unlabeled. */
export function parseOwnerDisplayName(content: string): string | null {
  const block = content.match(OWNER_PROFILE_BLOCK)?.[0];
  // The structured block is authoritative: empty means the owner cleared it.
  if (block !== undefined) return labeledName(block);
  return labeledName(content);
}

/** Inserts or replaces the structured block without touching the owner's prose or metadata. */
export function upsertOwnerProfileBlock(content: string, name: string): string {
  const block = [
    OWNER_PROFILE_BLOCK_START,
    `- 称呼：${normalizeOwnerDisplayName(name)}`,
    OWNER_PROFILE_BLOCK_END
  ].join("\n");
  if (OWNER_PROFILE_BLOCK.test(content)) return content.replace(OWNER_PROFILE_BLOCK, block);

  const lines = content.split(/\r?\n/);
  let insertAt = 0;
  if (lines[0]?.trim() === "---") {
    const frontmatterEnd = lines.findIndex((line, index) => index > 0 && line.trim() === "---");
    if (frontmatterEnd >= 0) insertAt = frontmatterEnd + 1;
  }
  const heading = lines.findIndex((line, index) => index >= insertAt && /^#\s+/.test(line));
  if (heading >= 0) insertAt = heading + 1;
  lines.splice(insertAt, 0, "", block);
  return lines.join("\n");
}

export function readOwnerDisplayName(dataDir = storagePaths.dataDir): string | null {
  try {
    return parseOwnerDisplayName(fs.readFileSync(ownerProfilePath(dataDir), "utf8"));
  } catch {
    return null;
  }
}

/** Writes the name into USER.md through the structured block and returns what was stored. */
export function writeOwnerDisplayName(name: string, dataDir = storagePaths.dataDir): string {
  ensureGlobalProfileDefaults(dataDir);
  const file = ownerProfilePath(dataDir);
  const current = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const next = upsertOwnerProfileBlock(current, name);
  fs.writeFileSync(file, next.endsWith("\n") ? next : `${next}\n`, "utf8");
  return parseOwnerDisplayName(next) ?? "";
}
