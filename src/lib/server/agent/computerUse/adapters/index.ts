import { dshComputerUseAdapter } from "./dsh.js";
import { lcuComputerUseAdapter } from "./lcu.js";
import { cuaDriverComputerUseAdapter } from "./cua.js";
import type { ComputerUseEngineAdapter } from "../types.js";

/**
 * Registered Computer Use engine adapters.
 *
 * This is the single list to extend when a new desktop-control engine joins
 * Molibot. Everything else (runner hooks, activity metadata, HUD, endpoints)
 * consumes adapters only through the interface in `../types.ts`.
 */
export const computerUseAdapters: readonly ComputerUseEngineAdapter[] = [
  lcuComputerUseAdapter,
  dshComputerUseAdapter,
  cuaDriverComputerUseAdapter
];
