import type { ComputerUseEngineAdapter } from "../types.js";
import { truncateDetail, truncateTask } from "./programArgs.js";

const CUA_MARKER = /(?:^|__)computer-use-cua(?:__|$)/i;

function remoteToolName(toolName: string): string {
  const parts = toolName.split("__");
  return (parts.at(-1) ?? toolName).toLowerCase();
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function previewSteps(entries: unknown): { task?: string; detail?: string } {
  if (!Array.isArray(entries) || entries.length === 0) return {};
  const names: string[] = [];
  for (const entry of entries) {
    const record = asRecord(entry);
    const name = typeof record.tool === "string"
      ? record.tool.trim()
      : typeof record.cdp === "string"
        ? record.cdp.trim()
        : typeof record.eval === "string"
          ? "eval"
          : typeof record.tab === "string"
            ? `tab ${record.tab.trim()}`
            : "";
    if (name) names.push(name);
  }
  const detail = truncateDetail(JSON.stringify(entries));
  if (names.length === 0) return { detail };
  const joined = names.slice(0, 3).join(" → ") + (names.length > 3 ? ` (+${names.length - 3})` : "");
  return { task: truncateTask(joined), detail };
}

function describeLegacyCall(remote: string, record: Record<string, unknown>): { action: "run" | "reset" | "reference" | "other"; task?: string; detail?: string } {
  if (remote === "end_session" || remote === "stop_session") {
    return { action: "reset", task: "End the desktop session" };
  }
  if (remote === "run_steps") {
    const described = previewSteps(record.steps);
    return { action: "run", ...(described.task ? { task: described.task } : { task: "Run desktop steps" }), ...(described.detail ? { detail: described.detail } : {}) };
  }
  if (remote === "browser_cdp") {
    const method = typeof record.method === "string" ? record.method.trim() : "";
    return { action: "run", task: method ? `Browser: ${method}` : "Run a browser CDP command" };
  }
  if (remote === "launch_app") {
    const target =
      (typeof record.bundle_id === "string" && record.bundle_id.trim()) ||
      (typeof record.name === "string" && record.name.trim()) ||
      (typeof record.app === "string" && record.app.trim()) ||
      (Array.isArray(record.urls) && typeof record.urls[0] === "string" && record.urls[0]);
    return { action: "run", task: target ? `Launch ${truncateTask(target)}` : "Launch an app" };
  }
  const legacyTasks: Record<string, string> = {
    start_session: "Start a desktop session",
    list_apps: "List available apps",
    list_windows: "List app windows",
    get_window_state: "Inspect a window",
    get_desktop_state: "Inspect the desktop",
    get_browser_state: "Inspect the browser page",
    browser_prepare: "Prepare browser control",
    browser_window_tabs: "Read browser tabs",
    select_browser_tab: "Switch browser tab",
    invoke_menu: "Run an app menu command",
    click: "Click a control",
    hover: "Hover a control",
    set_value: "Set a field value",
    type_text: "Type text",
    press_key: "Press a key",
    scroll: "Scroll",
    drag: "Drag",
    set_window_frame: "Resize or move a window",
    bring_to_front: "Bring an app to the front",
    clipboard_read: "Read the clipboard",
    clipboard_write: "Write to the clipboard",
    start_recording: "Start recording",
    stop_recording: "Stop recording"
  };
  const mapped = legacyTasks[remote];
  if (mapped) return { action: "run", task: mapped };
  const query = typeof record.query === "string" && record.query.trim() ? truncateTask(record.query) : "";
  return {
    action: remote.startsWith("get_") || remote.startsWith("list_") ? "other" : "run",
    task: query ? `${remote}: ${query}` : `Cua Driver: ${remote}`
  };
}

/** trycua/cua Cua Driver over `cua-driver mcp` (packed `apps` / `computer` / `browser` tools). */
export const cuaDriverComputerUseAdapter: ComputerUseEngineAdapter = {
  id: "cua-driver",
  name: "Cua Driver",
  shortName: "Cua Driver",
  matchesToolName(toolName: string): boolean {
    return CUA_MARKER.test(toolName);
  },
  describeCall({ toolName, args }) {
    const remote = remoteToolName(toolName);
    const record = asRecord(args);

    if (remote === "computer") {
      if (record.stop === true) {
        return { action: "reset", task: "Clear the desktop session selection" };
      }
      if (Array.isArray(record.actions) && record.actions.length > 0) {
        const described = previewSteps(record.actions);
        return {
          action: "run",
          ...(described.task ? { task: described.task } : { task: "Run desktop actions" }),
          ...(described.detail ? { detail: described.detail } : {})
        };
      }
      const view = record.view;
      return {
        action: "other",
        task: view !== undefined && view !== null ? `Act on desktop view ${String(view)}` : "Observe the selected app"
      };
    }

    if (remote === "apps") {
      if (typeof record.launch === "string" && record.launch.trim()) {
        return { action: "run", task: `Launch ${truncateTask(record.launch)}` };
      }
      if (record.select !== undefined && record.select !== null && record.select !== "") {
        return { action: "run", task: `Select app ${String(record.select)}` };
      }
      return { action: "other", task: "List visible apps" };
    }

    if (remote === "browser") {
      if (typeof record.query === "string" && record.query.trim()) {
        return { action: "run", task: `Search page for "${truncateTask(record.query)}"` };
      }
      if (Array.isArray(record.steps) && record.steps.length > 0) {
        const described = previewSteps(record.steps);
        return {
          action: "run",
          ...(described.task ? { task: described.task } : { task: "Run browser steps" }),
          ...(described.detail ? { detail: described.detail } : {})
        };
      }
      if (typeof record.app === "string" && record.app.trim()) {
        return { action: "run", task: `Open browser ${truncateTask(record.app)}` };
      }
      return { action: "run", task: "Inspect the browser page" };
    }

    return describeLegacyCall(remote, record);
  }
};
