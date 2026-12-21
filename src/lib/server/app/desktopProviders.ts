import type { CustomProviderConfig, RuntimeSettings } from "$lib/server/settings/schema";
import { getPiCatalogModels as getModels } from "$lib/server/providers/piRuntime.js";
import { getPiProviders } from "$lib/server/providers/piRegistry.js";
import {
  findMolibotBuiltinProvider,
  getMolibotBuiltinProviders,
  toDesktopBuiltinProviderSummary
} from "$lib/server/providers/molibotBuiltins.js";
import type {
  DesktopProviderModel,
  DesktopProviderModelRole,
  DesktopProviderModelTag,
  DesktopProviderItem,
  DesktopProviderMode,
  DesktopProviderProtocol,
  DesktopProvidersSummary
} from "$lib/shared/desktop";
import { sanitizeOptionalThinkingFormat } from "$lib/server/settings/thinking";

const MODEL_TAGS = new Set<DesktopProviderModelTag>(["text", "vision", "audio_input", "stt", "tts", "tool"]);
const MODEL_ROLES = new Set<DesktopProviderModelRole>(["system", "user", "assistant", "tool", "developer"]);

function buildDesktopProviderModel(model: CustomProviderConfig["models"][number]): DesktopProviderModel {
  return {
    id: String(model.id ?? "").trim(),
    alias: String(model.alias ?? "").trim() || undefined,
    tags: (Array.isArray(model.tags) ? model.tags : []).filter((tag): tag is DesktopProviderModelTag => MODEL_TAGS.has(tag as DesktopProviderModelTag)),
    supportedRoles: (Array.isArray(model.supportedRoles) ? model.supportedRoles : []).filter((role): role is DesktopProviderModelRole => MODEL_ROLES.has(role as DesktopProviderModelRole)),
    contextWindow: typeof model.contextWindow === "number" && model.contextWindow > 0 ? model.contextWindow : undefined,
    samplingParams: model.samplingParams ? structuredClone(model.samplingParams) : undefined,
    enabled: model.enabled !== false,
    verification: { ...(model.verification ?? {}) }
  };
}

function coerceProtocol(value: unknown): DesktopProviderProtocol {
  return value === "anthropic" ? "anthropic" : "openai-compatible";
}

export function getBuiltinProviderModelIds(providerId: string): string[] {
  const piModels = getModels(providerId).map((model) => model.id);
  if (piModels.length > 0) return piModels;
  return [...(findMolibotBuiltinProvider(providerId)?.models ?? [])];
}

/**
 * Maps a custom provider config into a credential-safe Desktop view. The
 * `apiKey` (a provider secret) is dropped and replaced by the `hasApiKey`
 * boolean. Per-model verification details stay credential-safe.
 */
export function buildDesktopProviderItem(
  provider: CustomProviderConfig,
  defaultCustomProviderId: string
): DesktopProviderItem {
  const models = Array.isArray(provider.models) ? provider.models : [];
  return {
    id: provider.id,
    name: provider.name || provider.id,
    enabled: provider.enabled !== false,
    isDefault: provider.id === defaultCustomProviderId,
    protocol: coerceProtocol(provider.protocol),
    baseUrl: provider.baseUrl ?? "",
    hasApiKey: typeof provider.apiKey === "string" && provider.apiKey.trim().length > 0,
    modelCount: models.length,
    defaultModel: provider.defaultModel ?? "",
    embeddingModel: provider.embeddingModel ?? "",
    path: provider.path ?? "",
    sttPath: provider.sttPath ?? "",
    thinkingFormat: sanitizeOptionalThinkingFormat(provider.thinkingFormat) ?? null,
    models: models.map(buildDesktopProviderModel)
  };
}

export function buildDesktopProvidersSummary(settings: RuntimeSettings): DesktopProvidersSummary {
  const providerMode: DesktopProviderMode = settings.providerMode === "custom" ? "custom" : "pi";
  const providers = Array.isArray(settings.customProviders) ? settings.customProviders : [];
  const piBuiltins = getPiProviders().map((provider) => ({
    id: provider.id,
    name: provider.name,
    models: provider.models.map((model) => model.id),
    source: "pi" as const
  }));
  const piIds = new Set<string>(piBuiltins.map((provider) => provider.id));
  const molibotBuiltins = getMolibotBuiltinProviders()
    .filter((provider) => !piIds.has(provider.id))
    .map(toDesktopBuiltinProviderSummary);
  return {
    providerMode,
    piProvider: settings.piModelProvider ?? "",
    piModel: settings.piModelName ?? "",
    defaultCustomProviderId: settings.defaultCustomProviderId ?? "",
    builtinProviders: [...piBuiltins, ...molibotBuiltins],
    customProviders: providers.map((provider) =>
      buildDesktopProviderItem(provider, settings.defaultCustomProviderId ?? "")
    )
  };
}
