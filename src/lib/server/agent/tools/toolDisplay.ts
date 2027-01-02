import {
  parseHostBashShellCommand,
  sanitizeHostBashId,
  type ApprovedHostBashEntry
} from "$lib/server/hostBash/index.js";
import type { ExecutionTarget } from "$lib/server/agent/permissions/resolvePermissionMode.js";

function extractToolResultDetails(result: unknown): Record<string, unknown> | undefined {
  if (!result || typeof result !== "object") return undefined;
  const details = (result as { details?: unknown }).details;
  return details && typeof details === "object" ? details as Record<string, unknown> : undefined;
}

interface HostBashLookupStore {
  getApprovedEntry(toolId: string): ApprovedHostBashEntry | null | undefined;
}

/**
 * The label says where the command runs: "Sandbox" when this attempt's
 * execution target is the sandbox, plain "bash" when it runs on the host (full
 * access or an approved Host Bash capability resolves its own label first).
 */
function bashLabelForTarget(executionTarget: ExecutionTarget | undefined): string {
  return executionTarget === "sandbox" ? "Sandbox" : "bash";
}

export function resolvePlannedBashDisplayName(options: {
  command?: unknown;
  hostBashStore?: HostBashLookupStore;
  executionTarget?: ExecutionTarget;
} = {}): string {
  if (typeof options.command === "string" && options.hostBashStore) {
    try {
      const parsed = parseHostBashShellCommand(options.command);
      const approved = options.hostBashStore.getApprovedEntry(sanitizeHostBashId(parsed.command));
      if (approved?.enabled) return "Host Bash";
    } catch {
      // If the command is not eligible for Host Bash, fall back to the normal bash/sandbox label.
    }
  }
  return bashLabelForTarget(options.executionTarget);
}

const BASH_PROGRESS_PATTERNS: Array<[RegExp, string]> = [
  [/\b(?:pnpm|npm|yarn|bun)\s+(?:--[a-z-]+(?:[=\s]+\S+)?\s+)*(?:install|add|i)\b|\b(?:brew|port|apt-get|apt|yum|dnf|apk|pacman|mas|gem|composer|pip3?|uv|cargo|go)\s+(?:install|add|upgrade|update|reinstall|get|mod\s+download)\b/i, "安装依赖"],
  [/\b(?:pnpm|npm|yarn|bun)\s+(?:--[a-z-]+(?:[=\s]+\S+)?\s+)*(?:run\s+)?(?:test|spec)\b|\b(?:tsx|node)\s+--test\b|\b(?:vitest|jest|pytest|mocha|ava)\b|\bplaywright\s+test\b|\b(?:cargo|go)\s+test\b/i, "运行测试"],
  [/\b(?:pnpm|npm|yarn|bun)\s+(?:--[a-z-]+(?:[=\s]+\S+)?\s+)*(?:run\s+)?(?:build|compile)\b|\b(?:vite|next|webpack|esbuild|rollup|turbo|nx)\s+build\b|\b(?:tsc|make|cmake|ninja|gradle|mvn|xcodebuild|msbuild)\b|\b(?:cargo|go|swift|dotnet)\s+build\b/i, "构建项目"],
  [/\b(?:svelte-check|eslint|prettier|biome|stylelint)\b|\btsc\s+--noEmit\b|\b(?:pnpm|npm|yarn|bun)\s+(?:--[a-z-]+(?:[=\s]+\S+)?\s+)*(?:run\s+)?(?:lint|typecheck|check)\b/i, "检查代码"],
  [/\bgit\s+(?:status|diff|log|show|branch|rev-parse|blame|shortlog)\b/i, "查看代码改动"],
  [/\b(?:curl|wget)\b|\bgh\s+api\b/i, "请求接口"],
  [/\b(?:rg|grep|egrep|fgrep|ag|ack)\b/i, "搜索代码"],
  [/\b(?:find|fd|tree|ls)\b/i, "查看目录结构"],
  [/\b(?:cat|head|tail|less|sed|awk|wc|stat)\b/i, "读取文件内容"],
  [/\b(?:mkdir|cp|mv|rm|ln|chmod|chown|touch)\b/i, "整理文件"],
  [/\b(?:unzip|gunzip)\b|\btar\s+-?[A-Za-z]*x/i, "解压文件"],
  [/\b(?:kill|pkill|killall)\b/i, "停止进程"],
  [/\b(?:pnpm|npm|yarn|bun)\s+(?:--[a-z-]+(?:[=\s]+\S+)?\s+)*(?:run\s+)?(?:dev|start|serve)\b|\b(?:vite|next)\s+dev\b|\bdocker(?:\s+compose)?\s+up\b/i, "启动服务"]
];

/** A fixed-vocabulary hint for shell commands; raw arguments never leave this module. */
export function bashProgressHint(command: unknown): string {
  const text = String(command ?? "").trim();
  if (!text) return "";
  for (const segment of text.split(/\s*(?:&&|\|\||;|\n)\s*|\s\|\s/)) {
    if (!segment) continue;
    for (const [pattern, label] of BASH_PROGRESS_PATTERNS) {
      if (pattern.test(segment)) return label;
    }
  }
  return "";
}

export function resolveToolDisplayName(
  toolName: string,
  options: { result?: unknown; executionTarget?: ExecutionTarget } = {}
): string {
  if (toolName !== "bash") return toolName;
  const details = extractToolResultDetails(options.result);
  if (details) {
    if (details.hostBash === true) return "Host Bash";
    if (details.sandboxBlocked === true) return "Sandbox blocked";
    if (details.sandboxApplied === true) return "Sandbox";
    if (typeof details.sandboxWarning === "string" && details.sandboxWarning.includes("host bash fallback")) return "Host Bash";
    if (typeof details.sandboxWarning === "string" && details.sandboxWarning) return "Sandbox disabled";
    if (details.sandboxApplied === false) return toolName;
  }
  return bashLabelForTarget(options.executionTarget);
}
