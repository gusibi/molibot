import type { DesktopProviderModelTag, DesktopProviderThinkingFormat } from "@molibot/desktop-contract";

export type OnboardingPresetId =
  | "deepseek"
  | "dashscope"
  | "volcengine"
  | "zhipu"
  | "moonshotai-cn"
  | "siliconflow"
  | "openrouter"
  | "modelscope"
  | "ollama"
  | "custom";

export interface OnboardingProviderPreset {
  id: OnboardingPresetId;
  /** Display name in Chinese. */
  nameZh: string;
  /** Display name in English. */
  nameEn: string;
  /** Short subtitle shown on the preset card. */
  taglineZh: string;
  taglineEn: string;
  /** Optional highlight badge (e.g. "推荐" / "本地免费"). */
  badgeZh?: string;
  badgeEn?: string;
  /** Provider name persisted when created. */
  providerName: string;
  protocol: "openai-compatible" | "anthropic";
  baseUrl: string;
  defaultModel: string;
  contextWindow: number;
  tags: DesktopProviderModelTag[];
  thinkingFormat: DesktopProviderThinkingFormat | null;
  /** False for local runtimes like Ollama where an API key is optional. */
  requiresApiKey: boolean;
  /** True when users usually customize the base URL (relays / custom endpoints). */
  expandAdvancedByDefault?: boolean;
  /** Console URL where the user can obtain an API key. */
  keyUrl?: string;
}

/**
 * Domestic-first one-click provider presets for the 2-step onboarding flow.
 * Selecting a preset populates protocol, base URL, flagship model, and context
 * window so the user only needs to paste an API key (or none for Ollama).
 */
export const ONBOARDING_PROVIDER_PRESETS: readonly OnboardingProviderPreset[] = [
  {
    id: "deepseek",
    nameZh: "DeepSeek",
    nameEn: "DeepSeek",
    taglineZh: "高性价比主力模型",
    taglineEn: "Cost-effective flagship",
    badgeZh: "推荐",
    badgeEn: "Popular",
    providerName: "DeepSeek",
    protocol: "openai-compatible",
    baseUrl: "https://api.deepseek.com/v1",
    defaultModel: "deepseek-chat",
    contextWindow: 128000,
    tags: ["text", "tool"],
    thinkingFormat: "deepseek",
    requiresApiKey: true,
    keyUrl: "https://platform.deepseek.com/api_keys"
  },
  {
    id: "dashscope",
    nameZh: "阿里百炼 · 通义千问",
    nameEn: "Alibaba Bailian (Qwen)",
    taglineZh: "Qwen 系列 · 国内直连稳定",
    taglineEn: "Qwen models · fast CN access",
    providerName: "阿里百炼",
    protocol: "openai-compatible",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    defaultModel: "qwen-plus",
    contextWindow: 131072,
    tags: ["text", "tool"],
    thinkingFormat: "qwen",
    requiresApiKey: true,
    keyUrl: "https://bailian.console.aliyun.com/"
  },
  {
    id: "volcengine",
    nameZh: "火山方舟 · 豆包",
    nameEn: "Volcengine (Doubao)",
    taglineZh: "豆包大模型 · 字节跳动",
    taglineEn: "ByteDance Doubao models",
    providerName: "火山方舟",
    protocol: "openai-compatible",
    baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
    defaultModel: "doubao-1-5-pro-32k-250115",
    contextWindow: 128000,
    tags: ["text", "tool"],
    thinkingFormat: null,
    requiresApiKey: true,
    keyUrl: "https://console.volcengine.com/ark"
  },
  {
    id: "zhipu",
    nameZh: "智谱 GLM",
    nameEn: "Zhipu GLM",
    taglineZh: "GLM-4 · 工具调用表现好",
    taglineEn: "GLM-4 · strong tool calling",
    providerName: "智谱 GLM",
    protocol: "openai-compatible",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    defaultModel: "glm-4-plus",
    contextWindow: 128000,
    tags: ["text", "tool"],
    thinkingFormat: "zai",
    requiresApiKey: true,
    keyUrl: "https://open.bigmodel.cn/usercenter/apikeys"
  },
  {
    id: "moonshotai-cn",
    nameZh: "Kimi · Moonshot",
    nameEn: "Kimi (Moonshot)",
    taglineZh: "长文档阅读与中文写作",
    taglineEn: "Long-context & writing",
    providerName: "Kimi",
    protocol: "openai-compatible",
    baseUrl: "https://api.moonshot.cn/v1",
    defaultModel: "moonshot-v1-128k",
    contextWindow: 128000,
    tags: ["text", "tool"],
    thinkingFormat: null,
    requiresApiKey: true,
    keyUrl: "https://platform.moonshot.cn/console/api-keys"
  },
  {
    id: "siliconflow",
    nameZh: "硅基流动",
    nameEn: "SiliconFlow",
    taglineZh: "一站式开源模型 · 含免费额度",
    taglineEn: "Hosted open models",
    providerName: "硅基流动",
    protocol: "openai-compatible",
    baseUrl: "https://api.siliconflow.cn/v1",
    defaultModel: "deepseek-ai/DeepSeek-V3",
    contextWindow: 128000,
    tags: ["text", "tool"],
    thinkingFormat: "deepseek",
    requiresApiKey: true,
    keyUrl: "https://cloud.siliconflow.cn/account/ak"
  },
  {
    id: "openrouter",
    nameZh: "OpenRouter / 中转站",
    nameEn: "OpenRouter / Relay",
    taglineZh: "Claude / GPT / Gemini 聚合或自建中转",
    taglineEn: "Multi-model router or custom relay",
    providerName: "OpenRouter",
    protocol: "openai-compatible",
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "anthropic/claude-sonnet-4",
    contextWindow: 200000,
    tags: ["text", "vision", "tool"],
    thinkingFormat: "openrouter",
    requiresApiKey: true,
    expandAdvancedByDefault: true,
    keyUrl: "https://openrouter.ai/keys"
  },
  {
    id: "modelscope",
    nameZh: "魔搭 ModelScope",
    nameEn: "ModelScope",
    taglineZh: "国内开源模型社区 · API Inference",
    taglineEn: "Open-model community API",
    providerName: "ModelScope",
    protocol: "openai-compatible",
    baseUrl: "https://api-inference.modelscope.cn/v1",
    defaultModel: "Qwen/Qwen3-32B",
    contextWindow: 128000,
    tags: ["text", "tool"],
    thinkingFormat: null,
    requiresApiKey: true,
    keyUrl: "https://modelscope.cn/my/myaccesstoken"
  },
  {
    id: "ollama",
    nameZh: "Ollama 本地模型",
    nameEn: "Ollama (Local)",
    taglineZh: "完全离线 · 无需 API Key",
    taglineEn: "Offline local · no API key",
    badgeZh: "本地免费",
    badgeEn: "Free local",
    providerName: "Ollama",
    protocol: "openai-compatible",
    baseUrl: "http://127.0.0.1:11434/v1",
    defaultModel: "qwen2.5:14b",
    contextWindow: 32768,
    tags: ["text", "tool"],
    thinkingFormat: null,
    requiresApiKey: false
  }
] as const;

export function findOnboardingPreset(id: OnboardingPresetId): OnboardingProviderPreset | null {
  return ONBOARDING_PROVIDER_PRESETS.find((preset) => preset.id === id) ?? null;
}

export interface OnboardingStarterCard {
  id: string;
  kind: "prompt" | "channels";
  titleZh: string;
  titleEn: string;
  descriptionZh: string;
  descriptionEn: string;
  promptZh?: string;
  promptEn?: string;
}

/**
 * High-value starter cards on step 2 so new users can immediately experience
 * Molibot's real differentiators (document deliverable, scheduled briefing,
 * or WeChat/Feishu remote control).
 */
export const ONBOARDING_STARTER_CARDS: readonly OnboardingStarterCard[] = [
  {
    id: "doc-deliverable",
    kind: "prompt",
    titleZh: "把本地资料整理成汇报文档",
    titleEn: "Turn local files into a structured report",
    descriptionZh: "拖入 PDF / Word / 表格，自动提炼要点并导出成品文件",
    descriptionEn: "Drop a PDF, Word doc, or sheet to summarize and export a clean deliverable",
    promptZh: "帮我整理一份本地资料：接下来我会附上一份文件，请提炼核心目标、关键结论、待办事项和缺失信息，并帮我生成一份结构清晰的 Markdown / Word 文档。",
    promptEn: "Help me organize a local document: I will attach a file next. Please extract goals, key findings, action items, and open questions, then export a clean Markdown or Word deliverable."
  },
  {
    id: "daily-briefing",
    kind: "prompt",
    titleZh: "建一个每天自动跑的早报 / 投研任务",
    titleEn: "Create a daily briefing automation",
    descriptionZh: "设定关注主题，让 Momo 每天定时收集整理并交付到办公桌",
    descriptionEn: "Pick topics you track and have Momo compile a scheduled brief automatically",
    promptZh: "帮我创建一个每日定时简报任务：每天早上 8:30 自动整理我关注的 AI 产品与行业动态，浓缩成 5 条重点并说明依据来源，完成后放到我的办公桌。",
    promptEn: "Help me set up a daily scheduled briefing at 8:30 AM covering my tracked AI and tech topics, distilled into 5 concise takeaways with sources."
  },
  {
    id: "connect-channels",
    kind: "channels",
    titleZh: "连上微信 / 飞书，手机随时派活",
    titleEn: "Connect WeChat / Feishu for mobile control",
    descriptionZh: "扫码或绑定机器人，出门在外发消息，回到 Mac 看交付成果",
    descriptionEn: "Bind WeChat, Feishu, QQ, or Telegram to dispatch tasks from your phone"
  }
] as const;
