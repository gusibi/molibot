import { json } from "@sveltejs/kit";
import type { RequestHandler } from "@sveltejs/kit";
import { readOwnerDisplayName, writeOwnerDisplayName } from "$lib/server/agent/prompts/ownerProfile";
import type { DesktopOwnerProfileResponse } from "$lib/shared/desktop";

const headers = { "Cache-Control": "no-store" };

export const GET: RequestHandler = async () => {
  const payload: DesktopOwnerProfileResponse = { ok: true, name: readOwnerDisplayName() ?? "" };
  return json(payload, { headers });
};

export const PUT: RequestHandler = async ({ request }) => {
  let body: { name?: unknown };
  try { body = (await request.json()) as typeof body; }
  catch { return json({ ok: false, error: "Invalid JSON body" }, { status: 400 }); }
  if (typeof body.name !== "string") {
    return json({ ok: false, error: "name is required" }, { status: 400 });
  }
  try {
    const payload: DesktopOwnerProfileResponse = { ok: true, name: writeOwnerDisplayName(body.name) };
    return json(payload, { headers });
  } catch (error) {
    return json({ ok: false, error: error instanceof Error ? error.message : String(error) }, { status: 400 });
  }
};
