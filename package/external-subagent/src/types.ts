export type BuiltinExternalSubagentProviderId = "antigravity" | "codex" | "claude-code";

export type ExternalSubagentProviderId = BuiltinExternalSubagentProviderId | (string & {});

export type ExternalSubagentStopReason =
  | "completed"
  | "aborted"
  | "timeout"
  | "error"
  | "not_installed";

export type ExternalSubagentExecutionMode = "auto";

export type CodexPermissionMode =
  | "never"
  | "approve-for-me"
  | "dangerously-bypass-approvals-and-sandbox";

export const CODEX_PERMISSION_MODES: readonly CodexPermissionMode[] = [
  "never",
  "approve-for-me",
  "dangerously-bypass-approvals-and-sandbox"
] as const;

export const DEFAULT_CODEX_PERMISSION_MODE: CodexPermissionMode =
  "dangerously-bypass-approvals-and-sandbox";

export type ClaudeCodePermissionMode =
  | "dontAsk"
  | "acceptEdits"
  | "auto"
  | "plan"
  | "bypassPermissions";

export const CLAUDE_CODE_PERMISSION_MODES: readonly ClaudeCodePermissionMode[] = [
  "dontAsk",
  "acceptEdits",
  "auto",
  "plan",
  "bypassPermissions"
] as const;

export const DEFAULT_CLAUDE_CODE_PERMISSION_MODE: ClaudeCodePermissionMode = "bypassPermissions";

export type AntigravityPermissionMode = "auto" | "accept-edits" | "plan";

export const DEFAULT_ANTIGRAVITY_PERMISSION_MODE: AntigravityPermissionMode = "auto";

export type ProviderAuthStatus = "authenticated" | "unauthenticated" | "unknown";

export interface ExternalSubagentProgressEvent {
  provider: ExternalSubagentProviderId;
  stage: string;
  message: string;
}

export interface ExternalSubagentRequest {
  task: string;
  cwd: string;
  signal?: AbortSignal;
  timeoutMs: number;
  permissionMode?:
    | ExternalSubagentExecutionMode
    | CodexPermissionMode
    | ClaudeCodePermissionMode
    | AntigravityPermissionMode;
  customPath?: string;
  env?: Record<string, string>;
  onProgress?: (event: ExternalSubagentProgressEvent) => void;
}

export interface ExternalSubagentResult {
  provider: ExternalSubagentProviderId;
  output: string;
  stopReason: ExternalSubagentStopReason;
  diagnostic?: string;
  durationMs: number;
}

export interface ProviderAvailability {
  available: boolean;
  source?: "custom" | "installed" | "system";
  executablePath?: string;
  packagePath?: string;
  version?: string;
  authStatus?: ProviderAuthStatus;
  authDetail?: string;
  canInstall?: boolean;
  installHint?: string;
  error?: string;
}

export interface ExternalSubagentAdapterMetadata {
  readonly id: ExternalSubagentProviderId;
  readonly label: string;
  readonly description: string;
  readonly descriptionZh: string;
  readonly aliases: readonly string[];
  readonly binaryNames: readonly string[];
  readonly configKeys: {
    readonly enabled: string;
    readonly path: string;
  };
  readonly envAllowlist: readonly string[];
  readonly envBlocklist?: readonly string[];
  readonly npmPackage?: {
    readonly name: string;
    readonly spec: string;
    readonly binName?: string;
  };
  readonly installHint?: {
    readonly posix: string;
    readonly win32?: string;
  };
}

export interface CliStreamParseResult {
  progress?: string;
  outputChunk?: string;
  finalOutput?: string;
  error?: string;
}

export interface CliFinalParseContext {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  lastOutput: string;
  streamError?: string;
}

export interface CliFinalParseResult {
  output: string;
  diagnostic?: string;
  ok?: boolean;
}

export interface CliInvocationSpec {
  argv: string[];
  cwd: string;
  env?: Record<string, string | undefined>;
  stdinText?: string;
  parseLine?: (line: string) => CliStreamParseResult | null;
  parseFinal?: (ctx: CliFinalParseContext) => CliFinalParseResult;
  cleanup?: () => void;
}

export interface ExternalSubagentCliAdapter {
  readonly meta: ExternalSubagentAdapterMetadata;
  readonly versionArgs?: readonly string[];
  getExtraSearchPaths?(platform: NodeJS.Platform): string[];
  parseVersion?(stdout: string, stderr: string): string | undefined;
  checkAuth?(
    executablePath: string,
    env: NodeJS.ProcessEnv
  ): Promise<{ status: ProviderAuthStatus; detail?: string }>;
  buildInvocation(
    request: ExternalSubagentRequest,
    availability: ProviderAvailability
  ): CliInvocationSpec;
}

export interface ExternalSubagentProvider {
  readonly id: ExternalSubagentProviderId;
  readonly meta?: ExternalSubagentAdapterMetadata;
  isAvailable(options?: { customPath?: string; checkAuth?: boolean }): Promise<ProviderAvailability>;
  run(request: ExternalSubagentRequest): Promise<ExternalSubagentResult>;
}

export interface ExternalSubagentRuntimeOptions {
  runtimesDir?: string;
  defaultDisposeGraceMs?: number;
}
