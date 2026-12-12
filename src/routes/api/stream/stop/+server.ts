import { json } from "@sveltejs/kit";
import type { RequestHandler } from "@sveltejs/kit";
import { PlanService } from "$lib/server/agent/plans/service.js";
import { getRuntime } from "$lib/server/app/runtime";
import { sanitizeWebProfileId, sanitizeWebUserId } from "$lib/server/web/identity";
import { stopWebRunner, waitForWebRunnerIdle } from "$lib/server/web/runtimeContext";

interface StopBody {
  recoveryRunId?: string;
  profileId?: string;
  conversationId?: string;
  userId?: string;
}

const PAUSABLE_PLAN_STATUSES = new Set(["queued", "running", "verifying"]);

export const POST: RequestHandler = async ({ request }) => {
  let body: StopBody;
  try {
    body = (await request.json()) as StopBody;
  } catch {
    return json({ ok: false, error: "Invalid request body" }, { status: 400 });
  }

  const profileId = sanitizeWebProfileId(body.profileId);
  const userId = sanitizeWebUserId(body.userId);
  const conversationId = String(body.conversationId ?? "").trim();
  if (!conversationId) {
    return json({ ok: false, error: "conversationId is required" }, { status: 400 });
  }

  if (body.recoveryRunId !== undefined && (typeof body.recoveryRunId !== "string" || !body.recoveryRunId.trim())) {
    return json({ ok: false, error: "recoveryRunId must be a non-empty string" }, { status: 400 });
  }
  let planPaused = false;
  try {
    const runtime = getRuntime();
    const linkedPlan = runtime.sessions.listMessages(conversationId)
      .map((entry) => entry.plan)
      .filter((plan) => plan?.durableExecutionId)
      .at(-1);
    if (linkedPlan?.durableExecutionId) {
      const plans = new PlanService();
      const detail = plans.read("owner", linkedPlan.durableExecutionId);
      if (PAUSABLE_PLAN_STATUSES.has(detail.execution.status)) {
        plans.pause({
          ownerId: "owner",
          planId: detail.execution.id,
          expectedVersion: detail.execution.version,
          actionId: `stop-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          reason: "Stopped by user in conversation."
        });
        planPaused = true;
      }
    }
  } catch {
    // Missing or already-settled plans do not block stopping the live runner.
  }

  const result = stopWebRunner({ profileId, userId, conversationId, recoveryRunId: body.recoveryRunId });
  if (result.stopped) {
    await waitForWebRunnerIdle({ profileId, userId, conversationId });
  }
  return json({ ok: true, stopped: result.stopped || planPaused });
};
