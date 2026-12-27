import assert from "node:assert/strict";
import test from "node:test";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { SessionMessageEntry } from "$lib/server/agent/session/session.js";
import type { UiMessageMetadata } from "$lib/server/sessions/store.js";
import { projectConversationMessages } from "./conversationProjection.js";

function entry(id: string, role: "user" | "assistant" | "toolResult", content: unknown, minute: number): SessionMessageEntry {
  return {
    type: "message",
    id,
    parentId: null,
    timestamp: `2026-07-14T10:${String(minute).padStart(2, "0")}:00.000Z`,
    message: { role, content, timestamp: Date.parse(`2026-07-14T10:${String(minute).padStart(2, "0")}:00.000Z`) } as AgentMessage
  };
}

function assistantEntry(
  id: string,
  content: unknown,
  minute: number,
  details: Record<string, unknown>
): SessionMessageEntry {
  const base = entry(id, "assistant", content, minute);
  return { ...base, message: { ...base.message, ...details } as AgentMessage };
}

function delivered(
  id: string,
  content: unknown,
  minute: number,
  delivery: "process" | "final" | "partial",
  details: Record<string, unknown> = {}
): SessionMessageEntry {
  return { ...assistantEntry(id, content, minute, details), delivery };
}

test("missing closing answers cannot shift later turns or preserve wrong stored bindings", () => {
  const entries = [
    { ...entry("u1", "user", [{ type: "text", text: "publish" }], 0), runId: "run1" },
    { ...assistantEntry("a1", [{ type: "toolCall", id: "tool1", name: "bash", arguments: {} }], 1, { stopReason: "toolUse" }), runId: "run1" },
    { ...entry("u2", "user", [{ type: "text", text: "continue" }], 10), runId: "run2" },
    { ...assistantEntry("a2", [{ type: "text", text: "translation still missing" }], 11, { stopReason: "stop" }), runId: "run2" },
    { ...entry("u3", "user", [{ type: "text", text: "which model?" }], 20), runId: "run3" },
    { ...assistantEntry("a3", [{ type: "text", text: "worker model" }], 21, { stopReason: "stop" }), runId: "run3" }
  ];
  const metadata: UiMessageMetadata[] = [
    { id: "m-u1", conversationId: "session", role: "user", createdAt: entries[0].timestamp, contextBacked: true, sourceEntryId: "u1" },
    { id: "m-a1", conversationId: "session", role: "assistant", createdAt: entries[1].timestamp, contextBacked: true, sourceEntryId: "a2" },
    { id: "m-u2", conversationId: "session", role: "user", createdAt: entries[2].timestamp, contextBacked: true, sourceEntryId: "u3" },
    { id: "m-a2", conversationId: "session", role: "assistant", createdAt: entries[3].timestamp, contextBacked: true, sourceEntryId: "a3" },
    { id: "m-u3", conversationId: "session", role: "user", createdAt: entries[4].timestamp, contextBacked: true },
    { id: "m-a3", conversationId: "session", role: "assistant", createdAt: entries[5].timestamp, contextBacked: true }
  ];
  const input = { conversationId: "session", entries, metadata, runSummaries: [{ runId: "run1", stopReason: "error", errorMessage: "monitor timed out" }] };
  const result = projectConversationMessages(input);
  assert.deepEqual(result.messages.map(message => [message.id, message.content]), [
    ["m-u1", "publish"], ["m-a1", ""], ["m-u2", "continue"], ["m-a2", "translation still missing"], ["m-u3", "which model?"], ["m-a3", "worker model"]
  ]);
  assert.equal(result.messages[1].stopReason, "error");
  assert.equal(result.messages[1].errorMessage, "monitor timed out");
  const bindings = new Map(result.resolvedSourceEntries.map(row => [row.id, row.sourceEntryId]));
  const reloaded = projectConversationMessages({ ...input, metadata: metadata.map(row => ({ ...row, sourceEntryId: bindings.get(row.id) ?? row.sourceEntryId })) });
  assert.deepEqual(reloaded.messages, result.messages);
  assert.equal(reloaded.resolvedSourceEntries.length, 0);
});

test("delayed admission stays paired with its input rather than requiring simultaneous timestamps", () => {
  const result = projectConversationMessages({ conversationId: "session", entries: [
    entry("queued-input", "user", [{ type: "text", text: "continue" }], 2),
    assistantEntry("queued-answer", [{ type: "text", text: "completed" }], 3, { stopReason: "stop" })
  ], metadata: [
    { id: "m-u", conversationId: "session", role: "user", createdAt: "2026-07-14T10:00:00.000Z", contextBacked: true },
    { id: "m-a", conversationId: "session", role: "assistant", createdAt: "2026-07-14T10:03:00.000Z", contextBacked: true }
  ] });
  assert.deepEqual(result.messages.map(message => [message.id, message.content]), [["m-u", "continue"], ["m-a", "completed"]]);
});

test("projects provider errors and completed replies from their Agent messages", () => {
  const error = projectConversationMessages({
    conversationId: "session",
    entries: [
      entry("u-error", "user", [{ type: "text", text: "hello" }], 0),
      assistantEntry("a-error", [{ type: "text", text: "" }], 1, {
        provider: "custom-ais",
        model: "llm-gateway--kimi-k3",
        stopReason: "error",
        errorMessage: "400: reasoning_effort is invalid"
      })
    ],
    metadata: [
      { id: "m-user", conversationId: "session", role: "user", createdAt: "2026-07-14T10:00:00.000Z", contextBacked: true },
      { id: "m-error", conversationId: "session", role: "assistant", createdAt: "2026-07-14T10:01:00.000Z", contextBacked: true }
    ]
  });

  assert.equal(error.messages[1]?.content, "400: reasoning_effort is invalid");
  assert.equal(error.messages[1]?.model, "custom-ais/llm-gateway--kimi-k3");

  const completed = projectConversationMessages({
    conversationId: "session",
    entries: [
      entry("u-stop", "user", [{ type: "text", text: "verify" }], 2),
      assistantEntry("a-stop", [
        { type: "thinking", thinking: "All verified." },
        { type: "text", text: "全部验证通过，接入完成！" }
      ], 3, {
        provider: "custom-ais",
        model: "llm-gateway--kimi-k3",
        stopReason: "stop"
      })
    ],
    metadata: [
      { id: "m-user-stop", conversationId: "session", role: "user", createdAt: "2026-07-14T10:02:00.000Z", contextBacked: true },
      { id: "m-stop", conversationId: "session", role: "assistant", createdAt: "2026-07-14T10:03:00.000Z", contextBacked: true }
    ]
  });

  assert.equal(completed.messages[1]?.content, "全部验证通过，接入完成！");
  assert.equal(completed.messages[1]?.thinking, "All verified.");
});

test("projects Agent content through UI-only metadata without duplicating text", () => {
  const result = projectConversationMessages({
    conversationId: "session",
    entries: [
      entry("u-agent", "user", [{ type: "text", text: "hello" }], 0),
      entry("a-tool", "assistant", [{ type: "thinking", thinking: "inspect" }, { type: "toolCall", id: "t" }], 1),
      entry("tool", "toolResult", [{ type: "text", text: "secret tool output" }], 2),
      entry("a-final", "assistant", [{ type: "text", text: "hello back" }], 3)
    ],
    metadata: [
      { id: "u-ui", conversationId: "session", role: "user", createdAt: "2026-07-14T10:00:00.000Z", contextBacked: true },
      { id: "a-ui", conversationId: "session", role: "assistant", createdAt: "2026-07-14T10:03:00.000Z", model: "openai/gpt-5", activities: [{ key: "t", kind: "tool", label: "Read", state: "success" }], contextBacked: true }
    ]
  });
  assert.deepEqual(result.messages.map((message) => [message.id, message.role, message.content]), [
    ["u-ui", "user", "hello"],
    ["a-ui", "assistant", "hello back"]
  ]);
  assert.equal(result.messages[1]?.thinking, "inspect");
  assert.equal(result.messages[1]?.activities?.[0]?.label, "Read");
  assert.equal(result.sourceEntryByMessageId.get("u-ui"), "u-agent");
});

test("App recovery metadata remains visible beside a context-backed answer after reload", () => {
  const result = projectConversationMessages({ conversationId: "session", entries: [
    entry("u", "user", [{ type: "text", text: "hello" }], 0),
    delivered("a", [{ type: "text", text: "Recovered answer" }], 1, "final", { stopReason: "stop" })
  ], metadata: [
    { id: "user", role: "user", conversationId: "session", createdAt: "2026-07-14T10:00:00.000Z", sourceEntryId: "u", contextBacked: true },
    { id: "reply", role: "assistant", conversationId: "session", createdAt: "2026-07-14T10:01:00.000Z", sourceEntryId: "a", contextBacked: true,
      activities: [{ key: "app:1", kind: "retry", tool: "retry", label: "Recovered", state: "success", retry: { phase: "recovered", attempt: 2, maxRetries: 10, remainingSeconds: 0 } }] }
  ] });
  const reply = result.messages.find(message => message.id === "reply");
  assert.equal(reply?.content, "Recovered answer");
  assert.deepEqual(reply?.steps?.map(step => step.kind), ["activity", "result"]);
  assert.equal(reply?.steps?.[0]?.kind === "activity" && reply.steps[0].activity.retry?.attempt, 2);
});

test("preserves thinking, tool and text interleaving as ordered transcript steps", () => {
  const result = projectConversationMessages({
    conversationId: "session",
    entries: [
      entry("u", "user", [{ type: "text", text: "investigate" }], 0),
      entry("a-1", "assistant", [
        { type: "thinking", thinking: "inspect first" },
        { type: "toolCall", id: "call-read", name: "read", arguments: { path: "a.ts" } }
      ], 1),
      entry("r-1", "toolResult", [{ type: "text", text: "file" }], 2),
      entry("a-2", "assistant", [
        { type: "text", text: "I found the cause." },
        { type: "toolCall", id: "call-edit", name: "edit", arguments: { path: "a.ts" } }
      ], 3),
      entry("r-2", "toolResult", [{ type: "text", text: "done" }], 4),
      assistantEntry("a-3", [{ type: "text", text: "Fixed." }], 5, {
        stopReason: "stop",
        usage: { input: 10, output: 4, cacheRead: 2, cacheWrite: 0, totalTokens: 16 }
      })
    ],
    metadata: [
      { id: "m-u", conversationId: "session", role: "user", createdAt: "2026-07-14T10:00:00.000Z", contextBacked: true },
      {
        id: "m-a",
        conversationId: "session",
        role: "assistant",
        createdAt: "2026-07-14T10:05:00.000Z",
        contextBacked: true,
        activities: [
          { key: "read-1", kind: "tool", tool: "read", label: "Read a.ts", state: "success" },
          { key: "edit-2", kind: "tool", tool: "edit", label: "Edit a.ts", state: "success" }
        ]
      }
    ]
  });

  const reply = result.messages.find((message) => message.id === "m-a");
  assert.deepEqual(reply?.steps?.map((step) => step.kind === "activity" ? `${step.kind}:${step.activity.label}` : `${step.kind}:${"content" in step ? step.content : ""}`), [
    "thinking:inspect first",
    "activity:Read a.ts",
    "text:I found the cause.",
    "activity:Edit a.ts",
    "result:Fixed."
  ]);
  assert.equal(reply?.usage?.totalTokens, 16);
});

for (const stopReason of ["waiting_for_approval", "aborted"] as const) test(`process-only ${stopReason} never becomes a legacy answer`, () => {
  const projection = projectConversationMessages({ conversationId: "session", metadata: [], entries: [
    entry("u", "user", [{ type: "text", text: "Save settings" }], 0),
    delivered("progress", [{ type: "text", text: "I will save the settings." }, { type: "toolCall", id: "save", name: "write", arguments: {} }], 1, "process", { stopReason: "toolUse" }),
    delivered("waiting", [], 2, "process", { stopReason })
  ] });
  const reply = projection.messages.find(message => message.role === "assistant");
  assert.equal(reply?.content, "");
  assert.equal(reply?.resultKind, "none");
  assert.equal(reply?.stopReason, stopReason);
  assert.ok(reply?.steps?.some(step => step.kind === "text" && step.content.includes("save the settings")));
  assert.ok(!reply?.steps?.some(step => step.kind === "result"));
});

test("a marked final deliverable answers alone; narration stays process", () => {
  // The spec's core case: the model gives suggestions and a question, quietly
  // saves a memory, then delivers the complete final reply. The runtime marks
  // only that reply; narration and the tool stay process, and copy/search/
  // preview (all readers of `content`) see the deliverable, not the log.
  const result = projectConversationMessages({
    conversationId: "session",
    entries: [
      entry("u", "user", [{ type: "text", text: "帮我改配置" }], 0),
      entry("a-1", "assistant", [
        { type: "thinking", thinking: "先看配置" },
        { type: "text", text: "我先看下当前配置。" },
        { type: "toolCall", id: "c-read", name: "read", arguments: { path: "config.yml" } }
      ], 1),
      entry("r-1", "toolResult", [{ type: "text", text: "raw" }], 2),
      delivered("a-2", [{ type: "text", text: "配置已改好：端口换成 8080。要顺便打开热重载吗？" }], 3, "final", { stopReason: "stop" })
    ],
    metadata: []
  });

  const reply = result.messages.find((message) => message.role === "assistant");
  assert.equal(reply?.resultKind, "final");
  assert.equal(reply?.content, "配置已改好：端口换成 8080。要顺便打开热重载吗？");
  assert.deepEqual(reply?.steps?.map((step) => step.kind === "activity" ? step.kind : `${step.kind}:${"content" in step ? step.content : ""}`), [
    "thinking:先看配置",
    "text:我先看下当前配置。",
    "activity",
    "result:配置已改好：端口换成 8080。要顺便打开热重载吗？"
  ]);
});

test("multiple marked final replies join into one deliverable in order", () => {
  const result = projectConversationMessages({
    conversationId: "session",
    entries: [
      entry("u", "user", [{ type: "text", text: "完成这个任务" }], 0),
      delivered("a-primary", [{ type: "text", text: "完整交付报告" }], 1, "final", { stopReason: "stop" }),
      assistantEntry("a-progress", [
        { type: "thinking", thinking: "queued follow-up" },
        { type: "text", text: "处理中间状态" },
        { type: "toolCall", id: "call-1" }
      ], 2, { stopReason: "toolUse" }),
      entry("tool", "toolResult", [{ type: "text", text: "done" }], 3),
      delivered("a-supplement", [{ type: "text", text: "补充收尾说明" }], 4, "final", { stopReason: "stop" })
    ],
    metadata: []
  });

  const replies = result.messages.filter((message) => message.role === "assistant");
  assert.equal(replies.length, 1);
  assert.equal(replies[0]?.resultKind, "final");
  assert.equal(replies[0]?.content, "完整交付报告\n\n补充收尾说明");
  assert.deepEqual(replies[0]?.steps?.map((step) => step.kind === "activity" || step.kind === "result" ? step.kind : `${step.kind}:${"content" in step ? step.content : ""}`), [
    "result",
    "thinking:queued follow-up",
    "text:处理中间状态",
    "activity",
    "result"
  ]);
});

test("a separately recorded background continuation becomes its own assistant message", () => {
  const entries = [
    { ...entry("u", "user", [{ type: "text", text: "回填并改 grabby" }], 0), runId: "run-main" },
    { ...delivered("a-main", [{ type: "text", text: "主回答：已完成回填" }], 10, "final", { stopReason: "stop" }), runId: "run-main" },
    { ...delivered("a-bg1", [{ type: "text", text: "第一条后台任务续报" }], 11, "final", { stopReason: "stop" }), runId: "run-bg1" },
    { ...delivered("a-bg2", [{ type: "text", text: "第二条后台任务续报" }], 12, "final", { stopReason: "stop" }), runId: "run-bg2" }
  ];
  const metadata: UiMessageMetadata[] = [
    { id: "m-u", conversationId: "session", role: "user", createdAt: entries[0].timestamp, contextBacked: true, sourceEntryId: "u" },
    { id: "m-a", conversationId: "session", role: "assistant", createdAt: entries[1].timestamp, contextBacked: true, sourceEntryId: "a-main" },
    { id: "m-bg1", conversationId: "session", role: "assistant", createdAt: entries[2].timestamp, contextBacked: true, sourceEntryId: "a-bg1" },
    { id: "m-bg2", conversationId: "session", role: "assistant", createdAt: entries[3].timestamp, contextBacked: true, sourceEntryId: "a-bg2" }
  ];
  const result = projectConversationMessages({
    conversationId: "session",
    entries,
    metadata,
    runSummaries: [{ runId: "run-main", stopReason: "stop", finalText: "主回答：已完成回填" }]
  });
  const replies = result.messages.filter((message) => message.role === "assistant");
  assert.deepEqual(replies.map((message) => [message.id, message.content]), [
    ["m-a", "主回答：已完成回填"],
    ["m-bg1", "第一条后台任务续报"],
    ["m-bg2", "第二条后台任务续报"]
  ]);
  assert.deepEqual(replies.map((message) => message.traceRunIds), [["run-main"], ["run-bg1"], ["run-bg2"]]);
});

test("a background continuation after an errored run still gets its own message", () => {
  const entries = [
    { ...entry("u", "user", [{ type: "text", text: "跑一下" }], 0), runId: "run-main" },
    { ...assistantEntry("a-error", [], 1, { stopReason: "error", errorMessage: "provider failed" }), runId: "run-main" },
    { ...delivered("a-bg", [{ type: "text", text: "后台任务完成了" }], 2, "final", { stopReason: "stop" }), runId: "run-bg" }
  ];
  const result = projectConversationMessages({
    conversationId: "session",
    entries,
    metadata: [
      { id: "m-u", conversationId: "session", role: "user", createdAt: entries[0].timestamp, contextBacked: true, sourceEntryId: "u" },
      { id: "m-a", conversationId: "session", role: "assistant", createdAt: entries[1].timestamp, contextBacked: true, sourceEntryId: "a-error" },
      { id: "m-bg", conversationId: "session", role: "assistant", createdAt: entries[2].timestamp, contextBacked: true, sourceEntryId: "a-bg" }
    ]
  });
  assert.deepEqual(result.messages.filter((message) => message.role === "assistant").map((message) => [message.id, message.content]), [
    ["m-a", "provider failed"],
    ["m-bg", "后台任务完成了"]
  ]);
});

test("duplicate stored sourceEntryId claims repair to the row created after each source", () => {
  const entries = [
    { ...entry("u", "user", [{ type: "text", text: "回填并改 grabby" }], 0), runId: "run-main" },
    { ...delivered("a-main", [{ type: "text", text: "主回答：已完成回填" }], 10, "final", { stopReason: "stop" }), runId: "run-main" },
    { ...delivered("a-bg1", [{ type: "text", text: "第一条后台任务续报" }], 11, "final", { stopReason: "stop" }), runId: "run-bg1" },
    { ...delivered("a-bg2", [{ type: "text", text: "第二条后台任务续报" }], 12, "final", { stopReason: "stop" }), runId: "run-bg2" }
  ];
  // Mirrors a session damaged by the old fold: the main response row was
  // persisted pointing at the last continuation reply as well.
  const metadata: UiMessageMetadata[] = [
    { id: "m-u", conversationId: "session", role: "user", createdAt: entries[0].timestamp, contextBacked: true, sourceEntryId: "u" },
    { id: "m-a", conversationId: "session", role: "assistant", createdAt: "2026-07-14T10:09:00.000Z", contextBacked: true, sourceEntryId: "a-bg2" },
    { id: "m-bg1", conversationId: "session", role: "assistant", createdAt: "2026-07-14T10:11:05.000Z", contextBacked: true, sourceEntryId: "a-bg1" },
    { id: "m-bg2", conversationId: "session", role: "assistant", createdAt: "2026-07-14T10:12:05.000Z", contextBacked: true, sourceEntryId: "a-bg2" }
  ];
  const summaries = [{ runId: "run-main", stopReason: "stop", finalText: "主回答：已完成回填" }];
  const result = projectConversationMessages({ conversationId: "session", entries, metadata, runSummaries: summaries });
  assert.deepEqual(result.messages.filter((message) => message.role === "assistant").map((message) => [message.id, message.content]), [
    ["m-a", "主回答：已完成回填"],
    ["m-bg1", "第一条后台任务续报"],
    ["m-bg2", "第二条后台任务续报"]
  ]);
  assert.deepEqual(result.resolvedSourceEntries, [{ id: "m-a", sourceEntryId: "a-main" }]);
  const bindings = new Map(result.resolvedSourceEntries.map((row) => [row.id, row.sourceEntryId]));
  const reloaded = projectConversationMessages({
    conversationId: "session",
    entries,
    metadata: metadata.map((row) => ({ ...row, sourceEntryId: bindings.get(row.id) ?? row.sourceEntryId })),
    runSummaries: summaries
  });
  assert.deepEqual(reloaded.messages.filter((message) => message.role === "assistant").map((message) => [message.id, message.content]), [
    ["m-a", "主回答：已完成回填"],
    ["m-bg1", "第一条后台任务续报"],
    ["m-bg2", "第二条后台任务续报"]
  ]);
  assert.equal(reloaded.resolvedSourceEntries.length, 0);
});

test("an unbound assistant row never replays the turn summary as its content", () => {
  const result = projectConversationMessages({
    conversationId: "session",
    entries: [
      { ...entry("u", "user", [{ type: "text", text: "回填" }], 0), runId: "run-main" },
      { ...delivered("a-main", [{ type: "text", text: "主回答" }], 1, "final", { stopReason: "stop" }), runId: "run-main" }
    ],
    metadata: [
      { id: "m-u", conversationId: "session", role: "user", createdAt: "2026-07-14T10:00:00.000Z", contextBacked: true, sourceEntryId: "u" },
      { id: "m-a", conversationId: "session", role: "assistant", createdAt: "2026-07-14T10:01:00.000Z", contextBacked: true, sourceEntryId: "a-main" },
      { id: "m-orphan", conversationId: "session", role: "assistant", createdAt: "2026-07-14T10:02:00.000Z", contextBacked: true }
    ],
    runSummaries: [{ runId: "run-main", stopReason: "stop", finalText: "主回答" }]
  });
  assert.deepEqual(result.messages.filter((message) => message.role === "assistant").map((message) => [message.id, message.content]), [
    ["m-a", "主回答"],
    ["m-orphan", ""]
  ]);
});

test("a marked partial answer survives an unfinished end as the result", () => {
  const result = projectConversationMessages({
    conversationId: "session",
    entries: [
      entry("u", "user", [{ type: "text", text: "创建一个记账小程序" }], 0),
      entry("a-text", "assistant", [{ type: "text", text: "已创建 expense-tracker。" }], 1),
      entry("a-tool", "assistant", [{ type: "toolCall", id: "call-1" }], 2),
      delivered("a-partial", [{ type: "text", text: "已创建 expense-tracker。" }], 3, "partial", { stopReason: "aborted", errorMessage: "Request aborted" })
    ],
    metadata: []
  });

  const reply = result.messages.find((message) => message.role === "assistant");
  assert.equal(reply?.resultKind, "partial");
  assert.equal(reply?.content, "已创建 expense-tracker。");
  assert.equal(reply?.stopReason, "aborted");
  // The unmarked early narration stays process text, never the result.
  assert.deepEqual(reply?.steps?.filter((step) => "content" in step).map((step) => `${step.kind}:${step.content}`), [
    "text:已创建 expense-tracker。",
    "result:已创建 expense-tracker。"
  ]);
});

test("a final supersedes an earlier partial: the partial reads as process", () => {
  const result = projectConversationMessages({
    conversationId: "session",
    entries: [
      entry("u", "user", [{ type: "text", text: "继续" }], 0),
      delivered("a-partial", [{ type: "text", text: "工具预算前的部分答案" }], 1, "partial", { stopReason: "stop" }),
      delivered("a-final", [{ type: "text", text: "续写后的完整交付" }], 2, "final", { stopReason: "stop" })
    ],
    metadata: []
  });

  const reply = result.messages.find((message) => message.role === "assistant");
  assert.equal(reply?.resultKind, "final");
  assert.equal(reply?.content, "续写后的完整交付");
  assert.deepEqual(reply?.steps?.filter((step) => "content" in step).map((step) => `${step.kind}:${step.content}`), [
    "text:工具预算前的部分答案",
    "result:续写后的完整交付"
  ]);
});

test("migrates matching legacy text but preserves unmatched display-only commands", () => {
  const result = projectConversationMessages({
    conversationId: "session",
    entries: [entry("u-agent", "user", [{ type: "text", text: "normal question" }], 2)],
    metadata: [
      { id: "command", conversationId: "session", role: "user", content: "/help", createdAt: "2026-07-14T10:00:00.000Z", contextBacked: false },
      { id: "command-result", conversationId: "session", role: "assistant", content: "Help text", createdAt: "2026-07-14T10:01:00.000Z", contextBacked: false },
      { id: "normal", conversationId: "session", role: "user", content: "normal question", createdAt: "2026-07-14T10:02:00.000Z", contextBacked: false }
    ]
  });
  assert.deepEqual(result.messages.map((message) => message.content), ["/help", "Help text", "normal question"]);
  assert.deepEqual(result.migratedMetadataIds, ["normal"]);
});

test("does not migrate an old display-only message that happens to match later Agent content", () => {
  const later = entry("later", "user", [{ type: "text", text: "/help" }], 30);
  const result = projectConversationMessages({
    conversationId: "session",
    entries: [later],
    metadata: [
      { id: "command", conversationId: "session", role: "user", content: "/help", createdAt: "2026-07-14T10:00:00.000Z", contextBacked: false }
    ]
  });
  assert.equal(result.migratedMetadataIds.length, 0);
  assert.deepEqual(result.messages.map((message) => message.content), ["/help", "/help"]);
});

test("keeps replies paired with their turn when a legacy row breaks 1:1 alignment", () => {
  // Regression: a pre-migration display-only assistant row (contextBacked=false,
  // its own content) sits among context-backed rows. The old first-unused match
  // let later replies steal earlier Agent rows, so the last two turns rendered as
  // user, user, AI, AI with stale bodies. Order-respecting matching must keep
  // "开始生成图片" -> "图片完成B" and "帮我返回文案" -> "文字稿C".
  const result = projectConversationMessages({
    conversationId: "session",
    entries: [
      entry("u1", "user", [{ type: "text", text: "现在开始第二篇" }], 0),
      entry("a1", "assistant", [{ type: "text", text: "第2篇完成A" }], 1),
      entry("u2", "user", [{ type: "text", text: "开始生成图片" }], 2),
      entry("a2", "assistant", [{ type: "text", text: "图片完成B" }], 3),
      entry("u3", "user", [{ type: "text", text: "帮我返回文案" }], 4),
      entry("a3", "assistant", [{ type: "text", text: "文字稿C" }], 5)
    ],
    metadata: [
      { id: "m-u1", conversationId: "session", role: "user", createdAt: "2026-07-14T10:00:00.000Z", contextBacked: true },
      { id: "m-legacy", conversationId: "session", role: "assistant", content: "不同的旧文案", createdAt: "2026-07-14T10:01:00.000Z", contextBacked: false },
      { id: "m-u2", conversationId: "session", role: "user", createdAt: "2026-07-14T10:02:00.000Z", contextBacked: true },
      { id: "m-a2", conversationId: "session", role: "assistant", createdAt: "2026-07-14T10:03:00.000Z", contextBacked: true },
      { id: "m-u3", conversationId: "session", role: "user", createdAt: "2026-07-14T10:04:00.000Z", contextBacked: true },
      { id: "m-a3", conversationId: "session", role: "assistant", createdAt: "2026-07-14T10:05:00.000Z", contextBacked: true }
    ]
  });
  assert.deepEqual(result.messages.map((message) => [message.role, message.content]), [
    ["user", "现在开始第二篇"],
    ["assistant", "不同的旧文案"], // the legacy display-only row, never stolen by a later reply
    ["assistant", "第2篇完成A"],   // unmatched Agent row for the legacy turn, kept in place
    ["user", "开始生成图片"],
    ["assistant", "图片完成B"],
    ["user", "帮我返回文案"],
    ["assistant", "文字稿C"]
  ]);
  // The two context-backed replies resolve to their true Agent entries for persistence.
  assert.equal(new Map(result.resolvedSourceEntries.map((e) => [e.id, e.sourceEntryId])).get("m-a2"), "a2");
  assert.equal(new Map(result.resolvedSourceEntries.map((e) => [e.id, e.sourceEntryId])).get("m-a3"), "a3");
});

test("pairs by stored sourceEntryId regardless of list position", () => {
  // Once persisted, a stored sourceEntryId is authoritative even if a same-role
  // row appears earlier in the scan window.
  const result = projectConversationMessages({
    conversationId: "session",
    entries: [
      entry("u1", "user", [{ type: "text", text: "hi" }], 0),
      entry("a-early", "assistant", [{ type: "text", text: "early reply" }], 1),
      entry("a-late", "assistant", [{ type: "text", text: "late reply" }], 3)
    ],
    metadata: [
      { id: "m-u1", conversationId: "session", role: "user", createdAt: "2026-07-14T10:00:00.000Z", contextBacked: true },
      { id: "m-a", conversationId: "session", role: "assistant", createdAt: "2026-07-14T10:03:00.000Z", contextBacked: true, sourceEntryId: "a-late" }
    ]
  });
  const paired = result.messages.find((message) => message.id === "m-a");
  // Unmarked turn: legacy semantics keep the recorded tail segment only.
  assert.equal(paired?.content, "late reply");
  assert.equal(paired?.resultKind, "legacy");
  // Stored id already matched, so nothing new to persist for that row.
  assert.equal(result.resolvedSourceEntries.some((e) => e.id === "m-a"), false);
});

test("folds multiple terminal assistant replies from one user turn into one answer", () => {
  const result = projectConversationMessages({
    conversationId: "session",
    entries: [
      entry("u", "user", [{ type: "text", text: "完成这个任务" }], 0),
      assistantEntry("a-primary", [{ type: "text", text: "完整交付报告" }], 1, { stopReason: "stop" }),
      assistantEntry("a-progress", [
        { type: "thinking", thinking: "A queued runtime follow-up arrived." },
        { type: "text", text: "处理中间状态" },
        { type: "toolCall", id: "call-1" }
      ], 2, { stopReason: "toolUse" }),
      entry("tool", "toolResult", [{ type: "text", text: "done" }], 3),
      assistantEntry("a-supplement", [{ type: "text", text: "补充收尾说明" }], 4, { stopReason: "stop" })
    ],
    metadata: [
      { id: "m-u", conversationId: "session", role: "user", createdAt: "2026-07-14T10:00:00.000Z", contextBacked: true },
      { id: "m-a", conversationId: "session", role: "assistant", createdAt: "2026-07-14T10:04:00.000Z", contextBacked: true, sourceEntryId: "a-supplement" }
    ]
  });

  const replies = result.messages.filter((message) => message.role === "assistant");
  assert.equal(replies.length, 1);
  // Unmarked multi-reply turn: legacy semantics — the tail segment stands in,
  // flagged so the UI can say the result was not fully recorded.
  assert.equal(replies[0]?.content, "补充收尾说明");
  assert.equal(replies[0]?.resultKind, "legacy");
  assert.equal(result.sourceEntryByMessageId.get(replies[0]!.id), "a-supplement");
  assert.deepEqual(replies[0]?.steps?.map((step) => step.kind === "activity" ? step.kind : `${step.kind}:${"content" in step ? step.content : ""}`), [
    "text:完整交付报告",
    "thinking:A queued runtime follow-up arrived.",
    "text:处理中间状态",
    "activity",
    "result:补充收尾说明"
  ]);
});

test("projects a persisted Plan onto the turn decision instead of an orphan retry block", () => {
  const plan = {
    id: "plan-full",
    title: "完整主题计划",
    summary: "七步迁移",
    steps: [
      { id: "plan-step-1", text: "扫描", status: "pending" as const },
      { id: "plan-step-2", text: "迁移", status: "pending" as const }
    ],
    status: "proposed" as const,
    recommendedMode: "accept_edits" as const,
    artifactPath: "plans/full.md"
  };
  const result = projectConversationMessages({
    conversationId: "session",
    entries: [
      entry("u", "user", [{ type: "text", text: "分析主题" }], 0),
      assistantEntry("a-work", [
        { type: "thinking", thinking: "分析" },
        { type: "toolCall", id: "exit-bad", name: "exitPlan", arguments: { plan: { title: "wrong shape" } } }
      ], 1, { stopReason: "toolUse" }),
      entry("r", "toolResult", [{ type: "text", text: "Tool exitPlan not found" }], 2),
      assistantEntry("a-first-final", [{ type: "text", text: "第一次总结" }], 3, { stopReason: "stop" }),
      assistantEntry("a-budget-final", [{ type: "text", text: "预算耗尽总结" }], 4, { stopReason: "stop" })
    ],
    metadata: [
      { id: "m-u", conversationId: "session", role: "user", createdAt: "2026-07-14T10:00:00.000Z", contextBacked: true, sourceEntryId: "u" },
      { id: "m-a-retried", conversationId: "session", role: "assistant", createdAt: "2026-07-14T10:03:00.000Z", contextBacked: true, sourceEntryId: "a-first-final", plan },
      { id: "m-a", conversationId: "session", role: "assistant", createdAt: "2026-07-14T10:04:00.000Z", contextBacked: true, sourceEntryId: "a-budget-final", plan }
    ]
  });

  const planBlocks = result.messages.flatMap((message) =>
    (message.steps ?? []).filter((step) => step.kind === "plan").map((step) => ({ messageId: message.id, plan: step.plan }))
  );
  assert.deepEqual(planBlocks, [{ messageId: "m-a", plan }]);
});

test("an aborted trailing entry never overwrites the answer the same turn produced", () => {
  // Regression: a run that answered, then kept using tools and was killed by
  // the tool-failure budget, ends with `content: []` + errorMessage. The old
  // projection let that error stand in as content and clobber the real reply,
  // so the transcript showed nothing but "Request aborted".
  const result = projectConversationMessages({
    conversationId: "session",
    entries: [
      entry("u", "user", [{ type: "text", text: "创建一个记账小程序" }], 0),
      assistantEntry("a-text", [{ type: "text", text: "已创建 expense-tracker。" }], 1, { stopReason: "stop" }),
      assistantEntry("a-tool", [{ type: "toolCall", id: "call-1" }], 2, { stopReason: "toolUse" }),
      assistantEntry("a-abort", [], 3, { stopReason: "aborted", errorMessage: "Request aborted" })
    ],
    metadata: [
      { id: "m-u", conversationId: "session", role: "user", createdAt: "2026-07-14T10:00:00.000Z", contextBacked: true },
      { id: "m-a", conversationId: "session", role: "assistant", createdAt: "2026-07-14T10:03:00.000Z", contextBacked: true, sourceEntryId: "a-abort" }
    ]
  });

  const reply = result.messages.find((message) => message.id === "m-a");
  assert.equal(reply?.content, "已创建 expense-tracker。");
  // The failure is still reported — as status beside the answer, not instead of it.
  assert.equal(reply?.stopReason, "aborted");
  assert.equal(reply?.errorMessage, "Request aborted");
});

test("a turn with no text at all still shows its error as the bubble body", () => {
  const result = projectConversationMessages({
    conversationId: "session",
    entries: [
      entry("u", "user", [{ type: "text", text: "hi" }], 0),
      assistantEntry("a-fail", [], 1, { stopReason: "error", errorMessage: "401: invalid api key" })
    ],
    metadata: [
      { id: "m-u", conversationId: "session", role: "user", createdAt: "2026-07-14T10:00:00.000Z", contextBacked: true },
      { id: "m-a", conversationId: "session", role: "assistant", createdAt: "2026-07-14T10:01:00.000Z", contextBacked: true }
    ]
  });
  assert.equal(result.messages.find((message) => message.id === "m-a")?.content, "401: invalid api key");
});

const contextSnapshot = (messages: number) => ({
  contextWindow: 100_000,
  estimatedTokens: 1_000,
  breakdown: { messages, memory: 0, files: 0, toolResults: 0, mcpTools: 0, systemTools: 0, systemPrompt: 0, skills: 0, other: 0 },
  inputTokens: 900 + messages,
  cacheReadTokens: 0,
  cacheWriteTokens: 0
});

// The composer context panel reads the snapshot off the display row: each
// model call in a turn refreshes it, so the last assistant entry must win.
test("the context snapshot rides the assistant row and the last call wins", () => {
  const result = projectConversationMessages({
    conversationId: "session",
    entries: [
      entry("u", "user", [{ type: "text", text: "hi" }], 0),
      { ...assistantEntry("a-1", [{ type: "text", text: "working" }], 1, { stopReason: "toolUse" }), contextBreakdown: contextSnapshot(100) },
      { ...assistantEntry("a-2", [{ type: "text", text: "done" }], 2, { stopReason: "stop" }), contextBreakdown: contextSnapshot(200) },
      entry("t-1", "toolResult", [{ type: "text", text: "ok" }], 3)
    ],
    metadata: [
      { id: "m-u", conversationId: "session", role: "user", createdAt: "2026-07-14T10:00:00.000Z", contextBacked: true },
      { id: "m-a", conversationId: "session", role: "assistant", createdAt: "2026-07-14T10:02:00.000Z", contextBacked: true }
    ]
  });
  const reply = result.messages.find((message) => message.id === "m-a");
  assert.equal(reply?.usage?.totalTokens, 0);
  assert.equal(reply?.contextBreakdown?.estimatedTokens, 1_000);
  assert.equal(reply?.contextBreakdown?.breakdown.messages, 200);
  // User rows never carry a snapshot.
  assert.equal(result.messages.find((message) => message.id === "m-u")?.contextBreakdown, undefined);
});

test("a turn without snapshots projects no context breakdown", () => {
  const result = projectConversationMessages({
    conversationId: "session",
    entries: [
      entry("u", "user", [{ type: "text", text: "hi" }], 0),
      assistantEntry("a", [{ type: "text", text: "hey" }], 1, { stopReason: "stop" })
    ],
    metadata: [
      { id: "m-u", conversationId: "session", role: "user", createdAt: "2026-07-14T10:00:00.000Z", contextBacked: true },
      { id: "m-a", conversationId: "session", role: "assistant", createdAt: "2026-07-14T10:01:00.000Z", contextBacked: true }
    ]
  });
  assert.equal(result.messages.find((message) => message.id === "m-a")?.contextBreakdown, undefined);
});

test("a displayed turn keeps its recorded run IDs across model continuations", () => {
  const result = projectConversationMessages({
    conversationId: "session",
    entries: [
      { ...entry("u-trace", "user", [{ type: "text", text: "hello" }], 0), runId: "run-a" },
      { ...assistantEntry("a-trace-1", [{ type: "text", text: "working" }], 1, { stopReason: "toolUse" }), runId: "run-a" },
      { ...assistantEntry("a-trace-2", [{ type: "text", text: "done" }], 2, { stopReason: "stop" }), runId: "run-b" }
    ],
    metadata: []
  });
  assert.deepEqual(result.messages.find(message => message.role === "assistant")?.traceRunIds, ["run-a", "run-b"]);
});

test("persisted silent parent reply cannot hide the subsequent unfinished-work report", () => {
  const result = projectConversationMessages({ conversationId: "session", entries: [
    entry("user", "user", [{ type: "text", text: "Translate articles" }], 0),
    assistantEntry("silent", [{ type: "text", text: "[SILENT]" }], 1, { stopReason: "stop" }),
    assistantEntry("report", [{ type: "text", text: "未完成：子任务停止；翻译未验证。" }], 2,
      { stopReason: "error", errorMessage: "Delegated work stopped without a parent conclusion." })
  ], metadata: [
    { id: "m-u", conversationId: "session", role: "user", createdAt: "2026-07-14T10:00:00.000Z", contextBacked: true },
    { id: "m-a", conversationId: "session", role: "assistant", createdAt: "2026-07-14T10:02:00.000Z", contextBacked: true, sourceEntryId: "report" }
  ] });
  const reply = result.messages.find(message => message.id === "m-a");
  assert.equal(reply?.content, "未完成：子任务停止；翻译未验证。");
  assert.equal(reply?.stopReason, "error");
  assert.ok(reply?.steps?.every(step => step.kind !== "text" || !step.content.includes("[SILENT]")));
});

for (const stopReason of ["stop", "aborted", "waiting_for_approval"]) {
  test(`an empty ${stopReason} result remains available to the system status renderer`, () => {
    const result = projectConversationMessages({ conversationId: "session", entries: [entry("u", "user", [{ type: "text", text: "hi" }], 0), assistantEntry("status", [], 1, { stopReason })], metadata: [] });
    assert.equal(result.messages.at(-1)?.role, "assistant");
    assert.equal(result.messages.at(-1)?.content, "");
    assert.equal(result.messages.at(-1)?.stopReason, stopReason);
  });
}

test("consecutive kanban-attempt assistant entries stay separated across rounds", () => {
  const result = projectConversationMessages({
    conversationId: "session",
    entries: [
      { ...entry("u-1", "user", [{ type: "text", text: "Task prompt" }], 0), runId: "kanban-attempt-1" },
      { ...delivered("a-1", [{ type: "text", text: "Round 1 reply" }], 1, "final", { stopReason: "stop" }), runId: "kanban-attempt-1" },
      { ...delivered("a-2", [{ type: "text", text: "Round 2 reply" }], 2, "final", { stopReason: "stop" }), runId: "kanban-attempt-2" }
    ],
    metadata: [
      { id: "m-u-1", conversationId: "session", role: "user", createdAt: "2026-07-14T10:00:00.000Z", contextBacked: true, sourceEntryId: "u-1" },
      { id: "m-a-1", conversationId: "session", role: "assistant", createdAt: "2026-07-14T10:01:00.000Z", contextBacked: true, sourceEntryId: "a-1" },
      { id: "m-a-2", conversationId: "session", role: "assistant", createdAt: "2026-07-14T10:02:00.000Z", contextBacked: true, sourceEntryId: "a-2" }
    ]
  });
  const assistants = result.messages.filter(message => message.role === "assistant");
  assert.equal(assistants.length, 2);
  assert.equal(assistants[0]?.id, "m-a-1");
  assert.equal(assistants[0]?.content, "Round 1 reply");
  assert.deepEqual(assistants[0]?.traceRunIds, ["kanban-attempt-1"]);
  assert.equal(assistants[1]?.id, "m-a-2");
  assert.equal(assistants[1]?.content, "Round 2 reply");
  assert.deepEqual(assistants[1]?.traceRunIds, ["kanban-attempt-2"]);
});

test("projects external tool receipts and marks only the active run as running", () => {
  const entries = [
    { ...entry("old", "user", "earlier", 0), runId: "old-run" },
    { ...assistantEntry("error", [], 1, { stopReason: "error", errorMessage: "disconnected" }), runId: "old-run" },
    { ...entry("user", "user", "retry", 2), runId: "live-run" },
    { ...assistantEntry("tools", [
      { type: "toolCall", id: "one", name: "bash", arguments: {} },
      { type: "toolCall", id: "two", name: "bash", arguments: {} },
      { type: "toolCall", id: "three", name: "bash", arguments: {} }
    ], 3, { stopReason: "toolUse" }), runId: "live-run" },
    ...[["one", false], ["two", true]].map(([toolCallId, isError]) => {
      const result = entry(String(toolCallId), "toolResult", [], 4);
      return { ...result, runId: "live-run", message: { ...result.message, toolCallId, isError } as AgentMessage };
    })
  ];
  const { messages } = projectConversationMessages({ conversationId: "session", entries, metadata: [], activeRunId: "live-run" });
  assert.equal(messages[1].stopReason, "error");
  assert.equal(messages[3].stopReason, "running");
  assert.deepEqual(messages[3].steps?.map(step => step.kind === "activity" && step.activity.state), ["success", "error", "running"]);

  const stopped = projectConversationMessages({ conversationId: "session", entries, metadata: [],
    runSummaries: [{ runId: "live-run", stopReason: "stop", finalText: "Done" }] });
  assert.equal(stopped.messages[3].stopReason, "stop");
  assert.equal(stopped.messages[3].content, "Done");
});

test("legacy file warning resolves to the same run's original status reply despite intake lag", () => {
  const warning = "⚠️ 运行时校验：本轮没有成功的文件写入回执，因此无法确认任何文件已创建、修改或保存。工具失败或空 diff 不构成文件改动；请修正路径后重试。";
  const answer = "还没发。原文已保存到 /tmp/article.md";
  const entries = [entry("u", "user", "发了吗", 0), delivered("a", [{ type: "text", text: answer }], 1, "final")]
    .map(e => ({ ...e, runId: "r" }));
  const metadata: UiMessageMetadata[] = [
    { id: "mu", conversationId: "s", role: "user", createdAt: "2026-07-14T10:00:01.051Z", contextBacked: false, content: "发了吗" },
    { id: "ma", conversationId: "s", role: "assistant", createdAt: entries[1].timestamp, contextBacked: false, content: warning }
  ];
  const project = (runId: string) => projectConversationMessages({ conversationId: "s", entries, metadata, runSummaries: [{ runId, finalText: warning }] });
  assert.deepEqual(project("r").messages.map(m => m.content), ["发了吗", answer]);
  assert.ok(project("other").messages.some(m => m.content === warning));
  const first = project("r");
  const reopened = metadata.map(row => ({
    ...row, content: undefined, contextBacked: true,
    sourceEntryId: first.sourceEntryByMessageId.get(row.id)
  }));
  assert.deepEqual(projectConversationMessages({ conversationId: "s", entries, metadata: reopened })
    .messages.map(m => m.content), ["发了吗", answer]);
});
