import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RuntimeSettings } from "$lib/server/settings/schema";
import {
  COMPUTER_USE_MCP_IDS,
  DSH_HELPER_APP_NAME,
  buildDesktopComputerUseSummary,
  configureProviderMcp,
  isNewerVersion,
  managedDshPaths,
  parseLcuVersionOutput,
  redactCommandPath,
  removeComputerUseMcpServer,
  resolveDshHelperApp,
  revealDshHelperApp,
  toggleComputerUseMcpServer,
  updateDshConsentMode,
  upsertComputerUseMcpServer,
  type ComputerUseEnv
} from "./desktopComputerUse";

function baseSettings(): RuntimeSettings {
  return {
    mcpServers: [
      {
        id: "user-custom",
        name: "User Custom MCP",
        enabled: true,
        transport: "stdio",
        toolNamePrefix: "",
        timeoutMs: 120_000,
        stdio: { command: "npx", args: ["-y", "example-mcp"], env: {}, cwd: "" },
        http: { url: "", headers: {} },
        auth: { mode: "headers", oauth: { authServerMetadataUrl: "", clientName: "" } }
      }
    ]
  } as unknown as RuntimeSettings;
}

test("semver comparison handles release and prerelease tags accurately", () => {
  assert.equal(isNewerVersion("0.13.5", "0.14.0"), true);
  assert.equal(isNewerVersion("0.13.5", "0.13.5"), false);
  assert.equal(isNewerVersion("0.14.0", "0.13.5"), false);
  assert.equal(isNewerVersion("0.3.0-rc.2", "0.3.0"), true);
  assert.equal(isNewerVersion("0.3.0", "0.3.0-rc.2"), false);
  assert.equal(isNewerVersion("0.3.0-rc.2", "0.3.0-rc.3"), true);
  assert.equal(parseLcuVersionOutput("lcu 0.13.5 (ChatGPT darwin 26.1209; CUA local)"), "0.13.5");
});

test("command path redaction hides home and data directory prefixes", () => {
  assert.equal(
    redactCommandPath("/tmp/fake-home/.local/share/lcu/current/bin/lcu", "/tmp/fake-home", "/tmp/fake-data"),
    "~/.local/share/lcu/current/bin/lcu"
  );
  assert.equal(
    redactCommandPath("/tmp/fake-data/tooling/computer-use/dsh/node_modules/.bin/dsh", "/tmp/fake-home", "/tmp/fake-data"),
    "<managed>/tooling/computer-use/dsh/node_modules/.bin/dsh"
  );
});

test("enabling one Computer Use MCP server disables the sibling while preserving unrelated MCP servers", () => {
  const initial = baseSettings();
  const afterLcu = upsertComputerUseMcpServer(initial, {
    providerId: "lcu",
    command: "/opt/lcu/bin/lcu",
    args: ["mcp"],
    timeoutMs: 180_000,
    enabled: true
  });
  assert.equal(afterLcu.length, 2);
  assert.equal(afterLcu.find((s) => s.id === "user-custom")?.enabled, true);
  assert.equal(afterLcu.find((s) => s.id === COMPUTER_USE_MCP_IDS.lcu)?.enabled, true);

  const afterDsh = upsertComputerUseMcpServer({ ...initial, mcpServers: afterLcu }, {
    providerId: "dsh-cua",
    command: "/data/dsh",
    args: ["--profile", "cua-mcp"],
    env: { DSH_HOME: "/data/dsh-home", DSH_CUA_CONSENT: "allow" },
    timeoutMs: 600_000,
    enabled: true
  });
  assert.equal(afterDsh.length, 3);
  assert.equal(afterDsh.find((s) => s.id === COMPUTER_USE_MCP_IDS.lcu)?.enabled, false);
  assert.equal(afterDsh.find((s) => s.id === COMPUTER_USE_MCP_IDS["dsh-cua"])?.enabled, true);
  assert.equal(afterDsh.find((s) => s.id === "user-custom")?.enabled, true);

  const toggledBack = toggleComputerUseMcpServer({ ...initial, mcpServers: afterDsh }, "lcu", true);
  assert.equal(toggledBack.find((s) => s.id === COMPUTER_USE_MCP_IDS.lcu)?.enabled, true);
  assert.equal(toggledBack.find((s) => s.id === COMPUTER_USE_MCP_IDS["dsh-cua"])?.enabled, false);

  const updatedConsent = updateDshConsentMode({ ...initial, mcpServers: toggledBack }, "elicit");
  assert.equal(updatedConsent.find((s) => s.id === COMPUTER_USE_MCP_IDS["dsh-cua"])?.stdio.env.DSH_CUA_CONSENT, "elicit");

  const removed = removeComputerUseMcpServer({ ...initial, mcpServers: updatedConsent }, "lcu");
  assert.equal(removed.some((s) => s.id === COMPUTER_USE_MCP_IDS.lcu), false);
  assert.equal(removed.some((s) => s.id === "user-custom"), true);
});

test("buildDesktopComputerUseSummary detects managed DSH and system LCU without exposing host absolute paths", async () => {
  const root = mkdtempSync(join(tmpdir(), "molibot-cu-test-"));
  try {
    const homeDir = join(root, "home");
    const dataDir = join(root, "data");
    const lcuBin = join(homeDir, ".local", "share", "lcu", "current", "bin", "lcu");
    mkdirSync(join(homeDir, ".local", "share", "lcu", "current", "bin"), { recursive: true });
    writeFileSync(lcuBin, "#!/bin/sh\n");

    const managed = managedDshPaths(dataDir, "darwin");
    mkdirSync(join(managed.rootDir, "node_modules", ".bin"), { recursive: true });
    mkdirSync(join(managed.rootDir, "node_modules", "@deepseek-ai", "dsh"), { recursive: true });
    writeFileSync(managed.binPath, "#!/bin/sh\n");
    writeFileSync(managed.packageJsonPath, JSON.stringify({ name: "@deepseek-ai/dsh", version: "0.3.0-rc.2" }));

    const env: ComputerUseEnv = {
      platform: "darwin",
      arch: "arm64",
      homeDir,
      dataDir,
      pathEnv: "",
      exec: async (file) => {
        if (file === lcuBin) return { stdout: "lcu 0.13.5 (ChatGPT darwin; CUA local)", stderr: "", exitCode: 0 };
        return { stdout: "", stderr: "", exitCode: 1 };
      },
      fetchImpl: (async (url: string) => {
        if (String(url).includes("amontlabs/lcu")) {
          return new Response(null, { status: 302, headers: { location: "https://github.com/amontlabs/lcu/releases/tag/v0.14.0" } });
        }
        return new Response(JSON.stringify({ version: "0.3.0" }), { status: 200 });
      }) as typeof fetch
    };

    const configured = await configureProviderMcp(baseSettings(), "lcu", env, { enabled: true });
    const summary = await buildDesktopComputerUseSummary(
      { ...baseSettings(), mcpServers: configured },
      [{ serverId: COMPUTER_USE_MCP_IDS.lcu, state: "connected", toolCount: 2 }],
      env,
      { checkUpdates: true }
    );

    assert.equal(summary.activeProviderId, "lcu");
    const lcu = summary.providers.find((p) => p.id === "lcu")!;
    assert.equal(lcu.installed, true);
    assert.equal(lcu.installedVersion, "0.13.5");
    assert.equal(lcu.latestVersion, "0.14.0");
    assert.equal(lcu.updateAvailable, true);
    assert.equal(lcu.mcpConfigured, true);
    assert.equal(lcu.mcpEnabled, true);
    assert.equal(lcu.connectionState, "connected");
    assert.equal(lcu.toolCount, 2);
    assert.equal(lcu.commandDisplay.startsWith("~"), true);
    assert.equal(lcu.commandDisplay.includes(root), false);

    const dsh = summary.providers.find((p) => p.id === "dsh-cua")!;
    assert.equal(dsh.installed, true);
    assert.equal(dsh.installSource, "managed");
    assert.equal(dsh.installedVersion, "0.3.0-rc.2");
    assert.equal(dsh.latestVersion, "0.3.0");
    assert.equal(dsh.updateAvailable, true);
    assert.equal(dsh.commandDisplay.startsWith("<managed>"), true);
    assert.equal(dsh.commandDisplay.includes(root), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("LCU version detection reads the current release symlink without spawning a subprocess", async () => {
  const root = mkdtempSync(join(tmpdir(), "molibot-cu-symlink-"));
  try {
    const homeDir = join(root, "home");
    const dataDir = join(root, "data");
    const lcuRoot = join(homeDir, ".local", "share", "lcu");
    const releaseBinDir = join(lcuRoot, "releases", "0.17.0-8d9007a9d1c8", "bin");
    mkdirSync(releaseBinDir, { recursive: true });
    writeFileSync(join(releaseBinDir, "lcu"), "#!/bin/sh\n");
    symlinkSync("releases/0.17.0-8d9007a9d1c8", join(lcuRoot, "current"));

    let execCalled = false;
    const env: ComputerUseEnv = {
      platform: "darwin",
      arch: "arm64",
      homeDir,
      dataDir,
      pathEnv: "",
      exec: async () => {
        execCalled = true;
        return { stdout: "", stderr: "", exitCode: 1 };
      }
    };

    const summary = await buildDesktopComputerUseSummary(baseSettings(), [], env);
    const lcu = summary.providers.find((p) => p.id === "lcu")!;
    assert.equal(lcu.installed, true);
    assert.equal(lcu.installedVersion, "0.17.0");
    assert.equal(execCalled, false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("refreshManagedLcuExtension regenerates the managed Pi overlay against the current LCU release", async () => {
  const { realpathSync } = await import("node:fs");
  const { installLcuAutoStop } = await import("../../../../scripts/runtime/install-lcu-auto-stop.mjs");
  const { refreshManagedLcuExtension } = await import("./desktopComputerUse");
  const root = mkdtempSync(join(tmpdir(), "molibot-cu-overlay-"));
  try {
    const homeDir = join(root, "home");
    const dataDir = join(root, "data");
    const lcuRoot = join(homeDir, ".local", "share", "lcu");
    const releaseOne = join(lcuRoot, "releases", "0.13.5-old");
    const releaseTwo = join(lcuRoot, "releases", "0.17.0-new");
    const source = "import {createCuaClient} from '../client.mjs';\nasync function finish() {}\nexport default function(pi) { return import.meta.url; }\n";
    const client = "export function createCuaClient(){return {async controlStatus(){},async controlStop(){}};}";
    for (const release of [releaseOne, releaseTwo]) {
      mkdirSync(join(release, "adapters", "pi"), { recursive: true });
      mkdirSync(join(release, "bin"), { recursive: true });
      writeFileSync(join(release, "adapters", "pi", "index.ts"), source);
      writeFileSync(join(release, "adapters", "client.mjs"), client);
      writeFileSync(join(release, "bin", "lcu"), "#!/bin/sh\n");
    }
    symlinkSync("releases/0.13.5-old", join(lcuRoot, "current"));
    const extensionDir = join(dataDir, "extensions", "lcu");
    mkdirSync(extensionDir, { recursive: true });
    installLcuAutoStop({ extensionDir, releaseRoot: releaseOne, appRoot: process.cwd() });
    rmSync(join(lcuRoot, "current"));
    symlinkSync("releases/0.17.0-new", join(lcuRoot, "current"));

    const env: ComputerUseEnv = { platform: "darwin", arch: "arm64", homeDir, dataDir, pathEnv: "" };
    const refreshed = refreshManagedLcuExtension(env);
    assert.equal(refreshed.refreshed, true);
    const entry = readFileSync(join(extensionDir, "index.ts"), "utf8");
    assert.ok(entry.includes(JSON.stringify(join(realpathSync(releaseTwo), "bin", "lcu"))));
    assert.equal(entry.includes(realpathSync(releaseOne)), false);

    writeFileSync(join(extensionDir, "index.ts"), entry + "// owner edit\n");
    const refused = refreshManagedLcuExtension(env);
    assert.equal(refused.refreshed, false);
    assert.match(refused.reason ?? "", /custom edits/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("revealDshHelperApp locates the bundled macOS helper and reveals it in Finder", async () => {
  const root = mkdtempSync(join(tmpdir(), "molibot-cu-helper-"));
  try {
    const homeDir = join(root, "home");
    const dataDir = join(root, "data");
    const managed = managedDshPaths(dataDir, "darwin");
    const helperApp = join(
      managed.rootDir,
      "node_modules",
      "@deepseek-ai",
      "dsh-cua-macos",
      "native",
      "bin",
      "darwin-arm64",
      "build-hash",
      DSH_HELPER_APP_NAME
    );
    mkdirSync(join(helperApp, "Contents"), { recursive: true });
    writeFileSync(join(helperApp, "Contents", "Info.plist"), "<plist/>");

    const calls: Array<{ file: string; args: string[] }> = [];
    const env: ComputerUseEnv = {
      platform: "darwin",
      arch: "arm64",
      homeDir,
      dataDir,
      pathEnv: "",
      exec: async (file, args) => {
        calls.push({ file, args });
        return { stdout: "", stderr: "", exitCode: 0 };
      }
    };

    assert.equal(resolveDshHelperApp(env), helperApp);
    await revealDshHelperApp(env);
    assert.deepEqual(calls, [{ file: "open", args: ["-R", helperApp] }]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
