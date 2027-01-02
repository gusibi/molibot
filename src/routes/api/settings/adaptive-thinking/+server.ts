import { json } from "@sveltejs/kit";
import type { RequestHandler } from "@sveltejs/kit";
import { getRuntime } from "$lib/server/app/runtime.js";
import {
  readAdaptiveThinkingConfig,
  readAvailableDecisionModelIds,
  revealDecisionModelSecret,
  updateAdaptiveThinkingConfig
} from "$lib/server/settings/handlers/adaptiveThinking.js";
import type { DesktopDecisionModelSecretResponse } from "$lib/shared/desktop.js";

export const GET: RequestHandler = async () => {
  try {
    const runtime = getRuntime();
    const config = readAdaptiveThinkingConfig(runtime);
    const availableDecisionModelIds = await readAvailableDecisionModelIds(runtime);
    const autoAvailable = config.enabled && availableDecisionModelIds.includes(config.selectedDecisionModelId);
    return json({ ok: true, ...config, availableDecisionModelIds, autoAvailable });
  } catch (error) {
    return json({ ok: false, error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
};
export const PUT: RequestHandler = async ({ request }) => {
  let body: Record<string, unknown>;
  try {
    body = await request.json() as Record<string, unknown>;
  } catch {
    return json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }
  try {
    const runtime = getRuntime();
    const config = updateAdaptiveThinkingConfig(runtime, body);
    const availableDecisionModelIds = await readAvailableDecisionModelIds(runtime);
    const autoAvailable = config.enabled && availableDecisionModelIds.includes(config.selectedDecisionModelId);
    return json({ ok: true, ...config, availableDecisionModelIds, autoAvailable });
  } catch (error) {
    return json({ ok: false, error: error instanceof Error ? error.message : String(error) }, { status: 400 });
  }
};

export const POST: RequestHandler = async ({ request }) => {
  let body: Record<string, unknown>;
  try {
    body = await request.json() as Record<string, unknown>;
  } catch {
    return json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }
  try {
    if (body.action !== "reveal-secret") throw new Error("Unsupported Adaptive Thinking action.");
    const secret = revealDecisionModelSecret(getRuntime(), body.id);
    return json({ ok: true, secret } satisfies DesktopDecisionModelSecretResponse, {
      headers: { "Cache-Control": "no-store" }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const status = /Unknown decision model|No saved secret|no saved secret/.test(message) ? 404 : 400;
    return json({ ok: false, error: message } satisfies DesktopDecisionModelSecretResponse, { status });
  }
};
