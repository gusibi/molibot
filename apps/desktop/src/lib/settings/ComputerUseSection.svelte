<script lang="ts">
  import CheckCircle from "reicon-svelte/icons/CheckCircle";
  import Desktop from "reicon-svelte/icons/Desktop";
  import Download from "reicon-svelte/icons/Download";
  import FolderOpen from "reicon-svelte/icons/FolderOpen";
  import MonitorRecorder from "reicon-svelte/icons/MonitorRecorder";
  import Refresh from "reicon-svelte/icons/Refresh";
  import ShieldCheck from "reicon-svelte/icons/ShieldCheck";
  import SquareArrowUp from "reicon-svelte/icons/SquareArrowUp";
  import TriangleWarning from "reicon-svelte/icons/TriangleWarning";
  import { invoke } from "@tauri-apps/api/core";
  import type {
    ComputerUseConsentMode,
    ComputerUsePermissionId,
    ComputerUseProviderView,
    DesktopComputerUseSummary
  } from "@molibot/desktop-contract";
  import RefreshButton from "../components/ui/RefreshButton.svelte";
  import SelectControl from "../components/ui/SelectControl.svelte";
  import SettingGroup from "../components/ui/SettingGroup.svelte";
  import SettingsActionMessage from "../components/ui/SettingsActionMessage.svelte";
  import StatusBadge from "../components/ui/StatusBadge.svelte";
  import SettingsSwitch from "./SettingsSwitch.svelte";
  import { computerUseStore, executeComputerUseAction, loadComputerUse } from "../stores/computerUse.svelte";
  import { session } from "../stores/session.svelte";

  let { onAskAgent }: { onAskAgent?: (prompt: string) => void } = $props();

  $effect(() => {
    if (session.serviceReady && session.endpoint && session.endpoint !== computerUseStore.endpoint) {
      void loadComputerUse(session.endpoint);
    }
  });

  const PLACEHOLDER_SUMMARY: DesktopComputerUseSummary = {
    platform: "darwin",
    arch: "arm64",
    activeProviderId: null,
    permissions: {
      supported: true,
      canOpenSystemSettings: false,
      items: [
        { id: "accessibility", supported: true },
        { id: "screen-recording", supported: true }
      ]
    },
    providers: [
      {
        id: "lcu",
        name: "LCU (ChatGPT Computer Use)",
        tagline: "Reuse the local ChatGPT desktop app's signed Computer Use runtime over MCP.",
        docsUrl: "https://github.com/amontlabs/lcu",
        mcpServerId: "computer-use-lcu",
        installed: false,
        installSource: "none",
        installedVersion: "",
        latestVersion: "",
        updateAvailable: false,
        commandDisplay: "",
        mcpConfigured: false,
        mcpEnabled: false,
        connectionState: "disconnected",
        toolCount: 0,
        lastError: "",
        prerequisites: [],
        supportedOnPlatform: true
      },
      {
        id: "dsh-cua",
        name: "DeepSeek Harness CUA",
        tagline: "Run DeepSeek Harness's built-in cua-mcp profile over stdio for native desktop control.",
        docsUrl: "https://github.com/deepseek-ai/deepseek-harness/tree/master/packages/computer-use",
        mcpServerId: "computer-use-dsh",
        installed: false,
        installSource: "none",
        installedVersion: "",
        latestVersion: "",
        updateAvailable: false,
        commandDisplay: "",
        mcpConfigured: false,
        mcpEnabled: false,
        connectionState: "disconnected",
        toolCount: 0,
        lastError: "",
        consentMode: "allow",
        prerequisites: [],
        supportedOnPlatform: true
      },
      {
        id: "cua-driver",
        name: "Cua Driver",
        tagline: "Open-source native desktop and browser automation from trycua/cua over MCP, designed to drive apps without stealing focus.",
        docsUrl: "https://github.com/trycua/cua",
        mcpServerId: "computer-use-cua",
        installed: false,
        installSource: "none",
        installedVersion: "",
        latestVersion: "",
        updateAvailable: false,
        commandDisplay: "",
        mcpConfigured: false,
        mcpEnabled: false,
        connectionState: "disconnected",
        toolCount: 0,
        lastError: "",
        helperAppName: "CuaDriver.app",
        helperAppAvailable: false,
        prerequisites: [],
        supportedOnPlatform: true
      }
    ]
  };

  const hydrated = $derived(Boolean(computerUseStore.summary));
  const summary = $derived(computerUseStore.summary ?? PLACEHOLDER_SUMMARY);
  const activeProvider = $derived(
    summary.providers.find((provider) => provider.id === summary.activeProviderId) ?? null
  );
  const dshProvider = $derived(
    summary.providers.find((provider) => provider.id === "dsh-cua") ?? null
  );
  const dshHelperGuideVisible = $derived(
    summary.permissions.supported && Boolean(dshProvider?.installed)
  );
  const dshHelperName = $derived(dshProvider?.helperAppName || "DSH Computer Use.app");
  const cuaProvider = $derived(
    summary.providers.find((provider) => provider.id === "cua-driver") ?? null
  );
  const cuaHelperGuideVisible = $derived(
    summary.permissions.supported && Boolean(cuaProvider?.installed)
  );
  const cuaHelperName = $derived(cuaProvider?.helperAppName || "CuaDriver.app");

  function providerBusy(id: ComputerUseProviderView["id"], action?: string): boolean {
    const current = computerUseStore.busyByProvider[id];
    if (!current) return false;
    return action ? current === action : true;
  }

  function mcpBadgeState(provider: ComputerUseProviderView): "ready" | "warning" | "error" | "disconnected" | "pending" {
    if (!provider.mcpConfigured) return "disconnected";
    if (!provider.mcpEnabled || provider.connectionState === "disabled") return "disconnected";
    if (provider.connectionState === "connected") return "ready";
    if (provider.connectionState === "connecting") return "pending";
    if (provider.connectionState === "error") return "error";
    return "warning";
  }

  function mcpBadgeLabel(provider: ComputerUseProviderView): string {
    if (!provider.mcpConfigured) return session.text.computerUseMcpNotConfigured;
    if (!provider.mcpEnabled || provider.connectionState === "disabled") return session.text.computerUseMcpDisabled;
    if (provider.connectionState === "connected") {
      return session.text.computerUseMcpConnected.replace("{count}", String(provider.toolCount));
    }
    if (provider.connectionState === "connecting") return session.text.computerUseMcpConnecting;
    if (provider.connectionState === "error") return session.text.computerUseMcpError;
    return session.text.computerUseMcpDisconnected;
  }

  function fallbackTroubleshootPrompt(provider: ComputerUseProviderView, reason: string): string {
    return [
      `请帮我排查 ${provider.name} 的 MCP 连接或安装问题。`,
      reason ? `错误信息：${reason}` : "",
      `文档参考：${provider.docsUrl}`
    ].filter(Boolean).join("\n");
  }

  async function openExternal(url: string): Promise<void> {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return;
      if ("__TAURI_INTERNALS__" in window) {
        await invoke("open_external_url", { url: parsed.href });
      } else {
        window.open(parsed.href, "_blank", "noopener,noreferrer");
      }
    } catch {
      // Ignore malformed URLs.
    }
  }

  async function handleAskAgent(prompt: string): Promise<void> {
    if (!prompt.trim()) return;
    try {
      await navigator.clipboard.writeText(prompt);
    } catch {
      // Clipboard may be unavailable; callback still handles navigation.
    }
    onAskAgent?.(prompt);
  }

  function handleToggle(provider: ComputerUseProviderView, nextEnabled: boolean): void {
    void executeComputerUseAction(nextEnabled ? "enable" : "disable", { providerId: provider.id });
  }

  function handleConsentChange(provider: ComputerUseProviderView, value: string): void {
    const mode: ComputerUseConsentMode = value === "elicit" ? "elicit" : "allow";
    void executeComputerUseAction("set-consent", { providerId: provider.id, consentMode: mode });
  }

  function permissionLabel(id: ComputerUsePermissionId): { title: string; hint: string } {
    if (id === "accessibility") {
      return {
        title: session.text.computerUsePermAccessibility,
        hint: session.text.computerUsePermAccessibilityHint
      };
    }
    return {
      title: session.text.computerUsePermScreenRecording,
      hint: session.text.computerUsePermScreenRecordingHint
    };
  }
</script>

<div class="cu-page">
    <div class="cu-overview" data-active={activeProvider ? "true" : "false"}>
      <div class="cu-overview-copy">
        <StatusBadge
          state={!hydrated ? "pending" : activeProvider ? (activeProvider.connectionState === "error" ? "error" : "ready") : "disconnected"}
          label={!hydrated ? session.text.loading : activeProvider ? activeProvider.name : session.text.computerUseNotInstalled}
        />
        <p>
          {activeProvider
            ? session.text.computerUseOverviewActive.replace("{name}", activeProvider.name)
            : session.text.computerUseOverviewIdle}
        </p>
      </div>
      <div class="cu-overview-actions">
        <button
          class="secondary-button"
          type="button"
          disabled={!hydrated || computerUseStore.checkingUpdates}
          onclick={() => session.endpoint && void loadComputerUse(session.endpoint, { checkUpdates: true })}
        >
          <Refresh size={14} aria-hidden="true" />
          <span>{computerUseStore.checkingUpdates ? session.text.computerUseCheckingUpdates : session.text.computerUseCheckUpdates}</span>
        </button>
        <RefreshButton
          loading={computerUseStore.loading || computerUseStore.checkingUpdates}
          label={session.text.artifactRefresh}
          onclick={() => session.endpoint && void loadComputerUse(session.endpoint)}
        />
      </div>
    </div>

    {#if computerUseStore.actionMessage}
      <SettingsActionMessage message={computerUseStore.actionMessage} tone="success" />
    {/if}

    {#if computerUseStore.globalError}
      <SettingsActionMessage message={computerUseStore.globalError} tone="error" />
    {/if}

    <div class="cu-provider-list">
      {#each summary.providers as provider (provider.id)}
        {@const missingPrereqs = provider.prerequisites.filter((item) => !item.ok)}
        {@const busy = !hydrated || providerBusy(provider.id)}
        {@const providerError = computerUseStore.errorByProvider[provider.id]}
        {@const liveMcpError = provider.mcpEnabled && !providerError ? provider.lastError : ""}
        {@const displayError = providerError || liveMcpError}
        {@const troubleshootPrompt = computerUseStore.agentPromptByProvider[provider.id] || (displayError ? fallbackTroubleshootPrompt(provider, displayError) : "")}
        {@const doctorOutput = computerUseStore.doctorOutputByProvider[provider.id]}
        <article
          class="settings-card cu-provider-card"
          data-provider={provider.id}
          data-active={provider.mcpEnabled ? "true" : "false"}
        >
          <header class="cu-provider-head">
            <div class="cu-provider-identity">
              <span class="cu-provider-icon" aria-hidden="true">
                <Desktop size={18} />
              </span>
              <div class="cu-provider-title-group">
                <div class="cu-provider-title-row">
                  <h4>{provider.name}</h4>
                  <StatusBadge
                    state={!hydrated ? "pending" : mcpBadgeState(provider)}
                    label={!hydrated ? session.text.loading : mcpBadgeLabel(provider)}
                  />
                </div>
                <p>{provider.tagline}</p>
              </div>
            </div>
            <div class="cu-provider-toggle">
              <SettingsSwitch
                checked={provider.mcpEnabled}
                disabled={busy || !provider.supportedOnPlatform || (!provider.installed && !provider.mcpConfigured)}
                ariaLabel={session.text.computerUseToggleAria.replace("{name}", provider.name)}
                onCheckedChange={(checked) => handleToggle(provider, checked)}
              />
            </div>
          </header>

          <div class="cu-provider-meta">
            <span class="cu-meta-chip tnum" data-state={provider.installed ? "ok" : "muted"}>
              {#if provider.installed}
                {provider.installedVersion
                  ? session.text.computerUseVersionCurrent.replace("{version}", provider.installedVersion)
                  : session.text.computerUseInstalled}
              {:else}
                {session.text.computerUseNotInstalled}
              {/if}
            </span>

            {#if provider.latestVersion}
              {#if provider.updateAvailable}
                <span class="cu-meta-chip tnum" data-state="update">
                  {session.text.computerUseUpdateAvailable.replace("{version}", provider.latestVersion)}
                </span>
              {:else if provider.installed}
                <span class="cu-meta-chip tnum" data-state="muted">
                  {session.text.computerUseUpToDate}
                </span>
              {:else}
                <span class="cu-meta-chip tnum" data-state="muted">
                  {session.text.computerUseVersionLatest.replace("{version}", provider.latestVersion)}
                </span>
              {/if}
            {/if}

            {#if provider.commandDisplay}
              <code class="cu-command-path" title={provider.commandDisplay}>{provider.commandDisplay}</code>
            {/if}
          </div>

          {#if !provider.supportedOnPlatform && provider.unsupportedReason}
            <p class="cu-prereq-banner" data-tone="warning">
              <TriangleWarning size={14} aria-hidden="true" />
              <span>{provider.unsupportedReason}</span>
            </p>
          {/if}

          {#if provider.prerequisites.length > 0}
            <div class="cu-prereq-list">
              {#each provider.prerequisites as prereq (prereq.id)}
                <div class="cu-prereq-row" data-ok={prereq.ok ? "true" : "false"}>
                  {#if prereq.ok}
                    <CheckCircle size={14} aria-hidden="true" />
                  {:else}
                    <TriangleWarning size={14} aria-hidden="true" />
                  {/if}
                  <span class="cu-prereq-label">{prereq.label}</span>
                  {#if prereq.detail}
                    <span class="cu-prereq-detail">{prereq.detail}</span>
                  {/if}
                  {#if !prereq.ok && prereq.helpUrl}
                    <button
                      class="text-button cu-prereq-link"
                      type="button"
                      onclick={() => void openExternal(prereq.helpUrl!)}
                    >
                      <span>{session.text.computerUseDownloadPrereq}</span>
                      <SquareArrowUp size={12} aria-hidden="true" />
                    </button>
                  {/if}
                </div>
              {/each}
            </div>
          {/if}

          {#if provider.id === "dsh-cua" && provider.mcpConfigured}
            <div class="cu-consent-row">
              <span class="cu-consent-label">{session.text.computerUseConsentLabel}</span>
              <SelectControl
                value={provider.consentMode ?? "allow"}
                disabled={busy}
                ariaLabel={session.text.computerUseConsentLabel}
                options={[
                  { value: "allow", label: session.text.computerUseConsentAllow },
                  { value: "elicit", label: session.text.computerUseConsentElicit }
                ]}
                onChange={(value) => handleConsentChange(provider, value)}
              />
            </div>
          {/if}

          {#if displayError}
            <div class="cu-error-box" role="alert">
              <p>{displayError}</p>
              <div class="cu-error-actions">
                {#if provider.mcpEnabled}
                  <button
                    class="secondary-button"
                    type="button"
                    disabled={busy}
                    onclick={() => void executeComputerUseAction("reconnect", { providerId: provider.id })}
                  >
                    {providerBusy(provider.id, "reconnect") ? session.text.computerUseReconnecting : session.text.computerUseReconnect}
                  </button>
                {/if}
                {#if troubleshootPrompt}
                  <button
                    class="secondary-button"
                    type="button"
                    onclick={() => void handleAskAgent(troubleshootPrompt)}
                  >
                    {session.text.computerUseAskAgent}
                  </button>
                {/if}
              </div>
            </div>
          {/if}

          {#if doctorOutput}
            <div class="cu-doctor-box">
              <div class="cu-doctor-head">
                <strong>{session.text.computerUseDoctorResult}</strong>
                {#if computerUseStore.agentPromptByProvider[provider.id]}
                  <button
                    class="text-button"
                    type="button"
                    onclick={() => void handleAskAgent(computerUseStore.agentPromptByProvider[provider.id])}
                  >
                    {session.text.computerUseAskAgent}
                  </button>
                {/if}
              </div>
              <pre>{doctorOutput}</pre>
            </div>
          {/if}

          <footer class="cu-provider-actions">
            {#if !provider.installed}
              <button
                class="primary-button"
                type="button"
                disabled={busy || !provider.supportedOnPlatform || missingPrereqs.length > 0}
                onclick={() => void executeComputerUseAction("install", { providerId: provider.id })}
              >
                <Download size={14} aria-hidden="true" />
                <span>{providerBusy(provider.id, "install") ? session.text.computerUseInstalling : session.text.computerUseInstallAndConfigure}</span>
              </button>
            {:else if !provider.mcpConfigured}
              <button
                class="primary-button"
                type="button"
                disabled={busy || !provider.supportedOnPlatform}
                onclick={() => void executeComputerUseAction("configure-mcp", { providerId: provider.id })}
              >
                <span>{providerBusy(provider.id, "configure-mcp") ? session.text.computerUseConfiguringMcp : session.text.computerUseConfigureMcp}</span>
              </button>
            {/if}

            {#if provider.installed && provider.updateAvailable && provider.latestVersion}
              <button
                class="primary-button"
                type="button"
                disabled={busy}
                onclick={() => void executeComputerUseAction("upgrade", { providerId: provider.id })}
              >
                <Download size={14} aria-hidden="true" />
                <span>
                  {providerBusy(provider.id, "upgrade")
                    ? session.text.computerUseUpgrading
                    : session.text.computerUseUpgrade.replace("{version}", provider.latestVersion)}
                </span>
              </button>
            {/if}

            {#if provider.installed}
              <button
                class="secondary-button"
                type="button"
                disabled={busy || (provider.id === "dsh-cua" && !provider.mcpEnabled)}
                onclick={() => void executeComputerUseAction("doctor", { providerId: provider.id })}
              >
                <span>{providerBusy(provider.id, "doctor") ? session.text.computerUseRunningDoctor : session.text.computerUseRunDoctor}</span>
              </button>
            {/if}

            {#if provider.mcpConfigured}
              <button
                class="secondary-button"
                type="button"
                disabled={busy}
                onclick={() => void executeComputerUseAction("remove-mcp", { providerId: provider.id })}
              >
                {session.text.computerUseRemoveMcp}
              </button>
            {/if}

            <button
              class="text-button cu-docs-link"
              type="button"
              onclick={() => void openExternal(provider.docsUrl)}
            >
              <span>{session.text.computerUseDocs}</span>
              <SquareArrowUp size={12} aria-hidden="true" />
            </button>
          </footer>
        </article>
      {/each}
    </div>

    <p class="cu-exclusive-note">{session.text.computerUseExclusiveHint}</p>

    <SettingGroup
      title={session.text.computerUsePermissionsTitle}
      description={summary.permissions.supported ? session.text.computerUsePermissionsHint : session.text.computerUsePermissionsUnsupported}
    >
      {#if summary.permissions.supported}
        {#each summary.permissions.items as perm (perm.id)}
          {@const copy = permissionLabel(perm.id)}
          <div class="settings-row cu-permission-row">
            <div class="cu-permission-copy">
              <span class="cu-permission-icon" aria-hidden="true">
                {#if perm.id === "accessibility"}
                  <ShieldCheck size={16} />
                {:else}
                  <MonitorRecorder size={16} />
                {/if}
              </span>
              <div>
                <strong>{copy.title}</strong>
                <p>{copy.hint}</p>
              </div>
            </div>
            <button
              class="secondary-button"
              type="button"
              disabled={Boolean(computerUseStore.openingPermission) || !summary.permissions.canOpenSystemSettings}
              onclick={() => void executeComputerUseAction("open-permission", { permission: perm.id })}
            >
              <span>{session.text.computerUseOpenSystemSettings}</span>
              <SquareArrowUp size={12} aria-hidden="true" />
            </button>
          </div>
        {/each}
        {#if dshHelperGuideVisible}
          <div class="cu-helper-guide" data-provider="dsh-cua">
            <div class="cu-helper-guide-head">
              <div class="cu-helper-guide-copy">
                <span class="cu-helper-guide-icon" aria-hidden="true">
                  <Desktop size={16} />
                </span>
                <div>
                  <strong>{session.text.computerUseDshHelperTitle}</strong>
                  <p>{session.text.computerUseDshHelperHint.replace("{app}", dshHelperName)}</p>
                </div>
              </div>
              {#if dshProvider?.helperAppAvailable}
                <button
                  class="secondary-button cu-helper-reveal"
                  type="button"
                  disabled={providerBusy("dsh-cua")}
                  onclick={() => void executeComputerUseAction("reveal-helper", { providerId: "dsh-cua" })}
                >
                  <FolderOpen size={14} aria-hidden="true" />
                  <span>{session.text.computerUseRevealHelper}</span>
                </button>
              {/if}
            </div>
            <ol class="cu-helper-steps">
              <li>{session.text.computerUseDshHelperStepLocate.replace("{app}", dshHelperName)}</li>
              <li>{session.text.computerUseDshHelperStepGrant.replace("{app}", dshHelperName)}</li>
              <li>{session.text.computerUseDshHelperStepRestart}</li>
            </ol>
          </div>
        {/if}
        {#if cuaHelperGuideVisible}
          <div class="cu-helper-guide" data-provider="cua-driver">
            <div class="cu-helper-guide-head">
              <div class="cu-helper-guide-copy">
                <span class="cu-helper-guide-icon" aria-hidden="true">
                  <Desktop size={16} />
                </span>
                <div>
                  <strong>{session.text.computerUseCuaHelperTitle}</strong>
                  <p>{session.text.computerUseCuaHelperHint.replace("{app}", cuaHelperName)}</p>
                </div>
              </div>
              {#if cuaProvider?.helperAppAvailable}
                <button
                  class="secondary-button cu-helper-reveal"
                  type="button"
                  disabled={providerBusy("cua-driver")}
                  onclick={() => void executeComputerUseAction("reveal-helper", { providerId: "cua-driver" })}
                >
                  <FolderOpen size={14} aria-hidden="true" />
                  <span>{session.text.computerUseRevealHelper}</span>
                </button>
              {/if}
            </div>
            <ol class="cu-helper-steps">
              <li>{session.text.computerUseCuaHelperStepLocate.replace("{app}", cuaHelperName)}</li>
              <li>{session.text.computerUseCuaHelperStepGrant.replace("{app}", cuaHelperName)}</li>
              <li>{session.text.computerUseCuaHelperStepRestart}</li>
            </ol>
          </div>
        {/if}
      {:else}
        <div class="settings-row">
          <p class="cu-permission-empty">{session.text.computerUsePermissionsUnsupported}</p>
        </div>
      {/if}
    </SettingGroup>
  </div>
