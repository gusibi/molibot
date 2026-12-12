import {
  listBuiltinAdapters,
  type BuiltinExternalSubagentProviderId,
  type ExternalSubagentProviderId
} from "#external-subagent";
import { getPluginConfigStore } from "$lib/server/plugins/contract/configStore.js";
import type { RuntimeSettings } from "$lib/server/settings/schema.js";

export interface ExternalSubagentProviderConfig {
  enabled: boolean;
  path?: string;
}

export interface ResolvedExternalSubagentConfig {
  enabled: boolean;
  antigravityEnabled: boolean;
  antigravityPath?: string;
  codexEnabled: boolean;
  codexPath?: string;
  claudeCodeEnabled: boolean;
  claudeCodePath?: string;
  providers: Record<string, ExternalSubagentProviderConfig>;
}

export type { BuiltinExternalSubagentProviderId, ExternalSubagentProviderId };

export function isExternalSubagentProviderEnabled(
  config: ResolvedExternalSubagentConfig,
  provider: ExternalSubagentProviderId
): boolean {
  if (!config.enabled) return false;
  if (config.providers[provider]) {
    return config.providers[provider]!.enabled;
  }
  switch (provider) {
    case "antigravity":
      return config.antigravityEnabled;
    case "claude-code":
      return config.claudeCodeEnabled;
    case "codex":
      return config.codexEnabled;
    default:
      return false;
  }
}

export function getExternalSubagentProviderPath(
  config: ResolvedExternalSubagentConfig,
  provider: ExternalSubagentProviderId
): string | undefined {
  if (config.providers[provider]) {
    return config.providers[provider]!.path;
  }
  switch (provider) {
    case "antigravity":
      return config.antigravityPath;
    case "claude-code":
      return config.claudeCodePath;
    case "codex":
      return config.codexPath;
    default:
      return undefined;
  }
}

export function assertExternalSubagentProviderEnabled(
  config: ResolvedExternalSubagentConfig,
  provider: ExternalSubagentProviderId
): void {
  if (!isExternalSubagentProviderEnabled(config, provider)) {
    throw new Error(`External subagent '${provider}' is disabled.`);
  }
}

/**
 * Resolves External Subagent configuration from the plugin-owned config store.
 * The master enabled switch comes from RuntimeSettings.plugins.entries["external-subagent"].
 * Once the plugin is enabled, each registered provider defaults to enabled unless
 * explicitly disabled (`false`), so auto-detected CLIs work out of the box.
 */
export function resolveExternalSubagentConfig(settings?: RuntimeSettings): ResolvedExternalSubagentConfig {
  const isHostEnabled = Boolean(settings?.plugins?.entries?.["external-subagent"]?.enabled);
  const providers: Record<string, ExternalSubagentProviderConfig> = {};

  if (!isHostEnabled) {
    for (const adapter of listBuiltinAdapters()) {
      providers[adapter.meta.id] = { enabled: false };
    }
    return {
      enabled: false,
      antigravityEnabled: false,
      codexEnabled: false,
      claudeCodeEnabled: false,
      providers
    };
  }

  const configStore = getPluginConfigStore();
  const readRes = configStore.readConfig("external-subagent", 1);
  const values = readRes.status === "ok" ? readRes.values : {};

  for (const adapter of listBuiltinAdapters()) {
    const enabledKey = adapter.meta.configKeys.enabled;
    const pathKey = adapter.meta.configKeys.path;
    const rawEnabled = values[enabledKey];
    const rawPath = values[pathKey];
    providers[adapter.meta.id] = {
      enabled: rawEnabled !== false,
      path: typeof rawPath === "string" && rawPath.trim() ? rawPath.trim() : undefined
    };
  }

  return {
    enabled: true,
    antigravityEnabled: providers["antigravity"]?.enabled ?? false,
    antigravityPath: providers["antigravity"]?.path,
    codexEnabled: providers["codex"]?.enabled ?? false,
    codexPath: providers["codex"]?.path,
    claudeCodeEnabled: providers["claude-code"]?.enabled ?? false,
    claudeCodePath: providers["claude-code"]?.path,
    providers
  };
}
