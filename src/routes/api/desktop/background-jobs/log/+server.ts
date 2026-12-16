import { json } from "@sveltejs/kit";
import type { RequestHandler } from "@sveltejs/kit";
import { getRuntime } from "$lib/server/app/runtime";
import type { DesktopBackgroundJobLogResponse } from "$lib/shared/desktop";

function noStore(payload: unknown, status = 200) {
  return json(payload, { status, headers: { "Cache-Control": "no-store" } });
}

export const GET: RequestHandler = async ({ url }) => {
  const jobId = url.searchParams.get("jobId")?.trim() || "";
  if (!jobId) return noStore({ ok: false, error: "jobId is required." }, 400);
  const result = getRuntime().backgroundJobs.readJobLog(jobId);
  if (!result) return noStore({ ok: false, error: "Background job not found." }, 404);
  const payload: DesktopBackgroundJobLogResponse = { ok: true, jobId, ...result };
  return noStore(payload);
};
