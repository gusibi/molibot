import { spawn } from "node:child_process";
import { join, resolve } from "node:path";
import os from "node:os";
import { storagePaths } from "$lib/server/infra/db/storage.js";

export function resolvePath(p: string): string {
  const trimmed = p.trim();
  if (trimmed.startsWith("~/") || trimmed === "~") {
    return join(os.homedir(), trimmed.slice(1));
  }
  return resolve(trimmed);
}

export function getSandboxVenvDir(): string {
  const customVenv = process.env.MOLIBOT_VENV_DIR;
  if (customVenv) {
    return resolvePath(customVenv);
  }
  return join(getPythonToolingDir(), "venv");
}

/**
 * Root for Agent-installed tool dependencies.
 *
 * The default comes from `storagePaths.toolingDir` rather than being spelled
 * out here, so the bootstrap that creates the directory and the code that puts
 * it on the Agent's PATH can never drift apart. `MOLIBOT_TOOLING_DIR` remains
 * the documented override.
 */
export function getToolingDir(): string {
  const customTooling = process.env.MOLIBOT_TOOLING_DIR;
  return customTooling ? resolvePath(customTooling) : storagePaths.toolingDir;
}

export function getPythonToolingDir(): string {
  const customPythonTooling = process.env.MOLIBOT_PYTHON_TOOLING_DIR;
  if (customPythonTooling) {
    return resolvePath(customPythonTooling);
  }
  const customTooling = process.env.MOLIBOT_TOOLING_DIR;
  if (customTooling) {
    return join(resolvePath(customTooling), "python");
  }
  return storagePaths.toolingPythonDir;
}

export function wrapCommandWithVenv(command: string): string {
  const pythonToolingDir = getPythonToolingDir();
  const venvDir = getSandboxVenvDir();
  const venvBin = process.platform === "win32" ? join(venvDir, "Scripts") : join(venvDir, "bin");
  const venvPython = process.platform === "win32" ? join(venvBin, "python.exe") : join(venvBin, "python");
  const pipCacheDir = join(pythonToolingDir, "pip-cache");
  const uvCacheDir = join(pythonToolingDir, "uv-cache");
  const tmpDir = join(pythonToolingDir, "tmp");
  
  // Go isolation used to apply only when MOLIBOT_TOOLING_DIR was set, which
  // meant the default install let `go install` write into the owner's ~/go —
  // the one thing the tooling directory exists to prevent. It now follows the
  // same resolved root as Python.
  const toolingDir = getToolingDir();
  const goEnvLines = [
    `export GOPATH=${shellEscape(join(toolingDir, "go"))}`,
    `export GOCACHE=${shellEscape(join(toolingDir, "go-cache"))}`
  ];

  return [
    `mkdir -p ${shellEscape(venvDir)} ${shellEscape(pipCacheDir)} ${shellEscape(uvCacheDir)} ${shellEscape(tmpDir)}`,
    `if [ ! -f ${shellEscape(venvPython)} ]; then python3 -m venv ${shellEscape(venvDir)} 2>/dev/null || true; fi`,
    `export PATH=${shellEscape(venvBin)}:$PATH`,
    `export VIRTUAL_ENV=${shellEscape(venvDir)}`,
    `export PIP_CACHE_DIR=${shellEscape(pipCacheDir)}`,
    `export UV_CACHE_DIR=${shellEscape(uvCacheDir)}`,
    `export TMPDIR=${shellEscape(tmpDir)}`,
    `export TEMP=${shellEscape(tmpDir)}`,
    `export TMP=${shellEscape(tmpDir)}`,
    "export PYTHONNOUSERSITE=1",
    ...goEnvLines,
    command
  ].join("\n");
}

export interface ExecOptions {
  cwd: string;
  timeoutSeconds?: number;
  signal?: AbortSignal;
  env?: NodeJS.ProcessEnv;
  inheritProcessEnv?: boolean;
  onOutput?: (output: string) => void;
}

export interface ExecResult {
  stdout: string;
  stderr: string;
  code: number;
  /** The command was terminated by its own timeout; this is a known terminal outcome, not an unknown effect. */
  timedOut?: boolean;
  timeoutSeconds?: number;
}

/** Abort reason used by ToolRuntime's no-output ceiling, distinct from an owner Stop. */
export class ToolExecutionTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ToolExecutionTimeoutError";
  }
}

export function shellEscape(input: string): string {
  return `'${input.replace(/'/g, "'\\''")}'`;
}

export function stripAnsi(text: string): string {
  // ANSI escape sequence matcher (color/control codes)
  return text.replace(/\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g, "");
}

export function normalizeCommandOutput(text: string): string {
  if (!text) return "";
  return text
    .split("\n")
    .map((line) => {
      const normalized = line.replace(/\r+/g, "\r");
      const lastCarriage = normalized.lastIndexOf("\r");
      return lastCarriage >= 0 ? normalized.slice(lastCarriage + 1) : normalized;
    })
    .join("\n");
}

/** Bounded recent output, coalesced to avoid flooding the live transcript. */
export function commandOutputProgress(onOutput?: (output: string) => void, signal?: AbortSignal) {
  let progressTail = "";
  let dirty = false;
  let progressTimer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    if (progressTimer) clearTimeout(progressTimer);
    progressTimer = undefined;
    if (!signal?.aborted && dirty) onOutput?.(normalizeCommandOutput(stripAnsi(progressTail)));
    dirty = false;
  };
  const push = (chunk: string) => {
    if (!onOutput) return;
    progressTail = (progressTail + chunk).slice(-4_000);
    dirty = true;
    if (!progressTimer) progressTimer = setTimeout(flush, 500);
  };
  return { push, flush, cancel: () => { if (progressTimer) clearTimeout(progressTimer); progressTimer = undefined; } };
}

export async function execCommand(command: string, opts: ExecOptions): Promise<ExecResult> {
  return new Promise((resolve, reject) => {
    if (opts.signal?.aborted) {
      const reason = opts.signal.reason;
      if (reason instanceof ToolExecutionTimeoutError) {
        resolve({ stdout: "", stderr: "", code: 124, timedOut: true, timeoutSeconds: opts.timeoutSeconds });
        return;
      }
      opts.signal.throwIfAborted();
    }
    const child = spawn("sh", ["-lc", command], {
      cwd: opts.cwd,
      env: opts.inheritProcessEnv === false ? { ...opts.env } : { ...process.env, ...opts.env },
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"]
    });

    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const progress = commandOutputProgress(opts.onOutput, opts.signal);

    const timer =
      opts.timeoutSeconds && opts.timeoutSeconds > 0
        ? setTimeout(() => {
            timedOut = true;
            try {
              if (process.platform === "win32") {
                child.kill("SIGKILL");
              } else if (child.pid) {
                process.kill(-child.pid, "SIGKILL");
              }
            } catch {
              try {
                child.kill("SIGKILL");
              } catch {
                // ignore
              }
            }
          }, opts.timeoutSeconds * 1000)
        : undefined;

    const onAbort = (): void => {
      try {
        if (process.platform === "win32") {
          child.kill("SIGKILL");
        } else if (child.pid) {
          process.kill(-child.pid, "SIGKILL");
        }
      } catch {
        try {
          child.kill("SIGKILL");
        } catch {
          // ignore
        }
      }
    };

    if (opts.signal) {
      if (opts.signal.aborted) {
        onAbort();
      } else {
        opts.signal.addEventListener("abort", onAbort, { once: true });
      }
    }

    child.stdout?.on("data", (chunk) => {
      stdout += chunk.toString();
      progress.push(chunk.toString());
      if (stdout.length > 10 * 1024 * 1024) stdout = stdout.slice(0, 10 * 1024 * 1024);
    });

    child.stderr?.on("data", (chunk) => {
      stderr += chunk.toString();
      progress.push(chunk.toString());
      if (stderr.length > 10 * 1024 * 1024) stderr = stderr.slice(0, 10 * 1024 * 1024);
    });

    child.on("close", (code) => {
      progress.flush();
      if (timer) clearTimeout(timer);
      if (opts.signal) opts.signal.removeEventListener("abort", onAbort);

      if (opts.signal?.aborted) {
        const reason = opts.signal.reason;
        if (reason instanceof ToolExecutionTimeoutError) {
          resolve({ stdout, stderr, code: 124, timedOut: true, timeoutSeconds: opts.timeoutSeconds });
          return;
        }
        try { opts.signal.throwIfAborted(); }
        catch (error) { reject(error); }
        return;
      }

      if (timedOut) {
        resolve({ stdout, stderr, code: 124, timedOut: true, timeoutSeconds: opts.timeoutSeconds });
        return;
      }

      resolve({ stdout, stderr, code: code ?? 0 });
    });

    child.on("error", (error) => {
      progress.cancel();
      if (timer) clearTimeout(timer);
      if (opts.signal) opts.signal.removeEventListener("abort", onAbort);
      reject(error);
    });
  });
}

import type { AgentTool } from "@earendil-works/pi-agent-core";
import type { ToolDefinition, ToolExecutionContext, ToolResult } from "$lib/server/agent/tools/toolTypes.js";
import type { BoundExecutionEnvironment } from "$lib/server/agent/exec/executionBackend.js";
import { promises as fsPromises } from "node:fs";

export function toolDefToAgentTool(
  def: ToolDefinition,
  cwd: string,
  env?: Record<string, string>,
  options?: { executionEnvironment?: BoundExecutionEnvironment; runId?: string; sessionId?: string }
): AgentTool<any> {
  return {
    name: def.id,
    label: def.name,
    description: def.description,
    parameters: def.inputSchema as any,
    execute: async (toolCallId, params, signal, onUpdate) => {
      const ctx: ToolExecutionContext = {
        runId: options?.runId ?? toolCallId,
        sessionId: options?.sessionId ?? "legacy-session",
        workspaceId: "legacy-workspace",
        actorId: "legacy-actor",
        toolCallId,
        onUpdate,
        signal,
        cwd,
        fs: {
          readText: async (p) => fsPromises.readFile(p, "utf8"),
          writeText: async (p, c) => fsPromises.writeFile(p, c, "utf8"),
          readBuffer: async (p) => fsPromises.readFile(p),
          stat: async (p) => {
            try {
              const info = await fsPromises.stat(p, { bigint: true });
              return { version: `${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}` };
            } catch {
              return undefined;
            }
          }
        },
        shell: {
          run: async (cmd, opts) => {
            const prepared = await ctx.shell.prepare?.(cmd, opts);
            if (prepared) return prepared.execute();
            return ctx.shell.run(cmd, opts);
          },
          prepare: async (cmd, opts) => {
            const request = {
              command: cmd,
              cwd: opts?.cwd ?? cwd,
              timeoutSeconds: opts?.timeoutMs ? opts.timeoutMs / 1000 : undefined,
              signal,
              onOutput: opts?.onOutput,
              env
            };
            const mapResult = (result: import("$lib/server/agent/exec/executionBackend.js").CommandExecutionResult) => ({
              exitCode: result.code,
              stdout: result.stdout,
              stderr: result.stderr,
              sandboxApplied: result.sandboxApplied,
              warning: result.warning,
              timedOut: result.timedOut,
              timeoutSeconds: result.timeoutSeconds
            });
            const executionEnvironment = options?.executionEnvironment;
            if (executionEnvironment) {
              // A bound execution environment (the shared backend boundary) owns
              // the run when supplied — sandbox participation and host execution
              // follow the attempt's effective policy instead of the host.
              // Metadata must survive: the bash handler reads sandboxApplied to
              // recognize sandbox denials and escalate into the Host Bash
              // approval flow, and warning feeds the result details.
              if (executionEnvironment.prepareCommand) {
                const prepared = await executionEnvironment.prepareCommand(request);
                return { execute: async () => mapResult(await prepared.execute()) };
              }
              return { execute: async () => mapResult(await executionEnvironment.execute(request)) };
            }
            return {
              execute: async () => {
                const res = await execCommand(cmd, {
                  cwd: request.cwd,
                  timeoutSeconds: request.timeoutSeconds,
                  env: env,
                  onOutput: opts?.onOutput,
                  signal
                });
                return {
                  exitCode: res.code,
                  stdout: res.stdout,
                  stderr: res.stderr,
                  timedOut: res.timedOut,
                  timeoutSeconds: res.timeoutSeconds
                };
              }
            };
          }
        },
        network: {
          fetch: async (url, init) => {
            const res = await fetch(url, init as any);
            return {
              status: res.status,
              statusText: res.statusText,
              ok: res.ok,
              headers: Object.fromEntries(res.headers.entries()),
              text: async () => res.text()
            };
          }
        },
        emit: () => {}
      };

      const prepared = await def.prepare?.(params, ctx);
      let result: ToolResult;
      if (prepared && "execute" in prepared) {
        try { result = await prepared.execute(ctx); }
        finally { prepared.cancel?.(); }
      } else result = prepared ?? await def.handler(params, ctx);
      if (!result.ok && result.metadata?.status !== "waiting_for_approval") {
        throw new Error(result.error || "Tool execution failed");
      }
      return {
        content: Array.isArray(result.content)
          ? result.content
          : [{ type: "text", text: String(result.content ?? result.error ?? "") }],
        details: result.details,
        metadata: result.metadata,
        terminate: result.terminate
      };
    }
  };
}
