import { Agent, fetch as undiciFetch } from "undici";

/**
 * How long a model request may spend connecting (DNS + TCP + TLS).
 *
 * undici's 10s default is tuned for a direct internet hop. Behind the local
 * proxy this machine uses, opencode.ai spends 3–6s in the handshake alone, so
 * ordinary slowness already arrived as `UND_ERR_CONNECT_TIMEOUT` and the run
 * surfaced it as a failed turn. 30s keeps a slow handshake a slow handshake.
 */
export const MODEL_CONNECT_TIMEOUT_MS = 30_000;

/** Model requests are bursty and pipelined per session; keep sockets warm like the proxy gateway does. */
const MODEL_KEEP_ALIVE_TIMEOUT_MS = 30_000;
const MODEL_KEEP_ALIVE_MAX_TIMEOUT_MS = 60_000;

let dispatcher: Agent | undefined;

/**
 * Dispatcher policy for model traffic.
 *
 * HTTP/2 is explicitly off: undici 8 negotiates ALPN `h2` by default and then
 * routes through `http2.connect`, a path the local proxy TUN never needed and
 * that the release bundle could not provide (a bundled copy of undici loses
 * `node:http2` and fails every request with `http2.connect is not a function`).
 * HTTP/1.1 is what the global fetch every provider used before negotiated.
 */
export function modelDispatcherOptions() {
  return {
    allowH2: false,
    connect: { timeout: MODEL_CONNECT_TIMEOUT_MS, allowH2: false },
    keepAliveTimeout: MODEL_KEEP_ALIVE_TIMEOUT_MS,
    keepAliveMaxTimeout: MODEL_KEEP_ALIVE_MAX_TIMEOUT_MS
  };
}

function modelDispatcher(): Agent {
  dispatcher ??= new Agent(modelDispatcherOptions());
  return dispatcher;
}

/**
 * `fetch` for provider traffic, routed through a dispatcher with a longer
 * connect timeout and a warmed connection pool. Injected per request (see
 * `withModelFetch`) instead of replacing the global dispatcher, so channel
 * uploads, MCP calls and other outbound traffic keep their own policy.
 */
export const modelFetch = (((input: RequestInfo | URL, init?: RequestInit) =>
  undiciFetch(input as any, {
    ...(init as any),
    dispatcher: modelDispatcher()
  })) as unknown) as typeof globalThis.fetch;
