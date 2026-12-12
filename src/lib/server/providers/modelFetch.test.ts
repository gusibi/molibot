import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { readFileSync } from "node:fs";
import test from "node:test";
import { withModelFetch } from "./piRuntime.js";
import { MODEL_CONNECT_TIMEOUT_MS, modelDispatcherOptions, modelFetch } from "./modelFetch.js";

test("modelFetch performs a real request through the tuned dispatcher", async () => {
  const server = createServer((request, response) => {
    response.writeHead(200, { "content-type": "text/plain" });
    response.end(`ok ${request.url}`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const { port } = server.address() as AddressInfo;
    const response = await modelFetch(`http://127.0.0.1:${port}/health`);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "ok /health");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("model request connections allow a slow TLS handshake but stay bounded", () => {
  // opencode.ai normally spends 3-6s in the handshake; undici's 10s default turned
  // ordinary slowness into UND_ERR_CONNECT_TIMEOUT.
  assert.equal(MODEL_CONNECT_TIMEOUT_MS, 30_000);
});

test("model transport never negotiates HTTP/2", () => {
  // undici 8 advertises ALPN `h2` by default; the bundled release lost
  // `node:http2` and every request failed with `http2.connect is not a function`.
  const options = modelDispatcherOptions();
  assert.equal(options.allowH2, false);
  assert.equal(options.connect.allowH2, false);
  assert.equal(options.connect.timeout, MODEL_CONNECT_TIMEOUT_MS);
});

test("undici stays a runtime dependency the adapter can externalize", () => {
  // The server bundle externalizes only `dependencies`. A devDependency here is
  // bundled, and a bundled undici cannot reach `node:http2`/`node:https`
  // internals — that is exactly how every model request broke at runtime.
  const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  assert.ok(pkg.dependencies?.undici, "undici must be listed under dependencies");
  assert.equal(pkg.devDependencies?.undici, undefined, "undici must not be a devDependency");
});

test("withModelFetch injects the model dispatcher unless the caller or adapter owns the transport", () => {
  const base = { provider: "opencode-go", id: "deepseek-v4.1-flash", api: "openai-completions" } as any;

  const injected = withModelFetch(base, { sessionId: "s-1" } as any);
  assert.equal(injected?.fetch, modelFetch);
  assert.equal((injected as any)?.sessionId, "s-1");

  const callerFetch = (async () => new Response("caller")) as typeof globalThis.fetch;
  assert.equal(withModelFetch(base, { fetch: callerFetch } as any)?.fetch, callerFetch);

  // Bedrock runs through the AWS SDK and rejects a foreign fetch outright.
  const bedrock = { provider: "amazon-bedrock", id: "nova", api: "bedrock-converse" } as any;
  assert.equal(withModelFetch(bedrock, undefined as any)?.fetch, undefined);
});
