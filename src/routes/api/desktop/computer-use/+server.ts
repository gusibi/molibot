import { json } from "@sveltejs/kit";
import type { RequestHandler } from "@sveltejs/kit";
import { getRuntime } from "$lib/server/app/runtime";
import { config } from "$lib/server/app/env";
import { replaceMcpServers } from "$lib/server/settings/handlers/mcp";
import { effectiveMcpServers } from "$lib/server/settings/openConnector";
import { getMcpServerStatuses, reconcileMcpServers, reconnectMcpServer } from "$lib/server/agent/tools/mcp";
import {
  COMPUTER_USE_MCP_IDS,
  buildComputerUseAgentPrompt,
  buildDesktopComputerUseSummary,
  configureProviderMcp,
  defaultComputerUseEnv,
  installCuaDriverRuntime,
  installDshRuntime,
  installLcuRuntime,
  openSystemPermission,
  refreshManagedLcuExtension,
  removeComputerUseMcpServer,
  revealCuaHelperApp,
  revealDshHelperApp,
  runCuaDriverDoctor,
  runLcuDoctor,
  toggleComputerUseMcpServer,
  updateDshConsentMode
} from "$lib/server/app/desktopComputerUse";
import type {
  ComputerUseProviderId,
  DesktopComputerUseActionRequest,
  DesktopComputerUseResponse
} from "$lib/shared/desktop";

function parseProviderId(raw: unknown): ComputerUseProviderId {
  if (raw === "lcu" || raw === "dsh-cua" || raw === "cua-driver") return raw;
  throw new Error("Unsupported Computer Use provider.");
}

async function liveSummary(
  runtime: ReturnType<typeof getRuntime>,
  options: { checkUpdates?: boolean; connectEnabled?: boolean; reconcile?: boolean } = {}
) {
  const settings = runtime.getSettings();
  const runtimeServers = effectiveMcpServers(settings);
  if (options.reconcile) {
    await reconcileMcpServers(runtimeServers, {
      workspaceDir: config.webWorkspaceDir,
      connectEnabled: Boolean(options.connectEnabled)
    });
  }
  const env = defaultComputerUseEnv(config.dataDir);
  return buildDesktopComputerUseSummary(
    settings,
    getMcpServerStatuses(runtimeServers, config.webWorkspaceDir),
    env,
    { checkUpdates: Boolean(options.checkUpdates) }
  );
}

export const GET: RequestHandler = async ({ url }) => {
  const runtime = getRuntime();
  const checkUpdates = url.searchParams.get("checkUpdates") === "1";
  const summary = await liveSummary(runtime, { checkUpdates });
  return json({ ok: true, summary } satisfies DesktopComputerUseResponse, {
    headers: { "Cache-Control": "no-store" }
  });
};

export const POST: RequestHandler = async ({ request }) => {
  const runtime = getRuntime();
  const env = defaultComputerUseEnv(config.dataDir);
  let requestedProvider: ComputerUseProviderId | undefined;
  try {
    const body = (await request.json()) as DesktopComputerUseActionRequest;
    const action = body.action;
    if (body.providerId === "lcu" || body.providerId === "dsh-cua" || body.providerId === "cua-driver") {
      requestedProvider = body.providerId;
    }

    if (action === "refresh" || action === "check-updates") {
      const summary = await liveSummary(runtime, { checkUpdates: action === "check-updates" });
      return json({ ok: true, summary } satisfies DesktopComputerUseResponse);
    }

    if (action === "open-permission") {
      if (body.permission !== "accessibility" && body.permission !== "screen-recording") {
        throw new Error("Unsupported macOS permission target.");
      }
      await openSystemPermission(env, body.permission);
      const summary = await liveSummary(runtime);
      return json({ ok: true, summary } satisfies DesktopComputerUseResponse);
    }

    const providerId = parseProviderId(body.providerId);

    if (action === "reveal-helper") {
      if (providerId === "dsh-cua") {
        await revealDshHelperApp(env);
      } else if (providerId === "cua-driver") {
        await revealCuaHelperApp(env);
      } else {
        throw new Error("This Computer Use engine does not provide a macOS helper app.");
      }
      const summary = await liveSummary(runtime);
      return json({ ok: true, summary } satisfies DesktopComputerUseResponse);
    }

    if (action === "install" || action === "upgrade") {
      if (providerId === "lcu") {
        const installed = await installLcuRuntime(env);
        const nextServers = await configureProviderMcp(runtime.getSettings(), "lcu", env, { enabled: true });
        replaceMcpServers(runtime, nextServers);
        const lcuExtension = refreshManagedLcuExtension(env, installed.binPath);
        const summary = await liveSummary(runtime, { reconcile: true, connectEnabled: true, checkUpdates: true });
        const extensionNote = lcuExtension.refreshed
          ? " The managed Pi extension was refreshed."
          : lcuExtension.reason
            ? ` The managed Pi extension was not refreshed: ${lcuExtension.reason}`
            : "";
        return json({
          ok: true,
          summary,
          message: `LCU ${installed.version} installed and MCP configured.${extensionNote}`
        } satisfies DesktopComputerUseResponse);
      }

      if (providerId === "cua-driver") {
        const installed = await installCuaDriverRuntime(env);
        const nextServers = await configureProviderMcp(runtime.getSettings(), "cua-driver", env, { enabled: true });
        replaceMcpServers(runtime, nextServers);
        const summary = await liveSummary(runtime, { reconcile: true, connectEnabled: true, checkUpdates: true });
        return json({
          ok: true,
          summary,
          message: `Cua Driver ${installed.version} installed and MCP configured.`
        } satisfies DesktopComputerUseResponse);
      }

      const installed = await installDshRuntime(env);
      const nextServers = await configureProviderMcp(runtime.getSettings(), "dsh-cua", env, {
        consentMode: body.consentMode,
        enabled: true
      });
      replaceMcpServers(runtime, nextServers);
      const summary = await liveSummary(runtime, { reconcile: true, connectEnabled: true, checkUpdates: true });
      return json({
        ok: true,
        summary,
        message: `DeepSeek Harness CUA ${installed.version} installed and MCP configured.`
      } satisfies DesktopComputerUseResponse);
    }

    if (action === "configure-mcp") {
      const nextServers = await configureProviderMcp(runtime.getSettings(), providerId, env, {
        consentMode: body.consentMode,
        enabled: true
      });
      replaceMcpServers(runtime, nextServers);
      const lcuExtension = providerId === "lcu" ? refreshManagedLcuExtension(env) : undefined;
      const summary = await liveSummary(runtime, { reconcile: true, connectEnabled: true });
      const message = lcuExtension?.refreshed
        ? "The managed Pi extension was refreshed."
        : lcuExtension?.reason
          ? `The managed Pi extension was not refreshed: ${lcuExtension.reason}`
          : undefined;
      return json({ ok: true, summary, ...(message ? { message } : {}) } satisfies DesktopComputerUseResponse);
    }

    if (action === "reconnect") {
      const targetId = COMPUTER_USE_MCP_IDS[providerId];
      const target = effectiveMcpServers(runtime.getSettings()).find((item) => item.id === targetId);
      if (!target) throw new Error(`Computer Use MCP server is not configured: ${targetId}`);
      if (target.enabled === false) throw new Error("Enable this Computer Use engine before reconnecting.");
      try {
        await reconnectMcpServer(target, { workspaceDir: config.webWorkspaceDir });
      } catch {
        // The live status carries the redacted error + stdio stderr for the UI.
      }
      const summary = await liveSummary(runtime);
      const view = summary.providers.find((item) => item.id === providerId);
      if (view && view.connectionState !== "connected") {
        const reason = view.lastError || `Connection state: ${view.connectionState}`;
        return json({
          ok: false,
          summary,
          error: reason,
          agentPrompt: buildComputerUseAgentPrompt(providerId, reason, env.platform, env.arch)
        } satisfies DesktopComputerUseResponse, { status: 400 });
      }
      return json({ ok: true, summary } satisfies DesktopComputerUseResponse);
    }

    if (action === "enable" || action === "disable") {
      const enabled = action === "enable";
      const currentServers = runtime.getSettings().mcpServers ?? [];
      const targetId = COMPUTER_USE_MCP_IDS[providerId];
      const nextServers =
        enabled && !currentServers.some((server) => server.id === targetId)
          ? await configureProviderMcp(runtime.getSettings(), providerId, env, { enabled: true })
          : toggleComputerUseMcpServer(runtime.getSettings(), providerId, enabled);
      replaceMcpServers(runtime, nextServers);
      const summary = await liveSummary(runtime, { reconcile: true, connectEnabled: enabled });
      return json({ ok: true, summary } satisfies DesktopComputerUseResponse);
    }

    if (action === "remove-mcp") {
      const nextServers = removeComputerUseMcpServer(runtime.getSettings(), providerId);
      replaceMcpServers(runtime, nextServers);
      const summary = await liveSummary(runtime, { reconcile: true, connectEnabled: false });
      return json({ ok: true, summary } satisfies DesktopComputerUseResponse);
    }

    if (action === "set-consent") {
      if (providerId !== "dsh-cua") throw new Error("Consent mode only applies to DeepSeek Harness CUA.");
      const mode = body.consentMode === "elicit" ? "elicit" : "allow";
      const nextServers = updateDshConsentMode(runtime.getSettings(), mode);
      replaceMcpServers(runtime, nextServers);
      const target = effectiveMcpServers(runtime.getSettings()).find((item) => item.id === COMPUTER_USE_MCP_IDS["dsh-cua"]);
      if (target && target.enabled !== false) {
        await reconnectMcpServer(target, { workspaceDir: config.webWorkspaceDir }).catch(() => {});
      }
      const summary = await liveSummary(runtime);
      return json({ ok: true, summary } satisfies DesktopComputerUseResponse);
    }

    if (action === "doctor") {
      if (providerId === "lcu") {
        const result = await runLcuDoctor(env);
        const summary = await liveSummary(runtime);
        return json({
          ok: true,
          summary,
          doctorOutput: result.output,
          agentPrompt: result.ok
            ? undefined
            : buildComputerUseAgentPrompt("lcu", result.output, env.platform, env.arch)
        } satisfies DesktopComputerUseResponse);
      }
      if (providerId === "cua-driver") {
        const result = await runCuaDriverDoctor(env);
        const summary = await liveSummary(runtime);
        return json({
          ok: true,
          summary,
          doctorOutput: result.output,
          agentPrompt: result.ok
            ? undefined
            : buildComputerUseAgentPrompt("cua-driver", result.output, env.platform, env.arch)
        } satisfies DesktopComputerUseResponse);
      }
      // For DeepSeek Harness CUA, reconnect MCP as the live health check.
      const target = effectiveMcpServers(runtime.getSettings()).find((item) => item.id === COMPUTER_USE_MCP_IDS["dsh-cua"]);
      if (!target) throw new Error("DeepSeek Harness CUA MCP server is not configured yet.");
      if (target.enabled === false) throw new Error("Enable DeepSeek Harness CUA before running a connection check.");
      await reconnectMcpServer(target, { workspaceDir: config.webWorkspaceDir });
      const summary = await liveSummary(runtime);
      const view = summary.providers.find((item) => item.id === "dsh-cua");
      const output = view?.connectionState === "connected"
        ? `Connected to DeepSeek Harness CUA (${view.toolCount} tools ready).`
        : view?.lastError || `Connection state: ${view?.connectionState ?? "unknown"}`;
      return json({
        ok: true,
        summary,
        doctorOutput: output,
        agentPrompt: view?.connectionState === "connected"
          ? undefined
          : buildComputerUseAgentPrompt("dsh-cua", output, env.platform, env.arch)
      } satisfies DesktopComputerUseResponse);
    }

    throw new Error(`Unsupported Computer Use action: ${String(action)}`);
  } catch (cause) {
    const errorMessage = cause instanceof Error ? cause.message : String(cause);
    const summary = await liveSummary(runtime).catch(() => null);
    return json(
      {
        ok: false,
        summary: summary ?? {
          platform: env.platform,
          arch: env.arch,
          activeProviderId: null,
          permissions: { supported: env.platform === "darwin", canOpenSystemSettings: env.platform === "darwin", items: [] },
          providers: []
        },
        error: errorMessage,
        agentPrompt: requestedProvider
          ? buildComputerUseAgentPrompt(requestedProvider, errorMessage, env.platform, env.arch)
          : undefined
      } satisfies DesktopComputerUseResponse,
      { status: 400 }
    );
  }
};
