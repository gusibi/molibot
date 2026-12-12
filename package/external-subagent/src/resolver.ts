import { execFile, execSync, spawn, spawnSync } from "node:child_process";
import { accessSync, constants, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import fixPath from "fix-path";
import type {
  ExternalSubagentCliAdapter,
  ExternalSubagentProviderId,
  ProviderAvailability
} from "./types.js";

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);

// GUI app contexts (.app bundle on macOS, packaged Windows app) do not inherit
// the user's shell PATH. Run fixPath() once at module load, and supplement it
// below with cached login-shell hydration + deterministic candidate directories.
fixPath();

export const TARGET_DEPENDENCIES: Record<string, string> = {
  codex: "@openai/codex@latest",
  "claude-code": "@anthropic-ai/claude-code@latest"
};

let cachedLoginShellPath: string | null | undefined;

function readLoginShellPath(): string | null {
  if (cachedLoginShellPath !== undefined) {
    return cachedLoginShellPath;
  }
  if (process.platform === "win32") {
    cachedLoginShellPath = null;
    return null;
  }

  const shell = process.env.SHELL || (process.platform === "darwin" ? "/bin/zsh" : "/bin/sh");
  const startMarker = "__MOLIBOT_PATH_START__";
  const endMarker = "__MOLIBOT_PATH_END__";
  const cmd = `printf "${startMarker}%s${endMarker}" "$PATH"`;

  for (const flags of [["-lc", cmd], ["-ilc", cmd]]) {
    try {
      const res = spawnSync(shell, flags, {
        stdio: ["ignore", "pipe", "ignore"],
        encoding: "utf8",
        timeout: 2500
      });
      if (res.status === 0 && typeof res.stdout === "string") {
        const startIdx = res.stdout.indexOf(startMarker);
        const endIdx = res.stdout.indexOf(endMarker, startIdx + startMarker.length);
        if (startIdx !== -1 && endIdx !== -1) {
          const extracted = res.stdout.slice(startIdx + startMarker.length, endIdx).trim();
          if (extracted.length > 0) {
            cachedLoginShellPath = extracted;
            return cachedLoginShellPath;
          }
        }
      }
    } catch {
      // Try next fallback
    }
  }

  cachedLoginShellPath = null;
  return null;
}

function compareSemverDesc(a: string, b: string): number {
  const parse = (v: string): number[] =>
    v.replace(/^v/i, "").split(".").map((part) => Number.parseInt(part, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const diff = (pb[i] ?? 0) - (pa[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function listVersionedNodeBins(baseDir: string, suffix: string[]): string[] {
  if (!existsSync(baseDir)) return [];
  try {
    const entries = readdirSync(baseDir).sort(compareSemverDesc);
    const dirs: string[] = [];
    for (const entry of entries) {
      const candidate = join(baseDir, entry, ...suffix);
      if (existsSync(candidate)) {
        dirs.push(candidate);
      }
    }
    return dirs;
  } catch {
    return [];
  }
}

/**
 * Deterministic cross-platform directories where user CLIs commonly live even
 * when launched from a GUI app bundle with a minimal PATH.
 */
export function getStandardCliSearchDirs(platform: NodeJS.Platform = process.platform): string[] {
  const home = os.homedir();
  if (platform === "win32") {
    const localAppData = process.env.LOCALAPPDATA || join(home, "AppData", "Local");
    const appData = process.env.APPDATA || join(home, "AppData", "Roaming");
    return [
      join(home, ".local", "bin"),
      join(localAppData, "Programs", "claude"),
      join(localAppData, "antigravity"),
      join(appData, "npm"),
      join(home, ".volta", "bin"),
      join(home, ".bun", "bin"),
      join(localAppData, "pnpm")
    ];
  }

  const dirs = [
    join(home, ".local", "bin"),
    ...(platform === "darwin" ? ["/opt/homebrew/bin"] : []),
    "/usr/local/bin",
    "/usr/bin",
    join(home, ".claude", "local"),
    join(home, ".npm-global", "bin"),
    join(home, ".volta", "bin"),
    join(home, ".bun", "bin"),
    ...(platform === "darwin"
      ? [join(home, "Library", "pnpm")]
      : [join(home, ".local", "share", "pnpm")]),
    join(home, ".asdf", "shims"),
    join(home, ".local", "share", "mise", "shims"),
    ...listVersionedNodeBins(join(home, ".nvm", "versions", "node"), ["bin"]),
    ...listVersionedNodeBins(join(home, ".fnm", "node-versions"), ["installation", "bin"])
  ];

  return dirs;
}

/**
 * Returns a deduplicated PATH string merging process.env.PATH, the user's login
 * shell PATH, and standard cross-platform CLI directories.
 */
export function getAugmentedPath(extraDirs: readonly string[] = []): string {
  const seen = new Set<string>();
  const ordered: string[] = [];

  const pushPathString = (raw?: string | null): void => {
    if (!raw) return;
    for (const part of raw.split(delimiter)) {
      const trimmed = part.trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        ordered.push(trimmed);
      }
    }
  };

  pushPathString(process.env.PATH);
  pushPathString(readLoginShellPath());
  for (const dir of extraDirs) {
    if (dir && !seen.has(dir)) {
      seen.add(dir);
      ordered.push(dir);
    }
  }
  for (const dir of getStandardCliSearchDirs()) {
    if (dir && !seen.has(dir)) {
      seen.add(dir);
      ordered.push(dir);
    }
  }

  return ordered.join(delimiter);
}

function isExecutableFile(filePath: string): boolean {
  try {
    const stat = statSync(filePath);
    if (!stat.isFile()) return false;
    if (process.platform === "win32") return true;
    accessSync(filePath, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function candidateFilenames(name: string, platform: NodeJS.Platform = process.platform): string[] {
  if (platform !== "win32") return [name];
  if (/\.(exe|cmd|bat|ps1)$/i.test(name)) return [name];
  return [`${name}.exe`, `${name}.cmd`, `${name}.bat`, name];
}

/**
 * Finds an executable across PATH, login shell PATH, and deterministic fallback directories.
 */
export function findExecutableInPath(
  name: string,
  extraSearchDirs: readonly string[] = []
): string | null {
  const augmented = getAugmentedPath(extraSearchDirs);
  const dirs = augmented.split(delimiter).filter(Boolean);
  const names = candidateFilenames(name);

  for (const dir of dirs) {
    for (const fileName of names) {
      const fullPath = join(dir, fileName);
      if (isExecutableFile(fullPath)) {
        return fullPath;
      }
    }
  }

  // Final OS lookup fallback
  try {
    const cmd = process.platform === "win32" ? `where ${name}` : `which ${name}`;
    const output = execSync(cmd, {
      stdio: ["ignore", "pipe", "ignore"],
      encoding: "utf8",
      env: { ...process.env, PATH: augmented },
      timeout: 2000
    }).trim();
    const firstLine = output.split(/\r?\n/)[0]?.trim();
    if (firstLine && isExecutableFile(firstLine)) {
      return firstLine;
    }
  } catch {
    // Not found
  }
  return null;
}

export function extractSemver(raw: string): string | undefined {
  const match = raw.match(/\b(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)\b/);
  return match?.[1];
}

export async function probeExecutableVersion(
  executablePath: string,
  versionArgs: readonly string[] = ["--version"],
  parseVersion?: (stdout: string, stderr: string) => string | undefined,
  env?: NodeJS.ProcessEnv
): Promise<string | undefined> {
  const isJs = /\.(c|m)?js$/i.test(executablePath);
  const cmd = isJs ? process.execPath : executablePath;
  const args = isJs ? [executablePath, ...versionArgs] : [...versionArgs];

  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, {
      env: env ?? { ...process.env, PATH: getAugmentedPath(), NO_COLOR: "1" },
      timeout: 3000,
      maxBuffer: 128 * 1024
    });
    if (parseVersion) {
      return parseVersion(stdout, stderr);
    }
    return extractSemver(`${stdout}\n${stderr}`);
  } catch (err: any) {
    const combined = `${err?.stdout ?? ""}\n${err?.stderr ?? ""}`;
    if (parseVersion) {
      return parseVersion(String(err?.stdout ?? ""), String(err?.stderr ?? ""));
    }
    return extractSemver(combined);
  }
}

function resolvePackageDir(
  pkgDir: string,
  binName?: string
): { packagePath: string; executablePath?: string; version?: string } | null {
  const pkgPath = join(pkgDir, "package.json");
  if (!existsSync(pkgPath)) return null;
  try {
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
    let binRel: string | undefined;
    if (typeof pkg.bin === "string") {
      binRel = pkg.bin;
    } else if (pkg.bin && typeof pkg.bin === "object") {
      binRel = (binName ? pkg.bin[binName] : undefined) || Object.values(pkg.bin)[0];
    }
    return {
      packagePath: pkgDir,
      executablePath: binRel ? resolve(pkgDir, binRel) : undefined,
      version: typeof pkg.version === "string" ? pkg.version : undefined
    };
  } catch {
    return null;
  }
}

function platformInstallHint(adapter: ExternalSubagentCliAdapter): string | undefined {
  if (!adapter.meta.installHint) return undefined;
  if (process.platform === "win32" && adapter.meta.installHint.win32) {
    return adapter.meta.installHint.win32;
  }
  return adapter.meta.installHint.posix;
}

/**
 * Unified 5-stage resolver for any CLI adapter:
 * 1. Explicit customPath (executable or npm package dir)
 * 2. System CLI (PATH + login shell PATH + deterministic cross-platform dirs)
 * 3. Plugin data runtimesDir (if adapter declares an npmPackage)
 * 4. Project node_modules (if adapter declares an npmPackage)
 * Followed by optional version + zero-token auth probes.
 */
export async function resolveAdapter(
  adapter: ExternalSubagentCliAdapter,
  options?: {
    customPath?: string;
    runtimesDir?: string;
    checkAuth?: boolean;
    probeVersion?: boolean;
  }
): Promise<ProviderAvailability> {
  const canInstall = Boolean(adapter.meta.npmPackage);
  const installHint = platformInstallHint(adapter);
  const extraDirs = adapter.getExtraSearchPaths?.(process.platform) ?? [];
  const augmentedEnv: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: getAugmentedPath(extraDirs),
    NO_COLOR: "1"
  };

  let resolved: ProviderAvailability | null = null;

  // 1. Explicit custom path
  if (options?.customPath && options.customPath.trim()) {
    const custom = resolve(options.customPath.trim());
    if (!existsSync(custom)) {
      return {
        available: false,
        source: "custom",
        canInstall,
        installHint,
        error: `Custom ${adapter.meta.label} path does not exist: ${options.customPath}`
      };
    }

    const fromPkg = resolvePackageDir(custom, adapter.meta.npmPackage?.binName);
    if (fromPkg) {
      resolved = {
        available: Boolean(fromPkg.executablePath || fromPkg.packagePath),
        source: "custom",
        packagePath: fromPkg.packagePath,
        executablePath: fromPkg.executablePath,
        version: fromPkg.version,
        canInstall,
        installHint
      };
    } else {
      resolved = {
        available: true,
        source: "custom",
        executablePath: custom,
        canInstall,
        installHint
      };
    }
  }

  // 2. System CLI (preferred over stale plugin-managed copies)
  if (!resolved) {
    for (const binaryName of adapter.meta.binaryNames) {
      const systemCli = findExecutableInPath(binaryName, extraDirs);
      if (systemCli) {
        resolved = {
          available: true,
          source: "system",
          executablePath: systemCli,
          canInstall,
          installHint
        };
        break;
      }
    }
  }

  // 3. Plugin data runtimesDir
  if (!resolved && options?.runtimesDir && adapter.meta.npmPackage) {
    const pkgParts = adapter.meta.npmPackage.name.split("/");
    const candidateDir = join(options.runtimesDir, "node_modules", ...pkgParts);
    const fromPkg = resolvePackageDir(candidateDir, adapter.meta.npmPackage.binName);
    if (fromPkg && fromPkg.executablePath) {
      resolved = {
        available: true,
        source: "installed",
        packagePath: fromPkg.packagePath,
        executablePath: fromPkg.executablePath,
        version: fromPkg.version,
        canInstall,
        installHint
      };
    }
  }

  // 4. Project node_modules
  if (!resolved && adapter.meta.npmPackage) {
    try {
      const pkgJsonPath = require.resolve(`${adapter.meta.npmPackage.name}/package.json`);
      const fromPkg = resolvePackageDir(dirname(pkgJsonPath), adapter.meta.npmPackage.binName);
      if (fromPkg && fromPkg.executablePath) {
        resolved = {
          available: true,
          source: "installed",
          packagePath: fromPkg.packagePath,
          executablePath: fromPkg.executablePath,
          version: fromPkg.version,
          canInstall,
          installHint
        };
      }
    } catch {
      // Not installed in project node_modules
    }
  }

  if (!resolved) {
    const hintSuffix = installHint ? ` Install via: ${installHint}` : "";
    return {
      available: false,
      canInstall,
      installHint,
      error: `${adapter.meta.label} CLI (${adapter.meta.binaryNames[0]}) not found.${hintSuffix}`
    };
  }

  // Probe live version if missing (or always for system/custom binaries)
  if (
    resolved.available &&
    resolved.executablePath &&
    !resolved.version &&
    options?.probeVersion !== false
  ) {
    resolved.version = await probeExecutableVersion(
      resolved.executablePath,
      adapter.versionArgs,
      adapter.parseVersion,
      augmentedEnv
    );
  }

  // Optional zero-token auth readiness check (for settings UI / diagnostics)
  if (
    resolved.available &&
    resolved.executablePath &&
    options?.checkAuth &&
    adapter.checkAuth
  ) {
    try {
      const auth = await adapter.checkAuth(resolved.executablePath, augmentedEnv);
      resolved.authStatus = auth.status;
      resolved.authDetail = auth.detail;
    } catch {
      resolved.authStatus = "unknown";
    }
  }

  return resolved;
}

/**
 * Installs a provider's npm runtime dependency into a dedicated directory using pnpm/npm.
 */
export async function installProviderRuntime(
  providerId: ExternalSubagentProviderId,
  targetDir: string,
  onProgress?: (message: string) => void,
  explicitSpec?: string
): Promise<{ success: boolean; error?: string }> {
  const spec = explicitSpec ?? TARGET_DEPENDENCIES[providerId];
  if (!spec) {
    return {
      success: false,
      error: `Provider '${providerId}' does not support automated npm runtime installation. Please install its CLI directly.`
    };
  }

  onProgress?.(`Installing ${spec} into ${targetDir}...`);
  mkdirSync(targetDir, { recursive: true });

  const env = { ...process.env, PATH: getAugmentedPath() };

  return new Promise((resolveResult) => {
    let packageManager = "pnpm";
    try {
      execSync("pnpm --version", { stdio: "ignore", env, timeout: 3000 });
    } catch {
      packageManager = "npm";
    }

    const args =
      packageManager === "pnpm"
        ? ["add", "--dir", targetDir, spec]
        : ["install", "--prefix", targetDir, spec];

    const child = spawn(packageManager, args, {
      cwd: targetDir,
      stdio: ["ignore", "pipe", "pipe"],
      env
    });

    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      onProgress?.(chunk.toString("utf8"));
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
      onProgress?.(chunk.toString("utf8"));
    });

    child.on("close", (code) => {
      if (code === 0) {
        onProgress?.(`Successfully installed ${spec}`);
        resolveResult({ success: true });
      } else {
        resolveResult({
          success: false,
          error: `Installation failed with exit code ${code}: ${stderr}`
        });
      }
    });

    child.on("error", (err) => {
      resolveResult({
        success: false,
        error: `Failed to spawn ${packageManager}: ${err.message}`
      });
    });
  });
}
