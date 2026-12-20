import { Type } from "typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import type { MemoryGateway } from "$lib/server/memory/gateway.js";
import type { MemoryDomain, MemoryRecord, MemoryScope, MemorySemanticType } from "$lib/server/memory/types.js";
import { MemoryWriter, normalizeSubject } from "$lib/server/memory/memoryWriter.js";

export interface MemoryToolOptions {
  memory: MemoryGateway;
  scope: MemoryScope;
  writesAllowed?: boolean;
}

const memoryReadSchema = Type.Object({
  action: Type.Optional(Type.Union([
    Type.Literal("recall"),
    Type.Literal("read"),
    Type.Literal("list_index")
  ], {
    description: "Operation: recall (search by query, default), read (full L2 record by path or id), or list_index (compact topic/highlight index)."
  })),
  query: Type.Optional(Type.String({
    description: "Natural-language lookup query for action=recall."
  })),
  path: Type.Optional(Type.String({
    description: "Canonical memory path (e.g. mory://topic/project.molibot) for action=read."
  })),
  id: Type.Optional(Type.String({
    description: "Memory id returned by recall or list_index for action=read."
  })),
  limit: Type.Optional(Type.Number({
    description: "Max results (1-50). Defaults to 10 for recall, 15 for list_index."
  }))
});

const memoryWriteSchema = Type.Object({
  action: Type.Optional(Type.Union([
    Type.Literal("save"),
    Type.Literal("forget")
  ], {
    description: "Operation: save (default) or forget (delete by id)."
  })),
  fact: Type.Optional(Type.String({
    description: "Durable fact, preference, rule, or topic summary to save, in the user's language."
  })),
  kind: Type.Optional(Type.Union([
    Type.Literal("fact"),
    Type.Literal("preference"),
    Type.Literal("rule"),
    Type.Literal("project_note"),
    Type.Literal("topic")
  ], {
    description: "fact (default), preference, rule, project_note, or topic."
  })),
  subject: Type.Optional(Type.String({
    description: "Stable slot (e.g. user.employer). Reuse subject from memory_read when correcting a fact."
  })),
  title: Type.Optional(Type.String({ description: "Short display title for topic pages." })),
  detail: Type.Optional(Type.String({ description: "Optional structured Markdown details (L2)." })),
  evidence: Type.Optional(Type.String({ description: "Optional verification rationale/evidence." })),
  about: Type.Optional(Type.Union([
    Type.Literal("user"),
    Type.Literal("agent"),
    Type.Literal("project")
  ], {
    description: "Who the fact is about. Defaults to user."
  })),
  id: Type.Optional(Type.String({
    description: "Memory id to delete (required for action=forget)."
  }))
});

function errorResult(text: string, details: Record<string, unknown> = {}) {
  return {
    content: [{ type: "text" as const, text }],
    details,
    isError: true
  };
}

function sourcesFor(scope: MemoryScope, toolCallId: string) {
  return [{
    channel: scope.channel,
    sessionId: scope.conversationId ?? scope.externalUserId,
    conversationMessageId: toolCallId
  }];
}

function semanticTypeForKind(kind?: string): MemorySemanticType {
  switch (kind) {
    case "preference":
      return "user_preference";
    case "rule":
      return "skill";
    case "project_note":
      return "task";
    case "topic":
      return "topic";
    case "fact":
    default:
      return "user_fact";
  }
}

function formatFullMemoryRecord(record: MemoryRecord): string {
  const lines = [
    `id: ${record.id}`,
    `path: ${record.path ?? "-"}`,
    `type: ${record.type ?? "-"} (${record.nodeKind ?? "atomic"})`,
    `subject: ${record.subject ?? "-"}`,
    ...(record.title ? [`title: ${record.title}`] : []),
    `summary: ${record.content}`,
    ...(record.verificationStatus ? [`verification: ${record.verificationStatus}`] : []),
    ...(record.evidenceSummary ? [`evidence: ${record.evidenceSummary}`] : []),
    ...(record.links && record.links.length > 0 ? [`links: ${record.links.join(", ")}`] : []),
    ...(record.detail ? ["", "detail:", record.detail] : [])
  ];
  return lines.join("\n");
}

export function createMemoryReadTool(options: MemoryToolOptions): AgentTool<typeof memoryReadSchema> {
  return {
    name: "memory_read",
    label: "memory read",
    description: [
      "Read long-term memory: search by query (action=recall, default), expand full L2 details by path/id (action=read), or browse topics/highlights (action=list_index)."
    ].join("\n"),
    parameters: memoryReadSchema,
    execute: async (_toolCallId, params) => {
      const path = typeof params.path === "string" ? params.path.trim() : "";
      const id = typeof params.id === "string" ? params.id.trim() : "";
      const query = typeof params.query === "string" ? params.query.trim() : "";
      const action = params.action ?? (path || id ? "read" : query ? "recall" : "recall");

      if (action === "list_index") {
        const limit = Number.isFinite(params.limit)
          ? Math.max(1, Math.min(50, Number(params.limit)))
          : 15;
        const index = await options.memory.listIndex(options.scope, { limit });
        const lines: string[] = [];
        if (index.topics.length > 0) {
          lines.push("Topic pages:");
          for (const item of index.topics) {
            lines.push(`- id=${item.id} path=${item.path ?? "-"} (${item.title ?? item.subject ?? "topic"}): ${item.content}`);
          }
        }
        if (index.highlights.length > 0) {
          lines.push("Memory highlights:");
          for (const item of index.highlights) {
            lines.push(`- id=${item.id} path=${item.path ?? "-"} subject=${item.subject ?? "-"}: ${item.content}`);
          }
        }
        return {
          content: [{ type: "text" as const, text: lines.length > 0 ? lines.join("\n") : "(memory index is empty)" }],
          details: index
        };
      }

      if (action === "read") {
        if (!path && !id) return errorResult("path or id is required");
        const records: MemoryRecord[] = [];
        if (id) {
          const found = await options.memory.getForGovernance(options.scope, id);
          if (found && !found.privacySuppressed) records.push(found);
        } else if (path) {
          records.push(...(await options.memory.readByPath(options.scope, path)));
        }
        if (records.length === 0) {
          return {
            content: [{ type: "text" as const, text: "(memory not found)" }],
            details: { records: [] }
          };
        }
        return {
          content: [{
            type: "text" as const,
            text: records.map(formatFullMemoryRecord).join("\n\n---\n\n")
          }],
          details: { records }
        };
      }

      if (!query) return errorResult("query is required");
      const limit = Number.isFinite(params.limit)
        ? Math.max(1, Math.min(50, Number(params.limit)))
        : 10;
      const rows = await options.memory.search(options.scope, { query, limit, mode: "hybrid" });
      const text = rows.length
        ? rows.map((row, index) => (
            `${index + 1}. id=${row.id} path=${row.path ?? "-"} subject=${row.subject ?? "-"} ${row.content}${row.detail ? " [has detail]" : ""}`
          )).join("\n")
        : "(no memory found)";
      return {
        content: [{ type: "text" as const, text }],
        details: { rows }
      };
    }
  };
}

export function createMemoryWriteTool(options: MemoryToolOptions): AgentTool<typeof memoryWriteSchema> {
  const writer = new MemoryWriter(options.memory);
  return {
    name: "memory_write",
    label: "memory write",
    description: [
      "Save a durable fact, preference, rule, or topic page (action=save, default), or delete one by id (action=forget).",
      "Do not save transient state, reminders, or schedules (use runtimeTask). To correct a fact, recall it first via memory_read and reuse its subject.",
      "Sensitive facts (health, location, identity, relationships, income) are saved as proposals for user confirmation."
    ].join("\n"),
    parameters: memoryWriteSchema,
    execute: async (toolCallId, params) => {
      const action = params.action ?? "save";
      if (action === "forget") {
        const id = String(params.id ?? "").trim();
        if (!id) return errorResult("id is required");
        const deleted = await options.memory.forget(options.scope, id, { reason: "user_forget" });
        return {
          content: [{
            type: "text" as const,
            text: deleted ? `Forgotten memory ${id}` : "Memory not found"
          }],
          details: { deleted }
        };
      }

      if (options.writesAllowed === false) {
        return errorResult("This turn is not eligible for memory writes. memory_read and memory_write(action=forget) remain available.");
      }
      const fact = String(params.fact ?? "").trim();
      if (!fact) return errorResult("fact is required");
      const about = params.about ?? "user";
      if (about === "project" && !options.scope.projectId) {
        return errorResult("Project memory requires a project session.");
      }
      if (about === "agent" && !options.scope.agentId) {
        return errorResult("Agent self-knowledge requires an Agent identity.");
      }
      const domain: MemoryDomain = about === "agent" ? "agent_self" : about === "project" ? "project" : "owner";
      const type = semanticTypeForKind(params.kind);
      const subject = String(params.subject ?? "").trim() || normalizeSubject(fact);
      const title = typeof params.title === "string" ? params.title.trim() || undefined : undefined;
      const detail = typeof params.detail === "string" ? params.detail.trim() || undefined : undefined;
      const evidenceSummary = typeof params.evidence === "string" ? params.evidence.trim() || undefined : undefined;
      const result = await writer.write(
        options.scope,
        [{
          domain,
          type,
          subject,
          value: fact,
          title,
          detail,
          evidenceSummary,
          verificationStatus: evidenceSummary ? "confirmed" : "unverified",
          reason: "user_explicit"
        }],
        sourcesFor(options.scope, toolCallId),
        `save:${toolCallId}`
      );
      if (result.failures.length > 0) {
        return errorResult(`Memory not saved: ${result.failures.join("；")}`, { result });
      }
      if (result.proposals.length > 0) {
        return {
          content: [{
            type: "text" as const,
            text: `Saved as a pending proposal because it is sensitive: ${result.proposals[0]}`
          }],
          details: { proposalId: result.proposals[0], result }
        };
      }
      const id = result.committed[0];
      if (!id) return errorResult("Memory was not saved.", { result });
      const item = await options.memory.getForGovernance(options.scope, id);
      return {
        content: [{ type: "text" as const, text: `Saved memory ${id} (type: ${type}, subject: ${subject})` }],
        details: { item, result }
      };
    }
  };
}

/** All model-facing memory tools; maintenance and the content corpus are not here. */
export function createMemoryTools(options: MemoryToolOptions): AgentTool<any>[] {
  return [
    createMemoryReadTool(options),
    createMemoryWriteTool(options)
  ];
}
