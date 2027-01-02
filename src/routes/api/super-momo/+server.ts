import { json } from "@sveltejs/kit";
import type { RequestHandler } from "@sveltejs/kit";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { getSuperMomoService } from "$lib/server/superMomo/service.js";
import { parseSuperMomoScopeKey } from "$lib/server/superMomo/store.js";
import { cleanupStagedUploads, stageDesktopUploads } from "$lib/server/superMomo/uploads.js";
import { resolveWorkspaceId } from "$lib/server/workspaces/store.js";
import { storagePaths } from "$lib/server/infra/db/storage.js";
import type { SuperMomoAttachmentRef, SuperMomoRequestInput, SuperMomoScope, SuperMomoSearchQuery } from "$lib/shared/superMomo.js";

const headers = { "Cache-Control": "no-store" };

function appScope(workspaceId?: string | null, operatorId?: string | null, timezone?: string | null): Extract<SuperMomoScope, { kind: "app" }> {
  return {
    kind: "app",
    operatorId: String(operatorId || "owner").trim() || "owner",
    workspaceId: resolveWorkspaceId(workspaceId),
    ...(timezone ? { timezone } : {})
  };
}

/** The owner desktop may act on a request/clarification that lives in a channel bot scope. */
function scopeForRecord(
  service: ReturnType<typeof getSuperMomoService>,
  scopeKey: string | undefined,
  operatorId: string | undefined,
  fallback: SuperMomoScope
): SuperMomoScope {
  const parsed = scopeKey ? parseSuperMomoScopeKey(scopeKey) : null;
  if (!parsed) return fallback;
  return { ...parsed, ...(operatorId ? { operatorId } : {}) } as SuperMomoScope;
}

function errorResponse(error: unknown, status = 400) {
  const message = error instanceof Error ? error.message : String(error);
  return json({ ok: false, error: message }, { status, headers });
}

export const GET: RequestHandler = async ({ url, request }) => {
  const service = getSuperMomoService();
  const scope = appScope(url.searchParams.get("workspaceId"), "owner", url.searchParams.get("timezone"));
  const view = url.searchParams.get("view") || "state";
  const scopeKey = url.searchParams.get("scopeKey") || undefined;
  try {
    switch (view) {
      case "state": {
        const state = await service.getState(scope, { scopeKey });
        const config = service.getConfig(scope);
        return json({ ok: true, state, config, configView: config }, { headers });
      }
      case "conversations":
        return json({ ok: true, conversations: service.listConversations(scope) }, { headers });
      case "config":
        return json({ ok: true, config: service.getConfig(scope) }, { headers });
      case "history": {
        const page = service.getHistory(scope, {
          cursor: url.searchParams.get("cursor"),
          limit: Number(url.searchParams.get("limit") ?? 50),
          watch: url.searchParams.getAll("watch").slice(0, 20),
          scopeKey
        });
        return json({ ok: true, ...page }, { headers });
      }
      case "changes": {
        const update = await service.waitForChange(scope, Number(url.searchParams.get("cursor")), request.signal, { scopeKey });
        return json({ ok: true, update }, { headers });
      }
      case "events": {
        const afterSeq = Number(url.searchParams.get("afterSeq") ?? 0) || 0;
        return json({ ok: true, events: service.listEvents(scope, afterSeq, { scopeKey }) }, { headers });
      }
      case "profiles":
        return json({ ok: true, profiles: service.store.listProjectProfiles(scope.workspaceId) }, { headers });
      case "backups":
        return json({ ok: true, backups: service.listBackups() }, { headers });
      case "memory": {
        const memory = await service.memory(scope);
        return json({ ok: true, memory }, { headers });
      }
      case "export": {
        const data = service.exportScope(scope);
        return json({ ok: true, export: data }, { headers });
      }
      default:
        return json({ ok: false, error: "Unknown view" }, { status: 400, headers });
    }
  } catch (error) {
    return errorResponse(error, String((error as Error)?.message ?? "").includes("disabled") ? 403 : 400);
  }
};

export const POST: RequestHandler = async ({ request, url }) => {
  let body: Record<string, any>;
  let files: File[] = [];
  const contentType = request.headers.get("content-type") ?? "";
  try {
    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const payload = form.get("payload");
      body = payload ? JSON.parse(String(payload)) as Record<string, any> : {};
      files = form.getAll("files").filter((entry): entry is File => entry instanceof File && entry.size > 0);
    } else {
      body = (await request.json()) as Record<string, any>;
    }
  } catch {
    return json({ ok: false, error: "Invalid request body" }, { status: 400, headers });
  }
  const action = String(body.action ?? "");
  const service = getSuperMomoService();
  const scope = appScope(body.workspaceId ?? url.searchParams.get("workspaceId"), body.operatorId, body.timezone);
  try {
    switch (action) {
      case "submit": {
        const clarification = typeof body.clarificationId === "string" && body.clarificationId
          ? service.store.getClarification(body.clarificationId)
          : undefined;
        const submitScope = clarification
          ? scopeForRecord(service, clarification.scopeKey, clarification.operatorId, scope)
          : scope;
        let media: Awaited<ReturnType<typeof stageDesktopUploads>> | undefined;
        let attachments: SuperMomoAttachmentRef[] | undefined = Array.isArray(body.attachments) ? body.attachments : undefined;
        if (files.length > 0) {
          const uploadId = String(body.clientRequestId || body.sourceMessageId || randomUUID());
          try {
            media = await stageDesktopUploads(files, uploadId);
          } catch (error) {
            return errorResponse(error);
          }
          attachments = media.attachments.map((attachment, index): SuperMomoAttachmentRef => ({
            kind: "attachment",
            id: `${uploadId}:${index}`,
            name: attachment.original,
            mediaType: attachment.mimeType ?? attachment.mediaType,
            sizeBytes: attachment.size
          }));
        }
        const input: SuperMomoRequestInput = {
          scope: submitScope,
          source: submitScope.kind === "app" ? "desktop" : (submitScope.channel ?? "desktop"),
          sourceMessageId: body.sourceMessageId ? String(body.sourceMessageId) : undefined,
          text: String(body.text ?? "").trim() || (media ? "请查看随消息发来的附件。" : ""),
          attachments,
          explicitTarget: body.explicitTarget ?? undefined,
          explicitSession: body.explicitSession ?? undefined,
          explicitConversationId: body.explicitConversationId ?? undefined,
          explicitTaskId: body.explicitTaskId ?? undefined,
          correctionOfRequestId: typeof body.correctionOfRequestId === "string" && body.correctionOfRequestId ? body.correctionOfRequestId : undefined,
          clarificationId: body.clarificationId ?? undefined,
          clarificationOptionId: body.clarificationOptionId ?? undefined,
          timezone: body.timezone ?? undefined,
          operatorId: submitScope.kind === "app" ? submitScope.operatorId : (submitScope.operatorId ?? clarification?.operatorId),
          clientRequestId: body.clientRequestId ?? undefined
        };
        let result: Awaited<ReturnType<typeof service.submit>>;
        try {
          result = await service.submit(input, media ? { media } : {});
        } catch (error) {
          cleanupStagedUploads(media);
          throw error;
        }
        if (media && (!result.ok || result.duplicate)) cleanupStagedUploads(media);
        return json(result, { headers });
      }
      case "stop": {
        const requestId = body.requestId ? String(body.requestId) : undefined;
        const request = requestId ? service.store.getRequest(requestId) : null;
        const actionScope = scopeForRecord(service, request?.scopeKey, request?.operatorId, scope);
        const result = await service.stopRequest(actionScope, { requestId });
        return json(result, { headers });
      }
      case "approval": {
        const decision = body.decision === "approve" ? "approve" : "reject";
        const requestId = body.requestId ? String(body.requestId) : undefined;
        const request = requestId ? service.store.getRequest(requestId) : null;
        const actionScope = scopeForRecord(service, request?.scopeKey, request?.operatorId, scope);
        const result = await service.decideApproval(actionScope, {
          requestId,
          approvalRequestId: body.approvalRequestId ? String(body.approvalRequestId) : undefined,
          decision
        });
        return json(result, { headers });
      }
      case "app_routing_save": {
        if (!Array.isArray(body.agentIds) || body.agentIds.some((id: unknown) => typeof id !== "string")) {
          return json({ ok: false, error: "agentIds must be an array of strings" }, { status: 400, headers });
        }
        const routing = await service.saveAppRouting(appScope(scope.workspaceId), body.agentIds);
        return json({ ok: true, routing }, { headers });
      }
      case "app_routing_profile": {
        if (typeof body.agentId !== "string" || !body.agentId) {
          return json({ ok: false, error: "agentId is required" }, { status: 400, headers });
        }
        const profile = await service.initializeAppRoutingProfile(appScope(scope.workspaceId), body.agentId, body.refresh === true);
        return json({ ok: true, profile }, { headers });
      }
      case "project_routing_profile": {
        if (typeof body.projectId !== "string" || !body.projectId) {
          return json({ ok: false, error: "projectId is required" }, { status: 400, headers });
        }
        const profile = await service.initializeProjectRoutingProfile(appScope(scope.workspaceId), body.projectId, body.refresh === true);
        return json({ ok: true, profile }, { headers });
      }
      case "profile_save": {
        const profile = service.saveProjectProfile(scope, {
          projectId: String(body.projectId ?? ""),
          description: body.description !== undefined ? String(body.description) : undefined,
          aliases: Array.isArray(body.aliases) ? body.aliases.map(String) : undefined
        });
        return json({ ok: true, profile }, { headers });
      }
      case "profile_delete": {
        const projectId = String(body.projectId ?? "").trim();
        if (!projectId) return json({ ok: false, error: "projectId is required" }, { status: 400, headers });
        service.store.deleteProjectProfile(scope.workspaceId, projectId);
        return json({ ok: true }, { headers });
      }
      case "search": {
        const query: SuperMomoSearchQuery & { scope: SuperMomoScope } = {
          scope,
          query: body.query !== undefined ? String(body.query) : undefined,
          from: body.from ?? undefined,
          to: body.to ?? undefined,
          timezone: body.timezone ?? undefined,
          day: body.day ?? undefined,
          type: body.type ?? undefined,
          target: body.target ?? undefined,
          source: body.source ?? "main",
          taskId: body.taskId ?? undefined,
          artifactId: body.artifactId ?? undefined,
          limit: body.limit ? Number(body.limit) : undefined,
          cursor: body.cursor ?? undefined
        };
        const result = await service.search(query);
        return json({ ok: true, result }, { headers });
      }
      case "memory": {
        const memory = await service.memory(scope);
        return json({ ok: true, memory }, { headers });
      }
      case "export":
        return json({ ok: true, export: service.exportScope(scope) }, { headers });
      case "delete_scope": {
        if (scope.kind !== "app") return json({ ok: false, error: "Only app scope" }, { status: 400, headers });
        const result = service.deleteScope(scope);
        return json({ ok: true, ...result }, { headers });
      }
      case "backup": {
        const result = service.backup();
        return json({ ok: true, backup: { file: path.basename(result.path) } }, { headers });
      }
      case "restore": {
        const file = path.basename(String(body.file ?? ""));
        if (!file || !file.endsWith(".sqlite")) {
          return json({ ok: false, error: "A backup file name is required" }, { status: 400, headers });
        }
        const backupPath = path.join(storagePaths.dataDir, "backups", file);
        const result = service.restore(backupPath);
        return json({ ok: true, restored: true, backup: { file: path.basename(result.path) } }, { headers });
      }
      default:
        return json({ ok: false, error: "Unknown action" }, { status: 400, headers });
    }
  } catch (error) {
    return errorResponse(error);
  }
};
