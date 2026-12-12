import { existsSync, statSync } from "node:fs";
import { buildProviderEnv } from "./environment.js";
import { spawnManagedProcess, type ManagedProcessHandle } from "./managedProcess.js";
import { getAugmentedPath, resolveAdapter } from "./resolver.js";
import type {
  ExternalSubagentCliAdapter,
  ExternalSubagentProvider,
  ExternalSubagentRequest,
  ExternalSubagentResult,
  ExternalSubagentStopReason,
  ProviderAvailability
} from "./types.js";

// eslint-disable-next-line no-control-regex
const ANSI_ESCAPE_PATTERN = /\u001b(?:\[[0-9;?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)|[@-Z\\-_])/g;

/** Removes ANSI terminal control sequences from CLI output. */
export function stripAnsi(text: string): string {
  return text.replace(ANSI_ESCAPE_PATTERN, "");
}

/**
 * Shared execution shell for any CLI-backed external subagent adapter.
 *
 * Centralizes validation, env scrubbing, PATH augmentation, stdin EOF safety,
 * stdout/stderr separation, tolerant line streaming, abort/process-group cleanup,
 * and normalized result reporting so adding a new engine only requires implementing
 * `ExternalSubagentCliAdapter`.
 */
export class BaseCliSubagentProvider implements ExternalSubagentProvider {
  readonly id: string;
  readonly meta: ExternalSubagentCliAdapter["meta"];

  constructor(
    readonly adapter: ExternalSubagentCliAdapter,
    private readonly options?: {
      runtimesDir?: string;
      disposeGraceMs?: number;
    }
  ) {
    this.id = adapter.meta.id;
    this.meta = adapter.meta;
  }

  async isAvailable(options?: {
    customPath?: string;
    checkAuth?: boolean;
  }): Promise<ProviderAvailability> {
    return resolveAdapter(this.adapter, {
      customPath: options?.customPath,
      runtimesDir: this.options?.runtimesDir,
      checkAuth: options?.checkAuth
    });
  }

  async run(request: ExternalSubagentRequest): Promise<ExternalSubagentResult> {
    const startTime = Date.now();
    const label = this.adapter.meta.label;

    if (!request.task || request.task.trim().length === 0) {
      throw new Error(`${label} subagent: task must be a non-empty string`);
    }

    if (!request.cwd || !existsSync(request.cwd) || !statSync(request.cwd).isDirectory()) {
      throw new Error(`${label} subagent: cwd must be an existing directory (${request.cwd})`);
    }

    if (request.signal?.aborted) {
      return {
        provider: this.id,
        output: "",
        stopReason: "aborted",
        diagnostic: `${label} run aborted before startup`,
        durationMs: 0
      };
    }

    const availability = await resolveAdapter(this.adapter, {
      customPath: request.customPath,
      runtimesDir: this.options?.runtimesDir,
      probeVersion: false,
      checkAuth: false
    });

    if (!availability.available || !availability.executablePath) {
      return {
        provider: this.id,
        output: "",
        stopReason: "not_installed",
        diagnostic: availability.error || `${label} executable not found`,
        durationMs: Date.now() - startTime
      };
    }

    const spec = this.adapter.buildInvocation(request, availability);
    const extraDirs = this.adapter.getExtraSearchPaths?.(process.platform) ?? [];
    const env = buildProviderEnv(
      this.id,
      {
        PATH: getAugmentedPath(extraDirs),
        ...(spec.env ?? {}),
        ...(request.env ?? {})
      },
      {
        envAllowlist: this.adapter.meta.envAllowlist,
        envBlocklist: this.adapter.meta.envBlocklist
      }
    );

    let child: ManagedProcessHandle;
    try {
      child = spawnManagedProcess({
        argv: spec.argv,
        cwd: spec.cwd,
        env,
        stdio: {
          stdin: spec.stdinText !== undefined ? "pipe" : "ignore",
          stdout: "pipe",
          stderr: "pipe"
        },
        graceMs: this.options?.disposeGraceMs,
        signal: request.signal
      });
    } catch (err: unknown) {
      spec.cleanup?.();
      return {
        provider: this.id,
        output: "",
        stopReason: request.signal?.aborted ? "aborted" : "error",
        diagnostic: `Failed to spawn ${label} process: ${err instanceof Error ? err.message : String(err)}`,
        durationMs: Date.now() - startTime
      };
    }

    if (spec.stdinText !== undefined && child.stdin) {
      try {
        child.stdin.write(spec.stdinText);
        child.stdin.end();
      } catch {
        // Process may have exited early; handled by child.done
      }
    }

    let stdoutRaw = "";
    let stderrRaw = "";
    let lineBuffer = "";
    let lastOutput = "";
    const streamedChunks: string[] = [];
    let streamError: string | undefined;

    const processLine = (rawLine: string): void => {
      if (!spec.parseLine) return;
      const line = stripAnsi(rawLine).trim();
      if (!line) return;
      try {
        const parsed = spec.parseLine(line);
        if (!parsed) return;
        if (parsed.progress) {
          request.onProgress?.({
            provider: this.id,
            stage: "running",
            message: parsed.progress
          });
        }
        if (parsed.outputChunk) {
          streamedChunks.push(parsed.outputChunk);
        }
        if (parsed.finalOutput !== undefined) {
          lastOutput = parsed.finalOutput;
        }
        if (parsed.error) {
          streamError = streamError ? `${streamError}\n${parsed.error}` : parsed.error;
        }
      } catch {
        // Tolerate non-structured or noisy lines on stdout
      }
    };

    child.stdout?.on("data", (chunk: Buffer) => {
      const text = chunk.toString("utf8");
      stdoutRaw += text;
      if (spec.parseLine) {
        lineBuffer += text;
        let idx = lineBuffer.indexOf("\n");
        while (idx !== -1) {
          const line = lineBuffer.slice(0, idx);
          lineBuffer = lineBuffer.slice(idx + 1);
          processLine(line);
          idx = lineBuffer.indexOf("\n");
        }
      }
    });

    child.stderr?.on("data", (chunk: Buffer) => {
      stderrRaw += chunk.toString("utf8");
    });

    try {
      const outcome = await child.done;
      if (lineBuffer.trim()) {
        processLine(lineBuffer);
      }

      if (request.signal?.aborted) {
        return {
          provider: this.id,
          output: stripAnsi(lastOutput || streamedChunks.join("")).trim(),
          stopReason: "aborted",
          diagnostic: `${label} run was cancelled`,
          durationMs: Date.now() - startTime
        };
      }

      const cleanStdout = stripAnsi(stdoutRaw).trim();
      const cleanStderr = stripAnsi(stderrRaw).trim();
      const effectiveLastOutput = stripAnsi(lastOutput || streamedChunks.join("")).trim();

      const parsedFinal = spec.parseFinal
        ? spec.parseFinal({
            stdout: cleanStdout,
            stderr: cleanStderr,
            exitCode: outcome.exitCode,
            lastOutput: effectiveLastOutput,
            streamError
          })
        : {
            output: effectiveLastOutput || cleanStdout,
            diagnostic:
              outcome.exitCode !== 0
                ? `${label} exited with code ${outcome.exitCode}${cleanStderr ? `: ${cleanStderr.slice(0, 400)}` : ""}`
                : streamError,
            ok: outcome.exitCode === 0 && !streamError
          };

      const succeeded = parsedFinal.ok ?? outcome.exitCode === 0;
      const stopReason: ExternalSubagentStopReason = succeeded ? "completed" : "error";

      return {
        provider: this.id,
        output: parsedFinal.output.trim(),
        stopReason,
        diagnostic: parsedFinal.diagnostic,
        durationMs: Date.now() - startTime
      };
    } catch (err: unknown) {
      if (request.signal?.aborted) {
        return {
          provider: this.id,
          output: stripAnsi(lastOutput || streamedChunks.join("")).trim(),
          stopReason: "aborted",
          diagnostic: `${label} run was cancelled`,
          durationMs: Date.now() - startTime
        };
      }
      return {
        provider: this.id,
        output: "",
        stopReason: "error",
        diagnostic: `${label} execution error: ${err instanceof Error ? err.message : String(err)}`,
        durationMs: Date.now() - startTime
      };
    } finally {
      try {
        spec.cleanup?.();
      } catch {
        // Best-effort temp artifact cleanup
      }
      child.terminate();
      try {
        await child.waitForExit();
      } catch {
        // ignore
      }
    }
  }
}
