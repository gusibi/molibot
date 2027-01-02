import assert from "node:assert/strict";
import test from "node:test";
import { bashProgressHint, resolvePlannedBashDisplayName, resolveToolDisplayName } from "$lib/server/agent/tools/toolDisplay.js";

test("resolveToolDisplayName marks sandboxed bash without changing other tools", () => {
  assert.equal(resolveToolDisplayName("read"), "read");
  assert.equal(resolveToolDisplayName("bash"), "bash");
  assert.equal(resolveToolDisplayName("bash", { executionTarget: "sandbox" }), "Sandbox");
  assert.equal(resolveToolDisplayName("bash", { executionTarget: "host" }), "bash");
  assert.equal(resolveToolDisplayName("bash", { result: { details: { sandboxApplied: true } } }), "Sandbox");
  assert.equal(resolveToolDisplayName("bash", { result: { details: { hostBash: true } } }), "Host Bash");
  assert.equal(resolveToolDisplayName("bash", { result: { details: { sandboxBlocked: true } } }), "Sandbox blocked");
  assert.equal(
    resolveToolDisplayName("bash", { result: { details: { sandboxApplied: false, sandboxWarning: "init failed" } } }),
    "Sandbox disabled"
  );
  assert.equal(
    resolveToolDisplayName("bash", { result: { details: { sandboxApplied: false, sandboxWarning: "session-approved host bash fallback" } } }),
    "Host Bash"
  );
});

test("resolvePlannedBashDisplayName prefers approved Host Bash over sandbox label", () => {
  const hostBashStore = {
    getApprovedEntry: (toolId: string) => toolId === "printf"
      ? { enabled: true }
      : null
  } as any;

  assert.equal(resolvePlannedBashDisplayName({
    command: "printf 'hello'",
    hostBashStore,
    executionTarget: "sandbox"
  }), "Host Bash");
  assert.equal(resolvePlannedBashDisplayName({
    command: "cat ./file.txt",
    hostBashStore,
    executionTarget: "sandbox"
  }), "Sandbox");
});

test("bashProgressHint describes common shell actions with a fixed public vocabulary", () => {
  assert.equal(bashProgressHint("corepack pnpm install"), "安装依赖");
  assert.equal(bashProgressHint("pnpm install && pnpm test"), "安装依赖");
  assert.equal(bashProgressHint("corepack pnpm --dir apps/desktop run test"), "运行测试");
  assert.equal(bashProgressHint("corepack pnpm exec tsx --test src/lib/server/x.test.ts"), "运行测试");
  assert.equal(bashProgressHint("pnpm build"), "构建项目");
  assert.equal(bashProgressHint("git status --short"), "查看代码改动");
  assert.equal(bashProgressHint("curl -sS http://127.0.0.1:3000/health"), "请求接口");
  assert.equal(bashProgressHint("rg --files src/lib/server/superMomo"), "搜索代码");
  assert.equal(bashProgressHint("cat package.json"), "读取文件内容");
  assert.equal(bashProgressHint("echo hello"), "");
  assert.doesNotMatch(bashProgressHint("curl -H 'Authorization: Bearer secret' https://x"), /Bearer|secret/i);
});
