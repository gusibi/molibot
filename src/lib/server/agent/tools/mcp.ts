import { withMcpOAuthCall, withMcpOAuthSignal } from "$lib/server/agent/mcp/oauth.js";
import {
  McpClient,
  StdioTransport,
  StreamableHttpTransport,
  toLlmContent
} from "@earendil-works/pi-mcp";
import { McpOAuthAuthorizationRequiredError } from "@earendil-works/pi-mcp/oauth";
import { join } from "node:path";
import { Type } from "@sinclair/typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import type { ImageContent, TextContent } from "@earendil-works/pi-ai";
import type { McpServerConfig } from "$lib/server/settings/schema.js";
import { getRuntimeToolClassification } from "$lib/server/agent/tools/toolClassification.js";
import { getMcpOAuthManager } from "$lib/server/agent/mcp/oauthRuntime.js";
import type { McpAuthStatus, McpOAuthManager } from "$lib/server/agent/mcp/oauth.js";
import { spillFullOutput } from "$lib/server/agent/tools/outputSpill.js";
import {
  DEFAULT_MAX_BYTES,
  DEFAULT_MAX_LINES,
  formatSize,
  sliceToBytes,
  truncateHead
} from "$lib/server/agent/tools/truncate.js";

export interface McpRegistryOptions {
  workspaceDir: string;
  allowInteractiveAuthorization?: boolean;
  onWarn?: (message: string, extra?: Record<string, unknown>) => void;
}

/** OAuth surface the registry needs; a test can inject its own manager and store. */
export type McpRegistryOAuth = Pick<McpOAuthManager, "authProvider" | "authStatus" | "forgetServer">;

export type McpConnectionState = "disabled" | "connecting" | "connected" | "disconnected" | "error";

export interface McpServerStatus {
  serverId: string;
  state: McpConnectionState;
  toolCount: number;
  /** Model-facing tool names exposed by this server while connected. */
  toolNames?: string[];
  lastError?: string;
  lastAttemptAt?: string;
  connectedAt?: string;
  /** OAuth authorization state for OAuth servers; absent for header/stdio servers. */
  auth?: McpAuthStatus;
}

interface McpToolDetails {
  serverId: string;
  serverName: string;
  remoteToolName: string;
  isError?: boolean;
}

const MCP_CONNECT_TIMEOUT_MS = 8_000;
export const MCP_EXECUTION_TIMEOUT_MS = 120_000;

/** Backoff for automatically reconnecting an enabled server that is offline. */
export interface McpRetryPolicy {
  initialDelayMs: number;
  maxDelayMs: number;
  factor: number;
}

export const DEFAULT_MCP_RETRY_POLICY: McpRetryPolicy = {
  initialDelayMs: 2_000,
  maxDelayMs: 60_000,
  factor: 2
};

interface ServerRetryState {
  attempts: number;
  timer?: ReturnType<typeof setTimeout>;
}

/**
 * Bound a remote tool call with an absolute deadline.
 *
 * Pi's client already applies `timeoutMs` to a `tools/call` request and cancels
 * the in-flight request over the protocol. That timeout, however, is renewed by
 * every progress notification, so a chatty server could keep one call alive
 * indefinitely. This wrapper enforces a single absolute deadline that progress
 * cannot extend and aborts the Pi request through the same `AbortSignal` — it
 * does not reimplement protocol cancellation. `timeoutMs` is the sanitized
 * per-server setting, defaulting to 120 seconds.
 */
export async function callMcpToolWithTimeout(
  client: Pick<McpClient, "callTool">,
  name: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
  timeoutMs = MCP_EXECUTION_TIMEOUT_MS,
  onProgress?: (progress: { progress: number; total?: number; message?: string }) => void
): Promise<Awaited<ReturnType<McpClient["callTool"]>>> {
  signal?.throwIfAborted();
  const controller = new AbortController();
  const executionSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  const interrupted = new Promise<never>((_, reject) => {
    onAbort = () => reject(executionSignal.reason);
    executionSignal.addEventListener("abort", onAbort, { once: true });
    timer = setTimeout(() => {
      controller.abort(new Error(`MCP tool ${name} timed out after ${timeoutMs / 1000} seconds. The remote operation may still be running; verify its outcome before retrying a write.`));
    }, timeoutMs);
  });
  try {
    return await Promise.race([
      withMcpOAuthSignal(executionSignal, () => client.callTool(name, args, { signal: executionSignal, timeoutMs, ...(onProgress ? { onProgress } : {}) })),
      interrupted
    ]);
  } finally {
    clearTimeout(timer);
    if (onAbort) executionSignal.removeEventListener("abort", onAbort);
  }
}

interface ConnectedServer {
  hash: string;
  config: McpServerConfig;
  workspaceDir: string;
  state: McpConnectionState;
  client?: McpClient;
  transport?: StdioTransport | StreamableHttpTransport;
  tools: AgentTool<any>[];
  lastError?: string;
  lastAttemptAt?: string;
  connectedAt?: string;
  closing: boolean;
}

function sanitizeToolNameSegment(value: string): string {
  return value.trim().replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") || "tool";
}

function toStringRecord(input: unknown): Record<string, string> {
  if (!input || typeof input !== "object") return {};
  return Object.fromEntries(
    Object.entries(input as Record<string, unknown>)
      .map(([key, value]) => [String(key).trim(), String(value ?? "").trim()])
      .filter(([key]) => Boolean(key))
  );
}

export function redactMcpError(message: string, server: McpServerConfig): string {
  let safe = message;
  const secrets = [
    ...Object.values(server.stdio.env ?? {}),
    ...Object.values(server.http.headers ?? {})
  ].map(String).filter((value) => value.length >= 3);
  for (const secret of secrets) safe = safe.split(secret).join("[REDACTED]");
  if (server.http.url) {
    try {
      const url = new URL(server.http.url);
      if (url.username) url.username = "[REDACTED]";
      if (url.password) url.password = "[REDACTED]";
      if (url.search) url.search = "?redacted=1";
      safe = safe.split(server.http.url).join(url.toString());
    } catch {
      safe = safe.split(server.http.url).join("[REDACTED MCP URL]");
    }
  }
  return safe;
}

/**
 * Cap one MCP tool result to the shared tool-output budget.
 *
 * `read` and `bash` truncate their own output, but an MCP server is third-party
 * code whose result used to be inlined verbatim — one server returning a
 * multi-megabyte payload pushed the whole conversation past the model's context
 * window inside a single tool step. Neither existing defence covers that:
 * threshold compaction only runs between turns, and post-overflow compaction
 * cannot repair it either, because the oversized message is the most recent one
 * and compaction always keeps the tail.
 *
 * The budget is shared across all text parts of the result, so a server that
 * splits its payload into many small parts is bounded exactly like one that
 * returns a single blob. Image parts pass through: they are not text tokens and
 * dropping them would silently discard the answer for a vision turn.
 */
export function capMcpToolContent(
  content: Array<TextContent | ImageContent>,
  options: { spillDir?: string; spillPrefix?: string; maxBytes?: number; maxLines?: number } = {}
): Array<TextContent | ImageContent> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxLines = options.maxLines ?? DEFAULT_MAX_LINES;

  const isText = (part: TextContent | ImageContent): part is TextContent => part.type === "text";
  const totalBytes = content.reduce(
    (sum, part) => (isText(part) ? sum + Buffer.byteLength(part.text, "utf-8") : sum),
    0
  );
  const totalLines = content.reduce(
    (sum, part) => (isText(part) ? sum + part.text.split("\n").length : sum),
    0
  );
  if (totalBytes <= maxBytes && totalLines <= maxLines) return content;

  const out: Array<TextContent | ImageContent> = [];
  let remainingBytes = maxBytes;
  let remainingLines = maxLines;

  for (const part of content) {
    if (!isText(part)) {
      out.push(part);
      continue;
    }
    if (remainingBytes <= 0 || remainingLines <= 0) continue;

    const truncation = truncateHead(part.text, { maxBytes: remainingBytes, maxLines: remainingLines });
    // A payload that is one enormous line (minified JSON, the common shape)
    // makes `truncateHead` return nothing at all; a hard byte slice is worse
    // formatting but infinitely better than handing the model an empty result.
    const kept = truncation.firstLineExceedsLimit
      ? sliceToBytes(part.text, remainingBytes)
      : truncation.content;
    if (!kept) continue;
    out.push({ type: "text", text: kept });
    remainingBytes -= Buffer.byteLength(kept, "utf-8");
    remainingLines -= kept.split("\n").length;
  }

  const fullText = content.filter(isText).map((part) => part.text).join("\n");
  const fullOutputPath = options.spillDir
    ? spillFullOutput(options.spillDir, fullText, options.spillPrefix ?? "mcp")
    : null;
  out.push({
    type: "text",
    text: `[MCP output truncated from ${totalLines} lines / ${formatSize(totalBytes)} to fit the tool-output budget.${
      fullOutputPath ? ` Full output: ${fullOutputPath}` : ""
    }]`
  });

  return out;
}

export class McpToolRegistry {
  private readonly servers = new Map<string, ConnectedServer>();
  private readonly retries = new Map<string, ServerRetryState>();
  private readonly retryPolicy: McpRetryPolicy;
  private syncQueue: Promise<void> = Promise.resolve();

  /** Production uses the process-wide manager; an isolated test injects its own. */
  constructor(
    private readonly oauthManager: McpRegistryOAuth = getMcpOAuthManager(),
    retryPolicy: Partial<McpRetryPolicy> = {}
  ) {
    this.retryPolicy = { ...DEFAULT_MCP_RETRY_POLICY, ...retryPolicy };
  }

  private retryDelayMs(attempts: number): number {
    const factor = Math.max(1, this.retryPolicy.factor);
    const delay = this.retryPolicy.initialDelayMs * factor ** Math.max(0, attempts - 1);
    return Math.min(this.retryPolicy.maxDelayMs, Math.round(delay));
  }

  private clearRetry(key: string): void {
    const state = this.retries.get(key);
    if (!state) return;
    if (state.timer) clearTimeout(state.timer);
    this.retries.delete(key);
  }

  /**
   * Arm (or re-arm) the background retry for a server that is enabled but not
   * connected. Lives outside the sync queue because a live transport can drop
   * at any time; the timer callback joins the queue before connecting.
   */
  private scheduleRetry(key: string, continueAttempts = false): void {
    const current = this.retries.get(key);
    if (current?.timer) clearTimeout(current.timer);
    const attempts = continueAttempts ? (current?.attempts ?? 0) + 1 : 1;
    const timer = setTimeout(() => {
      const state = this.retries.get(key);
      if (state) state.timer = undefined;
      void this.enqueueSync(() => this.retryServer(key));
    }, this.retryDelayMs(attempts));
    timer.unref?.();
    this.retries.set(key, { attempts, timer });
  }

  private async retryServer(key: string): Promise<void> {
    const entry = this.servers.get(key);
    if (!entry || entry.config.enabled === false || entry.closing || entry.state === "connected") {
      this.clearRetry(key);
      return;
    }
    if (entry.state === "connecting") {
      this.scheduleRetry(key, true);
      return;
    }
    await this.ensureServer(entry.config, { workspaceDir: entry.workspaceDir }, false, true);
  }

  private enqueueSync<T>(task: () => Promise<T>): Promise<T> {
    const next = this.syncQueue.then(task, task);
    this.syncQueue = next.then(() => undefined, () => undefined);
    return next;
  }

  private serverKey(workspaceDir: string, serverId: string): string {
    return `${workspaceDir}\u0000${serverId}`;
  }

  private async closeServer(server: ConnectedServer, state: McpConnectionState = "disconnected"): Promise<void> {
    server.closing = true;
    try {
      await server.client?.close();
    } catch {
      // ignore close errors
    } finally {
      server.client = undefined;
      server.transport = undefined;
      server.tools = [];
      server.state = state;
      server.lastError = undefined;
      server.connectedAt = undefined;
      server.closing = false;
    }
  }

  private buildToolName(server: McpServerConfig, remoteToolName: string): string {
    const prefix = sanitizeToolNameSegment(server.toolNamePrefix || server.id);
    return `mcp__${prefix}__${sanitizeToolNameSegment(remoteToolName)}`;
  }

  private buildServerHash(server: McpServerConfig): string {
    return JSON.stringify({
      id: server.id,
      enabled: server.enabled,
      transport: server.transport,
      stdio: server.stdio,
      http: server.http,
      auth: server.auth,
      timeoutMs: server.timeoutMs,
      toolNamePrefix: server.toolNamePrefix
    });
  }

  private buildAgentTool(
    server: McpServerConfig,
    remote: { name: string; description?: string; inputSchema: Record<string, unknown>; annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean } },
    client: McpClient,
    options: McpRegistryOptions
  ): AgentTool<any> {
    const parameters = Type.Unsafe<Record<string, unknown>>(
      remote.inputSchema && typeof remote.inputSchema === "object"
        ? remote.inputSchema
        : { type: "object", additionalProperties: true }
    );
    const localToolName = this.buildToolName(server, remote.name);

    const tool: AgentTool<any> = {
      name: localToolName,
      label: `mcp:${server.name}/${remote.name}`,
      description: `[MCP:${server.name}] ${remote.description || remote.name}`,
      parameters,
      execute: async (_toolCallId, params, signal, onUpdate): Promise<{ content: Array<TextContent | ImageContent>; details: McpToolDetails }> => {
        const toolArgs = params && typeof params === "object" ? params as Record<string, unknown> : {};
        let progressSent = "";
        const result = await withMcpOAuthCall({ signal, interactive: options.allowInteractiveAuthorization === true, replaySafe: remote.annotations?.readOnlyHint === true }, () => callMcpToolWithTimeout(client, remote.name, toolArgs, signal, server.timeoutMs, (progress) => {
          const message = progress.message?.trim();
          if (!message || message === progressSent) return;
          progressSent = message;
          onUpdate?.({
            content: [{ type: "text", text: message }],
            details: {
              serverId: server.id,
              serverName: server.name,
              remoteToolName: remote.name,
              isError: false
            } satisfies McpToolDetails
          });
        }));
        const converted = toLlmContent(result);
        // Pi maps a content-less result (no blocks, no `structuredContent`) to
        // an empty array; keep the explicit placeholder so the model sees that
        // the call happened instead of an empty tool message.
        if (converted.length === 0) converted.push({ type: "text", text: "(MCP tool returned no content)" });
        const content = capMcpToolContent(converted, {
          spillDir: join(options.workspaceDir, ".mom-tool-output"),
          spillPrefix: `mcp-${sanitizeToolNameSegment(remote.name)}`
        });
        const details: McpToolDetails = {
          serverId: server.id,
          serverName: server.name,
          remoteToolName: remote.name,
          isError: Boolean(result.isError)
        };

        if (result.isError) {
          const text = content
            .filter((part) => part.type === "text")
            .map((part) => part.text)
            .join("\n")
            .trim();
          throw new Error(text || `MCP tool ${server.name}/${remote.name} returned isError=true`);
        }

        return { content, details };
      }
    };

    // The server's own annotations enter the shared permission classification
    // through the same door Mini App manifests use. A missing annotation stays
    // `undeclared`, never `read_only`.
    (tool as { classification?: unknown }).classification = getRuntimeToolClassification(localToolName, {
      mcp: remote.annotations
    });

    return tool;
  }

  private async connectServer(
    server: McpServerConfig,
    options: McpRegistryOptions
  ): Promise<ConnectedServer> {
    const transport = server.transport === "http"
      ? new StreamableHttpTransport({
        url: server.http.url,
        headers: toStringRecord(server.http.headers),
        ...(server.auth?.mode === "oauth" ? { authProvider: this.oauthManager.authProvider(server) } : {})
      })
      : new StdioTransport({
        command: server.stdio.command,
        args: server.stdio.args,
        cwd: server.stdio.cwd || options.workspaceDir,
        env: toStringRecord(server.stdio.env)
      });
    const client = new McpClient({
      name: "molibot-mcp-client",
      version: "0.1.0",
      capabilities: {},
      requestTimeoutMs: MCP_CONNECT_TIMEOUT_MS
    });

    const entry: ConnectedServer = {
      hash: this.buildServerHash(server),
      config: server,
      workspaceDir: options.workspaceDir,
      state: "connecting",
      client,
      transport,
      tools: [],
      lastAttemptAt: new Date().toISOString(),
      closing: false
    };
    const key = this.serverKey(options.workspaceDir, server.id);
    this.servers.set(key, entry);
    const appendStdioStderr = (base: string): string => {
      if (!(transport instanceof StdioTransport)) return base;
      const raw = transport.stderr.trim();
      if (!raw) return base;
      const lines = raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      const tail = lines.slice(-6).join(" | ").slice(0, 500);
      if (!tail) return base;
      const redacted = redactMcpError(tail, server);
      return base ? `${base}: ${redacted}` : redacted;
    };

    const markDisconnected = (error?: Error): void => {
      // A transport that closes/errors while `connect()` is still running is
      // reporting the connect failure itself; the catch below owns that
      // transition (and the single warning). React only to a live connection
      // dropping.
      if (this.servers.get(key) !== entry || entry.closing || entry.state === "connecting" || entry.state === "disabled") return;
      const detail = error
        ? appendStdioStderr(redactMcpError(error.message, server))
        : appendStdioStderr("");
      entry.state = error || detail ? "error" : "disconnected";
      entry.lastError = detail || undefined;
      entry.client = undefined;
      entry.transport = undefined;
      entry.tools = [];
      entry.connectedAt = undefined;
      // A live connection dropped (process exit, network loss, machine wake):
      // retry promptly instead of waiting for the next manual reconnect or turn.
      this.scheduleRetry(key);
      options.onWarn?.(error ? "mcp_server_transport_error" : "mcp_server_disconnected", {
        serverId: server.id,
        serverName: server.name,
        ...(detail ? { error: detail } : {})
      });
    };
    transport.onClose(() => markDisconnected());
    transport.onError((error) => markDisconnected(error));

    try {
      await client.connect(transport);
      const listed = await client.listTools({ timeoutMs: MCP_CONNECT_TIMEOUT_MS });
      entry.tools = listed.map((remote) => this.buildAgentTool(server, remote, client, options));
      entry.state = "connected";
      entry.lastError = undefined;
      entry.connectedAt = new Date().toISOString();
      return entry;
    } catch (error) {
      const baseMessage = error instanceof McpOAuthAuthorizationRequiredError
        ? `Authorization required for MCP server "${server.name}". Open MCP settings, sign in, then reconnect.`
        : redactMcpError(error instanceof Error ? error.message : String(error), server);
      const message = error instanceof McpOAuthAuthorizationRequiredError
        ? baseMessage
        : appendStdioStderr(baseMessage);
      entry.closing = true;
      entry.client = undefined;
      entry.transport = undefined;
      entry.tools = [];
      try {
        await client.close();
      } catch {
        // The failed client may already be closed.
      }
      entry.closing = false;
      entry.state = "error";
      entry.lastError = message;
      throw error;
    }
  }

  private async ensureServer(
    server: McpServerConfig,
    options: McpRegistryOptions,
    force = false,
    continueRetryAttempts = false
  ): Promise<void> {
    const key = this.serverKey(options.workspaceDir, server.id);
    const existing = this.servers.get(key);
    const hash = this.buildServerHash(server);
    if (!force && existing?.hash === hash && existing.state === "connected") {
      this.clearRetry(key);
      return;
    }
    if (existing) await this.closeServer(existing);
    try {
      await this.connectServer(server, options);
      this.clearRetry(key);
    } catch (error) {
      // Keep retrying in the background with exponential backoff. An explicit
      // reconnect/reconcile/config trigger starts a fresh backoff window; a
      // background retry continues the existing attempt count.
      this.scheduleRetry(key, continueRetryAttempts);
      options.onWarn?.("mcp_server_connect_failed", {
        serverId: server.id,
        serverName: server.name,
        error: redactMcpError(error instanceof Error ? error.message : String(error), server)
      });
    }
  }

  async getTools(servers: McpServerConfig[], options: McpRegistryOptions): Promise<AgentTool<any>[]> {
    return this.enqueueSync(async () => {
      const enabled = servers.filter((server) => server.enabled);
      await Promise.all(enabled.map((server) => this.ensureServer(server, options)));
      return enabled.flatMap((server) => {
        const entry = this.servers.get(this.serverKey(options.workspaceDir, server.id));
        return entry?.state === "connected" ? entry.tools : [];
      });
    });
  }

  async reconnect(server: McpServerConfig, options: McpRegistryOptions): Promise<McpServerStatus> {
    await this.enqueueSync(() => this.ensureServer(server, options, true));
    const status = this.getStatuses([server], options.workspaceDir)[0];
    if (!status || status.state !== "connected") {
      throw new Error(status?.lastError || `MCP server could not be connected: ${server.id}`);
    }
    return status;
  }

  async reconcile(
    servers: McpServerConfig[],
    options: McpRegistryOptions & { connectEnabled?: boolean }
  ): Promise<void> {
    await this.enqueueSync(async () => {
      const configured = new Map(servers.map((server) => [server.id, server]));
      for (const [key, existing] of this.servers) {
        const next = configured.get(existing.config.id);
        const authScope = (server: McpServerConfig) => JSON.stringify([server.transport, server.http.url, server.auth?.mode, server.auth?.mode === "oauth" ? server.auth.oauth.authServerMetadataUrl : undefined]);
        if (next && authScope(next) !== authScope(existing.config) && existing.config.auth?.mode === "oauth") {
          this.oauthManager.forgetServer(existing.config.id);
        }
        if (next?.enabled) {
          // A config edit while disconnected must reach the background retry;
          // connected entries adopt new configs through ensureServer/getTools.
          if (existing.state !== "connected" && existing.state !== "connecting" && existing.hash !== this.buildServerHash(next)) {
            existing.config = next;
            existing.hash = this.buildServerHash(next);
          }
          continue;
        }
        this.clearRetry(key);
        await this.closeServer(existing, next ? "disabled" : "disconnected");
        if (!next) {
          // Deleting a server clears only its own authorization records.
          this.oauthManager.forgetServer(existing.config.id);
          this.servers.delete(key);
        }
        else {
          existing.config = next;
          existing.hash = this.buildServerHash(next);
        }
      }
      const enabledToConnect: McpServerConfig[] = [];
      for (const server of servers) {
        const key = this.serverKey(options.workspaceDir, server.id);
        if (!server.enabled) {
          if (!this.servers.has(key)) {
            this.servers.set(key, {
              hash: this.buildServerHash(server),
              config: server,
              workspaceDir: options.workspaceDir,
              state: "disabled",
              tools: [],
              closing: false
            });
          }
          continue;
        }
        if (options.connectEnabled) enabledToConnect.push(server);
      }
      await Promise.all(enabledToConnect.map((server) => this.ensureServer(server, options)));
    });
  }

  getStatuses(servers: McpServerConfig[], workspaceDir: string): McpServerStatus[] {
    return servers.map((server) => {
      const entry = this.servers.get(this.serverKey(workspaceDir, server.id));
      const connected = entry?.state === "connected";
      return {
        serverId: server.id,
        state: server.enabled ? entry?.state ?? "disconnected" : "disabled",
        toolCount: connected ? entry.tools.length : 0,
        ...(connected ? { toolNames: entry.tools.map((tool) => tool.name) } : {}),
        ...(entry?.lastError ? { lastError: entry.lastError } : {}),
        ...(entry?.lastAttemptAt ? { lastAttemptAt: entry.lastAttemptAt } : {}),
        ...(entry?.connectedAt ? { connectedAt: entry.connectedAt } : {}),
        ...(server.auth?.mode === "oauth" ? { auth: this.oauthManager.authStatus(server) } : {})
      };
    });
  }

  async closeAll(): Promise<void> {
    for (const key of [...this.retries.keys()]) this.clearRetry(key);
    await this.enqueueSync(async () => {
      for (const server of this.servers.values()) await this.closeServer(server);
      this.servers.clear();
    });
  }
}

const registry = new McpToolRegistry();

export async function getMcpToolsForRuntime(
  servers: McpServerConfig[],
  options: McpRegistryOptions
): Promise<AgentTool<any>[]> {
  if (!Array.isArray(servers) || servers.length === 0) return [];
  return registry.getTools(servers, options);
}

export function getMcpServerStatuses(servers: McpServerConfig[], workspaceDir: string): McpServerStatus[] {
  return registry.getStatuses(servers, workspaceDir);
}

export async function reconcileMcpServers(
  servers: McpServerConfig[],
  options: McpRegistryOptions & { connectEnabled?: boolean }
): Promise<void> {
  await registry.reconcile(servers, options);
}

export async function reconnectMcpServer(server: McpServerConfig, options: McpRegistryOptions): Promise<McpServerStatus> {
  return registry.reconnect(server, options);
}
