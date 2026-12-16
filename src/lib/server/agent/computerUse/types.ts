import type { ComputerUseAction, ComputerUseActivityInfo } from "$lib/shared/computerUse.js";

/**
 * One Computer Use provider adapter.
 *
 * The common layer (registry, activity tracker, HUD, transcript metadata)
 * knows only this interface. Adding a new desktop-control engine means adding
 * one adapter module and registering it in `adapters/index.ts`; no changes to
 * the runner, conversation activity, desktop API or HUD are required.
 */
export interface ComputerUseEngineAdapter {
  /** Stable engine id, e.g. "lcu" / "dsh-cua". */
  readonly id: string;
  /** Full display name, e.g. "DeepSeek Harness CUA". */
  readonly name: string;
  /** Compact name used in labels and the HUD header. */
  readonly shortName: string;
  /** True when a model tool name belongs to this engine. */
  matchesToolName(toolName: string): boolean;
  /** Translates the active tool call into human-facing task metadata. */
  describeCall(input: { toolName: string; args: unknown }): ComputerUseCallDescription;
}

export interface ComputerUseCallDescription {
  action: ComputerUseAction;
  task?: string;
  detail?: string;
}

export interface ResolvedComputerUseCall extends ComputerUseActivityInfo {
  label: string;
  adapter: ComputerUseEngineAdapter;
}
