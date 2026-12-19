import { json } from "@sveltejs/kit";
import type { RequestHandler } from "@sveltejs/kit";
import { getRuntime } from "$lib/server/app/runtime.js";
import { syncOwnerPluginTriggerEvent } from "$lib/server/agent/taskScheduler.js";
import { getPluginContractCatalog } from "$lib/server/plugins/contract/catalog.js";
import {
  installContractPluginFromDirectory,
  PluginInstallError
} from "$lib/server/plugins/contract/install.js";

/**
 * Installs or updates a contract plugin from a local directory.
 */
export const POST: RequestHandler = async ({ request }) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }

  const directoryPath = typeof (body as { path?: unknown })?.path === "string"
    ? (body as { path: string }).path
    : "";

  try {
    const result = installContractPluginFromDirectory(directoryPath);
    const runtime = getRuntime();
    const current = runtime.getSettings();
    const prevEntries = current.plugins.entries ?? {};
    const existing = prevEntries[result.pluginId];

    runtime.updateSettings({
      plugins: {
        ...current.plugins,
        entries: {
          ...prevEntries,
          [result.pluginId]: result.alreadyInstalled
            ? {
                enabled: existing?.enabled ?? false,
                source: existing?.source ?? result.source
              }
            : {
                enabled: existing?.enabled ?? false,
                source: result.source
              }
        }
      }
    });

    const updatedSettings = runtime.getSettings();
    syncOwnerPluginTriggerEvent(result.pluginId, updatedSettings);
    const detail = getPluginContractCatalog().getPluginDetail(result.pluginId, updatedSettings);

    return json({
      ok: true,
      pluginId: result.pluginId,
      name: result.name,
      version: result.version,
      replaced: result.replaced,
      alreadyInstalled: result.alreadyInstalled,
      item: detail?.item ?? null
    });
  } catch (cause) {
    if (cause instanceof PluginInstallError) {
      return json({ ok: false, error: cause.message }, { status: cause.status });
    }
    const message = cause instanceof Error ? cause.message : String(cause);
    return json({ ok: false, error: message }, { status: 500 });
  }
};
