import type { AgentTool } from "@earendil-works/pi-agent-core";
import { createFindTool, createGrepTool } from "@earendil-works/pi-coding-agent";
import { createPathGuard, resolveToolPath } from "$lib/server/agent/tools/path.js";

/**
 * Read-only search tools (`grep`, `find`) reused from pi for restricted,
 * sandboxed, and read-only modes where shelling out through `bash` would
 * either be blocked or trigger approval prompts.
 */

/**
 * Bound a pi search tool to the workspace.
 *
 * pi resolves `path` against cwd itself, and its injectable operations do not
 * cover the fd/ripgrep code paths, so the guard is applied to the tool argument.
 * The argument is then rewritten to the resolved absolute path so the directory
 * that was validated is exactly the directory that gets searched.
 */
function withWorkspaceGuard(
  tool: AgentTool<any>,
  cwd: string,
  ensureAllowedPath: (filePath: string) => void,
  source?: Partial<import("$lib/server/sessions/agentStorage.js").SessionSource>
): AgentTool<any> {
  return {
    ...tool,
    execute: async (toolCallId, params, signal, onUpdate) => {
      const requested = (params as { path?: unknown } | undefined)?.path;
      if (typeof requested === "string" && requested.trim() !== "") {
        const resolved = resolveToolPath(cwd, requested, source);
        ensureAllowedPath(resolved);
        return tool.execute(toolCallId, { ...(params as object), path: resolved }, signal, onUpdate);
      }
      return tool.execute(toolCallId, params, signal, onUpdate);
    }
  };
}

export function createFileSearchTools(options: {
  source?: Partial<import("$lib/server/sessions/agentStorage.js").SessionSource>;
  cwd: string;
  workspaceDir: string;
}): AgentTool<any>[] {
  const ensureAllowedPath = createPathGuard(options.cwd, options.workspaceDir);
  return [
    createGrepTool(options.cwd),
    createFindTool(options.cwd)
  ].map((tool) => withWorkspaceGuard(tool, options.cwd, ensureAllowedPath, options.source));
}
