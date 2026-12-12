import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, "..", "ui", "index.html"), "utf8");

test("custom settings UI follows host theme and reports content height", () => {
  assert.match(source, /data\.theme === "dark"/);
  assert.match(source, /ResizeObserver/);
  assert.match(source, /molibot:plugin:resize/);
  assert.match(source, /button\.primary\s*\{[^}]*background:\s*var\(--accent\)/);
  assert.match(source, /accent-color:\s*var\(--accent\)/);
});

test("custom settings UI lists all three providers and auto-detects on load", () => {
  assert.match(source, /id:\s*"antigravity"/);
  assert.match(source, /id:\s*"codex"/);
  assert.match(source, /id:\s*"claude-code"/);
  assert.match(source, /availability/);
  assert.match(source, /setProviderAvailable/);
  assert.match(source, /checkbox\.disabled\s*=\s*!available/);
  assert.match(source, /PROVIDERS\.map\(\(p\)\s*=>\s*runAction\(p\.id,\s*"detectEnvironment"\)\)/);
});

test("runtime installation failures are surfaced instead of being reported as installed", () => {
  assert.match(source, /result\s*&&\s*result\.success/);
  assert.match(source, /throw new Error\(\(result\s*&&\s*result\.error\)/);
});
