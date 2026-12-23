import type { DesktopSkillSearchConfigUpdate } from "$lib/shared/desktop.js";
import type { RuntimeSettings } from "$lib/server/settings/schema.js";

/**
 * Entity-level Skill search settings.
 *
 * The decision-model routing reuses a decision model configured in Adaptive
 * Thinking, so saving only validates the reference and never touches Provider
 * credentials or the rest of the runtime settings object.
 */
export function buildSkillSearchSettings(
  settings: RuntimeSettings,
  input: DesktopSkillSearchConfigUpdate
): RuntimeSettings["skillSearch"] {
  const decisionModelId = input.decisionModelId.trim();
  if (
    decisionModelId
    && !settings.adaptiveThinking.decisionModels.some(
      (model) => model.id === decisionModelId && model.enabled !== false
    )
  ) {
    throw new Error("Select an enabled decision model");
  }
  const fallback = settings.skillSearch.decision;
  const timeoutMs = Number(input.timeoutMs);
  const minConfidence = Number(input.minConfidence);
  return {
    local: { enabled: Boolean(input.localEnabled) },
    decision: {
      enabled: Boolean(input.decisionEnabled),
      decisionModelId,
      timeoutMs: Number.isFinite(timeoutMs) ? Math.min(60000, Math.max(1000, timeoutMs)) : fallback.timeoutMs,
      minConfidence: Number.isFinite(minConfidence) ? Math.min(1, Math.max(0, minConfidence)) : fallback.minConfidence
    }
  };
}
