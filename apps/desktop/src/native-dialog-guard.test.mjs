import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const srcRoot = fileURLToPath(new URL(".", import.meta.url));

function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    if (!/\.(svelte|ts|mjs)$/.test(name) || /\.test\.(ts|mjs)$/.test(name)) return [];
    return [full];
  });
}

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

test("desktop source never opens native browser confirm/prompt/alert dialogs", () => {
  const offenders = [];
  for (const file of sourceFiles(srcRoot)) {
    const source = stripComments(readFileSync(file, "utf8"));
    const match = source.match(/window\.(confirm|prompt|alert)\s*\(/);
    if (match) offenders.push(`${file.slice(srcRoot.length)}: window.${match[1]}`);
  }
  assert.deepEqual(offenders, []);
});
