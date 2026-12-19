import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { config } from "$lib/server/app/env.js";
import { getDurableExecutionStore } from "$lib/server/agent/durable/store.js";
import { getMcpToolsForRuntime } from "$lib/server/agent/tools/mcp.js";
import { PlanService } from "$lib/server/agent/plans/service.js";
import { submitTriggeredKanbanTask } from "$lib/server/app/kanbanTrigger.js";
import { getProjectStore } from "$lib/server/projects/store.js";
import type { PluginCapability } from "$lib/server/plugins/contract/types.js";
import type { SessionStore } from "$lib/server/sessions/store.js";
import type { McpServerConfig, RuntimeSettings } from "$lib/server/settings/schema.js";
import type { KanbanApprovalPolicy, PlanCriterionInput } from "$lib/server/agent/durable/types.js";

export interface PluginHostBridge {
  handleCall(method: string, params: unknown): Promise<unknown>;
}

export interface PluginHostBridgeOptions {
  pluginId: string;
  capabilities: ReadonlySet<PluginCapability>;
  settings: RuntimeSettings;
  sessions: SessionStore;
  plans?: PlanService;
  workspaceDir?: string;
  signal?: AbortSignal;
  listProjects?: () => Array<{ id: string; name: string }>;
  hasProject?: (projectId: string) => boolean;
  getExistingByExternalId?: (externalId: string) => { executionId: string } | null;
  loadMcpTools?: (servers: McpServerConfig[], workspaceDir: string) => Promise<AgentTool<any>[]>;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function scopeExternalId(pluginId: string, rawExternalId: string): string {
  const trimmed = rawExternalId.trim();
  if (!trimmed) throw new Error("externalId must be a non-empty string.");
  const prefix = `${pluginId}:`;
  return trimmed.startsWith(prefix) ? trimmed : `${prefix}${trimmed}`;
}

function normalizeSegment(value: string): string {
  return value.trim().replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") || "tool";
}

function parseRemoteToolName(toolName: string): string {
  if (!toolName.startsWith("mcp__")) return toolName;
  const parts = toolName.split("__");
  return parts.slice(2).join("__") || toolName;
}

function requireCapability(
  pluginId: string,
  capabilities: ReadonlySet<PluginCapability>,
  required: PluginCapability
): void {
  if (!capabilities.has(required)) {
    throw new Error(`Plugin "${pluginId}" does not declare the required "${required}" capability.`);
  }
}

function parseCompletionConditions(raw: unknown): PlanCriterionInput[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const items: PlanCriterionInput[] = [];
  for (const entry of raw) {
    if (!isPlainObject(entry)) continue;
    const description = typeof entry.description === "string" ? entry.description.trim() : "";
    if (!description) continue;
    items.push({ description });
  }
  return items.length > 0 ? items : undefined;
}

/**
 * Capability-gated RPC bridge exposed to isolated plugin worker processes as
 * `context.host`. Plugins never receive raw settings secrets, database handles,
 * or session stores directly.
 */
export function createPluginHostBridge(options: PluginHostBridgeOptions): PluginHostBridge {
  const { pluginId, capabilities, settings, sessions, plans, signal } = options;
  const workspaceDir = options.workspaceDir ?? resolve(config.dataDir);
  const listProjects = options.listProjects ?? (() => getProjectStore().list().map((p) => ({ id: p.id, name: p.name })));
  const hasProject = options.hasProject ?? ((id: string) => Boolean(getProjectStore().get(id)));
  const getExistingByExternalId = options.getExistingByExternalId
    ?? ((id: string) => getDurableExecutionStore().kanban.getTaskByExternalId(id));
  const loadMcpTools = options.loadMcpTools ?? ((servers, dir) => getMcpToolsForRuntime(servers, {
    workspaceDir: dir,
    allowInteractiveAuthorization: false
  }));

  function findEnabledMcpServer(serverId: string): McpServerConfig {
    const trimmed = serverId.trim();
    if (!trimmed) throw new Error("serverId is required.");
    const server = (settings.mcpServers ?? []).find((entry) => entry.enabled && entry.id === trimmed);
    if (!server) {
      throw new Error(`Enabled MCP server "${trimmed}" was not found.`);
    }
    return server;
  }

  return {
    async handleCall(method: string, params: unknown): Promise<unknown> {
      switch (method) {
        case "catalog.listProjects": {
          requireCapability(pluginId, capabilities, "catalog:read");
          return listProjects().map((project) => ({ id: project.id, name: project.name }));
        }

        case "catalog.listAgents": {
          requireCapability(pluginId, capabilities, "catalog:read");
          return (settings.agents ?? [])
            .filter((agent) => agent.enabled)
            .map((agent) => ({
              id: agent.id,
              name: agent.name || agent.id,
              ...(agent.description ? { description: agent.description } : {})
            }));
        }

        case "mcp.listServers": {
          requireCapability(pluginId, capabilities, "mcp:invoke");
          return (settings.mcpServers ?? [])
            .filter((server) => server.enabled)
            .map((server) => ({
              id: server.id,
              name: server.name || server.id,
              transport: server.transport
            }));
        }

        case "mcp.listTools": {
          requireCapability(pluginId, capabilities, "mcp:invoke");
          const input = isPlainObject(params) ? params : {};
          const serverId = typeof input.serverId === "string" ? input.serverId : "";
          const server = findEnabledMcpServer(serverId);
          const tools = await loadMcpTools([server], workspaceDir);
          return tools.map((tool) => ({
            name: tool.name,
            remoteName: parseRemoteToolName(tool.name),
            description: tool.description || tool.label || "",
            parameters: tool.parameters ?? { type: "object", additionalProperties: true }
          }));
        }

        case "mcp.call": {
          requireCapability(pluginId, capabilities, "mcp:invoke");
          const input = isPlainObject(params) ? params : {};
          const serverId = typeof input.serverId === "string" ? input.serverId : "";
          const toolName = typeof input.toolName === "string" ? input.toolName.trim() : "";
          const args = isPlainObject(input.arguments) ? input.arguments : {};
          if (!toolName) throw new Error("toolName is required.");

          const server = findEnabledMcpServer(serverId);
          const tools = await loadMcpTools([server], workspaceDir);
          const normalizedTarget = normalizeSegment(toolName);
          const matched = tools.find((tool) =>
            tool.name === toolName
            || parseRemoteToolName(tool.name) === toolName
            || normalizeSegment(parseRemoteToolName(tool.name)) === normalizedTarget
          );
          if (!matched) {
            const available = tools.map((tool) => parseRemoteToolName(tool.name)).join(", ") || "(none)";
            throw new Error(`MCP tool "${toolName}" was not found on server "${server.id}". Available: ${available}`);
          }
          return matched.execute(`plugin-${pluginId}-${randomUUID()}`, args, signal);
        }

        case "kanban.hasExternalId": {
          requireCapability(pluginId, capabilities, "kanban:submit");
          const input = isPlainObject(params) ? params : {};
          const rawExternalId = typeof input.externalId === "string" ? input.externalId : "";
          const scoped = scopeExternalId(pluginId, rawExternalId);
          return Boolean(getExistingByExternalId(scoped));
        }

        case "kanban.submit": {
          requireCapability(pluginId, capabilities, "kanban:submit");
          const input = isPlainObject(params) ? params : {};
          const title = typeof input.title === "string" ? input.title.trim() : "";
          const goal = typeof input.goal === "string" ? input.goal.trim() : "";
          const rawExternalId = typeof input.externalId === "string" ? input.externalId : "";
          if (!title) throw new Error("title is required.");
          if (!goal) throw new Error("goal is required.");
          const externalId = scopeExternalId(pluginId, rawExternalId);

          const projectId = typeof input.projectId === "string" ? input.projectId.trim() : "";
          const workDir = typeof input.workDir === "string" ? input.workDir.trim() : "";
          if (projectId && !hasProject(projectId)) {
            throw new Error(`Project "${projectId}" does not exist.`);
          }
          if (!projectId && !workDir) {
            throw new Error("Kanban task submission must specify projectId or workDir.");
          }

          const enabledAgents = new Set(
            (settings.agents ?? []).filter((agent) => agent.enabled).map((agent) => agent.id)
          );
          const requestedAgentId = typeof input.agentId === "string" ? input.agentId.trim() : "";
          const fallbackAgentId = settings.defaultAgentId?.trim() || Array.from(enabledAgents)[0] || "";
          const agentId = requestedAgentId || fallbackAgentId;
          if (!agentId || !enabledAgents.has(agentId)) {
            throw new Error(`Executor agent "${agentId || "(empty)"}" is missing or disabled.`);
          }

          const approvalPolicy: KanbanApprovalPolicy | undefined =
            input.approvalPolicy === "suspend" || input.approvalPolicy === "deny"
              ? input.approvalPolicy
              : "suspend";
          const sourceUrl = typeof input.sourceUrl === "string" && input.sourceUrl.trim()
            ? input.sourceUrl.trim()
            : undefined;
          const completionConditions = parseCompletionConditions(input.completionConditions);
          const budgetTokenLimit = typeof input.budgetTokenLimit === "number" && Number.isFinite(input.budgetTokenLimit)
            ? input.budgetTokenLimit
            : undefined;

          const result = submitTriggeredKanbanTask({
            ownerId: "owner",
            botId: "default",
            form: "single",
            title,
            goal,
            agentId,
            ...(projectId ? { projectId } : {}),
            ...(workDir ? { workDir } : {}),
            ...(completionConditions ? { completionConditions } : {}),
            ...(budgetTokenLimit !== undefined ? { budgetTokenLimit } : {}),
            approvalPolicy,
            humanAcceptance: input.humanAcceptance === true,
            autoStart: input.autoStart === true,
            sourceType: pluginId,
            externalId,
            ...(sourceUrl ? { sourceUrl } : {})
          }, {
            sessions,
            plans,
            hasProject,
            getExistingByExternalId
          });

          return {
            created: result.created,
            executionId: result.executionId
          };
        }

        default:
          throw new Error(`Unsupported host method: ${method}`);
      }
    }
  };
}
