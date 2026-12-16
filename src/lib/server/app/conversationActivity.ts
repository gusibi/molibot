import type { RunnerUiEvent } from "$lib/server/agent/core/types";
import type { ConversationActivity } from "$lib/shared/types/message";

const MAX_SUMMARY_LENGTH = 4_000;
const MAX_DIFF_LENGTH = 40_000;

export class ConversationActivityCollector {
  private activities: ConversationActivity[] = [];

  constructor(private readonly now: () => number = Date.now) {}

  record(event: RunnerUiEvent): ConversationActivity | undefined {
    if (event.type === "model_retry") {
      const key = event.strategy === "app" ? event.key ?? "app-model-retry" : "model-retry-progress";
      const index = this.activities.findIndex((candidate) => candidate.key === key);
      const existing = index >= 0 ? this.activities[index] : undefined;

      if (event.strategy === "app") {
        const finished = event.phase === "recovered" || event.phase === "failed" || event.phase === "cancelled";
        const timestamp = new Date(this.now()).toISOString();
        const activity: ConversationActivity = {
          key, kind: "retry", tool: "retry",
          label: event.phase === "recovered" ? "连接已恢复" : event.phase === "cancelled" ? "已停止重试" : event.phase === "failed" ? "模型连接恢复已停止" : `正在恢复模型连接 ${event.attempt}/${event.maxRetries}`,
          state: event.phase === "recovered" ? "success" : event.phase === "cancelled" ? "info" : event.phase === "failed" ? "error" : "running",
          summary: (event.error || existing?.summary || "").slice(0, MAX_SUMMARY_LENGTH),
          retry: { phase: event.phase, attempt: event.attempt, maxRetries: event.maxRetries, remainingSeconds: event.remainingSeconds ?? 0, model: event.model },
          startedAt: existing?.startedAt ?? timestamp,
          ...(finished ? { finishedAt: timestamp } : {})
        };
        if (index >= 0) this.activities[index] = activity;
        else this.activities.push(activity);
        return { ...activity };
      }

      if (event.phase === "recovered") {
        if (!existing) return undefined;
        const finishedAt = new Date(this.now()).toISOString();
        const activity: ConversationActivity = {
          ...existing,
          state: "success",
          label: "连接已恢复",
          finishedAt,
          ...(existing.startedAt ? { durationMs: Math.max(0, Date.parse(finishedAt) - Date.parse(existing.startedAt)) } : {})
        };
        this.activities[index] = activity;
        return { ...activity };
      }

      if (event.phase === "failed") {
        const finishedAt = new Date(this.now()).toISOString();
        const activity: ConversationActivity = {
          key,
          kind: "retry",
          tool: "retry",
          label: `服务器繁忙，重试已达上限 (${event.maxRetries}/${event.maxRetries})`,
          state: "error",
          summary: (event.error || "").slice(0, MAX_SUMMARY_LENGTH),
          startedAt: existing?.startedAt ?? new Date(this.now()).toISOString(),
          finishedAt,
          ...(existing?.startedAt ? { durationMs: Math.max(0, Date.parse(finishedAt) - Date.parse(existing.startedAt)) } : {})
        };
        if (index >= 0) this.activities[index] = activity;
        else this.activities.push(activity);
        return { ...activity };
      }

      const countdownPart = event.remainingSeconds && event.remainingSeconds > 0 ? ` (${event.remainingSeconds}s)` : "";
      const label = `服务器繁忙，正在重新连接 ${event.attempt}/${event.maxRetries}${countdownPart}`;
      const activity: ConversationActivity = {
        key,
        kind: "retry",
        tool: "retry",
        label,
        state: "running",
        summary: (event.error || existing?.summary || "").slice(0, MAX_SUMMARY_LENGTH),
        startedAt: existing?.startedAt ?? new Date(this.now()).toISOString()
      };
      if (index >= 0) this.activities[index] = activity;
      else this.activities.push(activity);
      return { ...activity };
    }

    if (event.type === "subagent_execution") {
      if (event.phase !== "task_start" && event.phase !== "task_end") return undefined;
      const parent = this.activities.findLast(activity => activity.kind === "tool" && activity.tool === "subagent" && activity.state === "running");
      if (!parent) return undefined;
      const key = `${parent.key}:task:${event.taskIndex ?? 1}`;
      const index = this.activities.findIndex(activity => activity.key === key);
      const previous = this.activities[index];
      if (event.phase === "task_end" && !previous) return undefined;
      const finishedAt = event.phase === "task_end" ? new Date(this.now()).toISOString() : undefined;
      const activity: ConversationActivity = {
        key, kind: "subagent", label: event.agent || "subagent",
        state: event.phase === "task_start" ? "running" : event.stopReason === "error" || event.stopReason === "aborted" ? "error" : event.stopReason === "waiting_for_approval" ? "info" : "success",
        summary: (event.progress || event.errorMessage || event.task || "").slice(0, MAX_SUMMARY_LENGTH),
        startedAt: previous?.startedAt ?? new Date(this.now()).toISOString(),
        ...(finishedAt ? { finishedAt, durationMs: Math.max(0, Date.parse(finishedAt) - Date.parse(previous!.startedAt!)) } : {})
      };
      if (index >= 0) this.activities[index] = activity;
      else this.activities.push(activity);
      return { ...activity };
    }

    if (event.type === "tool_execution_start") {
      const existingIndex = this.activities.findIndex((candidate) => candidate.key === event.toolCallId);
      const existing = existingIndex >= 0 ? this.activities[existingIndex] : undefined;
      const incomingLabel = event.label || event.displayName || event.toolName;
      const activity: ConversationActivity = {
        key: event.toolCallId,
        kind: "tool",
        // The tool's own id, recorded rather than left to be parsed back out of
        // `key`: a surface that renders a `read` result differently from a
        // `bash` result must not depend on a key format that exists for
        // deduplication.
        tool: event.toolName,
        // ToolRuntime and the agent event stream can both report the same
        // lifecycle. Prefer the specific model-facing label over the runtime's
        // generic "Tool started" receipt, regardless of which arrives first.
        label: incomingLabel.startsWith("Tool started:") && existing?.label
          ? existing.label
          : incomingLabel,
        state: "running",
        startedAt: existing?.startedAt ?? event.startedAt ?? new Date(this.now()).toISOString(),
        // Only present when the tool actually takes a file path, so activities
        // for every other tool serialize exactly as they did before.
        ...(event.paths?.length
          ? { paths: [...event.paths], mutates: event.mutates === true }
          : existing?.paths?.length
            ? { paths: existing.paths, mutates: existing.mutates === true }
            : {}),
        ...(event.computerUse
          ? { computerUse: { ...event.computerUse } }
          : existing?.computerUse
            ? { computerUse: { ...existing.computerUse } }
            : {})
      };
      if (existingIndex >= 0) this.activities[existingIndex] = activity;
      else this.activities.push(activity);
      return activity;
    }

    if (event.type === "tool_execution_update") {
      const activity = this.activities.find(candidate => candidate.key === event.toolCallId);
      if (!activity || activity.state !== "running") return undefined;
      activity.summary = event.summary.slice(-MAX_SUMMARY_LENGTH);
      return { ...activity };
    }

    if (event.type !== "tool_execution_end") return undefined;

    const index = this.activities.findIndex((candidate) => candidate.key === event.toolCallId);

    const summary = event.summary.trim();
    // `tool_execution_end` has no arguments, so the file target recorded at
    // start is the only place the paths exist — carry it across the merge.
    const started = index >= 0 ? this.activities[index] : undefined;
    const diff = event.diff?.trim();
    const finishedAt = event.finishedAt ?? new Date(this.now()).toISOString();
    const activity: ConversationActivity = {
      key: event.toolCallId,
      kind: "tool",
      tool: event.toolName,
      label: started?.label || event.displayName || event.toolName,
      state: event.isError ? "error" : "success",
      summary: summary ? summary.slice(0, MAX_SUMMARY_LENGTH) : undefined,
      startedAt: started?.startedAt,
      finishedAt,
      ...(started?.startedAt ? {
        durationMs: Math.max(0, Date.parse(finishedAt) - Date.parse(started.startedAt))
      } : {}),
      ...(Number.isInteger(event.exitCode) ? { exitCode: event.exitCode } : {}),
      ...(Number.isInteger(event.lineCount) ? { lineCount: event.lineCount } : summary ? { lineCount: summary.split(/\r?\n/).length } : {}),
      ...(Number.isFinite(event.tokenUsage) ? { tokenUsage: event.tokenUsage } : {}),
      ...(diff ? { diff: diff.slice(0, MAX_DIFF_LENGTH) } : {}),
      ...(event.fileOutput ? { fileOutput: { ...event.fileOutput } } : {}),
      ...(event.miniAppCard ? { miniAppCard: { ...event.miniAppCard, fields: event.miniAppCard.fields.map((field) => ({ ...field })) } } : {}),
      ...(event.a2uiSurface ? { a2uiSurface: structuredClone(event.a2uiSurface) } : {}),
      ...(started?.paths?.length ? { paths: started.paths, mutates: started.mutates === true } : {}),
      ...(() => {
        const computerUse = event.computerUse ?? started?.computerUse;
        if (!computerUse) return {};
        return {
          computerUse: {
            ...computerUse,
            ...(event.computerUseScreenshot ? { screenshot: true } : {})
          }
        };
      })()
    };

    if (index >= 0) this.activities[index] = activity;
    else this.activities.push(activity);
    return activity;
  }

  snapshot(): ConversationActivity[] {
    return this.activities.map((activity) => ({ ...activity }));
  }

  /**
   * Close every activity still "running" in place (so a later `finalSnapshot`
   * agrees) and return only the ones that were closed. The live stream calls
   * this before its terminal frame so a client that never saw the per-tool
   * `tool_execution_end` (aborted delegation, Stop mid-tool, dropped events)
   * still receives the terminal activity card instead of a spinner forever.
   */
  closeRunningActivities(): ConversationActivity[] {
    const closed: ConversationActivity[] = [];
    this.activities = this.activities.map((activity) => {
      if (activity.state !== "running") return activity;
      const terminal = {
        ...activity,
        state: "error" as const,
        summary: activity.summary ?? "Interrupted before completion."
      };
      closed.push(terminal);
      return terminal;
    });
    return closed;
  }

  /**
   * Snapshot for persistence after the run has ended. Anything still "running"
   * can never finish (abort, crash, or a tool that never emitted its end
   * event), so it is closed out as an error — otherwise the transcript renders
   * a spinner forever.
   */
  finalSnapshot(): ConversationActivity[] {
    return this.activities.map((activity) =>
      activity.state === "running"
        ? { ...activity, state: "error" as const, summary: activity.summary ?? "Interrupted before completion." }
        : { ...activity }
    );
  }
}
