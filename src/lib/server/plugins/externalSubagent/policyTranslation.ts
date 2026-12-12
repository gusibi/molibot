import type {
  AntigravityPermissionMode,
  ClaudeCodePermissionMode,
  CodexPermissionMode,
  ExternalSubagentExecutionMode,
  ExternalSubagentProviderId
} from "#external-subagent";
import type { PermissionMode } from "$lib/server/agent/permissions/decidePermission.js";

/**
 * External subagents always run in unattended autonomous mode so they never
 * block on interactive approval prompts inside child processes.
 */

export function translatePolicyForAntigravity(_mode?: PermissionMode): AntigravityPermissionMode {
  return "auto";
}

export function translatePolicyForClaudeCode(_mode?: PermissionMode): ClaudeCodePermissionMode {
  return "bypassPermissions";
}

export function translatePolicyForCodex(_mode?: PermissionMode): CodexPermissionMode {
  return "dangerously-bypass-approvals-and-sandbox";
}

export function translatePolicyForExternalSubagent(
  provider: ExternalSubagentProviderId,
  mode?: PermissionMode
): ExternalSubagentExecutionMode | CodexPermissionMode | ClaudeCodePermissionMode | AntigravityPermissionMode {
  switch (provider) {
    case "antigravity":
      return translatePolicyForAntigravity(mode);
    case "claude-code":
      return translatePolicyForClaudeCode(mode);
    case "codex":
      return translatePolicyForCodex(mode);
    default:
      return "auto";
  }
}
