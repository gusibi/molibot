<script lang="ts">
  let {
    message = "",
    tone = "success",
    class: className = ""
  }: {
    message?: string;
    /** success → aria-live polite, error → role alert, status → role status, plain → no role. */
    tone?: "success" | "error" | "status" | "plain";
    class?: string;
  } = $props();
</script>

{#if message}
  <p
    class={`settings-action-message${className ? ` ${className}` : ""}`}
    data-tone={tone}
    role={tone === "error" ? "alert" : tone === "status" ? "status" : undefined}
    aria-live={tone === "success" ? "polite" : undefined}
  >{message}</p>
{/if}
