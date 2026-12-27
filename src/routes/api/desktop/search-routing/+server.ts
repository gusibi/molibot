import { json } from "@sveltejs/kit";
import type { RequestHandler } from "@sveltejs/kit";
import { getRuntime } from "$lib/server/app/runtime";
import { listAvailableDecisionModelIds } from "$lib/server/agent/decision/adaptiveThinking";
import { buildModelOptions } from "$lib/server/settings/modelSwitch";
import { updateSkillsConfig } from "$lib/server/settings/handlers/skills";
import { buildSearchRoutingSettings } from "$lib/server/settings/searchRouting";
import type { DecisionModelSettings, RuntimeSettings } from "$lib/server/settings";
import type {
  DesktopSearchRoutingConfig,
  DesktopSearchRoutingResponse,
  DesktopSearchRoutingUpdate
} from "$lib/shared/desktop";

/**
 * Search routing configuration: skills, deferred tools, and loaded MCP tools
 * share one decision model. Credentials stay on the server and the client only
 * sees which configured models are usable.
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

async function readConfig(): Promise<DesktopSearchRoutingConfig> {
  const settings = getRuntime().getSettings();
  const routing = settings.searchRouting;
  const available = new Set(await listAvailableDecisionModelIds(settings).catch(() => []));
  const decisionModels = settings.adaptiveThinking.decisionModels
    .filter((model) => model.enabled !== false)
    .map((model) => ({
      id: model.id,
      name: decisionModelName(settings, model),
      provider: model.provider,
      ready: available.has(model.id)
    }));
  const activeDecisionModelId = routing.decisionModelId.trim()
    || settings.adaptiveThinking.selectedDecisionModelId.trim();
  return {
    decisionModelId: routing.decisionModelId ?? "",
    timeoutMs: Number(routing.timeoutMs ?? 8000),
    minConfidence: Number(routing.minConfidence ?? 0.6),
    skills: { ...routing.skills },
    tools: { ...routing.tools },
    mcp: { ...routing.mcp },
    decisionModels,
    activeDecisionModelId
  };
}

export const GET: RequestHandler = async () => {
  const response: DesktopSearchRoutingResponse = { ok: true, routing: await readConfig() };
  return json(response, { headers: { "Cache-Control": "no-store" } });
};

export const PUT: RequestHandler = async ({ request }) => {
  try {
    const body = (await request.json()) as DesktopSearchRoutingUpdate;
    const runtime = getRuntime();
    const searchRouting = buildSearchRoutingSettings(runtime.getSettings(), body);
    updateSkillsConfig(runtime, { searchRouting });
    const response: DesktopSearchRoutingResponse = { ok: true, routing: await readConfig() };
    return json(response, { headers: { "Cache-Control": "no-store" } });
  } catch (cause) {
    return json(
      { ok: false, error: cause instanceof Error ? cause.message : String(cause) },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }
};
