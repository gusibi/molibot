<script lang="ts">
  import type { Snippet } from "svelte";
  import SettingGroup from "./SettingGroup.svelte";

  type TestResult = { ok: boolean; result?: unknown; error?: unknown };

  let {
    title,
    busy,
    runLabel,
    busyLabel,
    result = null,
    formClass = "",
    runDisabled = false,
    runArea = undefined,
    extra = undefined,
    onRun,
    children
  }: {
    title: string;
    busy: boolean;
    runLabel: string;
    busyLabel: string;
    result?: TestResult | null;
    formClass?: string;
    runDisabled?: boolean;
    /** Replaces the default run button (e.g. to prepend picked-file info). */
    runArea?: Snippet;
    /** Rendered between the run actions and the raw result (e.g. test audio). */
    extra?: Snippet;
    onRun: () => void;
    children: Snippet;
  } = $props();
</script>

<SettingGroup {title} contentClass="tool-test-card">
  <div class={`settings-form${formClass ? ` ${formClass}` : ""}`}>{@render children()}</div>
  <div class="settings-row-actions tool-test-actions">
    {#if runArea}
      {@render runArea()}
    {:else}
      <button class="secondary-button" type="button" disabled={busy || runDisabled} onclick={onRun}>
        {busy ? busyLabel : runLabel}
      </button>
    {/if}
  </div>
  {#if extra}{@render extra()}{/if}
  {#if result}
    <pre class:run-history-failed={!result.ok} class="tool-test-result">{JSON.stringify(result.result ?? result.error, null, 2)}</pre>
  {/if}
</SettingGroup>
