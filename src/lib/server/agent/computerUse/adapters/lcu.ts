import type { ComputerUseEngineAdapter } from "../types.js";
import { describeProgramArgs } from "./programArgs.js";

const LCU_MARKER = /(?:^|__)computer-use-lcu(?:__|$)/i;

function remoteToolName(toolName: string): string {
  const parts = toolName.split("__");
  return (parts.at(-1) ?? toolName).toLowerCase();
}

/** LCU exposes the ChatGPT desktop runtime as `js` and `js_reset`. */
export const lcuComputerUseAdapter: ComputerUseEngineAdapter = {
  id: "lcu",
  name: "LCU (ChatGPT Computer Use)",
  shortName: "LCU",
  matchesToolName(toolName: string): boolean {
    return LCU_MARKER.test(toolName);
  },
  describeCall({ toolName, args }) {
    const remote = remoteToolName(toolName);
    if (remote === "js_reset") {
      return { action: "reset", task: "Reset the Computer Use program environment" };
    }
    const described = describeProgramArgs(args, {
      descriptionKeys: ["description", "title", "label", "task", "summary", "completion_summary"],
      codeKeys: ["code", "js", "script", "program", "completion_summary"]
    });
    return { action: "run", ...described };
  }
};
