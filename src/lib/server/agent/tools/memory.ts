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

const saveMemorySchema = Type.Object({
  fact: Type.String({
    description: "Complete durable fact, preference, rule, or topic summary to remember, in the user's language."
  }),
  kind: Type.Optional(Type.Union([
    Type.Literal("fact"),
    Type.Literal("preference"),
    Type.Literal("rule"),
    Type.Literal("project_note"),
    Type.Literal("topic")
  ], {
    description: "Memory kind: fact (default), preference, rule (verified lesson/workflow), project_note, or topic (structured topic page)."
  })),
  subject: Type.Optional(Type.String({
    description: "Stable slot such as user.employer or project.molibot. Reuse the subject returned by recall_memory when correcting that fact."
  })),
  title: Type.Optional(Type.String({
    description: "Short display title, especially useful for topic pages."
  })),
  detail: Type.Optional(Type.String({
    description: "Optional structured Markdown details (L2) for a topic page or rule rationale."
  })),
  evidence: Type.Optional(Type.String({
    description: "Optional short rationale or verification evidence explaining how this rule/fact was confirmed."
  })),
  about: Type.Optional(Type.Union([
    Type.Literal("user"),
    Type.Literal("agent"),
    Type.Literal("project")
  ], {
    description: "Who the fact is about. Defaults to user."
  }))
});

const recallMemorySchema = Type.Object({
  query: Type.String({
    description: "What to look up, in natural language."
  }),
  limit: Type.Optional(Type.Number({
    description: "Maximum results, 1-50. Defaults to 10."
  }))
});

const readMemorySchema = Type.Object({
  path: Type.Optional(Type.String({
    description: "Canonical memory path (e.g. mory://topic/project.molibot) from the Memory Index or recall_memory."
  })),
  id: Type.Optional(Type.String({
    description: "Memory id returned by recall_memory or list_memory_index."
  }))
});

const listMemoryIndexSchema = Type.Object({
  limit: Type.Optional(Type.Number({
    description: "Maximum entries per section, 1-50. Defaults to 15."
  }))
});

const forgetMemorySchema = Type.Object({
  id: Type.String({
    description: "Memory id returned by recall_memory."
  })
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

export function createSaveMemoryTool(options: MemoryToolOptions): AgentTool<typeof saveMemorySchema> {
  const writer = new MemoryWriter(options.memory);
  return {
    name: "save_memory",
    label: "save memory",
    description: [
      "Remember one durable fact, preference, verified rule/lesson, or structured topic page.",
      "Use when the user asks you to remember something, or when you uncover durable knowledge worth reusing across sessions.",
      "Do NOT save transient state that can be read directly from the current screen, files, or tool output.",
      "",
      "To correct an existing fact, call recall_memory first and reuse the subject it returns.",
      "Sensitive facts (health, medication, allergies, location, identity, relationships, income)",
      "are saved as proposals for the user to confirm instead of becoming immediately active.",
      "",
      "Never use this for reminders, schedules, or future tasks; use runtimeTask for those."
    ].join("\n"),
    parameters: saveMemorySchema,
    execute: async (toolCallId, params) => {
      if (options.writesAllowed === false) {
        return errorResult("This turn is not eligible for memory writes. recall_memory, read_memory, list_memory_index, and forget_memory remain available.");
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

export function createRecallMemoryTool(options: MemoryToolOptions): AgentTool<typeof recallMemorySchema> {
  return {
    name: "recall_memory",
    label: "recall memory",
    description: [
      "Find memories relevant to a query. Returns each memory's id, path, subject, and summary.",
      "Use read_memory(path or id) to inspect full topic details, forget_memory(id) to delete, and reuse subject when correcting."
    ].join("\n"),
    parameters: recallMemorySchema,
    execute: async (_toolCallId, params) => {
      const query = String(params.query ?? "").trim();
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

export function createReadMemoryTool(options: MemoryToolOptions): AgentTool<typeof readMemorySchema> {
  return {
    name: "read_memory",
    label: "read memory",
    description: [
      "Read the full record (summary, L2 detail, verification status, evidence, and linked paths) of a memory by path or id.",
      "Use this to expand topic pages listed in the Memory Index or recall_memory results."
    ].join("\n"),
    parameters: readMemorySchema,
    execute: async (_toolCallId, params) => {
      const path = typeof params.path === "string" ? params.path.trim() : "";
      const id = typeof params.id === "string" ? params.id.trim() : "";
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
  };
}

export function createListMemoryIndexTool(options: MemoryToolOptions): AgentTool<typeof listMemoryIndexSchema> {
  return {
    name: "list_memory_index",
    label: "list memory index",
    description: [
      "List the compact Memory Index (available topic pages and top active memory highlights) for this scope.",
      "Use this to see what topics exist before calling read_memory or recall_memory."
    ].join("\n"),
    parameters: listMemoryIndexSchema,
    execute: async (_toolCallId, params) => {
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
  };
}

export function createForgetMemoryTool(options: MemoryToolOptions): AgentTool<typeof forgetMemorySchema> {
  return {
    name: "forget_memory",
    label: "forget memory",
    description: [
      "Delete one memory by id. Get the id from recall_memory.",
      "This is for a fact the user wants forgotten, not for reminders or schedules."
    ].join("\n"),
    parameters: forgetMemorySchema,
    execute: async (_toolCallId, params) => {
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
  };
}

/** All model-facing memory tools; maintenance and the content corpus are not here. */
export function createMemoryTools(options: MemoryToolOptions): AgentTool<any>[] {
  return [
    createSaveMemoryTool(options),
    createRecallMemoryTool(options),
    createReadMemoryTool(options),
    createListMemoryIndexTool(options),
    createForgetMemoryTool(options)
  ];
}
