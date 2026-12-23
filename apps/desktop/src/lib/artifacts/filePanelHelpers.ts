import type { DesktopSessionFile } from "@molibot/desktop-contract";

export type SessionFileCategory = "all" | "web" | "image" | "doc" | "code" | "media";

const WEB_EXTS = new Set(["html", "htm", "svg"]);
const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "avif", "heic", "heif", "ico"]);
const MEDIA_EXTS = new Set(["mp4", "webm", "mov", "m4v", "mkv", "mp3", "wav", "m4a", "ogg", "opus", "flac", "aac"]);
const DOC_EXTS = new Set(["md", "markdown", "mdx", "pdf", "doc", "docx", "ppt", "pptx", "xls", "xlsx", "csv", "tsv", "txt", "rtf"]);
const THUMBNAIL_EXTS = new Set(["png", "jpg", "jpeg", "gif", "webp", "avif", "svg"]);

/** Above this threshold (5 MB) we skip inline list thumbnails to keep scrolling 60fps. */
const MAX_THUMBNAIL_BYTES = 5 * 1024 * 1024;

function extOf(name: string): string {
  const clean = name.split(/[?#]/)[0] ?? "";
  const dot = clean.lastIndexOf(".");
  return dot > 0 ? clean.slice(dot + 1).toLowerCase() : "";
}

/** Maps a session file into a human-friendly category for badges and dynamic filters. */
export function classifySessionFileCategory(
  file: Pick<DesktopSessionFile, "original" | "mediaType" | "mimeType">
): Exclude<SessionFileCategory, "all"> {
  const ext = extOf(file.original);
  if (WEB_EXTS.has(ext) || file.mimeType === "text/html" || file.mimeType === "image/svg+xml") {
    return "web";
  }
  if (file.mediaType === "image" || IMAGE_EXTS.has(ext) || file.mimeType?.startsWith("image/")) {
    return "image";
  }
  if (
    file.mediaType === "video" ||
    file.mediaType === "audio" ||
    MEDIA_EXTS.has(ext) ||
    file.mimeType?.startsWith("video/") ||
    file.mimeType?.startsWith("audio/")
  ) {
    return "media";
  }
  if (DOC_EXTS.has(ext) || file.mimeType === "application/pdf") {
    return "doc";
  }
  return "code";
}

/**
 * Only shows category filter pills when the list has enough files (> 5) AND
 * only includes categories that actually have at least one file.
 */
export function availableSessionCategories(
  files: readonly Pick<DesktopSessionFile, "original" | "mediaType" | "mimeType">[]
): SessionFileCategory[] {
  if (files.length <= 5) return [];
  const present = new Set<Exclude<SessionFileCategory, "all">>();
  for (const file of files) {
    present.add(classifySessionFileCategory(file));
  }
  if (present.size <= 1) return [];
  const ordered: Exclude<SessionFileCategory, "all">[] = ["web", "image", "doc", "code", "media"];
  return ["all", ...ordered.filter((cat) => present.has(cat))];
}

/** Filters session files by category and filename query, newest first. */
export function filterSessionFiles(
  files: readonly DesktopSessionFile[],
  category: SessionFileCategory,
  query: string
): DesktopSessionFile[] {
  const needle = query.trim().toLowerCase();
  const matched = files.filter((file) => {
    if (category !== "all" && classifySessionFileCategory(file) !== category) {
      return false;
    }
    if (needle && !file.original.toLowerCase().includes(needle)) {
      return false;
    }
    return true;
  });
  return matched.sort((a, b) => {
    const ta = Date.parse(a.createdAt || "") || 0;
    const tb = Date.parse(b.createdAt || "") || 0;
    return tb - ta;
  });
}

/** True when a session file can safely render an inline 28x28 list thumbnail. */
export function isImageThumbnailCandidate(
  file: Pick<DesktopSessionFile, "original" | "mediaType" | "mimeType" | "size">
): boolean {
  if (file.size > MAX_THUMBNAIL_BYTES) return false;
  const ext = extOf(file.original);
  return (
    file.mediaType === "image" ||
    THUMBNAIL_EXTS.has(ext) ||
    Boolean(file.mimeType?.startsWith("image/"))
  );
}

/**
 * Splits Git working-tree entries into files touched by this session vs
 * unrelated repository changes so historical dirty files never drown out what
 * the agent just edited.
 */
export function splitProjectGitEntries<T extends { path: string }>(
  entries: readonly T[],
  writtenPaths: ReadonlySet<string>
): { sessionEntries: T[]; otherEntries: T[] } {
  const sessionEntries: T[] = [];
  const otherEntries: T[] = [];
  for (const entry of entries) {
    if (writtenPaths.has(entry.path)) {
      sessionEntries.push(entry);
    } else {
      otherEntries.push(entry);
    }
  }
  return { sessionEntries, otherEntries };
}
