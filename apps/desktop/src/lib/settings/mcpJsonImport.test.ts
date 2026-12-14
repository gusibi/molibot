import test from "node:test";
import assert from "node:assert/strict";
import { parseMcpConfigJson } from "./mcpJsonImport";

test("parses standard Claude Desktop / Cursor mcpServers JSON with multiple servers", () => {
  const result = parseMcpConfigJson(`
    \`\`\`json
    {
      "mcpServers": {
        "filesystem": {
          "command": "npx",
          "args": ["-y", "@modelcontextprotocol/server-filesystem", "/tmp"],
          "env": { "NODE_ENV": "production" }
        },
        "remote-docs": {
          "type": "streamable-http",
          "url": "https://example.com/mcp",
          "headers": { "Authorization": "Bearer secret" },
          "timeout": 300
        }
      }
    }
    \`\`\`
  `);
  assert.equal(result.error, undefined);
  assert.equal(result.servers.length, 2);

  const [fs, remote] = result.servers;
  assert.equal(fs.id, "filesystem");
  assert.equal(fs.transport, "stdio");
  assert.equal(fs.command, "npx");
  assert.deepEqual(fs.args, ["-y", "@modelcontextprotocol/server-filesystem", "/tmp"]);
  assert.deepEqual(fs.envValues, { NODE_ENV: "production" });

  assert.equal(remote.id, "remote-docs");
  assert.equal(remote.transport, "http");
  assert.equal(remote.url, "https://example.com/mcp");
  assert.deepEqual(remote.headerValues, { Authorization: "Bearer secret" });
  assert.equal(remote.timeoutMs, 300_000);
});

test("parses bare single server object and named map without mcpServers wrapper", () => {
  const single = parseMcpConfigJson(JSON.stringify({
    name: "Playwright MCP",
    command: "npx",
    args: ["@playwright/mcp@latest"]
  }));
  assert.equal(single.error, undefined);
  assert.equal(single.servers.length, 1);
  assert.equal(single.servers[0].id, "playwright-mcp");
  assert.equal(single.servers[0].transport, "stdio");

  const unwrapped = parseMcpConfigJson(JSON.stringify({
    github: { url: "https://api.githubcopilot.com/mcp/" }
  }));
  assert.equal(unwrapped.error, undefined);
  assert.equal(unwrapped.servers.length, 1);
  assert.equal(unwrapped.servers[0].id, "github");
  assert.equal(unwrapped.servers[0].transport, "http");
});

test("returns descriptive errors on malformed JSON or missing command/url", () => {
  const badJson = parseMcpConfigJson("{ broken");
  assert.equal(badJson.servers.length, 0);
  assert.ok(badJson.error);

  const missingCmd = parseMcpConfigJson(JSON.stringify({ mcpServers: { bad: { args: ["-y"] } } }));
  assert.equal(missingCmd.servers.length, 0);
  assert.match(missingCmd.error ?? "", /bad/);
});
