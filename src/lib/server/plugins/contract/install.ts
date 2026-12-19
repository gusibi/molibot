import fs from "node:fs";
import path from "node:path";
import { storagePaths } from "$lib/server/infra/db/storage.js";
import { isBuiltinPackageId } from "$lib/server/plugins/contract/builtinBootstrap.js";
import { readMolibotPluginManifest } from "$lib/server/plugins/contract/manifest.js";
import { isValidPluginId } from "$lib/server/plugins/contract/paths.js";
import { validatePluginCandidate } from "$lib/server/plugins/contract/validateCandidate.js";

const MAX_PLUGIN_BYTES = 64 * 1024 * 1024;
const SKIPPED_NAMES = new Set([".git", ".DS_Store", "node_modules"]);

export class PluginInstallError extends Error {
  constructor(
    message: string,
    public readonly status: 400 | 409 | 500 = 400
  ) {
    super(message);
    this.name = "PluginInstallError";
  }
}

export interface PluginDirectoryInstallResult {
  pluginId: string;
  name: string;
  version: string;
  replaced: boolean;
  alreadyInstalled: boolean;
  source: { kind: "directory"; label: string };
}

function copyDirectorySafely(sourceDir: string, targetDir: string): void {
  let totalBytes = 0;
  const walk = (from: string, to: string): void => {
    fs.mkdirSync(to, { recursive: true });
    for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
      if (SKIPPED_NAMES.has(entry.name)) continue;
      if (entry.isSymbolicLink()) continue;
      const fromPath = path.join(from, entry.name);
      const toPath = path.join(to, entry.name);
      if (entry.isDirectory()) {
        walk(fromPath, toPath);
        continue;
      }
      if (!entry.isFile()) continue;
      totalBytes += fs.statSync(fromPath).size;
      if (totalBytes > MAX_PLUGIN_BYTES) {
        throw new PluginInstallError("Plugin directory exceeds the 64 MB size limit.", 400);
      }
      fs.copyFileSync(fromPath, toPath);
    }
  };
  walk(sourceDir, targetDir);
}

/**
 * Installs or updates a contract plugin from a local directory into
 * `<dataDir>/plugins/packages/<pluginId>`.
 *
 * Resolves realpaths up front to reject the install root and its ancestors
 * (preventing recursive staging copy), validates the manifest inside a sibling
 * staging directory before swapping into place, and keeps a timestamped backup
 * when replacing an existing external copy.
 */
export function installContractPluginFromDirectory(
  rawPath: string,
  options?: { packagesDir?: string }
): PluginDirectoryInstallResult {
  const trimmed = String(rawPath ?? "").trim();
  if (!trimmed) {
    throw new PluginInstallError("Please provide a plugin directory path.", 400);
  }

  let sourceDir: string;
  try {
    sourceDir = fs.realpathSync(trimmed);
  } catch {
    throw new PluginInstallError("That directory does not exist.", 400);
  }
  if (!fs.statSync(sourceDir).isDirectory()) {
    throw new PluginInstallError("That path is not a directory.", 400);
  }

  const packagesRoot = options?.packagesDir ?? storagePaths.pluginsPackagesDir;
  fs.mkdirSync(packagesRoot, { recursive: true });
  const realRoot = fs.realpathSync(packagesRoot);

  const sourcePrefix = sourceDir.endsWith(path.sep) ? sourceDir : sourceDir + path.sep;
  if (sourceDir === realRoot || realRoot.startsWith(sourcePrefix)) {
    throw new PluginInstallError(
      "Choose a plugin directory, not the plugin install root or its parent.",
      400
    );
  }

  // Already inside the live packages root: validate in place and avoid copying
  // onto itself or discarding installed dependencies/origin.
  if (sourceDir.startsWith(realRoot + path.sep)) {
    const pluginId = path.basename(sourceDir);
    if (path.dirname(sourceDir) !== realRoot || !isValidPluginId(pluginId)) {
      throw new PluginInstallError("Choose the installed plugin's own top-level directory.", 400);
    }
    const validated = readMolibotPluginManifest(sourceDir, pluginId);
    if (!validated.ok) {
      throw new PluginInstallError(`Invalid plugin manifest: ${validated.error}`, 400);
    }
    return {
      pluginId,
      name: validated.value.manifest.name,
      version: validated.value.manifest.version,
      replaced: true,
      alreadyInstalled: true,
      source: { kind: "directory", label: pluginId }
    };
  }

  const stagingDir = path.join(
    realRoot,
    `.staging-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  );

  try {
    copyDirectorySafely(sourceDir, stagingDir);
    const validated = validatePluginCandidate(stagingDir);
    if (!validated.ok) {
      throw new PluginInstallError(`Invalid plugin manifest: ${validated.error}`, 400);
    }

    const manifest = validated.value.manifest;
    const pluginId = manifest.id;
    if (isBuiltinPackageId(pluginId)) {
      throw new PluginInstallError(
        `Built-in plugin "${pluginId}" cannot be overwritten by directory import.`,
        409
      );
    }

    const targetDir = path.join(realRoot, pluginId);
    const replaced = fs.existsSync(targetDir);
    let backupDir: string | null = null;
    if (replaced) {
      const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
      backupDir = `${targetDir}.backup-${timestamp}`;
      fs.renameSync(targetDir, backupDir);
    }

    try {
      fs.renameSync(stagingDir, targetDir);
    } catch (cause) {
      if (backupDir && fs.existsSync(backupDir) && !fs.existsSync(targetDir)) {
        try { fs.renameSync(backupDir, targetDir); } catch { /* best-effort rollback */ }
      }
      const message = cause instanceof Error ? cause.message : String(cause);
      throw new PluginInstallError(`Failed to install plugin: ${message}`, 500);
    }

    return {
      pluginId,
      name: manifest.name,
      version: manifest.version,
      replaced,
      alreadyInstalled: false,
      source: { kind: "directory", label: path.basename(sourceDir) }
    };
  } finally {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }
}
