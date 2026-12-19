import { json } from "@sveltejs/kit";
import type { RequestHandler } from "@sveltejs/kit";
import { getRuntime } from "$lib/server/app/runtime.js";
import { invokePluginSettingsAction } from "$lib/server/plugins/contract/actionHost.js";
import { createPluginHostBridge } from "$lib/server/plugins/contract/hostBridge.js";
import { readMolibotPluginManifest } from "$lib/server/plugins/contract/manifest.js";
import { isValidPluginId, pluginPackageDir } from "$lib/server/plugins/contract/paths.js";
import {
  appendPluginTriggerRun,
  resolvePluginTriggerTimeoutMs,
  summarizeTriggerActionResult,
  type PluginTriggerRunSource
} from "$lib/server/plugins/contract/triggerRuns.js";
import { handleGithubIssuesPluginAction } from "$lib/server/plugins/githubIssues/service.js";
import { GITHUB_ISSUES_PLUGIN_ID } from "$lib/server/plugins/githubIssues/types.js";

/**
 * Dispatches a plugin settings runtime action.
 */
export const POST: RequestHandler = async ({ params, request }) => {
  const pluginId = params.pluginId;
  const action = params.actionName;

  if (!isValidPluginId(pluginId) || !action) {
    return json({ ok: false, error: "Invalid parameters" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const input = (body as any)?.input;
  const runtime = getRuntime();
  const settings = runtime.getSettings();

  if (pluginId === GITHUB_ISSUES_PLUGIN_ID) {
    const result = await handleGithubIssuesPluginAction(action, input, {
      settings,
      sessions: runtime.sessions
    });
    return json(result, { status: result.ok ? 200 : 400 });
  }

  const pkgDir = pluginPackageDir(pluginId);
  const validated = pkgDir ? readMolibotPluginManifest(pkgDir, pluginId) : null;
  const manifest = validated?.ok ? validated.value.manifest : undefined;
  const trigger = manifest?.trigger;
  const timeoutMs = resolvePluginTriggerTimeoutMs(manifest, input);
  const runSource: PluginTriggerRunSource | null = trigger
    ? action === trigger.action
      ? "manual"
      : (action === "testFetch" || action === "testRule")
        ? "test"
        : null
    : null;

  const startedAtMs = Date.now();
  const startedAt = new Date(startedAtMs).toISOString();
  const result = await invokePluginSettingsAction({
    pluginId,
    action,
    input,
    settings,
    ...(timeoutMs !== undefined ? { timeoutMs } : {}),
    hostBridge: ({ capabilities, signal }) => createPluginHostBridge({
      pluginId,
      capabilities,
      signal,
      settings,
      sessions: runtime.sessions
    })
  });

  if (runSource) {
    const finishedAtMs = Date.now();
    const finishedAt = new Date(finishedAtMs).toISOString();
    const durationMs = Math.max(0, finishedAtMs - startedAtMs);
    if (result.ok) {
      appendPluginTriggerRun({
        pluginId,
        action,
        source: runSource,
        startedAt,
        finishedAt,
        durationMs,
        ...summarizeTriggerActionResult(result.result)
      });
    } else {
      appendPluginTriggerRun({
        pluginId,
        action,
        source: runSource,
        status: "error",
        startedAt,
        finishedAt,
        durationMs,
        error: result.error || "Plugin action failed"
      });
    }
  }

  return json(result, { status: result.ok ? 200 : 400 });
};
