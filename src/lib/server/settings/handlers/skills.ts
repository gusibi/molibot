import { sanitizeSearchRoutingSettings } from "../sanitize.js";
import type { RuntimeSettings } from "../schema.js";
import type { SettingsAccessor } from "./locale.js";

export function readSkillsConfig(runtime: SettingsAccessor): {
  disabledSkillPaths: RuntimeSettings["disabledSkillPaths"];
  searchRouting: RuntimeSettings["searchRouting"];
} {
  const s = runtime.getSettings();
  return {
    disabledSkillPaths: s.disabledSkillPaths ?? [],
    searchRouting: s.searchRouting
  };
}

export interface SkillsPatch {
  disabledSkillPaths?: unknown;
  searchRouting?: unknown;
}

export function updateSkillsConfig(runtime: SettingsAccessor, patch: SkillsPatch): {
  disabledSkillPaths: RuntimeSettings["disabledSkillPaths"];
  searchRouting: RuntimeSettings["searchRouting"];
} {
  const current = runtime.getSettings();
  const settingsPatch: Partial<RuntimeSettings> = {};
  if ("disabledSkillPaths" in patch) {
    const paths = patch.disabledSkillPaths;
    settingsPatch.disabledSkillPaths = Array.isArray(paths)
      ? paths.map((v) => String(v).trim()).filter(Boolean)
      : current.disabledSkillPaths;
  }
  if ("searchRouting" in patch && patch.searchRouting !== undefined) {
    settingsPatch.searchRouting = sanitizeSearchRoutingSettings(patch.searchRouting, current.searchRouting);
  }
  const updated = runtime.updateSettings(settingsPatch);
  return {
    disabledSkillPaths: updated.disabledSkillPaths,
    searchRouting: updated.searchRouting
  };
}
