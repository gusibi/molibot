import { execFileSync } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import path from "node:path";

/**
 * Build identity shared by the root build (`scripts/write-build-info.mjs`),
 * the Desktop UI build (`apps/desktop/vite.config.ts`) and the running-build
 * check (`scripts/check-service-build.mjs`). The server reports the same
 * identity from `/health` (see `src/lib/server/app/buildInfo.ts`).
 *
 * `buildId` is the commit plus a `-dirty` suffix when any tracked file has
 * uncommitted changes, so two artifacts built from the same checkout compare
 * equal and a rebuild after edits compares different.
 */

/** Source trees whose contents feed the server build (used for freshness checks). */
export const SOURCE_DIRS = ["src", "package", "scripts", "skills"];
export const SOURCE_ROOT_FILES = ["package.json", "vite.config.ts", "svelte.config.js", "tsconfig.json"];

function git(cwd, args) {
  try {
    return execFileSync("git", ["-C", cwd, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 5000
    }).trim();
  } catch {
    return null;
  }
}

export function composeBuildId(gitSha, dirty) {
  if (!gitSha || gitSha === "unknown") return "unknown";
  return dirty ? `${gitSha}-dirty` : gitSha;
}

/**
 * @param {string} cwd workspace root
 * @returns {{ gitSha: string, dirty: boolean, buildId: string }}
 */
export function readSourceRevision(cwd) {
  const gitSha = git(cwd, ["rev-parse", "HEAD"]) || "unknown";
  if (gitSha === "unknown") return { gitSha, dirty: false, buildId: "unknown" };
  const dirty = Boolean(git(cwd, ["status", "--porcelain", "--untracked-files=no"]));
  return { gitSha, dirty, buildId: composeBuildId(gitSha, dirty) };
}

/** Newest mtime across the server source trees, or null when none exist. */
export function newestSourceMtimeMs(root) {
  let newest = null;
  const visit = (pathname) => {
    let stats;
    try {
      stats = statSync(pathname);
    } catch {
      return;
    }
    if (stats.isDirectory()) {
      for (const entry of readdirSync(pathname)) visit(path.join(pathname, entry));
      return;
    }
    if (newest === null || stats.mtimeMs > newest) newest = stats.mtimeMs;
  };
  for (const dir of SOURCE_DIRS) visit(path.join(root, dir));
  for (const file of SOURCE_ROOT_FILES) visit(path.join(root, file));
  return newest;
}

/**
 * Compares the running service's `/health` identity with the checkout the
 * caller is looking at. Returns every reason the running build is stale so the
 * script can explain the mismatch instead of only printing a boolean.
 *
 * @param {{
 *   health: { buildId?: string, gitSha?: string, builtAt?: string | null, sourceStale?: boolean },
 *   source: { gitSha: string, buildId: string },
 *   newestSourceMtimeMs: number | null
 * }} input
 */
export function compareRunningBuild({ health, source, newestSourceMtimeMs: newest }) {
  const issues = [];
  if (!health.buildId && !health.gitSha) {
    issues.push("service does not report a build identity (older build); restart it");
  }
  if (health.sourceStale === true) {
    issues.push("service reports its source is newer than its running build");
  }
  if (source.gitSha !== "unknown" && health.gitSha && health.gitSha !== source.gitSha) {
    issues.push(`git HEAD is ${source.gitSha} but the running build is ${health.gitSha}`);
  }
  if (source.buildId !== "unknown" && health.buildId && health.buildId !== source.buildId) {
    issues.push(`workspace build is ${source.buildId} but the running build is ${health.buildId}`);
  }
  if (newest !== null && health.builtAt) {
    const builtAtMs = Date.parse(health.builtAt);
    if (Number.isFinite(builtAtMs) && newest > builtAtMs) {
      issues.push("server source files were modified after the running build was built");
    }
  }
  return { fresh: issues.length === 0, issues };
}
