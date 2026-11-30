import { json } from "@sveltejs/kit";
import type { RequestHandler } from "@sveltejs/kit";
import { getRuntime } from "$lib/server/app/runtime";
import { readDesktopMemoryComparison, buildDesktopMemorySummary, desktopAgentMemoryScope, desktopAgentMemoryRecords } from "$lib/server/app/desktopMemory";
import type { DesktopMemoryResponse } from "$lib/shared/desktop";
import type { DesktopMemoryActionRequest, DesktopMemoryActionResponse, DesktopMemoryRejectionsResponse } from "$lib/shared/desktop";
import { resolve } from "node:path";
import { config } from "$lib/server/app/env";
import { readMemoryGovernanceRejections } from "$lib/server/memory/governanceLog";
import { readExternalTranscriptFromContexts } from "$lib/server/app/externalSessionsFromContexts";
import { resolveDesktopWebProfiles } from "$lib/server/app/desktopProfiles";
import { saveSkillDraft } from "$lib/server/agent/skills/skillDraft";

export const GET: RequestHandler = async ({ url }) => {
  if (url.searchParams.get("view") === "rejections") {
    const limit = Math.max(1, Math.min(1000, Number(url.searchParams.get("limit") ?? 300) || 300));
    const { items } = readMemoryGovernanceRejections(resolve(config.dataDir, "memory-governance", "rejections.jsonl"), limit);
    const payload: DesktopMemoryRejectionsResponse = { ok: true, items, counts: { total: items.length, add: items.filter((item) => item.action === "add").length, update: items.filter((item) => item.action === "update").length } };
    return json(payload, { headers: { "Cache-Control": "no-store" } });
  }
  const runtime = getRuntime();
  const summary = buildDesktopMemorySummary(runtime.getSettings(), {
    enabled: runtime.memory.isEnabled(),
    capabilities: runtime.memory.capabilities(),
    embedding: runtime.embeddingResolver.status()
  });
  const payload: DesktopMemoryResponse = { ok: true, summary };
  return json(payload, { headers: { "Cache-Control": "no-store" } });
};

function memoryScope(body: DesktopMemoryActionRequest): { channel: string; externalUserId: string } {
  return { channel: String(body.channel ?? "web").trim() || "web", externalUserId: String(body.userId ?? "web-anonymous").trim() || "web-anonymous" };
}

export const POST: RequestHandler = async ({ request }) => {
  try {
    const body = await request.json() as DesktopMemoryActionRequest;
    const memory = getRuntime().memory;
    const agentScope = body.agentId !== undefined ? desktopAgentMemoryScope(getRuntime().getSettings(), body.agentId) : null;
    const scope = agentScope ?? memoryScope(body);
    if (agentScope && (!["list", "search", "compare-candidate"].includes(body.action) || body.allScopes)) throw new Error("Agent memory view supports scoped list and search only");
    if (body.expectedUpdatedAt !== undefined && (body.action === "confirm-candidate" || body.action === "ignore-candidate")) {
      const current = memory.getCandidate(String(body.id ?? "").trim());
      if (!current || current.status !== "pending" || current.updatedAt !== body.expectedUpdatedAt || current.skillDraftSuggestion) {
        return json({ ok: false, error: "Candidate changed or is no longer pending. Refresh before reviewing." }, { status: 409 });
      }
    }
    let payload: DesktopMemoryActionResponse;
    if (body.action === "compare-candidate") {
      payload = { ok: true, comparison: await readDesktopMemoryComparison(getRuntime().getSettings(), memory, { id: String(body.id ?? "").trim(), expectedUpdatedAt: body.expectedUpdatedAt, agentId: body.agentId }) };
    } else if (body.action === "profile") {
      const defaultProfile = resolveDesktopWebProfiles(getRuntime().getSettings()).find((profile) => profile.enabled);
      const botId = String(body.botId ?? defaultProfile?.agentId ?? defaultProfile?.id ?? "default").trim() || "default";
      const externalUserId = String(body.userId ?? "desktop-memory-center").trim() || "desktop-memory-center";
      payload = { ok: true, profile: await memory.buildProfile({
        ownerId: String(body.ownerId ?? "owner").trim() || "owner",
        botId,
        channel: String(body.channel ?? "web").trim() || "web",
        externalUserId,
        conversationId: body.conversationId?.trim() || undefined,
        projectId: body.projectId?.trim() || undefined,
        includeOwner: body.includeOwner !== false,
        includeAgentSelf: body.includeAgentSelf !== false
      }, { forceRefreshSummary: Boolean(body.force) }) };
    } else if (body.action === "restore-state") {
      if (!body.id?.trim()) throw new Error("id is required");
      const existing = await memory.getForGovernance(scope, body.id.trim());
      if (!existing || existing.privacySuppressed) throw new Error("Only a visible non-private memory state can be restored here");
      payload = { ok: true, item: await memory.update(scope, body.id.trim(), { state: "active" }) ?? undefined };
    } else if (body.action === "list-candidates") {
      payload = { ok: true, candidates: memory.listCandidates("pending", body.limit ?? 200) };
    } else if (body.action === "keep-existing-candidate") {
      const id = body.id?.trim();
      if (!id || !body.expectedUpdatedAt) throw new Error("Candidate ID and version are required");
      const comparison = await readDesktopMemoryComparison(getRuntime().getSettings(), memory, { id, expectedUpdatedAt: body.expectedUpdatedAt });
      if (!comparison.originals.length) throw new Error("This candidate does not review an existing memory");
      const candidate = memory.keepExistingCandidate(id, comparison.candidateUpdatedAt);
      if (!candidate) return json({ ok: false, error: "Candidate changed or is no longer pending. Refresh before reviewing." }, { status: 409 });
      payload = { ok: true, candidate };
    } else if (body.action === "confirm-candidate") {
      const id = body.id?.trim();
      if (!id) throw new Error("id is required");
      const current = memory.getCandidate(id);
      payload = { ok: true, candidate: current?.skillDraftSuggestion
        ? await memory.confirmSkillDraftSuggestion(id, (candidate) => {
            const suggestion = candidate.skillDraftSuggestion!;
            const saved = saveSkillDraft({
              workspaceDir: config.webWorkspaceDir,
              chatId: candidate.sources[0]?.sessionId ?? "memory-review",
              userMessage: suggestion.description,
              finalAnswer: [
                `Inputs: ${suggestion.inputs.join("; ")}`,
                `Outputs: ${suggestion.outputs.join("; ")}`,
                `Boundaries: ${suggestion.boundaries.join("; ")}`
              ].join("\n"),
              toolNames: [], failedToolNames: [], explicitSkillNames: [], modelFailures: [],
              requestedName: candidate.subject,
              requestedDescription: suggestion.description
            });
            return saved.fileName;
          })
        : await memory.confirmCandidate(id, {
            value: body.content,
            namespace: body.namespace as any,
            domain: body.domain,
            type: body.type as any,
            subject: body.subject,
            confidence: body.confidence,
            reason: body.reason
          }) };
    } else if (body.action === "ignore-candidate") {
      if (!body.id?.trim()) throw new Error("id is required");
      payload = { ok: true, candidate: memory.ignoreCandidate(body.id.trim()) };
    } else if (body.action === "source") {
      if (!body.sessionId?.trim() || !body.messageId?.trim()) throw new Error("sessionId and messageId are required");
      const runtime = getRuntime();
      const local = runtime.sessions.listMessages(body.sessionId.trim());
      const messages = local.length > 0 ? local : (readExternalTranscriptFromContexts(config.dataDir, body.sessionId.trim())?.messages ?? []);
      payload = { ok: true, sourceMessages: messages.map((message) => ({ id: message.id, role: message.role, content: message.content, createdAt: message.createdAt, selected: message.id === body.messageId!.trim() })) };
    } else if (body.action === "versions") {
      if (!body.id?.trim()) throw new Error("id is required");
      payload = { ok: true, versions: await memory.versions(scope, body.id.trim()) };
    } else if (body.action === "backfill-embeddings") {
      payload = { ok: true, result: await memory.backfillEmbeddings(body.limit ?? 100) };
    } else if (body.action === "migrate-json-file") {
      payload = { ok: true, result: await memory.migrateJsonFileToMory() };
    } else if (body.action === "dream") {
      const runtime = getRuntime();
      const defaultProfile = resolveDesktopWebProfiles(runtime.getSettings()).find((profile) => profile.enabled);
      const botId = String(body.botId ?? defaultProfile?.agentId ?? defaultProfile?.id ?? "default").trim() || "default";
      const ownerId = String(body.ownerId ?? "owner").trim() || "owner";
      const dreamScope = {
        ...scope,
        ownerId,
        botId,
        projectId: body.projectId?.trim() || undefined,
        conversationId: body.conversationId?.trim() || undefined
      };
      const maxNodes = Math.max(1, Math.min(50, Number(body.limit ?? 24) || 24));
      let priorityIds: string[] | undefined;
      if (body.force) {
        const active = await memory.listForMaintenance(dreamScope, 200);
        priorityIds = active
          .filter((item) => item.state === "active" || item.state === "disputed")
          .slice(0, maxNodes)
          .map((item) => item.id);
      }
      const dreamResult = await runtime.dreamingService.run(
        { ownerId, botId, sourceScopes: [dreamScope] },
        {
          triggerKey: `manual:${Date.now()}`,
          maxNodes,
          cooldownDays: body.force ? 0 : 7,
          priorityIds,
          dryRun: Boolean(body.dryRun)
        }
      );
      const audit = dreamResult.results.flatMap((entry) => entry.audit).slice(0, 40);
      const counts = {
        scannedCount: dreamResult.scannedCount,
        selectedCount: dreamResult.selectedCount,
        batchCount: dreamResult.batchCount,
        keptCount: dreamResult.keptCount,
        rewrittenCount: dreamResult.rewrittenCount,
        mergedCount: dreamResult.mergedCount,
        archivedCount: dreamResult.archivedCount,
        topicUpsertedCount: dreamResult.topicUpsertedCount,
        proposedReviewCount: dreamResult.proposedReviewCount,
        rejectedCount: dreamResult.rejectedCount,
        healedLinksCount: dreamResult.healedLinksCount
      };
      payload = {
        ok: true,
        dream: {
          status: dreamResult.status,
          dryRun: Boolean(body.dryRun),
          completedAt: new Date().toISOString(),
          ...counts,
          audit
        },
        result: counts
      };
    } else if (body.action === "list" || body.action === "search") {
      const query = body.action === "search" ? String(body.query ?? "") : "";
      const items = body.allScopes ? await memory.searchAll({ query, limit: body.limit ?? 200, mode: body.action === "search" ? "hybrid" : "recent" }) : await memory.search(scope, { query, limit: body.limit ?? 200, mode: body.action === "search" ? "hybrid" : "recent" });
      payload = { ok: true, items: agentScope
        ? desktopAgentMemoryRecords(agentScope, items)
        : items };
    } else if (body.action === "sync") payload = { ok: true, sync: await memory.syncExternalMemories() as unknown as Record<string, number> };
    else if (body.action === "flush") payload = { ok: true, result: await memory.flush(scope) as unknown as Record<string, number> };
    else if (body.action === "compact") payload = { ok: true, result: (body.allScopes ? await memory.compact() : await memory.compact(scope)) as unknown as Record<string, number> };
    else if (body.action === "delete") {
      if (!body.id?.trim()) throw new Error("id is required");
      payload = { ok: true, deleted: await memory.delete(scope, body.id.trim()) };
    } else if (body.action === "forget") {
      if (!body.id?.trim()) throw new Error("id is required");
      payload = { ok: true, deleted: await memory.forget(scope, body.id.trim(), { reason: "user_forget" }) };
    } else if (body.action === "update") {
      if (!body.id?.trim()) throw new Error("id is required");
      const item = await memory.update(scope, body.id.trim(), { content: body.content, tags: body.tags, expiresAt: body.expiresAt === null ? null : body.expiresAt, pinned: body.pinned, allowInjection: body.allowInjection });
      payload = { ok: true, item: item ?? undefined };
    } else throw new Error("Unsupported memory action");
    return json(payload);
  } catch (cause) {
    return json({ ok: false, error: cause instanceof Error ? cause.message : String(cause) }, { status: 400 });
  }
};
