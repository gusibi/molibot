import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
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

function extractCodexMessageText(item: Record<string, unknown>): string | undefined {
  if (typeof item.text === "string" && item.text.trim()) {
    return item.text.trim();
  }
  if (typeof item.message === "string" && item.message.trim()) {
    return item.message.trim();
  }
  if (Array.isArray(item.content)) {
    const text = item.content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && typeof (part as Record<string, unknown>).text === "string") {
          return (part as Record<string, unknown>).text as string;
        }
        return "";
      })
      .filter(Boolean)
      .join("\n")
      .trim();
    if (text) return text;
  }
  return undefined;
}

export const codexAdapter: ExternalSubagentCliAdapter = {
  meta: {
    id: "codex",
    label: "OpenAI Codex",
    description: "Run OpenAI Codex CLI autonomously in an isolated process.",
    descriptionZh: "使用独立进程自动运行 OpenAI Codex CLI。",
    aliases: ["codex", "openai-codex"],
    binaryNames: ["codex"],
    configKeys: {
      enabled: "codexEnabled",
      path: "codexPath"
    },
    envAllowlist: ["OPENAI_API_KEY", "CODEX_API_KEY", "OPENAI_BASE_URL", "CODEX_HOME"],
    npmPackage: {
      name: "@openai/codex",
      spec: "@openai/codex@latest",
      binName: "codex"
    },
    installHint: {
      posix: "npm install -g @openai/codex",
      win32: "npm install -g @openai/codex"
    }
  },
  versionArgs: ["--version"],
  async checkAuth(executablePath, env): Promise<{ status: ProviderAuthStatus; detail?: string }> {
    if (env.OPENAI_API_KEY || env.CODEX_API_KEY) {
      return { status: "authenticated", detail: "API key" };
    }
    const cmd = isJsScript(executablePath) ? process.execPath : executablePath;
    const args = isJsScript(executablePath)
      ? [executablePath, "login", "status"]
      : ["login", "status"];
    try {
      const { stdout } = await execFileAsync(cmd, args, {
        env,
        timeout: 3000,
        maxBuffer: 64 * 1024
      });
      const firstLine = stdout.trim().split(/\r?\n/)[0]?.trim();
      return { status: "authenticated", detail: firstLine || "logged in" };
    } catch {
      return { status: "unauthenticated", detail: "Run `codex login` or set OPENAI_API_KEY" };
    }
  },
  buildInvocation(request, availability) {
    const executablePath = availability.executablePath!;
    const tmpDir = mkdtempSync(join(os.tmpdir(), "molibot-codex-"));
    const lastMessageFile = join(tmpDir, "last-message.txt");

    const baseArgv = isJsScript(executablePath)
      ? [process.execPath, executablePath]
      : [executablePath];

    return {
      argv: [
        ...baseArgv,
        "exec",
        "--json",
        "--color",
        "never",
        "--ephemeral",
        "--skip-git-repo-check",
        "--dangerously-bypass-approvals-and-sandbox",
        "-C",
        request.cwd,
        "-o",
        lastMessageFile,
        request.task
      ],
      cwd: request.cwd,
      parseLine(line) {
        if (!line.startsWith("{")) return null;
        const event = JSON.parse(line) as Record<string, unknown>;
        const type = typeof event.type === "string" ? event.type : "";

        if (type === "item.completed" && event.item && typeof event.item === "object") {
          const item = event.item as Record<string, unknown>;
          const itemType = typeof item.type === "string" ? item.type : "";
          if (itemType === "agent_message" || itemType === "agentMessage" || itemType === "assistant") {
            const text = extractCodexMessageText(item);
            if (text) return { finalOutput: text };
          }
          if (itemType === "command_execution" && typeof item.command === "string") {
            return { progress: `Ran command: ${item.command.slice(0, 80)}` };
          }
        }

        if (type === "turn.failed" || type === "error") {
          const errObj = event.error as Record<string, unknown> | string | undefined;
          const msg =
            typeof errObj === "string"
              ? errObj
              : typeof errObj?.message === "string"
                ? errObj.message
                : typeof event.message === "string"
                  ? event.message
                  : "Codex turn failed";
          return { error: msg };
        }

        if (type === "turn.started") {
          return { progress: "Codex started turn" };
        }
        return null;
      },
      parseFinal({ stdout, stderr, exitCode, lastOutput, streamError }) {
        let fileOutput = "";
        if (existsSync(lastMessageFile)) {
          try {
            fileOutput = readFileSync(lastMessageFile, "utf8").trim();
          } catch {
            // Fall back to streamed output
          }
        }
        const cleanedStdout = stdout
          .split(/\r?\n/)
          .filter((l) => !l.startsWith("{") && !l.startsWith("WARNING: proceeding, even though we could not create PATH aliases"))
          .join("\n")
          .trim();

        const output = fileOutput || lastOutput || cleanedStdout;
        if (exitCode !== 0 || streamError) {
          const diag =
            streamError ||
            stderr.slice(0, 400) ||
            `Codex CLI exited with code ${exitCode}`;
          return { output, diagnostic: diag, ok: false };
        }
        return { output, ok: true };
      },
      cleanup() {
        try {
          rmSync(tmpDir, { recursive: true, force: true });
        } catch {
          // Best effort cleanup
        }
      }
    };
  }
};

export class CodexProvider extends BaseCliSubagentProvider {
  constructor(options?: { runtimesDir?: string; disposeGraceMs?: number }) {
    super(codexAdapter, options);
  }
}
