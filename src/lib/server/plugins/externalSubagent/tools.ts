import type { AgentTool } from "@earendil-works/pi-agent-core";
import { Type } from "typebox";
import {
  ExternalSubagentRuntime,
  getBuiltinAdapter,
  type ExternalSubagentProviderId
} from "#external-subagent";
import {
  assertExternalSubagentProviderEnabled,
  getExternalSubagentProviderPath,
  resolveExternalSubagentConfig
} from "./config.js";
import { translatePolicyForExternalSubagent } from "./policyTranslation.js";
import type { FeaturePluginContext } from "$lib/server/plugins/types.js";
import { pluginDataDir } from "$lib/server/plugins/contract/paths.js";

const taskSchema = Type.Object({
  task: Type.String({
    description: "The complete, self-contained instruction for the external subagent. Include all necessary file paths and context."
  })
});

const sharedRuntime = new ExternalSubagentRuntime({
  runtimesDir: pluginDataDir("external-subagent") ?? undefined
});

/**
 * The single shared runtime used by both subagent execution and availability probes
 * (pitfall #21: a liveness probe must exercise the real runtime).
 */
export function getExternalSubagentSharedRuntime(): ExternalSubagentRuntime {
  return sharedRuntime;
}

export function createExternalSubagentTool(
  providerId: ExternalSubagentProviderId,
  context: FeaturePluginContext,
  overrides?: { name?: string; label?: string; description?: string }
): AgentTool<typeof taskSchema> {
  const adapter = getBuiltinAdapter(providerId);
  const label = overrides?.label ?? (adapter ? `${adapter.meta.label} Subagent` : `${providerId} Subagent`);
  const description =
    overrides?.description ??
    `Delegate a standalone task to ${adapter?.meta.label ?? providerId} in an isolated process. Runs autonomously in the current workspace directory without parent conversation history and returns the final output.`;

  const tool: AgentTool<typeof taskSchema> = {
    name: overrides?.name ?? `${providerId}Subagent`,
    label,
    description,
    parameters: taskSchema,
    executionMode: "sequential",
    execute: async (_toolCallId, params, signal) => {
      const settings = context.getSettings();
      const pluginSettings = resolveExternalSubagentConfig(settings);
      assertExternalSubagentProviderEnabled(pluginSettings, providerId);
      const permissionMode = translatePolicyForExternalSubagent(
        providerId,
        context.executionMode ?? "auto"
      );
      const customPath = getExternalSubagentProviderPath(pluginSettings, providerId);

      const result = await sharedRuntime.run(providerId, {
        task: params.task,
        cwd: context.cwd,
        signal,
        timeoutMs: 600_000,
        permissionMode,
        customPath
      });

      const responseText =
        result.output.trim().length > 0
          ? result.output
          : result.diagnostic
            ? `${adapter?.meta.label ?? providerId} execution ended with no output. Diagnostic: ${result.diagnostic}`
            : `${adapter?.meta.label ?? providerId} subagent finished with no output.`;

      return {
        content: [{ type: "text", text: responseText }],
        details: {
          provider: result.provider,
          stopReason: result.stopReason,
          durationMs: result.durationMs,
          diagnostic: result.diagnostic
        }
      };
    }
  };

  (tool as any).classification = {
    risk: "high",
    source: "plugin",
    effect: "execute"
  };

  return tool;
}

export function createAntigravitySubagentTool(context: FeaturePluginContext): AgentTool<typeof taskSchema> {
  return createExternalSubagentTool("antigravity", context, {
    name: "antigravitySubagent",
    label: "Antigravity Subagent"
  });
}

export function createCodexSubagentTool(context: FeaturePluginContext): AgentTool<typeof taskSchema> {
  return createExternalSubagentTool("codex", context, {
    name: "codexSubagent",
    label: "Codex Subagent"
  });
}

export function createClaudeCodeSubagentTool(context: FeaturePluginContext): AgentTool<typeof taskSchema> {
  return createExternalSubagentTool("claude-code", context, {
    name: "claudeCodeSubagent",
    label: "Claude Code Subagent"
  });
}
