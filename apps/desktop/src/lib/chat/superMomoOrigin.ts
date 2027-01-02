import type { DesktopConversationSearchSource } from "@molibot/desktop-contract";

/** Channel sources that can carry a SuperMomo conversation's real origin. */
export function superMomoOriginSource(value: string | undefined): DesktopConversationSearchSource | null {
  switch (value) {
    case "feishu":
    case "weixin":
    case "telegram":
    case "qq":
    case "web":
      return value;
    default:
      return null;
  }
}

export function superMomoOriginLabel(value: string | undefined, locale: string): string {
  const zh = locale === "zh-CN";
  switch (value) {
    case "feishu": return zh ? "飞书" : "Feishu";
    case "weixin": return zh ? "微信" : "WeChat";
    case "telegram": return "Telegram";
    case "qq": return "QQ";
    case "web": return zh ? "网页" : "Web";
    case "desktop": return zh ? "桌面端" : "Desktop";
    default: return value || (zh ? "桌面端" : "Desktop");
  }
}
