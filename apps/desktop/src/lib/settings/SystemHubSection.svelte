<script lang="ts">
  import SettingsTabs from "./SettingsTabs.svelte";
  import SystemSection from "./SystemSection.svelte";
  import RuntimeEnvSection from "./RuntimeEnvSection.svelte";
  import SettingGroup from "../components/ui/SettingGroup.svelte";
  import SettingRow from "../components/ui/SettingRow.svelte";
  import StatusBadge from "../components/ui/StatusBadge.svelte";
  import { session } from "../stores/session.svelte";
  import type { SystemHubTab } from "./settingsNavigation";

  let {
    activeTab = $bindable<SystemHubTab>("runtime"),
    appVersion = null,
    serviceVersion = null,
    serviceState = "disconnected",
    serviceStateText = "",
    ownership = null,
    ownershipText = "",
    serviceEndpoint = null,
    serviceEndpointText = "",
    serviceReady = false,
    servicePort = $bindable(3000),
    servicePortBusy = false,
    diagnosticsCopied = false,
    onRestartService,
    onCopyDiagnostics
  }: {
    activeTab?: SystemHubTab;
    appVersion?: string | null;
    serviceVersion?: string | null;
    serviceState?: "ready" | "disconnected" | "error" | "incompatible";
    serviceStateText?: string;
    ownership?: string | null;
    ownershipText?: string;
    serviceEndpoint?: string | null;
    serviceEndpointText?: string;
    serviceReady?: boolean;
    servicePort?: number;
    servicePortBusy?: boolean;
    diagnosticsCopied?: boolean;
    onRestartService: () => void;
    onCopyDiagnostics: () => void;
  } = $props();

  const tabs = $derived([
    { id: "runtime" as const, label: session.text.systemTabRuntime },
    { id: "service" as const, label: session.text.systemTabService },
    { id: "diagnostics" as const, label: session.text.systemTabDiagnostics }
  ]);
</script>

<SettingsTabs
  {tabs}
  active={activeTab}
  ariaLabel={session.text.systemSettings}
  idPrefix="system-hub"
  onSelect={(id) => (activeTab = id)}
/>

{#if activeTab === "runtime"}
  <div id="system-hub-runtime-panel" role="tabpanel" aria-labelledby="system-hub-runtime-tab">
    <SystemSection />
  </div>
{:else if activeTab === "service"}
  <div id="system-hub-service-panel" role="tabpanel" aria-labelledby="system-hub-service-tab">
    <SettingGroup title={session.text.service}>
      <SettingRow title={session.text.service} description={serviceEndpointText}>
        <StatusBadge label={ownershipText} state={serviceState} />
      </SettingRow>
      <SettingRow title={session.text.servicePort} description={session.text.servicePortDescription}>
        <input class="row-input" type="number" min="1024" max="65535" step="1" autocomplete="off" aria-label={session.text.servicePort} bind:value={servicePort} disabled={!serviceReady || servicePortBusy} />
      </SettingRow>
      <SettingRow title={session.text.restartService} description={session.text.restartServiceDescription}>
        <button class="secondary-button" type="button" onclick={onRestartService} disabled={!serviceReady || ownership !== "managed" || servicePortBusy}>
          {servicePortBusy ? session.text.restartingService : session.text.saveAndRestart}
        </button>
      </SettingRow>
    </SettingGroup>
    <RuntimeEnvSection />
  </div>
{:else}
  <div id="system-hub-diagnostics-panel" role="tabpanel" aria-labelledby="system-hub-diagnostics-tab">
    <SettingGroup title={session.text.diagnostics} description={session.text.diagnosticsHint}>
      <SettingRow title={session.text.diagAppVersion}>
        <span class="diag-value">{appVersion ?? session.text.unknownValue}</span>
      </SettingRow>
      <SettingRow title={session.text.diagServiceVersion}>
        <span class="diag-value">{serviceVersion ?? session.text.unknownValue}</span>
      </SettingRow>
      <SettingRow title={session.text.diagOwnership}>
        <span class="diag-value">{ownershipText}</span>
      </SettingRow>
      <SettingRow title={session.text.diagEndpoint}>
        <span class="diag-value">{serviceEndpoint ?? session.text.unavailable}</span>
      </SettingRow>
      <SettingRow title={session.text.diagState}>
        <StatusBadge label={serviceStateText} state={serviceState} />
      </SettingRow>
      <SettingRow title={session.text.copyDiagnostics} description={diagnosticsCopied ? session.text.copied : ""}>
        <button class="secondary-button" class:motion-success={diagnosticsCopied} type="button" onclick={onCopyDiagnostics}>
          {diagnosticsCopied ? session.text.copied : session.text.copyDiagnostics}
        </button>
      </SettingRow>
    </SettingGroup>
  </div>
{/if}
