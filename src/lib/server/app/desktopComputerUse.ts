import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import type { McpServerConfig, RuntimeSettings } from "$lib/server/settings/schema";
import type { McpServerStatus } from "$lib/server/agent/tools/mcp";
import { installLcuAutoStop } from "../../../../scripts/runtime/install-lcu-auto-stop.mjs";
import type {
  ComputerUseConsentMode,
  ComputerUsePermissionId,
  ComputerUsePrerequisite,
  ComputerUseProviderId,
  ComputerUseProviderView,
  DesktopComputerUseSummary
} from "$lib/shared/desktop";

const execFileAsync = promisify(execFile);

export const COMPUTER_USE_MCP_IDS: Record<ComputerUseProviderId, string> = {
  lcu: "computer-use-lcu",
  "dsh-cua": "computer-use-dsh",
  "cua-driver": "computer-use-cua"
};

export const LCU_DOCS_URL = "https://github.com/amontlabs/lcu";
export const LCU_CHATGPT_DOWNLOAD_URL = "https://chatgpt.com/download/";
export const DSH_CUA_DOCS_URL = "https://github.com/deepseek-ai/deepseek-harness/tree/master/packages/computer-use";
export const DSH_HELPER_APP_NAME = "DSH Computer Use.app";
export const CUA_DRIVER_DOCS_URL = "https://github.com/trycua/cua";
export const CUA_DRIVER_QUICKSTART_URL = "https://cua.ai/docs/cua-driver/quickstart";
export const CUA_HELPER_APP_NAME = "CuaDriver.app";

const CUA_DRIVER_RELEASE_REPO = "trycua/cua";
const CUA_DRIVER_RELEASE_TAG_PREFIX = "cua-driver-rs-v";
// Mirrors .github/release-state/cua-driver-rs-withdrawn-versions in trycua/cua.
const CUA_DRIVER_WITHDRAWN_VERSIONS = new Set(["0.28.3"]);

const MACOS_PERMISSION_URLS: Record<ComputerUsePermissionId, string> = {
  accessibility: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
  "screen-recording": "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture"
};

export interface ComputerUseEnv {
  platform: NodeJS.Platform;
  arch: string;
  homeDir: string;
  dataDir: string;
  pathEnv?: string;
  exec?: (
    file: string,
    args: string[],
    options?: { cwd?: string; timeoutMs?: number; env?: NodeJS.ProcessEnv }
  ) => Promise<{ stdout: string; stderr: string; exitCode: number }>;
  fetchImpl?: typeof fetch;
}

export function defaultComputerUseEnv(dataDir: string): ComputerUseEnv {
  return {
    platform: process.platform,
    arch: process.arch,
    homeDir: homedir(),
    dataDir,
    pathEnv: process.env.PATH
  };
}

async function runExec(
  env: ComputerUseEnv,
  file: string,
  args: string[],
  options: { cwd?: string; timeoutMs?: number; env?: NodeJS.ProcessEnv } = {}
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  if (env.exec) return env.exec(file, args, options);
  try {
    const result = await execFileAsync(file, args, {
      cwd: options.cwd,
      timeout: options.timeoutMs ?? 60_000,
      maxBuffer: 8 * 1024 * 1024,
      env: options.env ?? process.env
    });
    return {
      stdout: String(result.stdout ?? ""),
      stderr: String(result.stderr ?? ""),
      exitCode: 0
    };
  } catch (cause) {
    const err = cause as { stdout?: string; stderr?: string; code?: number | string; message?: string };
    return {
      stdout: String(err.stdout ?? ""),
      stderr: String(err.stderr ?? err.message ?? ""),
      exitCode: typeof err.code === "number" ? err.code : 1
    };
  }
}

export function redactCommandPath(fullPath: string, homeDir: string, dataDir: string): string {
  const normalized = fullPath.trim();
  if (!normalized) return "";
  const normalizedData = resolve(dataDir);
  if (normalized.startsWith(normalizedData)) {
    return `<managed>${normalized.slice(normalizedData.length)}`;
  }
  const normalizedHome = resolve(homeDir);
  if (normalized.startsWith(normalizedHome)) {
    return `~${normalized.slice(normalizedHome.length)}`;
  }
  return normalized;
}

export function parseSemverTuple(raw: string): { core: [number, number, number]; prerelease: string } | null {
  const cleaned = String(raw ?? "").trim().replace(/^v/i, "");
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/.exec(cleaned);
  if (!match) return null;
  return {
    core: [Number(match[1]), Number(match[2]), Number(match[3])],
    prerelease: match[4] ?? ""
  };
}

export function isNewerVersion(installed: string, latest: string): boolean {
  const current = parseSemverTuple(installed);
  const candidate = parseSemverTuple(latest);
  if (!current || !candidate) return false;
  for (let i = 0; i < 3; i += 1) {
    if (candidate.core[i] !== current.core[i]) {
      return candidate.core[i] > current.core[i];
    }
  }
  if (current.prerelease === candidate.prerelease) return false;
  // A release without prerelease tag is newer than a prerelease of the same core version.
  if (!candidate.prerelease && current.prerelease) return true;
  if (candidate.prerelease && !current.prerelease) return false;
  return candidate.prerelease.localeCompare(current.prerelease, undefined, { numeric: true }) > 0;
}

export function parseLcuVersionOutput(output: string): string {
  const match = /\blcu\s+v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/i.exec(output);
  return match?.[1] ?? "";
}

export function parseDshVersionOutput(output: string): string {
  const match = /\b(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\b/.exec(output);
  return match?.[1] ?? "";
}

function lcuTargetForPlatform(platform: NodeJS.Platform, arch: string): string | null {
  if (platform === "darwin" && arch === "arm64") return "darwin-arm64";
  if (platform === "linux" && arch === "arm64") return "linux-arm64";
  if (platform === "linux" && arch === "x64") return "linux-x64";
  return null;
}

function findExecutableOnPath(binary: string, pathEnv?: string, platform: NodeJS.Platform = process.platform): string | null {
  const sep = platform === "win32" ? ";" : ":";
  const dirs = (pathEnv ?? "").split(sep).filter(Boolean);
  const candidates = platform === "win32" ? [`${binary}.cmd`, `${binary}.exe`, binary] : [binary];
  for (const dir of dirs) {
    for (const name of candidates) {
      const full = join(dir, name);
      if (existsSync(full)) return full;
    }
  }
  return null;
}

export function managedDshPaths(dataDir: string, platform: NodeJS.Platform): {
  rootDir: string;
  homeDir: string;
  binPath: string;
  packageJsonPath: string;
} {
  const rootDir = resolve(dataDir, "tooling", "computer-use", "dsh");
  const homeDir = resolve(dataDir, "tooling", "computer-use", "dsh-home");
  const binName = platform === "win32" ? "dsh.cmd" : "dsh";
  return {
    rootDir,
    homeDir,
    binPath: join(rootDir, "node_modules", ".bin", binName),
    packageJsonPath: join(rootDir, "node_modules", "@deepseek-ai", "dsh", "package.json")
  };
}

export function resolveDshHelperApp(env: ComputerUseEnv): string {
  if (env.platform !== "darwin") return "";
  const managed = managedDshPaths(env.dataDir, env.platform);
  const nativeRoot = join(
    managed.rootDir,
    "node_modules",
    "@deepseek-ai",
    "dsh-cua-macos",
    "native",
    "bin",
    `darwin-${env.arch}`
  );
  if (!existsSync(nativeRoot)) return "";
  try {
    const entries = readdirSync(nativeRoot, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const candidate = join(nativeRoot, entry.name, DSH_HELPER_APP_NAME);
      if (existsSync(join(candidate, "Contents", "Info.plist"))) return candidate;
    }
  } catch {
    return "";
  }
  return "";
}

export function defaultLcuBinPath(env: ComputerUseEnv): string {
  if (env.platform === "darwin") {
    return join(env.homeDir, ".local", "share", "lcu", "current", "bin", "lcu");
  }
  if (env.platform === "linux") {
    return "/opt/lcu/current/bin/lcu";
  }
  return join(env.homeDir, "AppData", "Local", "LCU", "lcu.cmd");
}

function resolveInstalledLcu(env: ComputerUseEnv): { binPath: string; source: "system" | "none" } {
  const standard = defaultLcuBinPath(env);
  if (existsSync(standard)) return { binPath: standard, source: "system" };
  const onPath = findExecutableOnPath("lcu", env.pathEnv, env.platform);
  if (onPath) return { binPath: onPath, source: "system" };
  return { binPath: "", source: "none" };
}

function resolveInstalledDsh(env: ComputerUseEnv): { binPath: string; source: "managed" | "system" | "none"; packageJsonPath?: string } {
  const managed = managedDshPaths(env.dataDir, env.platform);
  if (existsSync(managed.binPath)) {
    return { binPath: managed.binPath, source: "managed", packageJsonPath: managed.packageJsonPath };
  }
  const onPath = findExecutableOnPath("dsh", env.pathEnv, env.platform);
  if (onPath) {
    return { binPath: onPath, source: "system" };
  }
  return { binPath: "", source: "none" };
}

export function cuaDriverTargetSupported(platform: NodeJS.Platform, arch: string): boolean {
  if (platform === "darwin") return arch === "arm64" || arch === "x64";
  if (platform === "linux") return arch === "arm64" || arch === "x64";
  if (platform === "win32") return arch === "arm64" || arch === "x64";
  return false;
}

export function defaultCuaDriverBinPath(env: ComputerUseEnv): string {
  if (env.platform === "darwin") {
    return join("/Applications", CUA_HELPER_APP_NAME, "Contents", "MacOS", "cua-driver");
  }
  if (env.platform === "win32") {
    return join(env.homeDir, "AppData", "Local", "Programs", "Cua", "cua-driver", "bin", "cua-driver.exe");
  }
  return join(env.homeDir, ".local", "bin", "cua-driver");
}

export function resolveCuaHelperApp(env: ComputerUseEnv): string {
  if (env.platform !== "darwin") return "";
  const candidate = join("/Applications", CUA_HELPER_APP_NAME);
  return existsSync(join(candidate, "Contents", "Info.plist")) ? candidate : "";
}

function resolveInstalledCua(env: ComputerUseEnv): { binPath: string; source: "system" | "none" } {
  const visibleBin = env.platform === "win32" ? "cua-driver.exe" : "cua-driver";
  const candidates: string[] = [];
  if (env.platform === "darwin") {
    candidates.push(join("/Applications", CUA_HELPER_APP_NAME, "Contents", "MacOS", "cua-driver"));
  }
  candidates.push(join(env.homeDir, ".local", "bin", visibleBin));
  if (env.platform === "win32") {
    candidates.push(join(env.homeDir, "AppData", "Local", "Programs", "Cua", "cua-driver", "bin", "cua-driver.exe"));
  }
  for (const candidate of candidates) {
    if (existsSync(candidate)) return { binPath: candidate, source: "system" };
  }
  const onPath = findExecutableOnPath("cua-driver", env.pathEnv, env.platform);
  if (onPath) return { binPath: onPath, source: "system" };
  return { binPath: "", source: "none" };
}

export function parseCuaDriverVersionOutput(output: string): string {
  const match = /\b(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\b/.exec(output);
  return match?.[1] ?? "";
}

function readCuaDriverVersionFast(binPath: string): string {
  try {
    const resolved = realpathSync(binPath);
    const appMatch = /^(.*\.app)\/Contents\/MacOS\/cua-driver$/.exec(resolved);
    if (appMatch?.[1]) {
      const plistPath = join(appMatch[1], "Contents", "Info.plist");
      if (existsSync(plistPath)) {
        const plist = readFileSync(plistPath, "utf8");
        const match = /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/.exec(plist);
        const version = match?.[1]?.trim().replace(/^v/i, "");
        if (version) return version;
      }
    }
    const releaseMatch = /\/releases\/(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)-[^/]+\/cua-driver(?:\.exe)?$/.exec(resolved);
    if (releaseMatch?.[1]) return releaseMatch[1];
  } catch {
    // Fall back to CLI invocation.
  }
  return "";
}

async function detectCuaDriverVersion(env: ComputerUseEnv, binPath: string): Promise<string> {
  if (!binPath) return "";
  const fast = readCuaDriverVersionFast(binPath);
  if (fast) return fast;
  const result = await runExec(env, binPath, ["--version"], { timeoutMs: 8_000 });
  return parseCuaDriverVersionOutput(`${result.stdout}\n${result.stderr}`);
}

export async function fetchLatestCuaDriverVersion(env: ComputerUseEnv): Promise<string> {
  const fetcher = env.fetchImpl ?? fetch;
  let best = "";
  for (let page = 1; page <= 5; page += 1) {
    let response: Response;
    try {
      response = await fetcher(
        `https://api.github.com/repos/${CUA_DRIVER_RELEASE_REPO}/releases?per_page=100&page=${page}`,
        { headers: { Accept: "application/vnd.github+json", "User-Agent": "Molibot-ComputerUse" } }
      );
    } catch {
      break;
    }
    if (!response.ok) break;
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      break;
    }
    if (!Array.isArray(payload)) break;
    let sawCandidate = false;
    for (const entry of payload) {
      const tag = (entry as { tag_name?: unknown } | null)?.tag_name;
      if (typeof tag !== "string") continue;
      const match = /^cua-driver-rs-v(\d+\.\d+\.\d+)$/.exec(tag);
      if (!match?.[1] || CUA_DRIVER_WITHDRAWN_VERSIONS.has(match[1])) continue;
      sawCandidate = true;
      if (!best || isNewerVersion(best, match[1])) best = match[1];
    }
    if (sawCandidate) break;
    if (payload.length < 100) break;
  }
  return best;
}

function cuaDriverPrerequisites(env: ComputerUseEnv): ComputerUsePrerequisite[] {
  if (env.platform === "win32") {
    const powershell = findExecutableOnPath("powershell", env.pathEnv, env.platform);
    return [
      {
        id: "powershell",
        label: "PowerShell",
        ok: Boolean(powershell),
        detail: powershell ? "PowerShell available" : "PowerShell not found on PATH"
      }
    ];
  }
  return ["curl", "tar"].map((tool) => {
    const found = findExecutableOnPath(tool, env.pathEnv, env.platform);
    return {
      id: tool,
      label: tool,
      ok: Boolean(found),
      detail: found ? `${tool} available` : `${tool} not found on PATH`
    };
  });
}

function readLcuVersionFast(binPath: string): string {
  // Standard layout: <root>/current/bin/lcu where `current` symlinks to
  // `releases/<version>-<hash>`. Reading the symlink avoids spawning `lcu --version`
  // (~1.7s cold start) on every Settings page load.
  const currentDir = dirname(dirname(binPath));
  try {
    const linkTarget = readlinkSync(currentDir);
    const match = /(?:^|\/)v?(\d+\.\d+\.\d+(?:-(?:rc|alpha|beta)[0-9A-Za-z.]*)?)(?:-[0-9a-f]{6,})?$/i.exec(linkTarget.replace(/\/+$/, ""));
    if (match?.[1]) return match[1];
  } catch {
    // Not a symlink; check package.json next.
  }
  try {
    const pkgPath = join(currentDir, "package.json");
    if (existsSync(pkgPath)) {
      const parsed = JSON.parse(readFileSync(pkgPath, "utf8")) as { version?: string };
      if (parsed.version) return String(parsed.version).trim();
    }
  } catch {
    // Fall back to CLI invocation.
  }
  return "";
}

async function detectLcuVersion(env: ComputerUseEnv, binPath: string): Promise<string> {
  if (!binPath) return "";
  const fast = readLcuVersionFast(binPath);
  if (fast) return fast;
  const result = await runExec(env, binPath, ["--version"], { timeoutMs: 8_000 });
  return parseLcuVersionOutput(`${result.stdout}\n${result.stderr}`);
}

async function detectDshVersion(env: ComputerUseEnv, binPath: string, packageJsonPath?: string): Promise<string> {
  if (packageJsonPath && existsSync(packageJsonPath)) {
    try {
      const parsed = JSON.parse(readFileSync(packageJsonPath, "utf8")) as { version?: string };
      if (parsed.version) return String(parsed.version).trim();
    } catch {
      // Fall back to CLI invocation.
    }
  }
  if (!binPath) return "";
  const result = await runExec(env, binPath, ["--version"], { timeoutMs: 8_000 });
  return parseDshVersionOutput(`${result.stdout}\n${result.stderr}`);
}

export async function fetchLatestLcuVersion(env: ComputerUseEnv): Promise<string> {
  const fetcher = env.fetchImpl ?? fetch;
  try {
    const response = await fetcher("https://github.com/amontlabs/lcu/releases/latest", {
      method: "HEAD",
      redirect: "manual"
    });
    const location = response.headers.get("location") ?? "";
    const tagMatch = /\/tag\/v?([^/?#]+)/i.exec(location);
    if (tagMatch?.[1]) return tagMatch[1];
  } catch {
    // Fallback to GitHub REST API.
  }
  try {
    const response = await fetcher("https://api.github.com/repos/amontlabs/lcu/releases/latest", {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "Molibot-ComputerUse" }
    });
    if (!response.ok) return "";
    const payload = (await response.json()) as { tag_name?: string };
    return String(payload.tag_name ?? "").replace(/^v/i, "").trim();
  } catch {
    return "";
  }
}

export async function fetchLatestDshVersion(env: ComputerUseEnv): Promise<string> {
  const fetcher = env.fetchImpl ?? fetch;
  try {
    const response = await fetcher("https://registry.npmjs.org/@deepseek-ai/dsh/latest", {
      headers: { Accept: "application/json" }
    });
    if (!response.ok) return "";
    const payload = (await response.json()) as { version?: string };
    return String(payload.version ?? "").trim();
  } catch {
    return "";
  }
}

function lcuPrerequisites(env: ComputerUseEnv): ComputerUsePrerequisite[] {
  const list: ComputerUsePrerequisite[] = [];
  if (env.platform === "darwin") {
    const hasChatGpt = existsSync("/Applications/ChatGPT.app");
    list.push({
      id: "chatgpt-app",
      label: "ChatGPT.app",
      ok: hasChatGpt,
      detail: hasChatGpt ? "/Applications/ChatGPT.app" : "ChatGPT desktop app not found",
      helpUrl: hasChatGpt ? undefined : LCU_CHATGPT_DOWNLOAD_URL
    });
    const socketPath = join(
      env.homeDir,
      "Library",
      "Group Containers",
      "2DC432GLL2.com.openai.sky.CUAService",
      "IPC",
      "computeruse.sock"
    );
    const socketBytes = Buffer.byteLength(socketPath, "utf8");
    if (socketBytes > 103) {
      list.push({
        id: "home-length",
        label: "Home socket path",
        ok: false,
        detail: `${socketBytes} bytes (max 103 bytes)`
      });
    }
  } else if (env.platform === "linux") {
    const hasChatGpt = existsSync("/usr/lib/chatgpt");
    list.push({
      id: "chatgpt-app",
      label: "ChatGPT app",
      ok: hasChatGpt,
      detail: hasChatGpt ? "/usr/lib/chatgpt" : "ChatGPT app not found",
      helpUrl: hasChatGpt ? undefined : LCU_CHATGPT_DOWNLOAD_URL
    });
  }
  return list;
}

function dshPrerequisites(env: ComputerUseEnv): ComputerUsePrerequisite[] {
  const npmBin = findExecutableOnPath("npm", env.pathEnv, env.platform);
  return [
    {
      id: "npm",
      label: "Node.js / npm",
      ok: Boolean(npmBin),
      detail: npmBin ? "npm available" : "npm not found on PATH"
    }
  ];
}

/**
 * Writes or updates a Computer Use MCP server entry. When `enabled` is true,
 * the sibling Computer Use MCP server is automatically disabled so only one
 * desktop-control provider is active at a time.
 */
export function upsertComputerUseMcpServer(
  settings: RuntimeSettings,
  input: {
    providerId: ComputerUseProviderId;
    command: string;
    args: string[];
    env?: Record<string, string>;
    timeoutMs: number;
    enabled: boolean;
  }
): McpServerConfig[] {
  const targetId = COMPUTER_USE_MCP_IDS[input.providerId];
  const siblingIds = new Set<string>(
    Object.entries(COMPUTER_USE_MCP_IDS)
      .filter(([providerId]) => providerId !== input.providerId)
      .map(([, serverId]) => serverId)
  );
  const servers = Array.isArray(settings.mcpServers) ? [...settings.mcpServers] : [];
  const name =
    input.providerId === "lcu"
      ? "LCU Computer Use"
      : input.providerId === "dsh-cua"
        ? "DeepSeek Harness CUA"
        : "Cua Driver";

  const existing = servers.find((server) => server.id === targetId);
  const nextServer: McpServerConfig = {
    id: targetId,
    name: existing?.name || name,
    enabled: input.enabled,
    transport: "stdio",
    toolNamePrefix: existing?.toolNamePrefix ?? "",
    timeoutMs: input.timeoutMs,
    stdio: {
      command: input.command,
      args: input.args,
      env: input.env ?? existing?.stdio.env ?? {},
      cwd: existing?.stdio.cwd ?? ""
    },
    http: { url: "", headers: {} },
    auth: {
      mode: "headers",
      oauth: { authServerMetadataUrl: "", clientName: "" }
    }
  };

  let replaced = false;
  const updated = servers.map((server) => {
    if (server.id === targetId) {
      replaced = true;
      return nextServer;
    }
    if (input.enabled && siblingIds.has(server.id) && server.enabled !== false) {
      return { ...server, enabled: false };
    }
    return server;
  });
  if (!replaced) updated.push(nextServer);
  return updated;
}

export function toggleComputerUseMcpServer(
  settings: RuntimeSettings,
  providerId: ComputerUseProviderId,
  enabled: boolean
): McpServerConfig[] {
  const targetId = COMPUTER_USE_MCP_IDS[providerId];
  const siblingIds = new Set<string>(
    Object.entries(COMPUTER_USE_MCP_IDS)
      .filter(([entryProviderId]) => entryProviderId !== providerId)
      .map(([, serverId]) => serverId)
  );
  const servers = Array.isArray(settings.mcpServers) ? settings.mcpServers : [];
  if (!servers.some((server) => server.id === targetId)) {
    throw new Error(`Computer Use MCP server is not configured: ${targetId}`);
  }
  return servers.map((server) => {
    if (server.id === targetId) return { ...server, enabled };
    if (enabled && siblingIds.has(server.id) && server.enabled !== false) {
      return { ...server, enabled: false };
    }
    return server;
  });
}

export function removeComputerUseMcpServer(
  settings: RuntimeSettings,
  providerId: ComputerUseProviderId
): McpServerConfig[] {
  const targetId = COMPUTER_USE_MCP_IDS[providerId];
  const servers = Array.isArray(settings.mcpServers) ? settings.mcpServers : [];
  return servers.filter((server) => server.id !== targetId);
}

export function updateDshConsentMode(
  settings: RuntimeSettings,
  consentMode: ComputerUseConsentMode
): McpServerConfig[] {
  const targetId = COMPUTER_USE_MCP_IDS["dsh-cua"];
  const servers = Array.isArray(settings.mcpServers) ? settings.mcpServers : [];
  if (!servers.some((server) => server.id === targetId)) {
    throw new Error("DeepSeek Harness CUA MCP server is not configured yet.");
  }
  return servers.map((server) => {
    if (server.id !== targetId) return server;
    return {
      ...server,
      stdio: {
        ...server.stdio,
        env: {
          ...(server.stdio.env ?? {}),
          DSH_CUA_CONSENT: consentMode
        }
      }
    };
  });
}

export async function buildDesktopComputerUseSummary(
  settings: RuntimeSettings,
  statuses: McpServerStatus[],
  env: ComputerUseEnv,
  options: { checkUpdates?: boolean } = {}
): Promise<DesktopComputerUseSummary> {
  const statusById = new Map(statuses.map((item) => [item.serverId, item]));
  const servers = Array.isArray(settings.mcpServers) ? settings.mcpServers : [];

  const lcuFound = resolveInstalledLcu(env);
  const dshFound = resolveInstalledDsh(env);
  const cuaFound = resolveInstalledCua(env);

  const [lcuVersion, dshVersion, cuaVersion, latestLcu, latestDsh, latestCua] = await Promise.all([
    detectLcuVersion(env, lcuFound.binPath),
    detectDshVersion(env, dshFound.binPath, dshFound.packageJsonPath),
    detectCuaDriverVersion(env, cuaFound.binPath),
    options.checkUpdates ? fetchLatestLcuVersion(env) : Promise.resolve(""),
    options.checkUpdates ? fetchLatestDshVersion(env) : Promise.resolve(""),
    options.checkUpdates ? fetchLatestCuaDriverVersion(env) : Promise.resolve("")
  ]);

  const lcuServer = servers.find((item) => item.id === COMPUTER_USE_MCP_IDS.lcu);
  const lcuStatus = statusById.get(COMPUTER_USE_MCP_IDS.lcu);
  const lcuTarget = lcuTargetForPlatform(env.platform, env.arch);

  const dshServer = servers.find((item) => item.id === COMPUTER_USE_MCP_IDS["dsh-cua"]);
  const dshStatus = statusById.get(COMPUTER_USE_MCP_IDS["dsh-cua"]);
  const dshSupported = env.platform === "darwin" || env.platform === "win32";
  const dshHelperApp = resolveDshHelperApp(env);
  const dshConsent: ComputerUseConsentMode =
    dshServer?.stdio?.env?.DSH_CUA_CONSENT === "elicit" ? "elicit" : "allow";

  const cuaServer = servers.find((item) => item.id === COMPUTER_USE_MCP_IDS["cua-driver"]);
  const cuaStatus = statusById.get(COMPUTER_USE_MCP_IDS["cua-driver"]);
  const cuaSupported = cuaDriverTargetSupported(env.platform, env.arch);
  const cuaHelperApp = resolveCuaHelperApp(env);

  const providers: ComputerUseProviderView[] = [
    {
      id: "lcu",
      name: "LCU (ChatGPT Computer Use)",
      tagline: "Reuse the local ChatGPT desktop app's signed Computer Use runtime over MCP.",
      docsUrl: LCU_DOCS_URL,
      mcpServerId: COMPUTER_USE_MCP_IDS.lcu,
      installed: Boolean(lcuFound.binPath),
      installSource: lcuFound.source,
      installedVersion: lcuVersion,
      latestVersion: latestLcu,
      updateAvailable: Boolean(lcuVersion && latestLcu && isNewerVersion(lcuVersion, latestLcu)),
      commandDisplay: redactCommandPath(lcuFound.binPath, env.homeDir, env.dataDir),
      mcpConfigured: Boolean(lcuServer),
      mcpEnabled: Boolean(lcuServer && lcuServer.enabled !== false),
      connectionState: !lcuServer || lcuServer.enabled === false ? "disabled" : lcuStatus?.state ?? "disconnected",
      toolCount: lcuStatus?.toolCount ?? 0,
      lastError: lcuStatus?.lastError ?? "",
      prerequisites: lcuPrerequisites(env),
      supportedOnPlatform: Boolean(lcuTarget),
      unsupportedReason: lcuTarget
        ? undefined
        : "LCU supports Apple Silicon macOS (arm64) and Linux (x64/arm64)."
    },
    {
      id: "dsh-cua",
      name: "DeepSeek Harness CUA",
      tagline: "Run DeepSeek Harness's built-in cua-mcp profile over stdio for native desktop control.",
      docsUrl: DSH_CUA_DOCS_URL,
      mcpServerId: COMPUTER_USE_MCP_IDS["dsh-cua"],
      installed: Boolean(dshFound.binPath),
      installSource: dshFound.source,
      installedVersion: dshVersion,
      latestVersion: latestDsh,
      updateAvailable: Boolean(dshVersion && latestDsh && isNewerVersion(dshVersion, latestDsh)),
      commandDisplay: redactCommandPath(dshFound.binPath, env.homeDir, env.dataDir),
      mcpConfigured: Boolean(dshServer),
      mcpEnabled: Boolean(dshServer && dshServer.enabled !== false),
      connectionState: !dshServer || dshServer.enabled === false ? "disabled" : dshStatus?.state ?? "disconnected",
      toolCount: dshStatus?.toolCount ?? 0,
      lastError: dshStatus?.lastError ?? "",
      consentMode: dshConsent,
      helperAppName: env.platform === "darwin" ? DSH_HELPER_APP_NAME : undefined,
      helperAppAvailable: Boolean(dshHelperApp),
      prerequisites: dshPrerequisites(env),
      supportedOnPlatform: dshSupported,
      unsupportedReason: dshSupported
        ? undefined
        : "DeepSeek Harness native CUA currently supports macOS and Windows."
    },
    {
      id: "cua-driver",
      name: "Cua Driver",
      tagline: "Open-source native desktop and browser automation from trycua/cua over MCP, designed to drive apps without stealing focus.",
      docsUrl: CUA_DRIVER_DOCS_URL,
      mcpServerId: COMPUTER_USE_MCP_IDS["cua-driver"],
      installed: Boolean(cuaFound.binPath),
      installSource: cuaFound.source,
      installedVersion: cuaVersion,
      latestVersion: latestCua,
      updateAvailable: Boolean(cuaVersion && latestCua && isNewerVersion(cuaVersion, latestCua)),
      commandDisplay: redactCommandPath(cuaFound.binPath, env.homeDir, env.dataDir),
      mcpConfigured: Boolean(cuaServer),
      mcpEnabled: Boolean(cuaServer && cuaServer.enabled !== false),
      connectionState: !cuaServer || cuaServer.enabled === false ? "disabled" : cuaStatus?.state ?? "disconnected",
      toolCount: cuaStatus?.toolCount ?? 0,
      lastError: cuaStatus?.lastError ?? "",
      helperAppName: env.platform === "darwin" ? CUA_HELPER_APP_NAME : undefined,
      helperAppAvailable: Boolean(cuaHelperApp),
      prerequisites: cuaDriverPrerequisites(env),
      supportedOnPlatform: cuaSupported,
      unsupportedReason: cuaSupported
        ? undefined
        : "Cua Driver supports macOS, Windows, and Linux on arm64/x64."
    }
  ];

  const active = providers.find((provider) => provider.mcpEnabled)?.id ?? null;

  return {
    platform: env.platform,
    arch: env.arch,
    activeProviderId: active,
    permissions: {
      supported: env.platform === "darwin",
      canOpenSystemSettings: env.platform === "darwin",
      items: [
        { id: "accessibility", supported: env.platform === "darwin" },
        { id: "screen-recording", supported: env.platform === "darwin" }
      ]
    },
    providers
  };
}

export function refreshManagedLcuExtension(
  env: ComputerUseEnv,
  binPath?: string
): { refreshed: boolean; reason?: string } {
  const extensionDir = join(env.dataDir, "extensions", "lcu");
  const manifestPath = join(extensionDir, ".molibot-lcu-auto-stop", "manifest.json");
  if (!existsSync(manifestPath)) return { refreshed: false };
  const lcuBin = binPath?.trim() || resolveInstalledLcu(env).binPath;
  if (!lcuBin) return { refreshed: false, reason: "LCU is not installed." };
  const releaseRoot = dirname(dirname(lcuBin));
  if (!existsSync(join(releaseRoot, "adapters", "pi", "index.ts"))) {
    return { refreshed: false, reason: "The installed LCU release does not contain the Pi adapter." };
  }
  try {
    installLcuAutoStop({
      extensionDir,
      releaseRoot,
      appRoot: process.env.MOLIBOT_APP_ROOT?.trim() || process.cwd()
    });
    return { refreshed: true };
  } catch (cause) {
    return { refreshed: false, reason: cause instanceof Error ? cause.message : String(cause) };
  }
}

export async function installLcuRuntime(env: ComputerUseEnv): Promise<{ binPath: string; version: string }> {
  const target = lcuTargetForPlatform(env.platform, env.arch);
  if (!target) {
    throw new Error(`Unsupported platform for LCU: ${env.platform}/${env.arch}`);
  }
  if (env.platform === "darwin" && !existsSync("/Applications/ChatGPT.app")) {
    throw new Error("ChatGPT.app is not installed in /Applications. Install the official ChatGPT desktop app first.");
  }

  const version = await fetchLatestLcuVersion(env);
  if (!version) {
    throw new Error("Could not resolve the latest LCU release from GitHub. Check network/proxy settings.");
  }

  const tag = version.startsWith("v") ? version : `v${version}`;
  const cleanVersion = version.replace(/^v/i, "");
  const archiveName = `lcu-${cleanVersion}-${target}.tar.gz`;
  const baseUrl = `https://github.com/amontlabs/lcu/releases/download/${tag}`;
  const fetcher = env.fetchImpl ?? fetch;

  const workDir = mkdtempSync(join(tmpdir(), "molibot-lcu-install-"));
  try {
    const [archiveRes, shaRes] = await Promise.all([
      fetcher(`${baseUrl}/${archiveName}`),
      fetcher(`${baseUrl}/${archiveName}.sha256`)
    ]);
    if (!archiveRes.ok) {
      throw new Error(`Failed to download LCU archive (${archiveRes.status}).`);
    }
    if (!shaRes.ok) {
      throw new Error(`Failed to download LCU SHA-256 checksum (${shaRes.status}).`);
    }
    const archiveBytes = Buffer.from(await archiveRes.arrayBuffer());
    const shaText = (await shaRes.text()).trim();
    const expectedHash = shaText.split(/\s+/)[0]?.toLowerCase() ?? "";
    const actualHash = createHash("sha256").update(archiveBytes).digest("hex").toLowerCase();
    if (!expectedHash || expectedHash !== actualHash) {
      throw new Error("LCU archive SHA-256 checksum verification failed.");
    }

    const archivePath = join(workDir, archiveName);
    writeFileSync(archivePath, archiveBytes);

    const untar = await runExec(env, "tar", ["-xzf", archivePath, "-C", workDir], { timeoutMs: 60_000 });
    if (untar.exitCode !== 0) {
      throw new Error(`Failed to extract LCU archive: ${untar.stderr.trim() || untar.stdout.trim()}`);
    }

    const extractedDir = join(workDir, archiveName.replace(/\.tar\.gz$/, ""));
    const installScript = join(extractedDir, "scripts", "install.sh");
    if (!existsSync(installScript)) {
      throw new Error("LCU archive does not contain scripts/install.sh.");
    }

    const install = await runExec(env, "bash", [installScript, "--runtime-only", "--yes"], {
      cwd: extractedDir,
      timeoutMs: 180_000
    });
    if (install.exitCode !== 0) {
      throw new Error(`LCU installer failed: ${(install.stderr || install.stdout).trim().slice(0, 600)}`);
    }

    const resolved = resolveInstalledLcu(env);
    if (!resolved.binPath) {
      throw new Error("LCU installation finished, but the lcu binary was not found at its expected location.");
    }
    const installedVersion = await detectLcuVersion(env, resolved.binPath);
    return { binPath: resolved.binPath, version: installedVersion || cleanVersion };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

export async function installDshRuntime(env: ComputerUseEnv): Promise<{ binPath: string; homeDir: string; version: string }> {
  const managed = managedDshPaths(env.dataDir, env.platform);
  mkdirSync(managed.rootDir, { recursive: true });
  mkdirSync(managed.homeDir, { recursive: true });

  const npmCmd = env.platform === "win32" ? "npm.cmd" : "npm";
  const result = await runExec(
    env,
    npmCmd,
    ["install", "--prefix", managed.rootDir, "--no-audit", "--no-fund", "@deepseek-ai/dsh@latest"],
    { timeoutMs: 300_000 }
  );
  if (result.exitCode !== 0) {
    throw new Error(`npm install @deepseek-ai/dsh failed: ${(result.stderr || result.stdout).trim().slice(0, 600)}`);
  }
  if (!existsSync(managed.binPath)) {
    throw new Error("DeepSeek Harness installed, but the dsh executable was not found.");
  }
  const version = await detectDshVersion(env, managed.binPath, managed.packageJsonPath);
  return { binPath: managed.binPath, homeDir: managed.homeDir, version };
}

function parseSha256Sums(text: string): Map<string, string> {
  const entries = new Map<string, string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/^`+|`+$/g, "");
    if (!line) continue;
    const match = /^([0-9a-fA-F]{64})\s+\*?(\S+)$/.exec(line);
    if (!match?.[1] || !match[2]) continue;
    entries.set(match[2].replace(/^\.\//, ""), match[1].toLowerCase());
  }
  return entries;
}

export async function installCuaDriverRuntime(env: ComputerUseEnv): Promise<{ binPath: string; version: string }> {
  if (!cuaDriverTargetSupported(env.platform, env.arch)) {
    throw new Error(`Unsupported platform for Cua Driver: ${env.platform}/${env.arch}`);
  }
  const version = await fetchLatestCuaDriverVersion(env);
  if (!version) {
    throw new Error("Could not resolve the latest Cua Driver release from GitHub. Check network/proxy settings.");
  }

  const tag = `${CUA_DRIVER_RELEASE_TAG_PREFIX}${version}`;
  const baseUrl = `https://github.com/${CUA_DRIVER_RELEASE_REPO}/releases/download/${tag}`;
  const installerName = env.platform === "win32" ? "install.ps1" : "_install-rust.sh";
  const fetcher = env.fetchImpl ?? fetch;

  const workDir = mkdtempSync(join(tmpdir(), "molibot-cua-install-"));
  try {
    const [sumsRes, installerRes] = await Promise.all([
      fetcher(`${baseUrl}/SHA256SUMS`),
      fetcher(`${baseUrl}/${installerName}`)
    ]);
    if (!sumsRes.ok) {
      throw new Error(`Failed to download Cua Driver checksums (${sumsRes.status}).`);
    }
    if (!installerRes.ok) {
      throw new Error(`Failed to download Cua Driver installer (${installerRes.status}).`);
    }
    const sumsText = await sumsRes.text();
    const installerBytes = Buffer.from(await installerRes.arrayBuffer());
    const expectedHash = parseSha256Sums(sumsText).get(installerName) ?? "";
    const actualHash = createHash("sha256").update(installerBytes).digest("hex").toLowerCase();
    if (!expectedHash || expectedHash !== actualHash) {
      throw new Error("Cua Driver installer SHA-256 checksum verification failed.");
    }
    const installerPath = join(workDir, installerName);
    writeFileSync(installerPath, installerBytes);

    const installerEnv: NodeJS.ProcessEnv = {
      ...process.env,
      HOME: env.homeDir,
      USERPROFILE: env.homeDir,
      CUA_DRIVER_RS_VERSION: version
    };
    const result =
      env.platform === "win32"
        ? await runExec(
            env,
            "powershell",
            [
              "-NoProfile",
              "-ExecutionPolicy",
              "Bypass",
              "-File",
              installerPath,
              "-Release",
              version,
              "-NoConnect",
              "-NoSkills",
              "-NoTest",
              "-NoPathUpdate",
              "-NoAutoStart"
            ],
            { timeoutMs: 300_000, env: installerEnv }
          )
        : await runExec(
            env,
            "bash",
            [installerPath, "--no-connect", "--no-skills", "--no-permissions", "--no-test", "--no-modify-path"],
            { timeoutMs: 300_000, env: installerEnv }
          );
    if (result.exitCode !== 0) {
      throw new Error(`Cua Driver installer failed: ${(result.stderr || result.stdout).trim().slice(0, 600)}`);
    }

    const resolved = resolveInstalledCua(env);
    if (!resolved.binPath) {
      throw new Error("Cua Driver installation finished, but the cua-driver binary was not found.");
    }
    const installedVersion = await detectCuaDriverVersion(env, resolved.binPath);
    return { binPath: resolved.binPath, version: installedVersion || version };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

export async function configureProviderMcp(
  settings: RuntimeSettings,
  providerId: ComputerUseProviderId,
  env: ComputerUseEnv,
  options: { consentMode?: ComputerUseConsentMode; enabled?: boolean } = {}
): Promise<McpServerConfig[]> {
  if (providerId === "lcu") {
    const found = resolveInstalledLcu(env);
    if (!found.binPath) {
      throw new Error("LCU is not installed yet. Install LCU first.");
    }
    return upsertComputerUseMcpServer(settings, {
      providerId: "lcu",
      command: found.binPath,
      args: ["mcp"],
      timeoutMs: 180_000,
      enabled: options.enabled !== false
    });
  }

  if (providerId === "cua-driver") {
    const foundCua = resolveInstalledCua(env);
    if (!foundCua.binPath) {
      throw new Error("Cua Driver is not installed yet. Install Cua Driver first.");
    }
    return upsertComputerUseMcpServer(settings, {
      providerId: "cua-driver",
      command: foundCua.binPath,
      args: ["mcp"],
      timeoutMs: 600_000,
      enabled: options.enabled !== false
    });
  }

  const found = resolveInstalledDsh(env);
  if (!found.binPath) {
    throw new Error("DeepSeek Harness (dsh) is not installed yet. Install DeepSeek Harness CUA first.");
  }
  const managed = managedDshPaths(env.dataDir, env.platform);
  mkdirSync(managed.homeDir, { recursive: true });
  const existing = (settings.mcpServers ?? []).find((item) => item.id === COMPUTER_USE_MCP_IDS["dsh-cua"]);
  const consent: ComputerUseConsentMode =
    options.consentMode ?? (existing?.stdio?.env?.DSH_CUA_CONSENT === "elicit" ? "elicit" : "allow");
  return upsertComputerUseMcpServer(settings, {
    providerId: "dsh-cua",
    command: found.binPath,
    args: ["--profile", "cua-mcp"],
    env: {
      DSH_HOME: managed.homeDir,
      DSH_CUA_CONSENT: consent
    },
    timeoutMs: 600_000,
    enabled: options.enabled !== false
  });
}

export async function runLcuDoctor(env: ComputerUseEnv): Promise<{ ok: boolean; output: string }> {
  const found = resolveInstalledLcu(env);
  if (!found.binPath) {
    throw new Error("LCU is not installed yet.");
  }
  const result = await runExec(env, found.binPath, ["doctor"], { timeoutMs: 30_000 });
  const output = [result.stdout.trim(), result.stderr.trim()].filter(Boolean).join("\n").trim();
  return {
    ok: result.exitCode === 0,
    output: output || (result.exitCode === 0 ? "LCU doctor passed." : `LCU doctor exited with code ${result.exitCode}.`)
  };
}

export async function runCuaDriverDoctor(env: ComputerUseEnv): Promise<{ ok: boolean; output: string }> {
  const found = resolveInstalledCua(env);
  if (!found.binPath) {
    throw new Error("Cua Driver is not installed yet.");
  }
  const result = await runExec(env, found.binPath, ["doctor"], { timeoutMs: 30_000 });
  const output = [result.stdout.trim(), result.stderr.trim()].filter(Boolean).join("\n").trim();
  return {
    ok: result.exitCode === 0,
    output: output || (result.exitCode === 0 ? "Cua Driver doctor passed." : `Cua Driver doctor exited with code ${result.exitCode}.`)
  };
}

export async function openSystemPermission(env: ComputerUseEnv, permission: ComputerUsePermissionId): Promise<void> {
  if (env.platform !== "darwin") {
    throw new Error("Opening system privacy settings directly is only supported on macOS.");
  }
  const url = MACOS_PERMISSION_URLS[permission];
  if (!url) throw new Error(`Unsupported permission: ${permission}`);
  const result = await runExec(env, "open", [url], { timeoutMs: 10_000 });
  if (result.exitCode !== 0) {
    throw new Error(`Could not open macOS System Settings: ${result.stderr.trim() || "unknown error"}`);
  }
}

export async function revealDshHelperApp(env: ComputerUseEnv): Promise<void> {
  if (env.platform !== "darwin") {
    throw new Error("Revealing the DeepSeek Harness CUA helper is only supported on macOS.");
  }
  const helperApp = resolveDshHelperApp(env);
  if (!helperApp) {
    throw new Error(`${DSH_HELPER_APP_NAME} was not found. Install or upgrade DeepSeek Harness CUA first.`);
  }
  const result = await runExec(env, "open", ["-R", helperApp], { timeoutMs: 10_000 });
  if (result.exitCode !== 0) {
    throw new Error(`Could not reveal ${DSH_HELPER_APP_NAME} in Finder: ${result.stderr.trim() || "unknown error"}`);
  }
}

export async function revealCuaHelperApp(env: ComputerUseEnv): Promise<void> {
  if (env.platform !== "darwin") {
    throw new Error("Revealing the Cua Driver helper is only supported on macOS.");
  }
  const helperApp = resolveCuaHelperApp(env);
  if (!helperApp) {
    throw new Error(`${CUA_HELPER_APP_NAME} was not found. Install Cua Driver first.`);
  }
  const result = await runExec(env, "open", ["-R", helperApp], { timeoutMs: 10_000 });
  if (result.exitCode !== 0) {
    throw new Error(`Could not reveal ${CUA_HELPER_APP_NAME} in Finder: ${result.stderr.trim() || "unknown error"}`);
  }
}

export function buildComputerUseAgentPrompt(
  providerId: ComputerUseProviderId,
  error: string,
  platform: string,
  arch: string
): string {
  if (providerId === "lcu") {
    return [
      `请帮我排查并完成 LCU (ChatGPT Computer Use) 的安装与 Molibot MCP 配置。`,
      `当前环境：${platform}/${arch}。`,
      error ? `刚才在设置页一键安装/配置时遇到错误：${error}` : "",
      `参考官方安装文档：https://raw.githubusercontent.com/amontlabs/lcu/main/docs/INSTALLATION.md`,
      `请检查前置条件（如 ChatGPT.app 与 macOS 权限），协助安装 LCU，并确认 \`~/.local/share/lcu/current/bin/lcu doctor\` 正常。`
    ].filter(Boolean).join("\n");
  }
  if (providerId === "cua-driver") {
    return [
      `请帮我排查并完成 Cua Driver (trycua/cua) 的安装与 Molibot MCP 配置。`,
      `当前环境：${platform}/${arch}。`,
      error ? `刚才在设置页一键安装/配置时遇到错误：${error}` : "",
      `参考文档：${CUA_DRIVER_QUICKSTART_URL}`,
      `请检查 Cua Driver 是否已安装、\`cua-driver doctor\` 输出，以及 macOS 辅助功能/屏幕录制权限是否授予 CuaDriver.app，确保 \`cua-driver mcp\` 能正常启动。`
    ].filter(Boolean).join("\n");
  }
  return [
    `请帮我排查并完成 DeepSeek Harness CUA (@deepseek-ai/dsh, profile: cua-mcp) 的安装与 Molibot MCP 配置。`,
    `当前环境：${platform}/${arch}。`,
    error ? `刚才在设置页一键安装/配置时遇到错误：${error}` : "",
    `参考文档：https://github.com/deepseek-ai/deepseek-harness/tree/master/packages/computer-use/cua-mcp`,
    `请检查 Node.js / npm 环境与 macOS 辅助功能/屏幕录制权限，确保 \`dsh --profile cua-mcp\` 能正常启动。`
  ].filter(Boolean).join("\n");
}
