import { readdirSync } from "node:fs";

// Built-in avatar presets are whatever image files live in
// `apps/desktop/public/agent-avatars/`; the picker list is derived from that
// directory at build time (virtual:agent-avatars) so adding a file is enough.
const AVATAR_FILE_PATTERN = /\.(svg|png|jpe?g|webp)$/i;
const PUBLIC_BASE = "/agent-avatars";

export type AgentAvatarPreset = { src: string; zh: string; en: string };

const ATELIER_AVATAR_LABELS: Record<string, Pick<AgentAvatarPreset, "zh" | "en">> = {
  "atelier-alien-lavender": { zh: "薰衣草紫外星人", en: "Lavender alien" },
  "atelier-alien-rose": { zh: "玫瑰粉外星人", en: "Rose alien" },
  "atelier-alien-sky": { zh: "天空蓝外星人", en: "Sky blue alien" },
  "atelier-robot-amber": { zh: "琥珀橙机器人", en: "Amber robot" },
  "atelier-robot-jade": { zh: "翡翠绿机器人", en: "Jade robot" },
  "atelier-robot-rose": { zh: "玫瑰红机器人", en: "Rose robot" }
};


function avatarPresetLabel(file: string): { zh: string; en: string } {
  const stem = file.replace(AVATAR_FILE_PATTERN, "");
  if (Object.hasOwn(ATELIER_AVATAR_LABELS, stem)) return ATELIER_AVATAR_LABELS[stem];
  if (stem.startsWith("pattern-")) {
    const index = stem.slice("pattern-".length);
    return { zh: `色块头像 ${index}`, en: `Pattern avatar ${index}` };
  }
  if (stem.startsWith("scifi-")) {
    const name = stem.slice("scifi-".length).replace(/-/g, " ");
    const capped = name.charAt(0).toUpperCase() + name.slice(1);
    return { zh: `科幻头像 ${capped}`, en: `Sci-fi avatar ${capped}` };
  }
  const words = stem.replace(/-/g, " ");
  return { zh: words, en: words };
}

export function listAgentAvatarPresets(dir: string): AgentAvatarPreset[] {
  return readdirSync(dir)
    .filter(file => AVATAR_FILE_PATTERN.test(file))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .map(file => ({ src: `${PUBLIC_BASE}/${file}`, ...avatarPresetLabel(file) }));
}
