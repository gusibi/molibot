import { existsSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { BaseCliSubagentProvider } from "../../cliProvider.js";
import type {
  ExternalSubagentCliAdapter,
  ProviderAuthStatus
} from "../../types.js";

function extractJsonText(value: unknown): string | undefined {
  if (typeof value === "string") {
    return value.trim() || undefined;
  }
  if (!value || typeof value !== "object") {
    return undefined;
  }
  const obj = value as Record<string, unknown>;
  for (const key of ["result", "response", "output", "text", "message", "final_answer"]) {
    if (typeof obj[key] === "string" && obj[key].trim()) {
      return obj[key].trim();
    }
  }
  if (Array.isArray(obj.content)) {
    const parts = obj.content
      .map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item === "object" && typeof (item as Record<string, unknown>).text === "string") {
          return (item as Record<string, unknown>).text as string;
        }
        return "";
      })
      .filter(Boolean);
    if (parts.length > 0) return parts.join("\n").trim();
  }
  return undefined;
}

function tryParseJsonOutput(stdout: string): { text?: string; error?: string } | null {
  const trimmed = stdout.trim();
  if (!trimmed) return null;

  const candidates = [trimmed];
  const lines = trimmed.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length > 1) {
    candidates.push(lines[lines.length - 1]!);
  }

  for (const candidate of candidates) {
    if (!candidate.startsWith("{") && !candidate.startsWith("[")) continue;
    try {
      const parsed = JSON.parse(candidate) as Record<string, unknown>;
      const isError = parsed.is_error === true || typeof parsed.error === "string";
      const error =
        typeof parsed.error === "string"
          ? parsed.error
          : isError && Array.isArray(parsed.errors)
            ? parsed.errors.map(String).join("; ")
            : undefined;
      return { text: extractJsonText(parsed), error };
    } catch {
      // Try next candidate
    }
  }
  return null;
}

export const antigravityAdapter: ExternalSubagentCliAdapter = {
  meta: {
    id: "antigravity",
    label: "Antigravity",
    description: "Run Google Antigravity CLI (agy) autonomously in an isolated process.",
    descriptionZh: "使用独立进程自动运行 Google Antigravity CLI (agy)。",
    aliases: ["antigravity", "agy"],
    binaryNames: ["agy"],
    configKeys: {
      enabled: "antigravityEnabled",
      path: "antigravityPath"
    },
    envAllowlist: [
      "GEMINI_API_KEY",
      "GOOGLE_API_KEY",
      "GOOGLE_CLOUD_PROJECT",
      "GOOGLE_APPLICATION_CREDENTIALS"
    ],
    installHint: {
      posix: "curl -fsSL https://antigravity.google/cli/install.sh | bash",
      win32: "irm https://antigravity.google/cli/install.ps1 | iex"
    }
  },
  versionArgs: ["--version"],
  getExtraSearchPaths(platform) {
    const home = os.homedir();
    if (platform === "win32") {
      const localAppData = process.env.LOCALAPPDATA || join(home, "AppData", "Local");
      return [join(home, ".local", "bin"), join(localAppData, "antigravity")];
    }
    return [join(home, ".local", "bin")];
  },
  async checkAuth(_executablePath, env): Promise<{ status: ProviderAuthStatus; detail?: string }> {
    if (env.GEMINI_API_KEY || env.GOOGLE_API_KEY) {
      return { status: "authenticated", detail: "API key" };
    }
    const home = os.homedir();
    const knownCredMarkers = [
      join(home, ".gemini", "antigravity-cli", "settings.json"),
      join(home, ".gemini", "oauth_creds.json"),
      join(home, ".gemini", "antigravity")
    ];
    if (knownCredMarkers.some((p) => existsSync(p))) {
      return { status: "authenticated", detail: "local session" };
    }
    return { status: "unknown" };
  },
  buildInvocation(request, availability) {
    const executablePath = availability.executablePath!;
    return {
      argv: [
        executablePath,
        "-p",
        "--output-format",
        "json",
        "--dangerously-skip-permissions",
        "--disable-slash-commands",
        request.task
      ],
      cwd: request.cwd,
      parseFinal({ stdout, stderr, exitCode }) {
        const parsed = tryParseJsonOutput(stdout);
        const output = parsed?.text ?? stdout;
        if (exitCode !== 0 || parsed?.error) {
          const detail =
            parsed?.error ||
            stderr.slice(0, 400) ||
            `Antigravity CLI exited with code ${exitCode}`;
          return {
            output,
            diagnostic: detail,
            ok: false
          };
        }
        return {
          output,
          ok: true
        };
      }
    };
  }
};

export class AntigravityProvider extends BaseCliSubagentProvider {
  constructor(options?: { runtimesDir?: string; disposeGraceMs?: number }) {
    super(antigravityAdapter, options);
  }
}
