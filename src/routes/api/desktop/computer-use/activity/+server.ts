import { json } from "@sveltejs/kit";
import type { RequestHandler } from "@sveltejs/kit";
import { computerUseActivityTracker } from "$lib/server/agent/computerUse/index.js";
import type { DesktopComputerUseActivityResponse } from "$lib/shared/computerUse.js";

export const GET: RequestHandler = () => {
  return json({
    ok: true,
    generatedAt: new Date().toISOString(),
    activity: computerUseActivityTracker.snapshot()
  } satisfies DesktopComputerUseActivityResponse, {
    headers: { "Cache-Control": "no-store" }
  });
};
