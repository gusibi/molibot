/// <reference types="vite/client" />

declare const __MOLIBOT_DESKTOP_BUILD__: {
  buildId: string;
  gitSha: string;
  builtAt: string;
  mode: "dev" | "build";
};

declare module "virtual:agent-avatars" {
  import type { AgentAvatarPreset } from "./lib/settings/agentAvatarPresets";
  const presets: AgentAvatarPreset[];
  export default presets;
}
