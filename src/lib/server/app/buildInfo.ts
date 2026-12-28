import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

export interface ServiceBuildInfo {
  buildId: string;
  gitSha: string;
  dirty: boolean;
  builtAt: string;
  startedAt: string;
  version: string;
  sourceStale: boolean;
}

interface BuildMetadata {
  buildId: string;
  gitSha: string;
  dirty: boolean;
  builtAt: string;
  version?: string;
}

export interface ServiceBuildInfoOptions {
  root?: string;
  dev?: boolean;
  startedAt?: string;
  version?: string;
  env?: NodeJS.ProcessEnv;
}

const SOURCE_DIRS = ["src", "package", "scripts", "skills"];
const SOURCE_ROOT_FILES = ["package.json", "vite.config.ts", "svelte.config.js", "tsconfig.json"];
const processStartedAt = new Date(Date.now() - Math.round(process.uptime() * 1000)).toISOString();

function git(cwd: string, args: string[]): string | null {
  try {
    return (
      execFileSync("git", ["-C", cwd, ...args], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 5000
      }).trim() || null
    );
  } catch {
    return null;
  }
}

export function composeBuildId(gitSha: string, dirty: boolean): string {
  if (!gitSha || gitSha === "unknown") return "unknown";
  return dirty ? `${gitSha}-dirty` : gitSha;
}

function readPackageVersion(root: string): string | null {
  try {
    const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as { version?: unknown };
    return typeof pkg.version === "string" ? pkg.version : null;
  } catch {
    return null;
  }
}

function readBuildMetadata(root: string): BuildMetadata | null {
  const file = path.join(root, "build", "build-info.json");
  if (!existsSync(file)) return null;
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    const gitSha = typeof parsed.gitSha === "string" ? parsed.gitSha.trim() : "";
    const buildId = typeof parsed.buildId === "string" ? parsed.buildId.trim() : "";
    const builtAt = typeof parsed.builtAt === "string" ? parsed.builtAt.trim() : "";
    if (!gitSha || !buildId || !Number.isFinite(Date.parse(builtAt))) return null;
    return {
      buildId,
      gitSha,
      dirty: parsed.dirty === true,
      builtAt,
      version: typeof parsed.version === "string" ? parsed.version : undefined
    };
  } catch {
    return null;
  }
}

function newestSourceMtimeMs(root: string): number | null {
  let newest: number | null = null;
  const visit = (pathname: string): void => {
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
 * A build is stale when the checkout moved on after it was produced: HEAD
 * changed, or any server source file is newer than `build/build-info.json`.
 */
export function isSourceStale(root: string, metadata: Pick<BuildMetadata, "gitSha" | "builtAt">): boolean {
  if (!existsSync(path.join(root, ".git"))) return false;
  const currentHead = git(root, ["rev-parse", "HEAD"]);
  if (currentHead && metadata.gitSha !== "unknown" && currentHead !== metadata.gitSha) return true;
  const builtAtMs = Date.parse(metadata.builtAt);
  if (!Number.isFinite(builtAtMs)) return false;
  const newest = newestSourceMtimeMs(root);
  return newest !== null && newest > builtAtMs;
}

/**
 * Identity of the code this server process is running. A production build
 * reads `build/build-info.json` written by `scripts/write-build-info.mjs`;
 * the Vite dev server (`MOLIBOT_DEV_SERVICE=1`) is serving live source, so it
 * derives the revision from git and never reports stale mtimes.
 */
export function serviceBuildInfo(options: ServiceBuildInfoOptions = {}): ServiceBuildInfo {
  const env = options.env ?? process.env;
  const root = options.root ?? (env.MOLIBOT_APP_ROOT?.trim() || process.cwd());
  const startedAt = options.startedAt ?? processStartedAt;
  const dev = options.dev ?? env.MOLIBOT_DEV_SERVICE === "1";
  const version =
    options.version ?? String(env.MOLIBOT_VERSION || env.npm_package_version || readPackageVersion(root) || "0.0.0");

  const metadata = !dev ? readBuildMetadata(root) : null;
  if (metadata) {
    return {
      ...metadata,
      version: options.version ?? metadata.version ?? version,
      startedAt,
      sourceStale: isSourceStale(root, metadata)
    };
  }

  const gitSha = git(root, ["rev-parse", "HEAD"]) || "unknown";
  const dirty = gitSha !== "unknown" ? Boolean(git(root, ["status", "--porcelain", "--untracked-files=no"])) : false;
  return {
    buildId: composeBuildId(gitSha, dirty),
    gitSha,
    dirty,
    builtAt: startedAt,
    version,
    startedAt,
    sourceStale: false
  };
}
