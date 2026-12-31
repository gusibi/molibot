import { inspectLiveReplyConfig } from "$lib/server/superMomo/liveSummary.js";
import { sanitizeSuperMomoLiveReplySettings } from "$lib/server/settings/sanitize.js";
import { buildModelOptions } from "$lib/server/settings/modelSwitch.js";
import type { RuntimeSettings } from "$lib/server/settings/schema.js";
import type { SuperMomoLiveReplyConfig } from "$lib/shared/superMomo.js";

export interface SuperMomoLiveReplyModelOption {
  key: string;
  label: string;
  thinkingOffSupported: boolean;
}

export interface SuperMomoLiveReplySettingsView {
  config: SuperMomoLiveReplyConfig;
  options: SuperMomoLiveReplyModelOption[];
}

interface RuntimeLike {
  getSettings(): RuntimeSettings;
  updateSettings(patch: Partial<RuntimeSettings>): void;
}

export function readSuperMomoLiveReplySettings(runtime: RuntimeLike): SuperMomoLiveReplySettingsView {
  const settings = runtime.getSettings();
  const config = inspectLiveReplyConfig(settings);
  const options = buildModelOptions(settings, "text").map((option) => ({
    key: option.key,
    label: option.alias?.trim() || option.label || option.key,
    thinkingOffSupported: option.thinkingLevels.includes("off")
  }));
  return { config, options };
}

export function updateSuperMomoLiveReplySettings(
  runtime: RuntimeLike,
  input: { enabled?: unknown; modelKey?: unknown }
): SuperMomoLiveReplySettingsView {
  const settings = runtime.getSettings();
  const current = settings.superMomoLiveReply ?? { enabled: false, modelKey: "" };
  const next = sanitizeSuperMomoLiveReplySettings({
    enabled: input.enabled === undefined ? current.enabled : input.enabled,
    modelKey: input.modelKey === undefined ? current.modelKey : input.modelKey
  }, current);
  const view = readSuperMomoLiveReplySettings(runtime);
  if (next.enabled && !next.modelKey) throw new Error("live_reply_model_required");
  const modelChanged = next.modelKey !== current.modelKey;
  if (next.modelKey && (next.enabled || modelChanged) && !view.options.some((option) => option.key === next.modelKey)) {
    throw new Error("live_reply_model_unavailable");
  }
  runtime.updateSettings({ superMomoLiveReply: next });
  return readSuperMomoLiveReplySettings(runtime);
}
