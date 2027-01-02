import { json } from "@sveltejs/kit";
import type { RequestHandler } from "@sveltejs/kit";
import { getRuntime } from "$lib/server/app/runtime";
import {
  readAttentionDigestSettings,
  updateAttentionDigestSettings
} from "$lib/server/settings/handlers/attentionDigest.js";

export const GET: RequestHandler = async () => {
  try {
    return json({ ok: true, ...readAttentionDigestSettings(getRuntime()) });
  } catch (error: any) {
    return json({ ok: false, error: error.message || String(error) }, { status: 500 });
  }
};

export const PUT: RequestHandler = async ({ request }) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }
  try {
    return json({ ok: true, ...updateAttentionDigestSettings(getRuntime(), body ?? {}) });
  } catch (error: any) {
    return json({ ok: false, error: error.message || String(error) }, { status: 400 });
  }
};
