import type { BuiltInFeaturePlugin } from "$lib/server/plugins/types.js";
import { resolveExternalSubagentConfig } from "./config.js";

/**
 * External Subagent Feature Plugin adaptor.
 * Prompt advertising is consolidated in `buildSubagentSection` (prompt.ts) so
 * external roles are never duplicated across multiple system prompt sections.
 */
export const externalSubagentFeaturePlugin: BuiltInFeaturePlugin = {
  key: "external-subagent",
  settingsKey: "entries",
  name: "External Subagent",
  version: "built-in",
  description: "Run standalone Antigravity, OpenAI Codex, and Claude Code CLIs as isolated external subagents.",
  isEnabled: (settings) => resolveExternalSubagentConfig(settings).enabled,
  buildPromptSection: () => null,
  createTools: () => []
};
