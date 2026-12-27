import { Type } from "typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { momLog } from "$lib/server/agent/common/log.js";
import { defaultRuntimeSettings, type RuntimeSettings } from "$lib/server/settings/index.js";
import type { createDecisionModelProvider } from "$lib/server/agent/decision/adaptiveThinking.js";
import {
  searchTextCandidates,
  searchWithRouting,
  type SearchCandidateDescriptor
} from "./decisionSearch.js";

const mcpInvokeSchema = Type.Object({
  action: Type.Union([
    Type.Literal("search"),
    Type.Literal("listTools"),
    Type.Literal("call")
  ]),
  query: Type.Optional(Type.String({
    description: "Keywords describing the MCP tool to find when action=search."
  })),
  maxResults: Type.Optional(Type.Number({
    description: "Maximum number of search matches to return. Defaults to 5."
  })),
  serverId: Type.Optional(Type.String({
    description: "Loaded MCP server id, for example tdx."
  })),
  toolName: Type.Optional(Type.String({
    description: "MCP tool name. Use either the full local name like mcp__tdx__query, or the remote tool name with serverId."
  })),
  arguments: Type.Optional(Type.Unsafe<Record<string, unknown>>({
    type: "object",
    additionalProperties: true,
    description: "Arguments to pass to the selected MCP tool."
  }))
});

function normalizeSegment(value: string): string {
  return value.trim().replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") || "tool";
}

function parseMcpToolName(name: string): { serverId?: string; remoteToolName?: string } {
  if (!name.startsWith("mcp__")) return {};
  const [, serverId, ...rest] = name.split("__");
  return {
    serverId,
    remoteToolName: rest.join("__") || undefined
  };
}

function describeMcpCandidate(tool: AgentTool<any>): SearchCandidateDescriptor {
  const parsed = parseMcpToolName(tool.name);
  const remoteName = parsed.remoteToolName ?? "";
  return {
    key: tool.name,
    label: tool.name,
    description: tool.description || tool.label || "MCP tool",
    aliases: [parsed.serverId ?? "", remoteName, tool.label ?? ""].filter(Boolean)
  };
}

function describeTool(tool: AgentTool<any>): string {
  const parsed = parseMcpToolName(tool.name);
  const remote = parsed.remoteToolName ? ` remote=${parsed.remoteToolName}` : "";
  const server = parsed.serverId ? ` server=${parsed.serverId}` : "";
  return [
    `- ${tool.name}${server}${remote}`,
    `  ${tool.description || tool.label || "MCP tool"}`,
    `  parameters: ${JSON.stringify(tool.parameters ?? { type: "object", additionalProperties: true })}`
  ].join("\n");
}

function findMcpTool(
  tools: AgentTool<any>[],
  serverId: string,
  toolName: string
): AgentTool<any> | null {
  const exact = tools.find((tool) => tool.name === toolName);
  if (exact) return exact;

  const normalizedServer = normalizeSegment(serverId);
  const normalizedTool = normalizeSegment(toolName);
  const matches = tools.filter((tool) => {
    const parsed = parseMcpToolName(tool.name);
    if (!parsed.serverId || parsed.serverId !== normalizedServer) return false;
    return parsed.remoteToolName === normalizedTool || tool.name === `mcp__${normalizedServer}__${normalizedTool}`;
  });
  if (matches.length === 1) return matches[0] ?? null;
  return null;
}

export function createMcpInvokeTool(options: {
  getLoadedMcpTools: () => AgentTool<any>[];
  getSettings?: () => RuntimeSettings;
  /** Test seam; production resolves the configured decision adapter. */
  createProvider?: typeof createDecisionModelProvider;
}): AgentTool<typeof mcpInvokeSchema> {
  return {
    name: "mcpInvoke",
    label: "mcpInvoke",
    description: [
      "Search, list, and invoke tools from MCP servers already loaded with loadMcp.",
      "Use action=search with query keywords to find a tool by capability, or action=listTools after loadMcp(action=load) to see all available MCP tool names.",
      "Use action=call with serverId, toolName, and arguments to call a loaded MCP tool."
    ].join("\n"),
    parameters: mcpInvokeSchema,
    executionMode: "sequential",
    execute: async (toolCallId, params, signal) => {
      const action = String(params.action ?? "listTools").trim();
      const tools = options.getLoadedMcpTools().filter((tool) => tool.name.startsWith("mcp__"));

      if (action === "search") {
        const query = String(params.query ?? "").trim();
        if (!query) {
          throw new Error("query is required for mcpInvoke action=search.");
        }
        const maxResults = Math.max(1, Math.min(10, Number(params.maxResults ?? 5) || 5));
        const settings = options.getSettings?.() ?? defaultRuntimeSettings;
        momLog("runner", "mcp_search_start", {
          chatId: toolCallId,
          query,
          maxResults,
          localEnabled: settings.searchRouting.mcp.localEnabled,
          decisionEnabled: settings.searchRouting.mcp.decisionEnabled,
          loadedToolCount: tools.length
        });
        const routed = await searchWithRouting({
          target: "mcp",
          intent: query,
          candidates: tools,
          describe: describeMcpCandidate,
          localSearch: (searchQuery) => searchTextCandidates(searchQuery, tools, describeMcpCandidate),
          maxResults,
          settings,
          signal,
          createProvider: options.createProvider,
          localWinnerMinScore: 70
        });
        if (routed.decision.attempted) {
          momLog("runner", "mcp_search_decision_result", {
            chatId: toolCallId,
            query,
            decisionModelId: routed.decision.modelId,
            matched: Boolean(routed.decision.match),
            match: routed.decision.match ? routed.decision.match.item.name : null,
            diagnostics: routed.decision.diagnostics
          });
        }
        const matches = routed.matches.map((match) => {
          const parsed = parseMcpToolName(match.item.name);
          return {
            tool: match.item,
            name: match.item.name,
            serverId: parsed.serverId,
            remoteToolName: parsed.remoteToolName,
            description: match.item.description || match.item.label || "MCP tool",
            score: match.score,
            reasons: match.reasons
          };
        });
        momLog("runner", "mcp_search_end", {
          chatId: toolCallId,
          query,
          source: routed.source,
          matchedCount: matches.length,
          matches: matches.map((match) => ({
            name: match.name,
            score: match.score,
            reasons: match.reasons
          })),
          diagnostics: routed.diagnostics
        });

        if (tools.length === 0) {
          return {
            content: [{
              type: "text",
              text: "No MCP tools are currently loaded.\nCall loadMcp(action=\"load\", serverId=\"...\") first."
            }],
            details: {
              action,
              query,
              matches: [],
              loadedToolCount: 0,
              source: routed.source,
              diagnostics: routed.diagnostics
            }
          };
        }
        if (matches.length === 0) {
          const suffix = routed.diagnostics.length > 0
            ? `\nDiagnostics:\n${routed.diagnostics.map((row) => `- ${row}`).join("\n")}`
            : "";
          return {
            content: [{
              type: "text",
              text: `No MCP tool matched: ${query}\nLoaded MCP tools: ${tools.map((tool) => tool.name).join(", ")}${suffix}`
            }],
            details: {
              action,
              query,
              matches: [],
              loadedToolCount: tools.length,
              source: routed.source,
              diagnostics: routed.diagnostics
            }
          };
        }
        const lines = [
          `Matched MCP tools: ${matches.length}`,
          "",
          ...matches.map((match) => describeTool(match.tool)),
          ...(routed.diagnostics.length > 0
            ? ["", "Diagnostics:", ...routed.diagnostics.map((row) => `- ${row}`)]
            : []),
          "",
          "Call one with mcpInvoke(action=\"call\", serverId=\"...\", toolName=\"...\", arguments={...})."
        ];
        return {
          content: [{ type: "text", text: lines.join("\n") }],
          details: {
            action,
            query,
            matches: matches.map(({ tool: _tool, ...rest }) => rest),
            loadedToolCount: tools.length,
            source: routed.source,
            diagnostics: routed.diagnostics
          }
        };
      }

      if (action === "listTools") {
        const lines = tools.length > 0
          ? [
            `Loaded MCP tools: ${tools.length}`,
            "",
            ...tools.map(describeTool),
            "",
            "Call one with mcpInvoke(action=\"call\", serverId=\"...\", toolName=\"...\", arguments={...})."
          ]
          : [
            "No MCP tools are currently loaded.",
            "Call loadMcp(action=\"load\", serverId=\"...\") first."
          ];
        return {
          content: [{ type: "text", text: lines.join("\n") }],
          details: { action, loadedToolCount: tools.length }
        };
      }

      if (action !== "call") {
        throw new Error(`Unsupported mcpInvoke action: ${action}`);
      }

      const serverId = String(params.serverId ?? "").trim();
      const toolName = String(params.toolName ?? "").trim();
      if (!toolName) {
        throw new Error("toolName is required for mcpInvoke action=call.");
      }
      if (!serverId && !toolName.startsWith("mcp__")) {
        throw new Error("serverId is required when toolName is not a full mcp__... tool name.");
      }

      const tool = findMcpTool(tools, serverId, toolName);
      if (!tool) {
        const available = tools.map((item) => item.name).join(", ") || "(none)";
        throw new Error(`Loaded MCP tool not found: ${toolName}. Available MCP tools: ${available}`);
      }

      const input = params.arguments && typeof params.arguments === "object"
        ? params.arguments as Record<string, unknown>
        : {};
      const result = await tool.execute(`${toolCallId}:${tool.name}`, input, signal);
      return {
        content: result.content,
        details: {
          action,
          invokedToolName: tool.name,
          ...(result.details && typeof result.details === "object" ? result.details : {})
        }
      };
    }
  };
}
