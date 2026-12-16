import { json } from "@sveltejs/kit";
import type { RequestHandler } from "@sveltejs/kit";
import { ModelRegistryService } from "$lib/server/providers/modelRegistry";
import {
  builtinLiveModelTags,
  findCachedBuiltinLiveModel
} from "$lib/server/providers/builtinCatalog";

export const GET: RequestHandler = async ({ url }) => {
  const query = String(url.searchParams.get("query") ?? url.searchParams.get("id") ?? "").trim();
  const refresh = url.searchParams.get("refresh") === "1" || url.searchParams.get("refresh") === "true";

  if (!query) {
    return json({ ok: true, matched: false, message: "Query parameter is required" });
  }

  const live = findCachedBuiltinLiveModel(query);
  if (live) {
    return json({
      ok: true,
      matched: true,
      alias: live.model.name,
      tags: builtinLiveModelTags(live.model),
      supportedRoles: ["system", "user", "assistant", "tool"],
      contextWindow: live.model.contextWindow,
      maxTokens: live.model.maxTokens,
      reasoning: live.model.reasoning,
      toolCall: live.model.tool,
      vision: live.model.vision
    }, {
      headers: { "Cache-Control": "no-store" }
    });
  }

  const registry = ModelRegistryService.getInstance();
  await registry.ensureLoaded(refresh);

  const inferred = registry.inferModelCapabilities(query);
  return json({
    ok: true,
    ...inferred
  }, {
    headers: { "Cache-Control": "no-store" }
  });
};
