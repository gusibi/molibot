import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { getBuiltinAdapter, listBuiltinAdapters } from "./src/registry.ts";
import { installProviderRuntime, resolveAdapter } from "./src/resolver.ts";
import { ExternalSubagentRuntime } from "./src/runtime.ts";

/**
 * Settings runtime actions for External Subagent plugin.
 * Executed in the isolated worker process fault domain.
 */

function configuredPathFor(adapter, input, ctx) {
  const fromInput = typeof input?.customPath === "string" ? input.customPath.trim() : "";
  if (fromInput) return fromInput;
  const key = adapter.meta.configKeys.path;
  const fromConfig = typeof ctx?.config?.[key] === "string" ? ctx.config[key].trim() : "";
  return fromConfig || undefined;
}

export async function detectEnvironment(input, ctx) {
  const providerId = input?.provider;
  const runtimesDir = ctx.dataDir;

  if (providerId) {
    const adapter = getBuiltinAdapter(providerId);
    if (!adapter) {
      throw new Error(`Unknown provider: ${providerId}`);
    }
    const availability = await resolveAdapter(adapter, {
      customPath: configuredPathFor(adapter, input, ctx),
      runtimesDir,
      checkAuth: true
    });
    return {
      ...availability,
      provider: adapter.meta.id,
      meta: adapter.meta
    };
  }

  const results = {};
  for (const adapter of listBuiltinAdapters()) {
    const availability = await resolveAdapter(adapter, {
      customPath: configuredPathFor(adapter, input, ctx),
      runtimesDir,
      checkAuth: true
    });
    results[adapter.meta.id] = {
      ...availability,
      provider: adapter.meta.id,
      meta: adapter.meta
    };
  }
  return results;
}

export async function installProvider(input, ctx) {
  const providerId = input?.provider;
  const adapter = providerId ? getBuiltinAdapter(providerId) : undefined;
  if (!adapter) {
    throw new Error(`Unknown provider: ${providerId}`);
  }
  if (!adapter.meta.npmPackage) {
    return {
      success: false,
      error: `${adapter.meta.label} is distributed as a native CLI. Install via: ${adapter.meta.installHint?.posix ?? "official installer"}`
    };
  }

  return installProviderRuntime(
    providerId,
    ctx.dataDir,
    (msg) => {
      ctx.emitProgress({ message: msg });
    },
    adapter.meta.npmPackage.spec
  );
}

export async function testProvider(input, ctx) {
  const providerId = input?.provider;
  const adapter = providerId ? getBuiltinAdapter(providerId) : undefined;
  if (!adapter) {
    throw new Error(`Unknown provider: ${providerId}`);
  }

  const customPath = configuredPathFor(adapter, input, ctx);
  const runtime = new ExternalSubagentRuntime({
    runtimesDir: ctx.dataDir
  });

  const probeDir = mkdtempSync(join(os.tmpdir(), "molibot-subagent-test-"));
  const testTask = "This is a connectivity test. Do not read or write any files. Reply with exactly: OK";
  try {
    const result = await runtime.run(providerId, {
      task: testTask,
      cwd: probeDir,
      timeoutMs: 60_000,
      permissionMode: "auto",
      customPath
    });

    const success = result.stopReason === "completed" && result.output.trim().length > 0;
    return {
      success,
      output: result.output.trim().slice(0, 500),
      error: success ? undefined : result.diagnostic || `Test ended with status: ${result.stopReason}`,
      durationMs: result.durationMs
    };
  } finally {
    try {
      rmSync(probeDir, { recursive: true, force: true });
    } catch {
      // Best effort cleanup
    }
  }
}
