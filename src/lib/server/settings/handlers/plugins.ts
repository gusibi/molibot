import {
  RESERVED_PLUGIN_KEYS,
  sanitizeCloudflareHtmlPluginSettings,
  sanitizeHookPluginEntries,
  sanitizeMemoryIdleExtractionMinutes,
  sanitizePiExtensionSettings
} from "../sanitize.js";
import { defaultRuntimeSettings } from "../defaults.js";
import type { RuntimeSettings } from "../schema.js";
import { validatePluginSettings } from "../validators.js";
import { buildModelOptions } from "../modelSwitch.js";
import type { SettingsAccessor } from "./locale.js";

export type PluginsConfig = RuntimeSettings["plugins"];

export function readPluginsConfig(runtime: SettingsAccessor): PluginsConfig {
  return runtime.getSettings().plugins;
}

export function updatePluginsConfig(
  runtime: SettingsAccessor,
  pluginsPatch: Record<string, unknown>
): PluginsConfig {
  const current = runtime.getSettings();
  const merged: Record<string, unknown> = { ...current.plugins };

  if (pluginsPatch.memory && typeof pluginsPatch.memory === "object") {
    const mem = pluginsPatch.memory as Record<string, unknown> & {
      enabled?: unknown;
      backend?: unknown;
      core?: unknown;
      idleExtractionMinutes?: unknown;
      dailyMaterials?: unknown;
    };
    const currentMem = current.plugins.memory;
    let reflectionModelKey = currentMem.reflectionModelKey ?? "";
    if (mem.reflectionModelKey !== undefined) {
      if (typeof mem.reflectionModelKey !== "string") throw new Error("Invalid reflection model");
      const key = mem.reflectionModelKey.trim();
      if (key && key !== reflectionModelKey && !buildModelOptions(current, "text").some((model) => model.key === key)) {
        throw new Error("Unknown reflection model");
      }
      reflectionModelKey = key;
    }
    const memoryPatch = Object.fromEntries(Object.entries(mem).filter(([key]) => key !== "core"));
    merged.memory = {
      ...currentMem,
      ...memoryPatch,
      reflectionModelKey,
      enabled: mem.enabled === undefined ? currentMem.enabled : Boolean(mem.enabled),
      backend: String(mem.backend ?? mem.core ?? currentMem.backend ?? "").trim()
        || currentMem.backend
        || defaultRuntimeSettings.plugins.memory.backend,
      idleExtractionMinutes: sanitizeMemoryIdleExtractionMinutes(
        mem.idleExtractionMinutes,
        currentMem.idleExtractionMinutes
      ),
      dailyMaterials: mem.dailyMaterials && typeof mem.dailyMaterials === "object"
        ? { ...currentMem.dailyMaterials, ...mem.dailyMaterials as Record<string, unknown> }
        : currentMem.dailyMaterials
    };
  } else if (pluginsPatch.memoryIdleExtractionMinutes !== undefined) {
    const currentMem = current.plugins.memory;
    merged.memory = {
      ...currentMem,
      idleExtractionMinutes: sanitizeMemoryIdleExtractionMinutes(
        pluginsPatch.memoryIdleExtractionMinutes,
        currentMem.idleExtractionMinutes
      )
    };
  }

  if (pluginsPatch.cloudflareHtml !== undefined) {
    merged.cloudflareHtml = sanitizeCloudflareHtmlPluginSettings(
      pluginsPatch.cloudflareHtml,
      current.plugins.cloudflareHtml
    );
  }
  if (pluginsPatch.hooks !== undefined) {
    merged.hooks = sanitizeHookPluginEntries(pluginsPatch.hooks);
  }
  if (pluginsPatch.piExtensions !== undefined) {
    merged.piExtensions = sanitizePiExtensionSettings(
      pluginsPatch.piExtensions,
      current.plugins.piExtensions ?? defaultRuntimeSettings.plugins.piExtensions
    );
  }

  for (const [key, value] of Object.entries(pluginsPatch)) {
    if (RESERVED_PLUGIN_KEYS.includes(key)) continue;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      merged[key] = { ...(Object.fromEntries(Object.entries(current.plugins))[key] as Record<string, unknown> | undefined) ?? {}, ...value as Record<string, unknown> };
    }
  }

  const plugins = merged as unknown as PluginsConfig;
  const validationError = validatePluginSettings(current, { plugins });
  if (validationError) throw new Error(validationError);

  return runtime.updateSettings({ plugins }).plugins;
}
