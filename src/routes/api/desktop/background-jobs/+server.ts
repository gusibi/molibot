import { json } from "@sveltejs/kit";
import type { RequestHandler } from "@sveltejs/kit";
import {
  buildDesktopBackgroundJobItem,
  createDesktopBackgroundJobSessionResolver,
  listDesktopBackgroundJobs
} from "$lib/server/app/desktopBackgroundJobs";
import { getRuntime } from "$lib/server/app/runtime";
import type {
  DesktopBackgroundJobActionRequest,
  DesktopBackgroundJobActionResponse
} from "$lib/shared/desktop";

function noStore(payload: unknown, status = 200) {
  return json(payload, { status, headers: { "Cache-Control": "no-store" } });
}

export const GET: RequestHandler = async ({ url }) => {
  const sessionId = url.searchParams.get("sessionId")?.trim() || undefined;
  const agentId = url.searchParams.get("agentId")?.trim() || undefined;
  const projectId = url.searchParams.get("projectId")?.trim() || undefined;
  const roomId = url.searchParams.get("roomId")?.trim() || undefined;
  const rawLimit = Number(url.searchParams.get("limit") ?? 100);
  const limit = Number.isFinite(rawLimit) ? rawLimit : 100;
  return noStore(listDesktopBackgroundJobs({ sessionId, agentId, projectId, roomId, limit }));
};

export const POST: RequestHandler = async ({ request }) => {
  const body = await request.json().catch(() => null) as DesktopBackgroundJobActionRequest | null;
  const jobId = String(body?.jobId ?? "").trim();
  if (!body || body.action !== "kill" || !jobId) {
    return noStore({ ok: false, error: "A kill action with a jobId is required." }, 400);
  }
  const runtime = getRuntime();
  const outcome = await runtime.backgroundJobs.killJob(jobId);
  if (outcome.outcome === "not_found") {
    return noStore({ ok: false, error: outcome.error }, 404);
  }
  const job = outcome.job ?? runtime.backgroundJobs.getJob(jobId);
  const payload: DesktopBackgroundJobActionResponse = {
    ok: true,
    outcome: outcome.outcome,
    ...(job
      ? { job: buildDesktopBackgroundJobItem(job, createDesktopBackgroundJobSessionResolver()) }
      : {}),
    ...(outcome.outcome === "failed" && outcome.error ? { message: outcome.error } : {})
  };
  return noStore(payload);
};
