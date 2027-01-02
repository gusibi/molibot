import { sanitizeAttentionDigestSettings } from "$lib/server/settings/sanitize.js";
import type { RuntimeSettings } from "$lib/server/settings/schema.js";
import type { AttentionDigestConfig } from "$lib/shared/attentionDigest.js";

export interface AttentionDigestSettingsView {
  config: AttentionDigestConfig;
}

interface RuntimeLike {
  getSettings(): RuntimeSettings;
  updateSettings(patch: Partial<RuntimeSettings>): RuntimeSettings;
}

export function readAttentionDigestSettings(runtime: RuntimeLike): AttentionDigestSettingsView {
  return { config: runtime.getSettings().attentionDigest };
}

/**
 * Applies a partial settings patch. Sanitizing against the current config keeps
 * every untouched field intact, and `runtime.updateSettings` restarts the task
 * scheduler so the managed poll event follows source toggles immediately.
 */
export function updateAttentionDigestSettings(
  runtime: RuntimeLike,
  input: unknown
): AttentionDigestSettingsView {
  const current = runtime.getSettings().attentionDigest;
  const next = sanitizeAttentionDigestSettings(input, current);
  const updated = runtime.updateSettings({ attentionDigest: next });
  return { config: updated.attentionDigest };
}
