import { json } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import { getRuntime } from "$lib/server/app/runtime.js";
import { projectConversationRevision } from "$lib/server/web/conversationProjection.js";
import { getProjectStore } from "$lib/server/projects/store.js";
import type { DesktopSessionUsageSummary } from "$lib/shared/desktop.js";

// Same contract as /api/sessions/[id]: one authoritative per-session usage
// summary next to the transcript; read failures stay distinguishable from zero.
function sessionUsageSummary(sessionId: string): DesktopSessionUsageSummary {
  try {
    return { available: true, ...getRuntime().usageTracker.getSessionUsage(sessionId) };
  } catch {
    return { available: false, requests: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 0, coverageStart: null };
  }
}

export const GET: RequestHandler = ({ params, url }) => {
  if (!getProjectStore().get(params.id)) return json({ ok: false, error: "Unknown project" }, { status: 404 });
  const conversation = getRuntime().sessions.getProjectConversation(params.id, params.conversationId);
  if (!conversation) return json({ ok: false, error: "Unknown project session" }, { status: 404 });
  const knownRevision = url.searchParams.get("revision");
  const headers = { "Cache-Control": "no-store" };
  if (knownRevision && knownRevision === projectConversationRevision(conversation.id, conversation.updatedAt)) {
    return json({ ok: true, revision: knownRevision, unchanged: true }, { headers });
  }
  const messages = getRuntime().sessions.listMessages(conversation.id);
  return json({
    ok: true, conversation, messages,
    revision: projectConversationRevision(conversation.id, conversation.updatedAt),
    usage: sessionUsageSummary(conversation.id)
  }, { headers });
};

export const PATCH: RequestHandler = async ({ params, request }) => {
  if (!getProjectStore().get(params.id)) return json({ ok: false, error: "Unknown project" }, { status: 404 });
  const body = await request.json().catch(() => ({})) as { title?: string };
  const title = String(body.title ?? "").trim();
  if (!title) return json({ ok: false, error: "Title is required" }, { status: 400 });
  const conversation = getRuntime().sessions.renameProjectConversation(params.id, params.conversationId, title);
  if (!conversation) return json({ ok: false, error: "Unknown project session" }, { status: 404 });
  return json({ ok: true, conversation });
};

export const DELETE: RequestHandler = ({ params }) => {
  if (!getProjectStore().get(params.id)) return json({ ok: false, error: "Unknown project" }, { status: 404 });
  const deleted = getRuntime().sessions.deleteProjectConversation(params.id, params.conversationId);
  if (!deleted) return json({ ok: false, error: "Unknown project session" }, { status: 404 });
  return json({ ok: true });
};
