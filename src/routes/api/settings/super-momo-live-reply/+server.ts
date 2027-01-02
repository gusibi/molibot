import { json } from "@sveltejs/kit";
import type { RequestHandler } from "@sveltejs/kit";
import { getRuntime } from "$lib/server/app/runtime";
import {
  readSuperMomoLiveReplySettings,
  updateSuperMomoLiveReplySettings
} from "$lib/server/settings/handlers/superMomoLiveReply.js";

export const GET: RequestHandler = async () => {
  try {
    const view = await readSuperMomoLiveReplySettings(getRuntime());
    return json({ ok: true, ...view });
  } catch (error: any) {
    return json({ ok: false, error: error.message || String(error) }, { status: 500 });
  }
};

export const PUT: RequestHandler = async ({ request }) => {
  let body: { enabled?: unknown; modelKey?: unknown };
  try {
    body = (await request.json()) as { enabled?: unknown; modelKey?: unknown };
  } catch {
    return json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }
  try {
    const view = await updateSuperMomoLiveReplySettings(getRuntime(), body ?? {});
    void import("$lib/server/superMomo/service.js")
      .then((module) => module.revalidateSharedSuperMomoLiveReplies())
      .catch(() => {});
    return json({ ok: true, ...view });
  } catch (error: any) {
    return json({ ok: false, error: error.message || String(error) }, { status: 400 });
  }
};
