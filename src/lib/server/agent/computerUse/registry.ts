import { computerUseAdapters } from "./adapters/index.js";
import { truncateLabelTask } from "./adapters/programArgs.js";
import type { ComputerUseActivityInfo } from "$lib/shared/computerUse.js";
import type { ComputerUseEngineAdapter, ResolvedComputerUseCall } from "./types.js";

/** Finds the adapter that owns a model-facing tool name. */
export function findComputerUseAdapter(toolName: string): ComputerUseEngineAdapter | undefined {
  return computerUseAdapters.find((adapter) => adapter.matchesToolName(toolName));
}

/** Common display label used in transcript activities and timeline rows. */
export function computerUseDisplayLabel(shortName: string, task?: string): string {
  const suffix = task ? truncateLabelTask(task) : "";
  return suffix ? `Computer Use · ${shortName} · ${suffix}` : `Computer Use · ${shortName}`;
}

/**
 * Resolves a tool call into engine-agnostic Computer Use metadata.
 *
 * Returns `undefined` for every ordinary tool, so callers can use this as the
 * single predicate for "is this call Computer Use?".
 */
export function resolveComputerUseCall(toolName: string, args?: unknown): ResolvedComputerUseCall | undefined {
  const adapter = findComputerUseAdapter(toolName);
  if (!adapter) return undefined;
  const description = adapter.describeCall({ toolName, args });
  return {
    adapter,
    engineId: adapter.id,
    engineName: adapter.name,
    engineShortName: adapter.shortName,
    action: description.action,
    ...(description.task ? { task: description.task } : {}),
    ...(description.detail ? { detail: description.detail } : {}),
    label: computerUseDisplayLabel(adapter.shortName, description.task)
  };
}

export function isComputerUseToolName(toolName: string): boolean {
  return Boolean(findComputerUseAdapter(toolName));
}

/** Strips adapter-only fields for the shared activity contract. */
export function computerUseActivityInfo(call: ResolvedComputerUseCall): ComputerUseActivityInfo {
  return {
    engineId: call.engineId,
    engineName: call.engineName,
    engineShortName: call.engineShortName,
    action: call.action,
    ...(call.task ? { task: call.task } : {}),
    ...(call.detail ? { detail: call.detail } : {})
  };
}
