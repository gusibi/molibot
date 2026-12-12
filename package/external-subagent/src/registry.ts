import { antigravityAdapter } from "./providers/antigravity/adapter.js";
import { claudeCodeAdapter } from "./providers/claude-code/adapter.js";
import { codexAdapter } from "./providers/codex/adapter.js";
import { resolveAdapter } from "./resolver.js";
import type {
  BuiltinExternalSubagentProviderId,
  ExternalSubagentCliAdapter,
  ExternalSubagentProviderId,
  ProviderAvailability
} from "./types.js";

/**
 * Single source of truth for built-in external CLI subagent adapters.
 * To add a new external agent engine (e.g. DeepSeek harness), implement
 * `ExternalSubagentCliAdapter` and append it here.
 */
export const BUILTIN_CLI_ADAPTERS: readonly ExternalSubagentCliAdapter[] = [
  antigravityAdapter,
  codexAdapter,
  claudeCodeAdapter
];

export const BUILTIN_PROVIDER_IDS: readonly BuiltinExternalSubagentProviderId[] = [
  "antigravity",
  "codex",
  "claude-code"
] as const;

const adapterById = new Map<string, ExternalSubagentCliAdapter>(
  BUILTIN_CLI_ADAPTERS.map((adapter) => [adapter.meta.id, adapter])
);

const aliasToId = new Map<string, string>();
for (const adapter of BUILTIN_CLI_ADAPTERS) {
  aliasToId.set(adapter.meta.id.toLowerCase(), adapter.meta.id);
  for (const alias of adapter.meta.aliases) {
    aliasToId.set(alias.toLowerCase(), adapter.meta.id);
  }
}

export function listBuiltinAdapters(): readonly ExternalSubagentCliAdapter[] {
  return BUILTIN_CLI_ADAPTERS;
}

export function getBuiltinAdapter(
  id: ExternalSubagentProviderId
): ExternalSubagentCliAdapter | undefined {
  return adapterById.get(id);
}

export function isBuiltinProviderId(value: string): value is BuiltinExternalSubagentProviderId {
  return adapterById.has(value);
}

export function resolveExternalProviderAlias(
  nameOrAlias: string
): BuiltinExternalSubagentProviderId | null {
  const resolved = aliasToId.get(nameOrAlias.trim().toLowerCase());
  return resolved ? (resolved as BuiltinExternalSubagentProviderId) : null;
}

export function resolveAntigravity(options?: {
  customPath?: string;
  runtimesDir?: string;
  checkAuth?: boolean;
}): Promise<ProviderAvailability> {
  return resolveAdapter(antigravityAdapter, options);
}

export function resolveCodex(options?: {
  customPath?: string;
  runtimesDir?: string;
  checkAuth?: boolean;
}): Promise<ProviderAvailability> {
  return resolveAdapter(codexAdapter, options);
}

export function resolveClaudeCode(options?: {
  customPath?: string;
  runtimesDir?: string;
  checkAuth?: boolean;
}): Promise<ProviderAvailability> {
  return resolveAdapter(claudeCodeAdapter, options);
}
