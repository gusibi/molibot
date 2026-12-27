import { Type } from "typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import type { RuntimeSettings } from "$lib/server/settings/index.js";
import { effectiveMcpServers } from "$lib/server/settings/openConnector.js";
import type { McpServerStatus } from "$lib/server/agent/tools/mcp.js";

const loadMcpSchema = Type.Object({
  action: Type.Union([
    Type.Literal("list"),
    Type.Literal("load"),
    Type.Literal("unload"),
    Type.Literal("clear")
  ]),
  serverId: Type.Optional(Type.String())
});

function formatServerList(
  settings: RuntimeSettings,
  selectedIds: Set<string>
): string {
  const rows = effectiveMcpServers(settings);
  if (rows.length === 0) {
    return "No MCP servers configured in settings.";
  }
  const lines: string[] = [
    `Configured MCP servers: ${rows.length}`,
    ""
  ];
  for (const row of rows) {
    const selected = selectedIds.has(row.id) ? " (loaded)" : "";
    const enabled = row.enabled ? "enabled" : "disabled";
    lines.push(`- ${row.id}${selected}`);
    lines.push(`  - status: ${enabled}`);
    lines.push(`  - transport: ${row.transport}`);
  }
  return lines.join("\n");
}

export function createLoadMcpTool(options: {
  getSettings: () => RuntimeSettings;
  getSelectedServerIds: () => Set<string>;
  setSelectedServerIds: (next: Set<string>) => void;
  refreshLoadedMcpTools: () => Promise<{ statuses: McpServerStatus[]; toolCount: number }>;
}): AgentTool<typeof loadMcpSchema> {
  return {
    name: "loadMcp",
    label: "loadMcp",
    description: "List/load/unload MCP servers for this chat session. Use this when you need a specific MCP server. If server is missing or disabled, this tool throws a clear error.",
    parameters: loadMcpSchema,
    execute: async (_toolCallId, params) => {
      const settings = options.getSettings();
      const action = String(params.action ?? "list").trim().toLowerCase();

      if (action === "list") {
        return {
          content: [{ type: "text", text: formatServerList(settings, options.getSelectedServerIds()) }],
          details: undefined
        };
      }

      if (action === "clear") {
        options.setSelectedServerIds(new Set<string>());
        const refreshed = await options.refreshLoadedMcpTools();
        const connectedCount = refreshed.statuses.filter((status) => status.state === "connected").length;
        return {
          content: [{
            type: "text",
            text: `Cleared loaded MCP servers.\nLoaded servers: ${connectedCount}\nLoaded MCP tools: ${refreshed.toolCount}`
          }],
          details: {
            action,
            loadedServerCount: connectedCount,
            loadedToolCount: refreshed.toolCount
          }
        };
      }

      const serverId = String(params.serverId ?? "").trim();
      if (!serverId) {
        throw new Error("serverId is required for action=load/unload");
      }

      const configured = effectiveMcpServers(settings).find((server) => server.id === serverId);
      if (!configured) {
        throw new Error(`MCP server not found: ${serverId}`);
      }
      if (!configured.enabled) {
        throw new Error(`MCP server is disabled: ${serverId}. Enable it in /settings/mcp first.`);
      }

      const next = new Set(options.getSelectedServerIds());
      if (action === "load") {
        next.add(serverId);
      } else if (action === "unload") {
        next.delete(serverId);
      } else {
        throw new Error(`Unsupported action: ${action}`);
      }

      options.setSelectedServerIds(next);
      const refreshed = await options.refreshLoadedMcpTools();
      const connectedCount = refreshed.statuses.filter((status) => status.state === "connected").length;
      const targetStatus = refreshed.statuses.find((status) => status.serverId === serverId);
      if (action === "load" && targetStatus?.state !== "connected") {
        throw new Error([
          `MCP server could not be connected: ${serverId}.`,
          targetStatus?.lastError || `Connection state: ${targetStatus?.state ?? "unknown"}. Use Reconnect in Settings or call loadMcp(action=\"load\") again.`
        ].join(" "));
      }
      return {
        content: [{
          type: "text",
          text: [
            `${action === "load" ? "Loaded" : "Unloaded"} MCP server: ${serverId}`,
            `Loaded servers: ${connectedCount}`,
            `Loaded MCP tools: ${refreshed.toolCount}`,
            action === "load" && refreshed.toolCount > 0
              ? "Next, call mcpInvoke(action=\"search\", query=\"...\") to find a tool by capability, or mcpInvoke(action=\"listTools\") to inspect all available MCP tools, then mcpInvoke(action=\"call\", ...) to invoke one."
              : undefined
          ].filter(Boolean).join("\n")
        }],
        details: {
          action,
          serverId,
          loadedServerCount: connectedCount,
          loadedToolCount: refreshed.toolCount
        }
      };
    }
  };
}
