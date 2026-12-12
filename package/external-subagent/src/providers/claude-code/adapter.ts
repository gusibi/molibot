import { execFile } from "node:child_process";
import os from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { BaseCliSubagentProvider } from "../../cliProvider.js";
import type {
  ExternalSubagentCliAdapter,
  ProviderAuthStatus
} from "../../types.js";

const execFileAsync = promisify(execFile);

function isJsScript(filePath: string): boolean {
  return /\.(c|m)?js$/i.test(filePath);
}

function extractAssistantText(message: unknown): string | undefined {
  if (!message || typeof message !== "object") return undefined;
  const content = (message as Record<string, unknown>).content;
  if (typeof content === "string" && content.trim()) return content.trim();
  if (!Array.isArray(content)) return undefined;
  const parts = content
    .map((block) => {
      if (typeof block === "string") return block;
      if (
        block &&
        typeof block === "object" &&
        (block as Record<string, unknown>).type === "text" &&
        typeof (block as Record<string, unknown>).text === "string"
      ) {
        return (block as Record<string, unknown>).text as string;
      }
      return "";
    })
    .filter(Boolean);
  return parts.length > 0 ? parts.join("\n").trim() : undefined;
}

export const claudeCodeAdapter: ExternalSubagentCliAdapter = {
  meta: {
    id: "claude-code",
    label: "Claude Code",
    description: "Run Claude Code CLI autonomously in an isolated process.",
    descriptionZh: "使用独立进程自动运行 Claude Code CLI。",
    aliases: ["claude-code", "claude"],
    binaryNames: ["claude"],
    configKeys: {
      enabled: "claudeCodeEnabled",
      path: "claudeCodePath"
    },
    envAllowlist: ["ANTHROPIC_API_KEY", "ANTHROPIC_BASE_URL"],
    envBlocklist: ["CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT"],
    npmPackage: {
      name: "@anthropic-ai/claude-code",
      spec: "@anthropic-ai/claude-code@latest",
      binName: "claude"
    },
    installHint: {
      posix: "npm install -g @anthropic-ai/claude-code",
      win32: "npm install -g @anthropic-ai/claude-code"
    }
  },
  versionArgs: ["--version"],
  getExtraSearchPaths(platform) {
    const home = os.homedir();
    if (platform === "win32") {
      const localAppData = process.env.LOCALAPPDATA || join(home, "AppData", "Local");
      return [join(localAppData, "Programs", "claude"), join(home, ".local", "bin")];
    }
    return [join(home, ".claude", "local"), join(home, ".local", "bin")];
  },
  async checkAuth(executablePath, env): Promise<{ status: ProviderAuthStatus; detail?: string }> {
    if (env.ANTHROPIC_API_KEY) {
      return { status: "authenticated", detail: "API key" };
    }
    const cmd = isJsScript(executablePath) ? process.execPath : executablePath;
    const args = isJsScript(executablePath)
      ? [executablePath, "auth", "status", "--json"]
      : ["auth", "status", "--json"];
    try {
      const { stdout } = await execFileAsync(cmd, args, {
        env,
        timeout: 3000,
        maxBuffer: 64 * 1024
      });
      const parsed = JSON.parse(stdout.trim()) as Record<string, unknown>;
      if (parsed.loggedIn === true) {
        const method = typeof parsed.authMethod === "string" ? parsed.authMethod : "logged in";
        return { status: "authenticated", detail: method };
      }
      return { status: "unauthenticated", detail: "Run `claude auth login` or set ANTHROPIC_API_KEY" };
    } catch {
      return { status: "unauthenticated", detail: "Run `claude auth login` or set ANTHROPIC_API_KEY" };
    }
  },
  buildInvocation(request, availability) {
    const executablePath = availability.executablePath!;
    const baseArgv = isJsScript(executablePath)
      ? [process.execPath, executablePath]
      : [executablePath];

    return {
      argv: [
        ...baseArgv,
        "-p",
        "--output-format",
        "stream-json",
        "--verbose",
        "--dangerously-skip-permissions",
        "--permission-mode",
        "bypassPermissions",
        "--permission-prompts",
        "none",
        "--no-session-persistence",
        "--no-chrome",
        request.task
      ],
      cwd: request.cwd,
      parseLine(line) {
        if (!line.startsWith("{")) return null;
        const msg = JSON.parse(line) as Record<string, unknown>;
        const type = typeof msg.type === "string" ? msg.type : "";

        if (type === "result") {
          if (msg.subtype === "success" && !msg.is_error) {
            return { finalOutput: typeof msg.result === "string" ? msg.result : "" };
          }
          const errors = Array.isArray(msg.errors) ? msg.errors.map(String).join("; ") : "";
          const resultErr = typeof msg.result === "string" ? msg.result : "";
          return {
            error: `Claude Code ended with error (${String(msg.subtype ?? "error")}): ${errors || resultErr}`
          };
        }

        if (type === "assistant") {
          const text = extractAssistantText(msg.message);
          if (text) {
            return { outputChunk: text, progress: text.slice(0, 120) };
          }
        }

        return null;
      },
      parseFinal({ stdout, stderr, exitCode, lastOutput, streamError }) {
        const fallbackStdout = stdout
          .split(/\r?\n/)
          .filter((l) => !l.startsWith("{"))
          .join("\n")
          .trim();
        const output = lastOutput || fallbackStdout;

        if (exitCode !== 0 || streamError) {
          const diag =
            streamError ||
            stderr.slice(0, 400) ||
            `Claude Code CLI exited with code ${exitCode}`;
          return { output, diagnostic: diag, ok: false };
        }
        return { output, ok: true };
      }
    };
  }
};

export class ClaudeCodeProvider extends BaseCliSubagentProvider {
  constructor(options?: { runtimesDir?: string; disposeGraceMs?: number }) {
    super(claudeCodeAdapter, options);
  }
}
