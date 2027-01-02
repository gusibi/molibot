export type SettingsSection =
  | "general"
  | "appearance"
  | "providers"
  | "models"
  | "agents"
  | "channels"
  | "memory"
  | "computerUse"
  | "media"
  | "extensions"
  | "permissions"
  | "data"
  | "observability"
  | "system";

export type SettingsComplexityMode = "basic" | "developer";

export const SETTINGS_MODE_STORAGE_KEY = "molibot-desktop-settings-mode";

/** Everyday settings visible in Simple mode. */
export const BASIC_SETTINGS_SECTIONS: readonly SettingsSection[] = [
  "general",
  "appearance",
  "providers",
  "agents",
  "channels",
  "memory",
  "computerUse",
  "data"
] as const;

/** Power-user / engineering settings revealed in Developer mode, search, or direct deep link. */
export const DEVELOPER_SETTINGS_SECTIONS: readonly SettingsSection[] = [
  "models",
  "media",
  "extensions",
  "permissions",
  "observability",
  "system"
] as const;

const DEVELOPER_SECTION_SET = new Set<SettingsSection>(DEVELOPER_SETTINGS_SECTIONS);

export function isDeveloperSettingsSection(section: SettingsSection): boolean {
  return DEVELOPER_SECTION_SET.has(section);
}

export function normalizeSettingsMode(value: string | null | undefined): SettingsComplexityMode {
  return value === "developer" ? "developer" : "basic";
}

export function isSettingsSectionVisible(
  section: SettingsSection,
  options: {
    mode: SettingsComplexityMode;
    query: string;
    activeSection: SettingsSection;
  }
): boolean {
  if (options.mode === "developer") return true;
  if (options.query.trim().length > 0) return true;
  if (section === options.activeSection) return true;
  return !DEVELOPER_SECTION_SET.has(section);
}

export type SettingsGroupId =
  | "general"
  | "models"
  | "assistant"
  | "capabilities"
  | "system";

export type ModelsHubTab = "routing" | "decision" | "search" | "embedding";
export type MediaToolsTab = "search" | "image" | "video" | "speech";
export type ExtensionsHubTab = "mcp" | "connectors" | "plugins";
export type PermissionsHubTab = "execution" | "approvals";
export type DataHubTab = "usage" | "sessions";
export type ObservabilityHubTab = "history" | "trace" | "logs";
export type SystemHubTab = "runtime" | "service" | "diagnostics";

export type SettingsTabMap = {
  models: ModelsHubTab;
  media: MediaToolsTab;
  extensions: ExtensionsHubTab;
  permissions: PermissionsHubTab;
  data: DataHubTab;
  observability: ObservabilityHubTab;
  system: SystemHubTab;
};

export type ResolvedSettingsTarget =
  | { kind: "settings"; section: SettingsSection; tab?: string }
  | { kind: "workspace"; pane: "skills"; openSettings?: boolean };

const LEGACY_SECTION_MAP: Record<string, ResolvedSettingsTarget> = {
  // Primary sections
  general: { kind: "settings", section: "general" },
  appearance: { kind: "settings", section: "appearance" },
  providers: { kind: "settings", section: "providers" },
  models: { kind: "settings", section: "models", tab: "routing" },
  agents: { kind: "settings", section: "agents" },
  channels: { kind: "settings", section: "channels" },
  memory: { kind: "settings", section: "memory" },
  computerUse: { kind: "settings", section: "computerUse" },
  media: { kind: "settings", section: "media", tab: "search" },
  extensions: { kind: "settings", section: "extensions", tab: "mcp" },
  permissions: { kind: "settings", section: "permissions", tab: "execution" },
  data: { kind: "settings", section: "data", tab: "usage" },
  observability: { kind: "settings", section: "observability", tab: "history" },
  system: { kind: "settings", section: "system", tab: "runtime" },

  // Merged sub-sections (legacy deep links)
  decisionModels: { kind: "settings", section: "models", tab: "decision" },
  searchRouting: { kind: "settings", section: "models", tab: "search" },
  skillSearch: { kind: "settings", section: "models", tab: "search" },
  embeddingModels: { kind: "settings", section: "models", tab: "embedding" },
  webSearch: { kind: "settings", section: "media", tab: "search" },
  imageGenerate: { kind: "settings", section: "media", tab: "image" },
  videoGenerate: { kind: "settings", section: "media", tab: "video" },
  ttsGenerate: { kind: "settings", section: "media", tab: "speech" },
  mcp: { kind: "settings", section: "extensions", tab: "mcp" },
  openConnector: { kind: "settings", section: "extensions", tab: "connectors" },
  plugins: { kind: "settings", section: "extensions", tab: "plugins" },
  executionPermissions: { kind: "settings", section: "permissions", tab: "execution" },
  hostBash: { kind: "settings", section: "permissions", tab: "approvals" },
  usage: { kind: "settings", section: "data", tab: "usage" },
  sessionManagement: { kind: "settings", section: "data", tab: "sessions" },
  runHistory: { kind: "settings", section: "observability", tab: "history" },
  trace: { kind: "settings", section: "observability", tab: "trace" },
  logs: { kind: "settings", section: "observability", tab: "logs" },
  runtimeEnv: { kind: "settings", section: "system", tab: "service" },
  diagnostics: { kind: "settings", section: "system", tab: "diagnostics" },

  // Promoted to main workspace
  skills: { kind: "workspace", pane: "skills", openSettings: true }
};

export function resolveSettingsTarget(rawSection?: string, requestedTab?: string): ResolvedSettingsTarget {
  if (!rawSection) return { kind: "settings", section: "general" };
  const mapped = LEGACY_SECTION_MAP[rawSection];
  if (!mapped) return { kind: "settings", section: "general" };
  if (mapped.kind === "settings" && requestedTab) {
    return { kind: "settings", section: mapped.section, tab: requestedTab };
  }
  return mapped;
}

/** Extra search keywords so users can still find merged tabs from the settings search box. */
export const SETTINGS_SEARCH_KEYWORDS: Record<SettingsSection, string> = {
  general: "language startup login notifications update momo live summary staged reply 语言 启动 更新 通知 阶段性 摘要 总结模型",
  appearance: "theme dark light logo icon doc style momo avatar pug plush shape material color expression 主题 外观 图标 暗色 浅色 形象 材质 颜色 表情 小狗 狗狗 巴哥犬 八哥犬 哈巴狗 puppy dog 雪纳瑞 小猫 宠物 schnauzer cat pet 毛绒",
  providers: "api key oauth openai anthropic 服务商 密钥",
  models: "routing decision embedding vector thinking compaction search skill tool mcp 模型 路由 决策 搜索 技能 工具 向量",
  agents: "agent persona rules template 助手 角色 模板",
  computerUse: "computer use cua lcu dsh mcp accessibility screen recording 桌面操控 电脑控制 辅助功能 屏幕录制",
  channels: "telegram feishu qq wechat bot 渠道 机器人",
  memory: "memory mory profile dreaming topic wiki 记忆 画像 深度整理 主题",
  media: "web search image recognition video tts speech voice 搜索 图像 识图 视频 语音",
  extensions: "mcp openconnector plugins pi extensions 扩展 连接器 插件",
  permissions: "execution sandbox host bash approval whitelist 权限 安全 沙箱 审批 白名单",
  data: "usage tokens cost session archive trash 用量 统计 会话 归档 回收站",
  observability: "run history trace logs errors 运行历史 追踪 日志 报错",
  system: "timezone budget subagent service port runtime env diagnostics 系统 时区 服务 端口 运行环境 诊断"
};
