import { json } from "@sveltejs/kit";
import type { RequestHandler } from "@sveltejs/kit";
import { getRuntime } from "$lib/server/app/runtime";
import { listAvailableDecisionModelIds } from "$lib/server/agent/decision/adaptiveThinking";
import { buildModelOptions } from "$lib/server/settings/modelSwitch";
import { updateSkillsConfig } from "$lib/server/settings/handlers/skills";
import { buildSkillSearchSettings } from "$lib/server/skills/searchSettings";
import type { DecisionModelSettings, RuntimeSettings } from "$lib/server/settings";
import type { DesktopSkillSearchConfig, DesktopSkillSearchConfigUpdate, DesktopSkillSearchConfigResponse } from "$lib/shared/desktop";

/**
 * Skill search configuration: one entity, saved on its own.
 *
 * Local matching and decision-model routing are the only two search paths; the
 * decision model itself is owned by Adaptive Thinking. Credentials stay on the
 * server and the client only sees which configured models are usable.
 */
function decisionModelName(settings: RuntimeSettings, model: DecisionModelSettings): string {
  if (model.provider === "llm") {
    const option = buildModelOptions(settings, "text").find((item) => item.key === model.llmModelKey);
    return option?.alias || option?.label || model.llmModelKey || "LLM";
  }
  if (model.provider === "custom-jev") return model.name || model.modelId || "Custom Jev";
  if (model.provider === "siliconflow") return model.modelId || "SiliconFlow";
  if (model.provider === "cloudflare") return "Cloudflare Jev";
  return "Jev";
}

async function readConfig(): Promise<DesktopSkillSearchConfig> {
  const settings = getRuntime().getSettings();
  const search = settings.skillSearch;
  const available = new Set(await listAvailableDecisionModelIds(settings).catch(() => []));
  const decisionModels = settings.adaptiveThinking.decisionModels
    .filter((model) => model.enabled !== false)
    .map((model) => ({
      id: model.id,
      name: decisionModelName(settings, model),
      provider: model.provider,
      ready: available.has(model.id)
    }));
  const activeDecisionModelId = search.decision.decisionModelId.trim()
    || settings.adaptiveThinking.selectedDecisionModelId.trim();
  return {
    localEnabled: search.local.enabled === true,
    decisionEnabled: search.decision.enabled === true,
    decisionModelId: search.decision.decisionModelId ?? "",
    timeoutMs: Number(search.decision.timeoutMs ?? 8000),
    minConfidence: Number(search.decision.minConfidence ?? 0.6),
    decisionModels,
    activeDecisionModelId
  };
}

export const GET: RequestHandler = async () => {
  const response: DesktopSkillSearchConfigResponse = { ok: true, search: await readConfig() };
  return json(response, { headers: { "Cache-Control": "no-store" } });
};

export const PUT: RequestHandler = async ({ request }) => {
  try {
    const body = (await request.json()) as DesktopSkillSearchConfigUpdate;
    const runtime = getRuntime();
    const skillSearch = buildSkillSearchSettings(runtime.getSettings(), body);
    updateSkillsConfig(runtime, { skillSearch });
    const response: DesktopSkillSearchConfigResponse = { ok: true, search: await readConfig() };
    return json(response, { headers: { "Cache-Control": "no-store" } });
  } catch (cause) {
    return json(
      { ok: false, error: cause instanceof Error ? cause.message : String(cause) },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }
};
