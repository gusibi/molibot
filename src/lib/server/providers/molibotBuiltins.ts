import type {
  DesktopBuiltinProviderSummary,
  DesktopProviderProtocol,
  DesktopProviderThinkingFormat
} from "$lib/shared/desktop";

export interface MolibotBuiltinProviderDescriptor {
  id: string;
  name: string;
  protocol: DesktopProviderProtocol;
  baseUrl: string;
  path: string;
  models: readonly string[];
  defaultModel: string;
  contextWindow: number;
  thinkingFormat: DesktopProviderThinkingFormat | null;
  requiresApiKey: boolean;
}

/**
 * Molibot built-in OpenAI-compatible providers that are not natively shipped
 * by Pi's provider registry (primarily domestic CN clouds and local Ollama).
 * They appear in the Built-in tab alongside Pi's native providers so users
 * can configure them with one click without cluttering Custom providers.
 */
export const MOLIBOT_BUILTIN_PROVIDERS: readonly MolibotBuiltinProviderDescriptor[] = [
  {
    id: "dashscope",
    name: "阿里百炼 · 通义千问",
    protocol: "openai-compatible",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    path: "/v1/chat/completions",
    models: ["qwen-plus", "qwen-max", "qwen-turbo", "qwq-32b"],
    defaultModel: "qwen-plus",
    contextWindow: 131072,
    thinkingFormat: "qwen",
    requiresApiKey: true
  },
  {
    id: "volcengine",
    name: "火山方舟 · 豆包",
    protocol: "openai-compatible",
    baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
    path: "/v1/chat/completions",
    models: ["doubao-1-5-pro-32k-250115", "doubao-1-5-thinking-pro-250415"],
    defaultModel: "doubao-1-5-pro-32k-250115",
    contextWindow: 128000,
    thinkingFormat: null,
    requiresApiKey: true
  },
  {
    id: "zhipu",
    name: "智谱 GLM",
    protocol: "openai-compatible",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    path: "/v1/chat/completions",
    models: ["glm-4-plus", "glm-4-air", "glm-4-flash"],
    defaultModel: "glm-4-plus",
    contextWindow: 128000,
    thinkingFormat: "zai",
    requiresApiKey: true
  },
  {
    id: "siliconflow",
    name: "硅基流动",
    protocol: "openai-compatible",
    baseUrl: "https://api.siliconflow.cn/v1",
    path: "/v1/chat/completions",
    models: ["deepseek-ai/DeepSeek-V3", "deepseek-ai/DeepSeek-R1", "Qwen/Qwen2.5-72B-Instruct"],
    defaultModel: "deepseek-ai/DeepSeek-V3",
    contextWindow: 128000,
    thinkingFormat: "deepseek",
    requiresApiKey: true
  },
  {
    id: "ollama",
    name: "Ollama 本地模型",
    protocol: "openai-compatible",
    baseUrl: "http://127.0.0.1:11434/v1",
    path: "/v1/chat/completions",
    models: ["qwen2.5:14b", "deepseek-r1:14b", "llama3.3"],
    defaultModel: "qwen2.5:14b",
    contextWindow: 32768,
    thinkingFormat: null,
    requiresApiKey: false
  }
] as const;

const MOLIBOT_BUILTIN_MAP = new Map<string, MolibotBuiltinProviderDescriptor>(
  MOLIBOT_BUILTIN_PROVIDERS.map((provider) => [provider.id, provider])
);

export function getMolibotBuiltinProviders(): readonly MolibotBuiltinProviderDescriptor[] {
  return MOLIBOT_BUILTIN_PROVIDERS;
}

export function findMolibotBuiltinProvider(id: string): MolibotBuiltinProviderDescriptor | undefined {
  return MOLIBOT_BUILTIN_MAP.get(String(id ?? "").trim());
}

export function isMolibotBuiltinProvider(id: string): boolean {
  return MOLIBOT_BUILTIN_MAP.has(String(id ?? "").trim());
}

export function toDesktopBuiltinProviderSummary(
  provider: MolibotBuiltinProviderDescriptor
): DesktopBuiltinProviderSummary {
  return {
    id: provider.id,
    name: provider.name,
    models: [...provider.models],
    source: "molibot",
    protocol: provider.protocol,
    baseUrl: provider.baseUrl,
    path: provider.path,
    thinkingFormat: provider.thinkingFormat,
    contextWindow: provider.contextWindow,
    requiresApiKey: provider.requiresApiKey
  };
}
