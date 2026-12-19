import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { installContractPluginFromDirectory, PluginInstallError } from "./install.js";

function makeTempEnv() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "molibot-plugin-install-"));
  const packagesDir = path.join(root, "data", "plugins", "packages");
  fs.mkdirSync(packagesDir, { recursive: true });
  return { root, packagesDir };
}

function writeSourcePlugin(dir: string, id: string, version: string, extra?: Record<string, unknown>) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify({
      name: `@local/${id}`,
      version,
      type: "module",
      molibot: {
        plugin: {
          manifestVersion: 1,
          id,
          name: `Plugin ${id}`,
          version,
          category: "trigger",
          engines: { molibot: ">=2.0.0" },
          config: { schemaVersion: 1 },
          runtime: { entry: "runtime.mjs", actions: ["poll"] },
          trigger: { mode: "poll", action: "poll", defaultIntervalMinutes: 15 },
          ...extra
        }
      }
    }, null, 2),
    "utf8"
  );
  fs.writeFileSync(path.join(dir, "runtime.mjs"), `export const version = "${version}";\nexport async function poll() {}\n`, "utf8");
}

test("installs a valid local directory, skips .git and symlinks, and backs up on update", () => {
  const { root, packagesDir } = makeTempEnv();
  try {
    const src = path.join(root, "my-linear");
    writeSourcePlugin(src, "linear-sync", "0.1.0");
    fs.mkdirSync(path.join(src, ".git"), { recursive: true });
    fs.writeFileSync(path.join(src, ".git", "HEAD"), "ref: refs/heads/main\n");
    const secretFile = path.join(root, "outside.txt");
    fs.writeFileSync(secretFile, "secret");
    fs.symlinkSync(secretFile, path.join(src, "leak.txt"));

    const first = installContractPluginFromDirectory(src, { packagesDir });
    assert.equal(first.pluginId, "linear-sync");
    assert.equal(first.replaced, false);
    assert.equal(first.alreadyInstalled, false);
    assert.deepEqual(first.source, { kind: "directory", label: "my-linear" });

    const installedDir = path.join(packagesDir, "linear-sync");
    assert.equal(fs.existsSync(path.join(installedDir, "runtime.mjs")), true);
    assert.equal(fs.existsSync(path.join(installedDir, ".git")), false);
    assert.equal(fs.existsSync(path.join(installedDir, "leak.txt")), false);

    // Update from external source -> replaces and keeps timestamped backup
    writeSourcePlugin(src, "linear-sync", "0.2.0");
    const second = installContractPluginFromDirectory(src, { packagesDir });
    assert.equal(second.replaced, true);
    assert.equal(second.version, "0.2.0");
    assert.match(fs.readFileSync(path.join(installedDir, "runtime.mjs"), "utf8"), /0\.2\.0/);
    const backups = fs.readdirSync(packagesDir).filter((name) => name.startsWith("linear-sync.backup-"));
    assert.equal(backups.length, 1);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("rejects install root, its ancestors, and symlink aliases to prevent recursive staging copy", () => {
  const { root, packagesDir } = makeTempEnv();
  try {
    const parentAlias = path.join(root, "alias-to-data");
    fs.symlinkSync(path.join(root, "data"), parentAlias);

    for (const badPath of [packagesDir, path.dirname(packagesDir), root, parentAlias, path.parse(root).root]) {
      assert.throws(
        () => installContractPluginFromDirectory(badPath, { packagesDir }),
        (err: unknown) => err instanceof PluginInstallError && err.status === 400
      );
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("selecting an already-installed plugin validates in place without copying or removing node_modules", () => {
  const { root, packagesDir } = makeTempEnv();
  try {
    const liveDir = path.join(packagesDir, "sheets-sync");
    writeSourcePlugin(liveDir, "sheets-sync", "1.0.0");
    fs.mkdirSync(path.join(liveDir, "node_modules", "dep"), { recursive: true });
    fs.writeFileSync(path.join(liveDir, "node_modules", "dep", "index.js"), "module.exports = 1;\n");

    const res = installContractPluginFromDirectory(liveDir, { packagesDir });
    assert.equal(res.alreadyInstalled, true);
    assert.equal(res.replaced, true);
    assert.equal(res.pluginId, "sheets-sync");
    assert.equal(fs.existsSync(path.join(liveDir, "node_modules", "dep", "index.js")), true);
    assert.deepEqual(fs.readdirSync(packagesDir).filter((name) => name.includes(".backup-")), []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("rejects invalid manifests without leaving staging artifacts and refuses overwriting built-ins", () => {
  const { root, packagesDir } = makeTempEnv();
  try {
    const broken = path.join(root, "broken");
    fs.mkdirSync(broken, { recursive: true });
    fs.writeFileSync(path.join(broken, "package.json"), JSON.stringify({ name: "broken" }));
    assert.throws(
      () => installContractPluginFromDirectory(broken, { packagesDir }),
      (err: unknown) => err instanceof PluginInstallError && err.status === 400
    );
    assert.deepEqual(fs.readdirSync(packagesDir), []);

    const builtinSpoof = path.join(root, "spoof");
    writeSourcePlugin(builtinSpoof, "twitter-likes", "9.9.9");
    assert.throws(
      () => installContractPluginFromDirectory(builtinSpoof, { packagesDir }),
      (err: unknown) => err instanceof PluginInstallError && err.status === 409
    );
    assert.deepEqual(fs.readdirSync(packagesDir), []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
