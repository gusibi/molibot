import type {
  DesktopPluginItem,
  DesktopPluginKind,
  DesktopPluginSource,
  DesktopPluginStatus,
  DesktopPluginsSummary
} from "$lib/shared/desktop";
import { DEFAULT_MEMORY_IDLE_EXTRACTION_MINUTES, type RuntimeSettings } from "$lib/server/settings/schema";
import { sanitizeMemoryIdleExtractionMinutes } from "$lib/server/settings/sanitize";
import type { PluginCatalog, PluginSettingField } from "$lib/server/plugins/types";
import { getProjectStore } from "$lib/server/projects/store";
import { buildModelOptions } from "$lib/server/settings/modelSwitch";
import { isAbsolute } from "node:path";
import { listMemoryReflectionNotificationTargets, memoryReflectionNotificationTargetValue, resolveMemoryReflectionNotificationTarget } from "$lib/server/agent/taskScheduler";
import { resolveEmbeddingTarget } from "$lib/server/memory/activeProvider.js";

const KNOWN_KINDS: readonly DesktopPluginKind[] = ["channel", "provider", "feature", "memory-backend"];
const KNOWN_STATUSES: readonly DesktopPluginStatus[] = ["active", "error", "discovered"];

/**
 * The slice of an installed plugin catalog entry the Desktop mapper reads. The
 * `manifestPath`/`entryPath` (absolute on-disk paths) and `settingsFields`
 * (field definitions that can describe credential inputs) exist on the source
 * entry but are intentionally untyped here so they are dropped.
 */
interface SharedPluginEntry {
  kind?: string;
  key: string;
  name: string;
  version?: string;
  description?: string;
  source?: string;
  status?: string;
  enabled?: boolean;
  error?: string;
  settingsKey?: string;
  settingsFields?: PluginSettingField[];
}

interface SharedPluginCatalog {
  channels?: SharedPluginEntry[];
  providers?: SharedPluginEntry[];
  features?: SharedPluginEntry[];
  memoryBackends?: SharedPluginEntry[];
}

function coerceKind(value: unknown): DesktopPluginKind {
  return (KNOWN_KINDS as readonly string[]).includes(value as string)
    ? (value as DesktopPluginKind)
    : "feature";
}

function coerceStatus(value: unknown): DesktopPluginStatus {
  return (KNOWN_STATUSES as readonly string[]).includes(value as string)
    ? (value as DesktopPluginStatus)
    : "discovered";
}

/**
 * Maps an installed plugin catalog entry into a path-safe Desktop view. The
 * absolute `manifestPath`/`entryPath` and the `settingsFields` definitions are
 * dropped — the desktop list only needs identity, version, source, status, and
 * enabled state.
 */
export function buildDesktopPluginItem(entry: SharedPluginEntry, kindHint: DesktopPluginKind): DesktopPluginItem {
  return {
    kind: entry.kind ? coerceKind(entry.kind) : kindHint,
    key: entry.key,
    name: entry.name || entry.key,
    version: entry.version ?? "",
    description: entry.description ?? "",
    source: entry.source === "external" ? "external" : "built-in",
    status: coerceStatus(entry.status),
    enabled: entry.enabled !== false,
    error: entry.error ?? ""
  };
}

// Text-model options for the daily-materials scan-model picker. Tolerant of a
// partial settings object (buildModelOptions can throw on incomplete input).
function scanModelOptions(settings?: RuntimeSettings): Array<{ value: string; label: string }> {
  if (!settings) return [];
  try {
    return buildModelOptions(settings, "text").map((option) => ({ value: option.key, label: option.label }));
  } catch {
    return [];
  }
}

export function buildDesktopPluginsSummary(catalog: SharedPluginCatalog, settings?: RuntimeSettings, projects: Array<{ value: string; label: string }> = []): DesktopPluginsSummary {
  const groups: Array<[DesktopPluginKind, SharedPluginEntry[] | undefined]> = [
    ["channel", catalog.channels],
    ["provider", catalog.providers],
    ["feature", catalog.features],
    ["memory-backend", catalog.memoryBackends]
  ];

  const items: DesktopPluginItem[] = [];
  for (const [kind, entries] of groups) {
    if (!Array.isArray(entries)) continue;
    for (const entry of entries) items.push(buildDesktopPluginItem(entry, kind));
  }
  const reflectionNotificationTargets = listMemoryReflectionNotificationTargets(settings);
  const reflectionNotificationTarget = resolveMemoryReflectionNotificationTarget(settings);

  return {
    items,
    counts: {
      total: items.length,
      active: items.filter((item) => item.status === "active").length,
      external: items.filter((item) => item.source === "external").length
    },
    memory: {
      enabled: settings?.plugins.memory.enabled ?? false,
      backend: settings?.plugins.memory.backend ?? "json-file",
      embedding: (() => {
        const target = settings ? resolveEmbeddingTarget(settings) : null;
        return target
          ? { providerId: target.id, providerName: target.name || target.id, model: target.model }
          : null;
      })(),
      idleExtractionMinutes: settings?.plugins.memory.idleExtractionMinutes ?? DEFAULT_MEMORY_IDLE_EXTRACTION_MINUTES,
      reflectionTime: settings?.plugins.memory.reflectionTime ?? "03:00",
      reflectionModelKey: settings?.plugins.memory.reflectionModelKey ?? "",
      reflectionNotifications: settings?.plugins.memory.reflectionNotifications ?? true,
      reflectionNotificationTarget: reflectionNotificationTarget ? memoryReflectionNotificationTargetValue(reflectionNotificationTarget) : "",
      reflectionNotificationTargets: reflectionNotificationTargets.map(({ value, label }) => ({ value, label })),
      dailyMaterials: settings?.plugins.memory.dailyMaterials ?? { enabled: false, time: "23:30", projectId: "", dir: "content/daily-materials", promptPath: "templates/daily-material-prompt.md", notifications: true, scanTokenBudget: 120000, scanModelKey: "" },
      projects,
      scanModels: scanModelOptions(settings),
      backends: [
        { value: "json-file", label: "json-file" },
        ...((catalog.memoryBackends ?? []).filter((entry) => entry.key !== "json-file").map((entry) => ({ value: entry.key, label: entry.name || entry.key })))
      ]
    },
    featureSettings: (catalog.features ?? []).filter((entry) => entry.settingsKey && entry.settingsFields?.length).map((entry) => {
      const pluginSettings = settings ? (settings.plugins as unknown as Record<string, Record<string, unknown>>)[entry.settingsKey!] ?? {} : {};
      return {
        pluginKey: entry.key,
        name: entry.name || entry.key,
        description: entry.description ?? "",
        fields: (entry.settingsFields ?? []).map((field) => {
          const raw = pluginSettings[field.key] ?? field.defaultValue ?? (field.type === "boolean" ? false : "");
          return {
            pluginKey: entry.key,
            key: field.key,
            label: field.label,
            type: field.type,
            description: field.description ?? "",
            placeholder: field.placeholder ?? "",
            required: field.required === true,
            options: field.options?.map((option) => ({ ...option })) ?? [],
            value: field.type === "password" ? "" : field.type === "boolean" ? Boolean(raw) : String(raw ?? ""),
            configured: field.type === "password" && Boolean(raw)
          };
        })
      };
    })
  };
}

export function buildDesktopPluginsSettings(settings: RuntimeSettings, catalog: PluginCatalog, input: import("$lib/shared/desktop").DesktopPluginsUpdateRequest, projects = getProjectStore()): RuntimeSettings["plugins"] {
  const allowedBackends = new Set(["json-file", ...catalog.memoryBackends.map((entry) => entry.key)]);
  if (!allowedBackends.has(input.memoryBackend)) throw new Error("Unknown memory backend");
  const next = structuredClone(settings.plugins) as unknown as Record<string, unknown>;
  const dailyMaterials = input.memoryDailyMaterials ?? settings.plugins.memory.dailyMaterials ?? { enabled: false, time: "23:30", projectId: "", dir: "content/daily-materials", promptPath: "templates/daily-material-prompt.md", notifications: true, scanTokenBudget: 120000, scanModelKey: "" };
  const projectId = String(dailyMaterials?.projectId ?? "").trim();
  if (projectId && !projects.get(projectId)) throw new Error("Unknown daily materials project");
  const notificationOptions = listMemoryReflectionNotificationTargets(settings);
  const requestedNotificationTarget = String(input.memoryReflectionNotificationTarget ?? "").trim();
  const reflectionNotificationTarget = requestedNotificationTarget
    ? notificationOptions.find((option) => option.value === requestedNotificationTarget)?.target
    : settings.plugins.memory.reflectionNotificationTarget;
  if (requestedNotificationTarget && !reflectionNotificationTarget) throw new Error("Unknown or unauthorized reflection notification target");
  const relativeSetting = (value: unknown, fallback: string): string => {
    const normalized = String(value ?? "").trim();
    if (!normalized) return fallback;
    if (isAbsolute(normalized) || normalized.split(/[\\/]+/).includes("..")) throw new Error("Daily materials paths must stay relative to the project");
    return normalized;
  };
  next.memory = {
    enabled: input.memoryEnabled,
    backend: input.memoryBackend,
    idleExtractionMinutes: sanitizeMemoryIdleExtractionMinutes(
      input.memoryIdleExtractionMinutes,
      settings.plugins.memory.idleExtractionMinutes ?? DEFAULT_MEMORY_IDLE_EXTRACTION_MINUTES
    ),
    reflectionTime: /^([01]\d|2[0-3]):[0-5]\d$/.test(input.memoryReflectionTime) ? input.memoryReflectionTime : "03:00",
    reflectionModelKey: input.memoryReflectionModelKey ?? settings.plugins.memory.reflectionModelKey ?? "",
    reflectionNotifications: Boolean(input.memoryReflectionNotifications),
    reflectionNotificationTarget: reflectionNotificationTarget ?? null,
    dailyMaterials: {
      enabled: Boolean(dailyMaterials?.enabled),
      time: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(dailyMaterials?.time ?? "")) ? dailyMaterials.time : "23:30",
      projectId,
      dir: relativeSetting(dailyMaterials?.dir, "content/daily-materials"),
      promptPath: relativeSetting(dailyMaterials?.promptPath, "templates/daily-material-prompt.md"),
      notifications: Boolean(dailyMaterials?.notifications),
      scanTokenBudget: (() => {
        const n = Number(dailyMaterials?.scanTokenBudget);
        if (!Number.isFinite(n) || n <= 0) return 120000;
        return Math.min(900000, Math.max(8000, Math.round(n)));
      })(),
      scanModelKey: String(dailyMaterials?.scanModelKey ?? "").trim()
    }
  };

  for (const plugin of catalog.features) {
    if (!plugin.settingsKey || !plugin.settingsFields?.length) continue;
    const current = { ...((next[plugin.settingsKey] as Record<string, unknown> | undefined) ?? {}) };
    const values = input.values[plugin.key] ?? {};
    const secrets = input.secretValues?.[plugin.key] ?? {};
    const clearSecrets = new Set(input.clearSecrets?.[plugin.key] ?? []);
    for (const field of plugin.settingsFields) {
      if (field.type === "password") {
        if (clearSecrets.has(field.key)) current[field.key] = "";
        else if (String(secrets[field.key] ?? "").trim()) current[field.key] = String(secrets[field.key]).trim();
        continue;
      }
      if (!(field.key in values)) continue;
      const value = values[field.key];
      if (field.type === "boolean") current[field.key] = Boolean(value);
      else if (field.type === "select") {
        const normalized = String(value ?? "").trim();
        if (!(field.options ?? []).some((option) => option.value === normalized)) throw new Error(`Invalid value for ${field.key}`);
        current[field.key] = normalized;
      } else current[field.key] = String(value ?? "").trim();
    }
    next[plugin.settingsKey] = current;
  }
  return next as unknown as RuntimeSettings["plugins"];
}
