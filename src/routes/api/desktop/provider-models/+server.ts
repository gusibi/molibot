import { json } from "@sveltejs/kit";
import type { RequestHandler } from "@sveltejs/kit";
import { getRuntime } from "$lib/server/app/runtime";
import { getBuiltinProviderModelIds } from "$lib/server/app/desktopProviders";
import {
  ProviderModelsError,
  listProviderModels,
  resolveCustomProviderProtocol
} from "$lib/server/providers/customProtocol";
import {
  fetchOpencodeLiveModels,
  isOpencodeProvider,
  toDiscoveredItemFromLiveModel
} from "$lib/server/providers/builtinCatalog";
import { ModelRegistryService } from "$lib/server/providers/modelRegistry";
import { isKnownProvider } from "$lib/server/settings/schema";
import type { DesktopDiscoveredModelItem, DesktopProviderModelsResponse } from "$lib/shared/desktop";

function buildDiscoveredItems(modelIds: string[]): DesktopDiscoveredModelItem[] {
  const registry = ModelRegistryService.getInstance();
  return modelIds.map((id) => {
    const inferred = registry.inferModelCapabilities(id);
    return {
      id,
      alias: inferred.matched ? inferred.alias : undefined,
      tags: inferred.matched ? inferred.tags : ["text"],
      contextWindow: inferred.matched ? inferred.contextWindow : undefined,
      thinking: inferred.matched ? inferred.reasoning : undefined
    };
  });
}

export const POST: RequestHandler = async ({ request }) => {
  let providerId = "";
  let baseUrl: string | undefined;
  let apiKey: string | undefined;
  let protocolParam: string | undefined;
  let pathParam: string | undefined;
  try {
    const body = (await request.json()) as { providerId?: unknown; baseUrl?: unknown; apiKey?: unknown; protocol?: unknown; path?: unknown };
    providerId = String(body.providerId ?? "").trim();
    baseUrl = body.baseUrl ? String(body.baseUrl).trim() : undefined;
    apiKey = body.apiKey ? String(body.apiKey).trim() : undefined;
    protocolParam = body.protocol ? String(body.protocol).trim() : undefined;
    pathParam = body.path ? String(body.path).trim() : undefined;
  } catch {
    return json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }

  const registry = ModelRegistryService.getInstance();
  await registry.ensureLoaded();

  if (isKnownProvider(providerId)) {
    if (isOpencodeProvider(providerId)) {
      try {
        const live = await fetchOpencodeLiveModels(providerId);
        const models = live.map((model) => model.id);
        const response: DesktopProviderModelsResponse = {
          ok: true,
          models,
          items: live.map((model) => {
            const inferred = registry.inferModelCapabilities(model.id);
            return toDiscoveredItemFromLiveModel(model, {
              alias: inferred.matched ? inferred.alias : undefined,
              contextWindow: inferred.matched ? inferred.contextWindow : undefined,
              reasoning: inferred.matched ? inferred.reasoning : undefined
            });
          })
        };
        return json(response, { headers: { "Cache-Control": "no-store" } });
      } catch {
        // Live discovery is best-effort; the bundled catalog remains usable offline.
      }
    }
    const models = getBuiltinProviderModelIds(providerId);
    const response: DesktopProviderModelsResponse = {
      ok: true,
      models,
      items: buildDiscoveredItems(models)
    };
    return json(response, { headers: { "Cache-Control": "no-store" } });
  }

  let finalBaseUrl = "";
  let finalApiKey = "";
  let finalProtocol: ReturnType<typeof resolveCustomProviderProtocol> = resolveCustomProviderProtocol(undefined);
  let finalPathParam = "";

  if (baseUrl !== undefined && apiKey !== undefined) {
    finalBaseUrl = baseUrl;
    finalApiKey = apiKey;
    finalProtocol = resolveCustomProviderProtocol(protocolParam);
    finalPathParam = pathParam ?? "";
  } else {
    if (!providerId) return json({ ok: false, error: "providerId is required when baseUrl or apiKey is not provided" }, { status: 400 });
    const provider = (getRuntime().getSettings().customProviders ?? []).find((row) => row.id === providerId);
    if (!provider) return json({ ok: false, error: "Provider not found" }, { status: 404 });
    finalBaseUrl = provider.baseUrl || "";
    finalApiKey = provider.apiKey || "";
    finalProtocol = resolveCustomProviderProtocol(provider.protocol);
    finalPathParam = provider.path || "";
  }

  if (!finalBaseUrl || !finalApiKey) {
    return json({ ok: false, error: "Provider is missing baseUrl or apiKey" }, { status: 400 });
  }
  try {
    const models = await listProviderModels({
      protocol: finalProtocol,
      baseUrl: finalBaseUrl,
      apiKey: finalApiKey,
      path: finalPathParam
    });
    const response: DesktopProviderModelsResponse = {
      ok: true,
      models,
      items: buildDiscoveredItems(models)
    };
    return json(response, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof ProviderModelsError) {
      return json({ ok: false, error: error.message }, { status: error.status });
    }
    return json({ ok: false, error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
};

