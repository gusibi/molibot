import type { DesktopMcpSaveRequest, DesktopMcpTransport } from "@molibot/desktop-contract";

export interface ParsedMcpImportResult {
  servers: DesktopMcpSaveRequest[];
  error?: string;
}

function stripCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /^```(?:jsonc?|javascript|js)?\s*\n([\s\S]*?)\n?```$/i.exec(trimmed);
  return (fenced ? fenced[1] : trimmed).trim();
}

function sanitizeId(raw: string, fallbackIndex: number): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || `mcp-${fallbackIndex + 1}`;
}

function toStringMap(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const entries = Object.entries(value as Record<string, unknown>)
    .map(([key, item]) => [key.trim(), String(item ?? "")] as const)
    .filter(([key]) => Boolean(key));
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

function resolveTransport(record: Record<string, unknown>): DesktopMcpTransport | null {
  const rawType = String(record.transport ?? record.type ?? "").trim().toLowerCase();
  if (rawType === "stdio") return "stdio";
  if (rawType === "http" || rawType === "sse" || rawType === "streamable-http" || rawType === "streamablehttp") {
    return "http";
  }
  if (typeof record.url === "string" && record.url.trim()) return "http";
  if (typeof record.command === "string" && record.command.trim()) return "stdio";
  return null;
}

function resolveTimeoutMs(record: Record<string, unknown>): number | undefined {
  const rawMs = record.timeoutMs ?? record.timeout_ms ?? record.timeout;
  if (typeof rawMs === "number" && Number.isFinite(rawMs) && rawMs > 0) {
    // Treat small numbers (<= 3600) on `timeout` as seconds if < 1000, else ms.
    return rawMs <= 3600 && record.timeoutMs === undefined && record.timeout_ms === undefined
      ? Math.round(rawMs * 1000)
      : Math.round(rawMs);
  }
  const rawSec = record.tool_timeout_sec ?? record.timeoutSec;
  if (typeof rawSec === "number" && Number.isFinite(rawSec) && rawSec > 0) {
    return Math.round(rawSec * 1000);
  }
  return undefined;
}

function looksLikeServerDefinition(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.command === "string" ||
    typeof record.url === "string" ||
    typeof record.transport === "string" ||
    typeof record.type === "string"
  );
}

function toSaveRequest(idHint: string, record: Record<string, unknown>, index: number): DesktopMcpSaveRequest {
  const transport = resolveTransport(record);
  if (!transport) {
    throw new Error(`Server "${idHint || `#${index + 1}`}" must specify either "command" (stdio) or "url" (http).`);
  }
  const command = typeof record.command === "string" ? record.command.trim() : "";
  const url = typeof record.url === "string" ? record.url.trim() : "";
  if (transport === "stdio" && !command) {
    throw new Error(`Server "${idHint || `#${index + 1}`}" uses stdio transport and requires "command".`);
  }
  if (transport === "http" && !url) {
    throw new Error(`Server "${idHint || `#${index + 1}`}" uses http transport and requires "url".`);
  }
  const args = Array.isArray(record.args)
    ? record.args.map((item) => String(item ?? "").trim()).filter(Boolean)
    : undefined;
  const id = sanitizeId(String(record.id ?? idHint ?? record.name ?? ""), index);
  const name = String(record.name ?? idHint ?? id).trim() || id;
  const timeoutMs = resolveTimeoutMs(record);
  const envValues = toStringMap(record.env);
  const headerValues = toStringMap(record.headers);
  const cwdValue = typeof record.cwd === "string" && record.cwd.trim() ? record.cwd.trim() : undefined;
  const toolNamePrefix = String(record.toolNamePrefix ?? record.prefix ?? "").trim();
  const enabled = record.enabled !== false && record.disabled !== true;

  return {
    id,
    name,
    enabled,
    transport,
    toolNamePrefix,
    timeoutMs: timeoutMs ?? 120_000,
    command,
    url,
    args: transport === "stdio" ? (args ?? []) : undefined,
    envValues: transport === "stdio" ? envValues : undefined,
    cwdValue: transport === "stdio" ? cwdValue : undefined,
    headerValues: transport === "http" ? headerValues : undefined,
    authMode: "headers"
  };
}

/**
 * Parses pasted MCP JSON snippets from Claude Desktop, Cursor, VSCode, Codex
 * or plain server objects into one or more `DesktopMcpSaveRequest` payloads.
 */
export function parseMcpConfigJson(raw: string): ParsedMcpImportResult {
  const text = stripCodeFence(raw);
  if (!text) return { servers: [] };

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (cause) {
    return {
      servers: [],
      error: cause instanceof Error ? cause.message : "Invalid JSON"
    };
  }

  if (!parsed || typeof parsed !== "object") {
    return { servers: [], error: "Expected a JSON object or array of MCP server configs." };
  }

  try {
    if (Array.isArray(parsed)) {
      const servers = parsed.map((item, idx) => {
        if (!looksLikeServerDefinition(item)) {
          throw new Error(`Item #${idx + 1} is not a valid MCP server config.`);
        }
        return toSaveRequest(String(item.id ?? item.name ?? ""), item, idx);
      });
      return { servers };
    }

    const root = parsed as Record<string, unknown>;
    const wrappedMap = root.mcpServers ?? root.servers;
    if (wrappedMap && typeof wrappedMap === "object" && !Array.isArray(wrappedMap)) {
      const entries = Object.entries(wrappedMap as Record<string, unknown>);
      if (entries.length === 0) {
        return { servers: [], error: "No MCP servers found in mcpServers." };
      }
      const servers = entries.map(([key, value], idx) => {
        if (!looksLikeServerDefinition(value)) {
          throw new Error(`Server "${key}" is missing "command" or "url".`);
        }
        return toSaveRequest(key, value, idx);
      });
      return { servers };
    }

    if (looksLikeServerDefinition(root)) {
      return { servers: [toSaveRequest(String(root.id ?? root.name ?? ""), root, 0)] };
    }

    // Named map without the outer `mcpServers` wrapper, e.g. `{ "fs": { "command": "npx", ... } }`.
    const entries = Object.entries(root);
    if (entries.length > 0 && entries.every(([, value]) => looksLikeServerDefinition(value))) {
      const servers = entries.map(([key, value], idx) => toSaveRequest(key, value as Record<string, unknown>, idx));
      return { servers };
    }

    return {
      servers: [],
      error: 'Could not recognize MCP config shape. Expected `{ "mcpServers": { ... } }`, `{ "command": ... }`, or `{ "url": ... }`.'
    };
  } catch (cause) {
    return {
      servers: [],
      error: cause instanceof Error ? cause.message : String(cause)
    };
  }
}
