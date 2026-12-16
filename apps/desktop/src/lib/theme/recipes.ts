import type { DesktopThemeFamily } from "../api";

export type ThemeRecipe = "native" | "material" | "messenger" | "retro" | "editorial" | "technical" | "product" | "expressive";

export const THEME_RECIPE_BY_FAMILY: Record<DesktopThemeFamily, ThemeRecipe> = {
  "macos": "native",
  "copilotkit": "product",
  "rose-pine": "native",
  "catppuccin": "native",
  "midnight": "native",
  "ios": "native",
  "android": "material",
  "google": "material",
  "qq": "messenger",
  "wechat": "messenger",
  "telegram": "messenger",
  "whatsapp": "messenger",
  "facebook": "messenger",
  "discord": "messenger",
  "feishu": "messenger",
  "win98": "retro",
  "system6": "retro",
  "terminal": "retro",
  "raft": "editorial",
  "brutalism": "editorial",
  "blueprint": "technical",
  "cyberpunk": "technical",
  "office": "product",
  "wps": "product",
  "candy": "expressive",
  "cartoon": "expressive"
};
