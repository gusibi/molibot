import { json } from "@sveltejs/kit";
import type { RequestHandler } from "@sveltejs/kit";
import path from "node:path";
import { getSuperEntryService } from "$lib/server/superEntry/service.js";
import { resolveWorkspaceId } from "$lib/server/workspaces/store.js";
import { storagePaths } from "$lib/server/infra/db/storage.js";
import type { SuperEntryRequestInput, SuperEntryScope, SuperEntrySearchQuery } from "$lib/shared/superEntry.js";

const headers = { "Cache-Control": "no-store" };

function appScope(workspaceId?: string | null, operatorId?: string | null, timezone?: string | null): Extract<SuperEntryScope, { kind: "app" }> {
  return {
    kind: "app",
    operatorId: String(operatorId || "owner").trim() || "owner",
    workspaceId: resolveWorkspaceId(workspaceId),
    ...(timezone ? { timezone } : {})
  };
}

function errorResponse(error: unknown, status = 400) {
  const message = error instanceof Error ? error.message : String(error);
  return json({ ok: false, error: message }, { status, headers });
}

export const GET: RequestHandler = async ({ url }) => {
  const service = getSuperEntryService();
  const scope = appScope(url.searchParams.get("workspaceId"), "owner", url.searchParams.get("timezone"));
  const view = url.searchParams.get("view") || "state";
  try {
    switch (view) {
      case "state": {
        const state = await service.getState(scope);
        const config = service.getConfig(scope);
        return json({ ok: true, state, config, configView: config }, { headers });
      }
      case "config":
        return json({ ok: true, config: service.getConfig(scope) }, { headers });
      case "history": {
        const page = service.getHistory(scope, {
          cursor: url.searchParams.get("cursor"),
          limit: Number(url.searchParams.get("limit") ?? 50)
        });
        return json({ ok: true, ...page }, { headers });
      }
      case "events": {
        const afterSeq = Number(url.searchParams.get("afterSeq") ?? 0) || 0;
        return json({ ok: true, events: service.listEvents(scope, afterSeq) }, { headers });
      }
      case "profiles":
        return json({ ok: true, profiles: service.store.listProjectProfiles(scope.workspaceId) }, { headers });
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
  try { body = (await request.json()) as Record<string, any>; }
  catch { return json({ ok: false, error: "Invalid JSON body" }, { status: 400, headers }); }
  const action = String(body.action ?? "");
  const service = getSuperEntryService();
  const scope = appScope(body.workspaceId ?? url.searchParams.get("workspaceId"), body.operatorId, body.timezone);
  try {
    switch (action) {
      case "submit": {
        const input: SuperEntryRequestInput = {
          scope,
          source: "desktop",
          sourceMessageId: body.sourceMessageId ? String(body.sourceMessageId) : undefined,
          text: String(body.text ?? ""),
          attachments: Array.isArray(body.attachments) ? body.attachments : undefined,
          explicitTarget: body.explicitTarget ?? undefined,
          explicitSession: body.explicitSession ?? undefined,
          explicitConversationId: body.explicitConversationId ?? undefined,
          explicitTaskId: body.explicitTaskId ?? undefined,
          clarificationId: body.clarificationId ?? undefined,
          clarificationOptionId: body.clarificationOptionId ?? undefined,
          timezone: body.timezone ?? undefined,
          operatorId: scope.operatorId,
          clientRequestId: body.clientRequestId ?? undefined
        };
        const result = await service.submit(input);
        return json(result, { headers });
      }
      case "stop": {
        const result = await service.stopRequest(scope, { requestId: body.requestId ? String(body.requestId) : undefined });
        return json(result, { headers });
      }
      case "approval": {
        const decision = body.decision === "approve" ? "approve" : "reject";
        const result = await service.decideApproval(scope, {
          requestId: body.requestId ? String(body.requestId) : undefined,
          approvalRequestId: body.approvalRequestId ? String(body.approvalRequestId) : undefined,
          decision
        });
        return json(result, { headers });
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
        const query: SuperEntrySearchQuery & { scope: SuperEntryScope } = {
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
