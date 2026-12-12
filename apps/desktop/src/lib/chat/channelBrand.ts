/**
 * Channel brand assets and names: plain data, no icon components, so adapters
 * and tests can import it without pulling Svelte icon modules.
 */
export const CHANNEL_LOGOS: Record<string, string> = {
  web: "/channel-logos/web.svg",
  telegram: "/channel-logos/telegram.svg",
  feishu: "/channel-logos/doubao.svg",
  qq: "/channel-logos/qq.svg",
  weixin: "/channel-logos/wechat.svg"
};

/** Names that read next to CHANNEL_LOGOS on small cards. */
export const CHANNEL_LABELS: Record<string, { zh: string; en: string }> = {
  web: { zh: "网页", en: "Web" },
  telegram: { zh: "Telegram", en: "Telegram" },
  feishu: { zh: "飞书", en: "Feishu" },
  qq: { zh: "QQ", en: "QQ" },
  weixin: { zh: "微信", en: "WeChat" }
};
