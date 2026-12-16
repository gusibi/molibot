import type { ComputerUseEngineAdapter } from "../types.js";
import { describeProgramArgs } from "./programArgs.js";

const DSH_MARKER = /(?:^|[_-])computer-use-dsh(?:[_-]|$)/i;

function remoteToolName(toolName: string): string {
  const parts = toolName.split("__");
  return (parts.at(-1) ?? toolName).toLowerCase();
}

/** DeepSeek Harness CUA over `dsh --profile cua-mcp`. */
export const dshComputerUseAdapter: ComputerUseEngineAdapter = {
  id: "dsh-cua",
  name: "DeepSeek Harness CUA",
  shortName: "DeepSeek Harness",
  matchesToolName(toolName: string): boolean {
    if (DSH_MARKER.test(toolName)) return true;
    const remote = remoteToolName(toolName);
    return toolName.startsWith("mcp__") && (remote === "cua_run_code" || remote === "cua_reset" || remote === "cua_get_api_reference");
  },
  describeCall({ toolName, args }) {
    const remote = remoteToolName(toolName);
    if (remote === "cua_reset") {
      return { action: "reset", task: "Reset the Computer Use program state" };
    }
    if (remote === "cua_get_api_reference") {
      return { action: "reference", task: "Read the Computer Use API reference" };
    }
    const described = describeProgramArgs(args, {
      descriptionKeys: ["description", "title", "label", "task", "summary", "prompt"],
      codeKeys: ["code", "program", "script"]
    });
    return { action: "run", ...described };
  }
};
