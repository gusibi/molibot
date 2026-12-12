import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import test from "node:test";
import { resolveExternalProviderAlias } from "../src/registry.js";
import { compressOutput, ExternalSubagentRuntime } from "../src/runtime.js";
import type {
  ExternalSubagentCliAdapter,
  ExternalSubagentProvider,
  ExternalSubagentRequest,
  ExternalSubagentResult
} from "../src/types.js";

test("compressOutput compresses long output beyond maxChars", () => {
  const shortText = "hello world";
  assert.equal(compressOutput(shortText, 100), shortText);

  const longText = "A".repeat(100) + "B".repeat(100) + "C".repeat(100);
  const compressed = compressOutput(longText, 50, 20, 20);
  assert.ok(compressed.includes("characters omitted"));
  assert.ok(compressed.startsWith("A".repeat(20)));
  assert.ok(compressed.endsWith("C".repeat(20)));
});

test("resolveExternalProviderAlias resolves built-in provider IDs and aliases", () => {
  assert.equal(resolveExternalProviderAlias("antigravity"), "antigravity");
  assert.equal(resolveExternalProviderAlias("agy"), "antigravity");
  assert.equal(resolveExternalProviderAlias("AGY"), "antigravity");
  assert.equal(resolveExternalProviderAlias("codex"), "codex");
  assert.equal(resolveExternalProviderAlias("openai-codex"), "codex");
  assert.equal(resolveExternalProviderAlias("claude-code"), "claude-code");
  assert.equal(resolveExternalProviderAlias("claude"), "claude-code");
  assert.equal(resolveExternalProviderAlias("scout"), null);
});

test("ExternalSubagentRuntime registers antigravity, codex, and claude-code by default", () => {
  const runtime = new ExternalSubagentRuntime();
  const ids = runtime.listProviders().map((p) => p.id);
  assert.deepEqual(ids, ["antigravity", "codex", "claude-code"]);
});

test("ExternalSubagentRuntime supports registering a new custom CLI adapter with the shared execution layer", async () => {
  const tmpDir = mkdtempSync(join(os.tmpdir(), "molibot-custom-adapter-"));
  try {
    const fakeBin = join(tmpDir, "fake-deepseek.mjs");
    writeFileSync(
      fakeBin,
      `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args.includes("--version")) {
  console.log("deepseek-harness 0.9.1");
  process.exit(0);
}
console.log(JSON.stringify({ progress: "working" }));
console.log(JSON.stringify({ final: "Done: " + args[args.length - 1] }));
`,
      "utf8"
    );
    chmodSync(fakeBin, 0o755);

    const customAdapter: ExternalSubagentCliAdapter = {
      meta: {
        id: "deepseek-harness",
        label: "DeepSeek Harness",
        description: "Test custom CLI adapter",
        descriptionZh: "测试自定义 CLI 适配器",
        aliases: ["deepseek-harness"],
        binaryNames: ["deepseek-harness"],
        configKeys: { enabled: "deepseekEnabled", path: "deepseekPath" },
        envAllowlist: ["DEEPSEEK_API_KEY"]
      },
      buildInvocation(req, availability) {
        return {
          argv: [process.execPath, availability.executablePath!, "--auto", req.task],
          cwd: req.cwd,
          parseLine(line) {
            const parsed = JSON.parse(line);
            if (parsed.progress) return { progress: parsed.progress };
            if (parsed.final) return { finalOutput: parsed.final };
            return null;
          }
        };
      }
    };

    const runtime = new ExternalSubagentRuntime();
    runtime.registerAdapter(customAdapter);

    const avail = await runtime.isProviderAvailable("deepseek-harness", { customPath: fakeBin });
    assert.equal(avail.available, true);
    assert.equal(avail.version, "0.9.1");

    const progressEvents: string[] = [];
    const result = await runtime.run("deepseek-harness", {
      task: "hello harness",
      cwd: tmpDir,
      timeoutMs: 10_000,
      customPath: fakeBin,
      onProgress: (ev) => progressEvents.push(ev.message)
    });

    assert.equal(result.stopReason, "completed");
    assert.equal(result.output, "Done: hello harness");
    assert.deepEqual(progressEvents, ["working"]);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Antigravity, Codex, and Claude Code adapters parse CLI output and pass autonomous flags", async () => {
  const tmpDir = mkdtempSync(join(os.tmpdir(), "molibot-three-adapters-"));
  try {
    const fakeAgy = join(tmpDir, "fake-agy.mjs");
    writeFileSync(
      fakeAgy,
      `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args.includes("--version")) { console.log("1.4.12"); process.exit(0); }
if (!args.includes("-p") || !args.includes("--dangerously-skip-permissions") || !args.includes("--disable-slash-commands")) {
  console.error("missing flags: " + args.join(" "));
  process.exit(2);
}
console.log(JSON.stringify({ response: "AGY_OK: " + args[args.length - 1] }));
`,
      "utf8"
    );
    chmodSync(fakeAgy, 0o755);

    const fakeCodex = join(tmpDir, "fake-codex.mjs");
    writeFileSync(
      fakeCodex,
      `#!/usr/bin/env node
import { writeFileSync } from "node:fs";
const args = process.argv.slice(2);
if (args.includes("--version")) { console.log("codex-cli 0.167.0"); process.exit(0); }
if (args[0] !== "exec" || !args.includes("--dangerously-bypass-approvals-and-sandbox") || !args.includes("--skip-git-repo-check")) {
  console.error("missing flags: " + args.join(" "));
  process.exit(2);
}
const outIdx = args.indexOf("-o");
if (outIdx !== -1) writeFileSync(args[outIdx + 1], "CODEX_OK: " + args[args.length - 1], "utf8");
console.log("WARNING: proceeding, even though we could not create PATH aliases: File exists (os error 17)");
console.log(JSON.stringify({ type: "turn.started" }));
console.log(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "CODEX_STREAM" } }));
`,
      "utf8"
    );
    chmodSync(fakeCodex, 0o755);

    const fakeClaude = join(tmpDir, "fake-claude.mjs");
    writeFileSync(
      fakeClaude,
      `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args.includes("--version")) { console.log("2.1.326 (Claude Code)"); process.exit(0); }
if (!args.includes("-p") || !args.includes("--dangerously-skip-permissions") || !args.includes("--no-session-persistence")) {
  console.error("missing flags: " + args.join(" "));
  process.exit(2);
}
console.log(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "CLAUDE_OK: " + args[args.length - 1] }));
`,
      "utf8"
    );
    chmodSync(fakeClaude, 0o755);

    const runtime = new ExternalSubagentRuntime();

    const agyRes = await runtime.run("antigravity", {
      task: "research task",
      cwd: tmpDir,
      timeoutMs: 10_000,
      customPath: fakeAgy
    });
    assert.equal(agyRes.stopReason, "completed", agyRes.diagnostic);
    assert.equal(agyRes.output, "AGY_OK: research task");

    const codexRes = await runtime.run("codex", {
      task: "exec task",
      cwd: tmpDir,
      timeoutMs: 10_000,
      customPath: fakeCodex
    });
    assert.equal(codexRes.stopReason, "completed", codexRes.diagnostic);
    assert.equal(codexRes.output, "CODEX_OK: exec task");

    const claudeRes = await runtime.run("claude-code", {
      task: "review task",
      cwd: tmpDir,
      timeoutMs: 10_000,
      customPath: fakeClaude
    });
    assert.equal(claudeRes.stopReason, "completed", claudeRes.diagnostic);
    assert.equal(claudeRes.output, "CLAUDE_OK: review task");
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("ExternalSubagentRuntime handles timeouts properly", async () => {
  const runtime = new ExternalSubagentRuntime();

  const slowProvider: ExternalSubagentProvider = {
    id: "codex",
    isAvailable: async () => ({ available: true }),
    run: async (req: ExternalSubagentRequest): Promise<ExternalSubagentResult> => {
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          resolve({
            provider: "codex",
            output: "Finished too late",
            stopReason: "completed",
            durationMs: 500
          });
        }, 500);
        req.signal?.addEventListener("abort", () => {
          clearTimeout(timer);
          resolve({
            provider: "codex",
            output: "",
            stopReason: "aborted",
            durationMs: 50
          });
        });
      });
    }
  };

  runtime.registerProvider(slowProvider);

  const result = await runtime.run("codex", {
    task: "slow task",
    cwd: process.cwd(),
    timeoutMs: 100
  });

  assert.equal(result.stopReason, "timeout");
  assert.ok(result.diagnostic?.includes("timed out"));
});

test("ExternalSubagentRuntime handles parent cancellation properly", async () => {
  const runtime = new ExternalSubagentRuntime();
  const controller = new AbortController();

  const mockProvider: ExternalSubagentProvider = {
    id: "claude-code",
    isAvailable: async () => ({ available: true }),
    run: async (req: ExternalSubagentRequest): Promise<ExternalSubagentResult> => {
      return new Promise((resolve) => {
        req.signal?.addEventListener("abort", () => {
          resolve({
            provider: "claude-code",
            output: "",
            stopReason: "aborted",
            durationMs: 50
          });
        });
      });
    }
  };
  runtime.registerProvider(mockProvider);

  const runPromise = runtime.run("claude-code", {
    task: "cancel task",
    cwd: process.cwd(),
    timeoutMs: 5000,
    signal: controller.signal
  });

  setTimeout(() => {
    controller.abort(new Error("User stopped run"));
  }, 50);

  const result = await runPromise;
  assert.equal(result.stopReason, "aborted");
});
