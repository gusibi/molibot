import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readSourceRevision } from "./runtime/build-identity.mjs";

// Runs after `vite build` so the metadata sits inside `build/` and travels
// with every release bundle / Desktop runtime copy. `/health` reads it to
// report which checkout a running service actually came from.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
const revision = readSourceRevision(root);
const info = {
  buildId: revision.buildId,
  gitSha: revision.gitSha,
  dirty: revision.dirty,
  builtAt: new Date().toISOString(),
  version: String(pkg.version || "0.0.0")
};
const outDir = path.join(root, "build");
mkdirSync(outDir, { recursive: true });
writeFileSync(path.join(outDir, "build-info.json"), `${JSON.stringify(info, null, 2)}\n`, "utf8");
console.log(`[build-info] ${info.buildId} -> build/build-info.json (${info.builtAt})`);
