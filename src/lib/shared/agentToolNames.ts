/** The model-facing memory tools (read/write split). */
export const MEMORY_TOOL_NAMES = ["memory_read", "memory_write"] as const;

const LEGACY_MEMORY_READ_TOOL_NAMES = ["recall_memory", "read_memory", "list_memory_index"] as const;
const LEGACY_MEMORY_WRITE_TOOL_NAMES = ["save_memory", "forget_memory"] as const;

/**
 * Single source of truth for built-in deferred tools advertised in
 * `<available-deferred-tools>` and registered in `createMomTools`.
 */
export const BUILTIN_DEFERRED_TOOL_NAMES = [
  "runtimeTask",
  "conversation_search",
  "switchModel",
  "extensionManage",
  "miniAppManage",
  "skillManage",
  "profileFiles",
  "webSearch",
  "webFetch",
  "documentExport",
  "imageGenerate",
  "videoGenerate",
  "ttsGenerate"
] as const;

export function getBuiltInDeferredToolNames(
  channelOrOptions?: string | { channel?: string; includeFollowUp?: boolean }
): string[] {
  const opts = typeof channelOrOptions === "string"
    ? { channel: channelOrOptions, includeFollowUp: false }
    : (channelOrOptions ?? {});
  return [
    ...BUILTIN_DEFERRED_TOOL_NAMES,
    ...(opts.includeFollowUp ? ["followUp"] : []),
    ...(opts.channel === "web" ? ["render_ui"] : [])
  ];
}

/**
 * A stored Agent opt-out for legacy memory tool names (`memory`, `save_memory`,
 * `recall_memory`, `read_memory`, `list_memory_index`, `forget_memory`) must
 * keep the corresponding replacement tools disabled; silently dropping them
 * would re-enable memory access. Used on settings load and at runtime so the
 * Agent settings page and the tool gate agree.
 */
export function expandLegacyDisabledToolNames(names: Iterable<string>): Set<string> {
  const expanded = new Set(names);
  if (expanded.delete("memory")) {
    for (const name of MEMORY_TOOL_NAMES) expanded.add(name);
  }
  for (const legacy of LEGACY_MEMORY_READ_TOOL_NAMES) {
    if (expanded.delete(legacy)) expanded.add("memory_read");
  }
  for (const legacy of LEGACY_MEMORY_WRITE_TOOL_NAMES) {
    if (expanded.delete(legacy)) expanded.add("memory_write");
  }
  return expanded;
}
