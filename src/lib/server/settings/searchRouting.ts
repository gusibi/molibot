import type { DesktopSearchRoutingUpdate, DesktopSearchTargetSettings } from "$lib/shared/desktop.js";
import type { RuntimeSettings } from "$lib/server/settings/schema.js";

function targetSettings(
  input: DesktopSearchTargetSettings | undefined,
  fallback: DesktopSearchTargetSettings
): DesktopSearchTargetSettings {
  return {
    localEnabled: typeof input?.localEnabled === "boolean" ? input.localEnabled : fallback.localEnabled,
    decisionEnabled: typeof input?.decisionEnabled === "boolean" ? input.decisionEnabled : fallback.decisionEnabled
  };
}

/**
 * Entity-level search routing settings.
 *
 * The decision-model routing reuses a decision model configured in Adaptive
 * Thinking, so saving only validates the reference and never touches Provider
 * credentials or the rest of the runtime settings object.
 */
export function buildSearchRoutingSettings(
  settings: RuntimeSettings,
  input: DesktopSearchRoutingUpdate
): RuntimeSettings["searchRouting"] {
  const decisionModelId = String(input.decisionModelId ?? "").trim();
  if (
    decisionModelId
    && !settings.adaptiveThinking.decisionModels.some(
      (model) => model.id === decisionModelId && model.enabled !== false
    )
  ) {
    throw new Error("Select an enabled decision model");
  }
  const fallback = settings.searchRouting;
  const timeoutMs = Number(input.timeoutMs);
  const minConfidence = Number(input.minConfidence);
  return {
    decisionModelId,
    timeoutMs: Number.isFinite(timeoutMs) ? Math.min(60000, Math.max(1000, timeoutMs)) : fallback.timeoutMs,
    minConfidence: Number.isFinite(minConfidence) ? Math.min(1, Math.max(0, minConfidence)) : fallback.minConfidence,
    skills: targetSettings(input.skills, fallback.skills),
    tools: targetSettings(input.tools, fallback.tools),
    mcp: targetSettings(input.mcp, fallback.mcp)
  };
}
