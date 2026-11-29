import type { SavedSkillDraft } from "$lib/server/agent/skills/skillDraft.js";
import type { RunBudgetLimits, RunBudgetSnapshot } from "$lib/server/agent/core/runtimeBudget.js";
import type { MemoryPromptSnapshot } from "$lib/server/memory/types.js";
import { appModelErrorSummary } from "$lib/shared/appModelError.js";

export interface RunReflection {
  outcome: "success" | "partial" | "failed";
  summary: string;
  nextAction: string;
}

export interface RunSummarySubagentTask {
  mode: "single" | "parallel" | "chain";
  agent?: string;
  taskIndex?: number;
  taskCount: number;
  taskPreview?: string;
  stopReason?: string;
  errorMessage?: string;
  progress?: string;
  durationMs?: number;
  budget?: RunBudgetSnapshot;
  model?: string;
  sessionId?: string;
}

export interface SubagentTaskEvent {
  mode: "single" | "parallel" | "chain";
  agent?: string;
  taskIndex?: number;
  taskCount: number;
  task?: string;
  stopReason?: string;
  errorMessage?: string;
  progress?: string;
  budget?: RunBudgetSnapshot;
  model?: string;
  sessionId?: string;
}

/**
 * Build a persisted subagent task record from a `subagent_execution` task_end
 * event. Kept pure so the parent runner only has to supply the wall-clock
 * duration it measured. Surfaces the child's budget snapshot and resolved model
 * so the run summary makes delegated work observable.
 */
export function buildSubagentTaskRecord(
  event: SubagentTaskEvent,
  durationMs?: number
): RunSummarySubagentTask {
  const taskPreview = String(event.task ?? "").replace(/\s+/g, " ").trim().slice(0, 160) || undefined;
  return {
    mode: event.mode,
    agent: event.agent,
    taskIndex: event.taskIndex,
    taskCount: event.taskCount,
    taskPreview,
    stopReason: event.stopReason,
    errorMessage: event.errorMessage,
    progress: event.progress,
    durationMs,
    budget: event.budget,
    model: event.model,
    sessionId: event.sessionId
  };
}

export interface RunSummarySubagent {
  delegationNoticeSent: boolean;
  invoked: boolean;
  taskCount: number;
  tasks: RunSummarySubagentTask[];
}

export interface RunSummary {
  runId: string;
  workspaceId?: string;
  sessionId?: string;
  stopReason: "stop" | "aborted" | "error" | "waiting_for_approval";
  durationMs: number;
  finalText: string;
  toolNames: string[];
  failedToolNames: string[];
  explicitSkillNames: string[];
  usedFallbackModel: boolean;
  modelFailureSummaries: string[];
  budget: RunBudgetSnapshot;
  budgetLimits: RunBudgetLimits;
  usage?: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    totalTokens: number;
  };
  memorySnapshot?: Pick<MemoryPromptSnapshot, "createdAt" | "fingerprint" | "query"> & {
    selectedCount: number;
    longTermCount: number;
    dailyCount: number;
  };
  subagent?: RunSummarySubagent;
  reflection?: RunReflection;
  skillDraft?: SavedSkillDraft;
  errorMessage?: string;
}

function unique(values: string[]): string[] {
  return Array.from(new Set(values.map((item) => String(item ?? "").trim()).filter(Boolean)));
}

export function formatRunClosingNote(summary: RunSummary): string {
  if (summary.skillDraft) {
    return `Saved a reusable draft: ${summary.skillDraft.filePath}`;
  }

  const lines: string[] = [];
  lines.push("Run summary");
  lines.push(`- Result: ${summary.stopReason}${summary.errorMessage ? ` (${summary.errorMessage})` : ""}`);
  lines.push(`- Duration: ${Math.max(1, Math.round(summary.durationMs / 1000))}s`);
  lines.push(
    `- Budget: tools ${summary.budget.toolCalls}/${summary.budgetLimits.maxToolCalls}, failed tools ${summary.budget.toolFailures}/${summary.budgetLimits.maxToolFailures}, model failures ${summary.budget.modelFailures}/${summary.budgetLimits.maxModelAttempts}, model turns ${summary.budget.modelTurns}`
  );

  const tools = unique(summary.toolNames);
  if (tools.length > 0) {
    lines.push(`- Tools used: ${tools.join(", ")}`);
  }

  const failedTools = unique(summary.failedToolNames);
  if (failedTools.length > 0) {
    lines.push(`- Tool failures: ${failedTools.join(", ")}`);
  }

  if (summary.subagent?.invoked) {
    const agents = unique(summary.subagent.tasks.map((task) => task.agent ?? ""));
    lines.push(`- Subagent tasks: ${summary.subagent.tasks.length}${agents.length > 0 ? ` (${agents.join(", ")})` : ""}`);
  } else if (summary.subagent?.delegationNoticeSent) {
    lines.push("- Subagent: delegation recommended but not used");
  }

  if (summary.explicitSkillNames.length > 0) {
    lines.push(`- Explicit skills: ${unique(summary.explicitSkillNames).join(", ")}`);
  }

  if (summary.usedFallbackModel) {
    lines.push("- Model fallback: yes");
  }

  if (summary.modelFailureSummaries.length > 0) {
    lines.push(`- Model issues: ${summary.modelFailureSummaries.join(" | ")}`);
  }

  if (summary.memorySnapshot) {
    lines.push(
      `- Memory snapshot: ${summary.memorySnapshot.selectedCount} items (${summary.memorySnapshot.longTermCount} long-term, ${summary.memorySnapshot.dailyCount} daily)`
    );
  }

  if (summary.reflection) {
    lines.push(`- Reflection: ${summary.reflection.summary}`);
    lines.push(`- Next action: ${summary.reflection.nextAction}`);
  }

  return lines.join("\n");
}

export function buildRunReflection(input: {
  stopReason: "stop" | "aborted" | "error" | "waiting_for_approval";
  finalText: string;
  failedToolNames: string[];
  usedFallbackModel: boolean;
  errorMessage?: string;
  skillDraftSaved?: boolean;
}): RunReflection {
  if (input.stopReason === "error") {
    return {
      outcome: "failed",
      summary: input.errorMessage?.trim() || "Run ended with an error.",
      nextAction: input.failedToolNames.length > 0
        ? `Check the failing path first: ${unique(input.failedToolNames).join(", ")}.`
        : "Retry only after checking the blocking runtime or model issue."
    };
  }

  if (input.stopReason === "waiting_for_approval") {
    return {
      outcome: "partial",
      summary: "Run is paused and waiting for host-tool approval.",
      nextAction: "Approve or reject the pending host-tool request before continuing."
    };
  }

  if (input.usedFallbackModel || input.failedToolNames.length > 0) {
    return {
      outcome: "partial",
      summary: "Run finished, but only after fallback or recoverable failures.",
      nextAction: input.skillDraftSaved
        ? "Review the saved workflow draft and turn it into a stable skill if the path is worth reusing."
        : "Review the failing steps and decide whether this path deserves a reusable skill draft."
    };
  }

  return {
    outcome: "success",
    summary: "Run completed on the primary path.",
    nextAction: input.skillDraftSaved
      ? "Review the saved workflow draft and keep the reusable parts."
      : "No immediate follow-up needed unless you want to formalize this workflow as a skill."
  };
}


/** Used only when the parent could not produce a final answer after delegated work stopped. */
export function formatStoppedSubagentReport(tasks: RunSummarySubagentTask[], parentError?: string): string {
  const stopped = tasks.filter(task => task.stopReason === "error" || task.stopReason === "aborted");
  if (!stopped.length) return "";
  return [
    "当前状态：未完成。子任务停止后，主 Agent 未能生成最终结论。",
    ...stopped.map(task => [
      `子任务：${task.agent ?? "worker"} — ${task.taskPreview ?? "未记录任务描述"}`,
      `停止原因：${task.errorMessage ?? task.stopReason}`,
      `停到哪一步：${task.progress ?? "没有可确认的完成记录；需要核对已有文件和执行记录。"}`
    ].join("\n")),
    parentError ? `主 Agent 停止原因：${parentError}` : "",
    "完成情况：不能确认全部完成。已执行操作仍保留，继续前应核对现有产物和验证结果。"
  ].filter(Boolean).join("\n\n");
}

export interface RunToolProgress {
  label: string;
  status: "running" | "success" | "error";
  result?: string;
}

const INTERNAL_PLUMBING_TOOLS = new Set([
  "toolsearch",
  "loadmcp",
  "modelsstream",
  "memory",
  "save_memory",
  "runtimetask"
]);

const INTERNAL_PAYLOAD_PATTERN =
  /<functions\b|<function\b|<\/?html\b|<head\b|<title>|Stop this task;\s*do not replace|Loaded deferred tools:|baseUrl=https?:\/\/|endpoint=https?:\/\/|type=request_error|Run failed after model attempts:|is not a function\b|Cannot read properties of\b/i;

function isInternalPlumbingTool(label: string): boolean {
  const normalized = label.trim().toLowerCase();
  if (INTERNAL_PLUMBING_TOOLS.has(normalized)) return true;
  return /^(?:toolsearch|loadmcp|modelsstream)\b/.test(normalized);
}

function sanitizeInterruptedToolResult(result: string | undefined): string {
  if (!result) return "";
  const trimmed = result.trim();
  if (!trimmed) return "";
  if (INTERNAL_PAYLOAD_PATTERN.test(trimmed)) return "";
  return trimmed;
}

function sanitizeInterruptedError(error: string): string {
  const cleaned = String(error ?? "").replace(/\s+/g, " ").trim();
  if (!cleaned) return "未知原因";
  if (INTERNAL_PAYLOAD_PATTERN.test(cleaned)) {
    return appModelErrorSummary(cleaned, true);
  }
  return cleaned;
}

/** Tool success confirms only that step, not completion of the user's goal. */
export function formatInterruptedRunReport(input: {
  progressText: string;
  tools: RunToolProgress[];
  error: string;
  subagentReport?: string;
}): string {
  const excerpt = (text: string, limit: number): string => {
    const normalized = text.replace(/\s+/g, " ").trim();
    return normalized.length <= limit ? normalized : `${normalized.slice(0, limit)}…`;
  };
  const visibleTools = input.tools.filter(tool => !isInternalPlumbingTool(tool.label));
  const completed = visibleTools.filter(tool => tool.status === "success");
  const pending = visibleTools.filter(tool => tool.status === "running");
  const failed = visibleTools.filter(tool => tool.status === "error");
  const timedOut = /timed?\s*out|timeout|超时/i.test(input.error);
  const progressText = input.progressText.trim();
  const safeProgressText = progressText === "[SILENT]" || INTERNAL_PAYLOAD_PATTERN.test(progressText)
    ? ""
    : progressText;
  const safeError = sanitizeInterruptedError(input.error);
  return [
    safeProgressText,
    timedOut ? "本轮等待或执行超时，已返回的结果保留。" : "本轮执行已停止，已返回的结果保留。",
    completed.length ? [
      `已返回成功的步骤（${completed.length} 项，列出最近 ${Math.min(completed.length, 5)} 项）：`,
      ...completed.slice(-5).map(tool => {
        const safeResult = sanitizeInterruptedToolResult(tool.result);
        return `- ${excerpt(tool.label, 120)}${safeResult ? `：${excerpt(safeResult, 240)}` : ""}`;
      })
    ].join("\n") : "本轮没有可确认的成功工具结果。",
    pending.length ? [
      "停止位置／未确认的步骤：",
      ...pending.slice(-5).map(tool => `- ${excerpt(tool.label, 120)}：执行结果尚未返回`)
    ].join("\n") : "",
    failed.length ? ["本轮曾返回错误的步骤（可能已被后续步骤恢复）：", ...failed.slice(-3).map(tool => `- ${excerpt(tool.label, 120)}：返回错误`)].join("\n") : "",
    `停止原因：${excerpt(safeError, 320)}`,
    input.subagentReport,
    visibleTools.length
      ? "整体完成情况：以上只确认已返回的步骤；尚未返回的外部任务结果需要查询确认，超时不等于外部任务失败。继续时先核对已有结果，只处理剩余事项。"
      : "整体完成情况：本轮未能生成最终结论，需要先检查停止原因。"
  ].filter(Boolean).join("\n\n");
}
