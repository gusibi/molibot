import assert from "node:assert/strict";
import test from "node:test";
import { Type } from "@sinclair/typebox";
import { createMcpInvokeTool } from "$lib/server/agent/tools/mcpInvoke.js";
import { defaultRuntimeSettings } from "$lib/server/settings/defaults.js";
import type { RuntimeSettings } from "$lib/server/settings/schema.js";
import type { AgentTool } from "@earendil-works/pi-agent-core";

function createFakeMcpTool(calls: Array<Record<string, unknown>>): AgentTool<any> {
  return {
    name: "mcp__tdx__stock_volume_rank",
    label: "mcp:tdx/stock_volume_rank",
    description: "[MCP:tdx] Query top stocks by volume.",
    parameters: Type.Object({
      date: Type.String(),
      limit: Type.Optional(Type.Number())
    }),
    execute: async (_toolCallId, params) => {
      calls.push(params as Record<string, unknown>);
      return {
        content: [{ type: "text", text: "600000.SH volume=123" }],
        details: {
          serverId: "tdx",
          remoteToolName: "stock_volume_rank"
        }
      };
    }
  };
}

test("mcpInvoke lists loaded MCP tools", async () => {
  const calls: Array<Record<string, unknown>> = [];
  const tool = createMcpInvokeTool({
    getLoadedMcpTools: () => [createFakeMcpTool(calls)]
  });

  const result = await tool.execute("call-1", { action: "listTools" });
  const text = result.content.map((item: any) => String(item.text ?? "")).join("\n");

  assert.match(text, /Loaded MCP tools: 1/);
  assert.match(text, /mcp__tdx__stock_volume_rank/);
  assert.match(text, /mcpInvoke\(action="call"/);
});

test("mcpInvoke calls a loaded MCP tool by server and remote name", async () => {
  const calls: Array<Record<string, unknown>> = [];
  const tool = createMcpInvokeTool({
    getLoadedMcpTools: () => [createFakeMcpTool(calls)]
  });

  const result = await tool.execute("call-1", {
    action: "call",
    serverId: "tdx",
    toolName: "stock_volume_rank",
    arguments: {
      date: "2026-06-19",
      limit: 5
    }
  });
  const text = result.content.map((item: any) => String(item.text ?? "")).join("\n");

  assert.deepEqual(calls, [{ date: "2026-06-19", limit: 5 }]);
  assert.match(text, /600000\.SH/);
  assert.equal(result.details?.invokedToolName, "mcp__tdx__stock_volume_rank");
  assert.equal(result.details?.serverId, "tdx");
});

function mcpSearchSettings(localEnabled: boolean, decisionEnabled: boolean): RuntimeSettings {
  return {
    ...defaultRuntimeSettings,
    searchRouting: {
      ...defaultRuntimeSettings.searchRouting,
      mcp: { localEnabled, decisionEnabled }
    },
    adaptiveThinking: {
      ...defaultRuntimeSettings.adaptiveThinking,
      selectedDecisionModelId: "llm:main",
      decisionModels: [{
        id: "llm:main",
        name: "Main",
        provider: "llm",
        enabled: true,
        llmModelKey: "custom:test|m1",
        baseUrl: "",
        apiKey: "",
        modelId: "",
        accountId: "",
        apiToken: "",
        llmProvider: ""
      } as any]
    }
  } as RuntimeSettings;
}

test("mcpInvoke searches loaded MCP tools locally and returns parameters", async () => {
  const calls: Array<Record<string, unknown>> = [];
  const tool = createMcpInvokeTool({
    getLoadedMcpTools: () => [createFakeMcpTool(calls)],
    getSettings: () => mcpSearchSettings(true, false)
  });

  const result = await tool.execute("search-1", { action: "search", query: "volume rank" });
  const text = result.content.map((item: any) => String(item.text ?? "")).join("\n");
  assert.match(text, /Matched MCP tools: 1/);
  assert.match(text, /mcp__tdx__stock_volume_rank/);
  assert.match(text, /parameters:/);
  assert.equal(result.details?.source, "local");
  assert.equal(result.details?.matches?.[0]?.name, "mcp__tdx__stock_volume_rank");
  assert.equal(result.details?.matches?.[0]?.serverId, "tdx");

  await assert.rejects(tool.execute("search-2", { action: "search", query: "  " }), /query is required/);
});

test("mcpInvoke search uses the decision model only when enabled", async () => {
  const calls: Array<Record<string, unknown>> = [];
  let decideCalls = 0;
  const provider = async () => ({
    decide: async () => {
      decideCalls += 1;
      return { level: "s0", confidence: 0.92, provider: "fake" };
    }
  }) as any;

  const localOnly = createMcpInvokeTool({
    getLoadedMcpTools: () => [createFakeMcpTool(calls)],
    getSettings: () => mcpSearchSettings(true, false),
    createProvider: provider
  });
  const localResult = await localOnly.execute("search-local", { action: "search", query: "weather forecast" });
  assert.equal(decideCalls, 0);
  assert.equal(localResult.details?.source, "none");

  const localMisses = createMcpInvokeTool({
    getLoadedMcpTools: () => [createFakeMcpTool(calls)],
    getSettings: () => mcpSearchSettings(true, true),
    createProvider: provider
  });
  const decisionResult = await localMisses.execute("search-decision", { action: "search", query: "weather forecast" });
  assert.equal(decideCalls, 1);
  assert.equal(decisionResult.details?.source, "decision");
  assert.equal(decisionResult.details?.matches?.[0]?.name, "mcp__tdx__stock_volume_rank");
});
