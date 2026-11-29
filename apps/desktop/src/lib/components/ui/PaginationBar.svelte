<script lang="ts">
  import Button from "./Button.svelte";
  import SelectControl from "./SelectControl.svelte";

  let {
    summary,
    page,
    totalPages,
    busy = false,
    previousLabel,
    nextLabel,
    onPrevious,
    onNext,
    pageSize = undefined,
    pageSizeOptions = undefined,
    pageSizeLabel = undefined,
    onPageSizeChange = undefined,
    class: className = ""
  }: {
    summary: string;
    page: number;
    totalPages: number;
    busy?: boolean;
    previousLabel: string;
    nextLabel: string;
    onPrevious: () => void;
    onNext: () => void;
    pageSize?: number;
    pageSizeOptions?: ReadonlyArray<number>;
    pageSizeLabel?: string;
    onPageSizeChange?: (size: number) => void;
    class?: string;
  } = $props();
</script>

<div class={`observatory-pagination${className ? ` ${className}` : ""}`}>
  <span>{summary}</span>
  <div>
    {#if pageSize !== undefined && pageSizeOptions && onPageSizeChange}
      <label>
        {#if pageSizeLabel}{pageSizeLabel}{/if}
        <SelectControl
          value={String(pageSize)}
          ariaLabel={pageSizeLabel ?? "Page size"}
          options={pageSizeOptions.map((value) => ({ value: String(value), label: String(value) }))}
          onChange={(value) => onPageSizeChange(Number(value))}
        />
      </label>
    {/if}
    <Button size="compact" disabled={page <= 1 || busy} onclick={onPrevious}>{previousLabel}</Button>
    <Button size="compact" disabled={page >= totalPages || busy} onclick={onNext}>{nextLabel}</Button>
  </div>
</div>
