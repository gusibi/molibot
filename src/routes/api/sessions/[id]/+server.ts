import { json } from "@sveltejs/kit";
import type { RequestHandler } from "@sveltejs/kit";
import { getRuntime } from "$lib/server/app/runtime";
import {
  sanitizeWebProfileId,
  sanitizeWebUserId,
  toWebExternalUserId
} from "$lib/server/web/identity";
import { deleteWebSession } from "$lib/server/web/sessionLifecycle.js";
import { loadConversationMessages } from "$lib/server/web/conversationProjection.js";
import { resolveWebConversationIdentity } from "$lib/server/web/runtimeContext.js";
import type { DesktopSessionUsageSummary } from "$lib/shared/desktop.js";

/**
 * Session usage rides the transcript response so the composer panel reads one
 * authoritative summary; a ledger read failure surfaces as `available: false`
 * instead of silently rendering as zero usage.
 */
function sessionUsageSummary(sessionId: string): DesktopSessionUsageSummary {
  try {
    return { available: true, ...getRuntime().usageTracker.getSessionUsage(sessionId) };
  } catch {
    return { available: false, requests: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 0, coverageStart: null };
  }
}

export const GET: RequestHandler = async ({ params, url }) => {
  const id = params.id;
  const userId = sanitizeWebUserId(url.searchParams.get("userId"));
  const profileId = sanitizeWebProfileId(url.searchParams.get("profileId"));
  if (!id) {
    return json({ ok: false, error: "Session ID is required" }, { status: 400 });
  }

  const { sessions } = getRuntime();
  // The Desktop sidebar aggregates every Web owner's conversations (plan §12),
  // so a read must resolve the conversation's real owner from the index. Trusting
  // the caller's derived identity (the Desktop's is `web:<profile>:web-anonymous`)
  // 404'd browser-created sessions, which rendered as an empty "new conversation"
  // pane with only an error banner.
  const identity = resolveWebConversationIdentity({ profileId, userId, conversationId: id });
  const conversation = sessions.getConversationById(id, "web", identity.externalUserId);
  if (!conversation) {
    return json({ ok: false, error: "Session not found" }, { status: 404 });
  }

  const headers = { "Cache-Control": "no-store" };
  // Live usage polling reads only the ledger summary while a turn runs, so it
  // must not pull the entire transcript on every tick.
  if (url.searchParams.get("usageOnly") === "1") {
    return json({ ok: true, usage: sessionUsageSummary(id) }, { headers });
  }

  const messages = loadConversationMessages({
    profileId: identity.profileId,
    userId: identity.userId,
    conversationId: id
  });
  return json({
    ok: true,
    session: {
      id: conversation.id,
      title: conversation.title,
      createdAt: conversation.createdAt,
      updatedAt: conversation.updatedAt,
      parentSessionId: conversation.parentSessionId,
      forkedFromMessageId: conversation.forkedFromMessageId,
      messages,
      usage: sessionUsageSummary(id)
    }
  }, { headers });
};

export const PUT: RequestHandler = async ({ params, request }) => {
  const id = params.id;
  if (!id) {
    return json({ ok: false, error: "Session ID is required" }, { status: 400 });
  }

  let body: { userId?: string; profileId?: string; title?: string };
  try {
    body = (await request.json()) as { userId?: string; profileId?: string; title?: string };
  } catch {
    return json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }

  const userId = sanitizeWebUserId(body.userId);
  const profileId = sanitizeWebProfileId(body.profileId);
  const externalUserId = toWebExternalUserId(userId, profileId);
  const title = String(body.title ?? "").trim();
  if (!title) {
    return json({ ok: false, error: "title is required" }, { status: 400 });
  }

  const { sessions } = getRuntime();
  const updated = sessions.renameConversation(id, "web", externalUserId, title);
  if (!updated) {
    return json({ ok: false, error: "Session not found" }, { status: 404 });
  }

  return json({
    ok: true,
    session: {
      id: updated.id,
      title: updated.title,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt
    }
  });
};

export const DELETE: RequestHandler = async ({ params, request }) => {
  const id = params.id;
  if (!id) {
    return json({ ok: false, error: "Session ID is required" }, { status: 400 });
  }

  let body: { userId?: string; profileId?: string };
  try {
    body = (await request.json()) as { userId?: string; profileId?: string };
  } catch {
    body = {};
  }

  const userId = sanitizeWebUserId(body.userId);
  const profileId = sanitizeWebProfileId(body.profileId);
  const externalUserId = toWebExternalUserId(userId, profileId);
  const result = deleteWebSession({ conversationId: id, expectedExternalUserId: externalUserId });
  if (result === "running") {
    return json({ ok: false, error: "Cannot delete a session while it is running" }, { status: 409 });
  }
  if (result === "protected") {
    return json({ ok: false, error: "Remove the long-term retention marker before deletion" }, { status: 409 });
  }
  if (result === "not_found") {
    return json({ ok: false, error: "Session not found" }, { status: 404 });
  }
  return json({ ok: true, deleted: true });
};
