<script lang="ts">
  import AngleDown from "reicon-svelte/icons/AngleDown";
  import Search from "reicon-svelte/icons/Search";
  import type { A2uiTableCellValue, A2uiTableNode } from "@molibot/shared/a2ui/types";
  import type { A2uiRenderContext } from "../context";

  let {
    node,
    ctx
  }: {
    node: A2uiTableNode;
    ctx: A2uiRenderContext;
  } = $props();

  let query = $state("");
  let sortKey = $state<string | null>(null);
  let sortDir = $state<"asc" | "desc">("asc");

  let sortable = $derived(node.sortable !== false);

  function toggleSort(key: string): void {
    if (!sortable) return;
    if (sortKey !== key) {
      sortKey = key;
      sortDir = "asc";
      return;
    }
    if (sortDir === "asc") {
      sortDir = "desc";
      return;
    }
    sortKey = null;
  }

  function formatCell(value: A2uiTableCellValue | undefined): string {
    if (value === null || value === undefined) return "—";
    if (typeof value === "boolean") return value ? "✓" : "—";
    return String(value);
  }

  function compareCell(a: A2uiTableCellValue | undefined, b: A2uiTableCellValue | undefined): number {
    if (a === b) return 0;
    if (a === null || a === undefined) return 1;
    if (b === null || b === undefined) return -1;
    if (typeof a === "number" && typeof b === "number") return a - b;
    const numA = Number(String(a).replace(/[,%$]/g, ""));
    const numB = Number(String(b).replace(/[,%$]/g, ""));
    if (Number.isFinite(numA) && Number.isFinite(numB) && String(a).trim() !== "" && String(b).trim() !== "") {
      return numA - numB;
    }
    return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
  }

  let visibleRows = $derived.by(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? node.rows.filter((row) =>
          node.columns.some((col) => formatCell(row[col.key]).toLowerCase().includes(q))
        )
      : node.rows;

    if (!sortKey) return filtered;
    const key = sortKey;
    const dir = sortDir === "asc" ? 1 : -1;
    return [...filtered].sort((left, right) => compareCell(left[key], right[key]) * dir);
  });
</script>

<div class="a2ui-table-wrap">
  {#if node.searchable}
    <div class="a2ui-table-toolbar">
      <div class="a2ui-table-search">
        <Search size={13} aria-hidden="true" />
        <input
          type="search"
          bind:value={query}
          placeholder={ctx.copy.a2uiTableFilterPlaceholder}
          aria-label={ctx.copy.a2uiTableFilterPlaceholder}
        />
      </div>
    </div>
  {/if}
  <div class="a2ui-table-scroll">
    <table class="a2ui-table">
      <thead>
        <tr>
          {#each node.columns as col (col.key)}
            <th
              data-align={col.align ?? "left"}
              aria-sort={sortKey === col.key ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
            >
              {#if sortable}
                <button
                  type="button"
                  class="a2ui-table-sort"
                  class:active={sortKey === col.key}
                  data-dir={sortKey === col.key ? sortDir : undefined}
                  onclick={() => toggleSort(col.key)}
                >
                  <span>{col.label}</span>
                  {#if sortKey === col.key}
                    <AngleDown class="a2ui-table-sort-icon" size={12} aria-hidden="true" />
                  {/if}
                </button>
              {:else}
                <span>{col.label}</span>
              {/if}
            </th>
          {/each}
        </tr>
      </thead>
      <tbody>
        {#if visibleRows.length === 0}
          <tr>
            <td class="a2ui-table-empty" colspan={node.columns.length}>
              {ctx.copy.a2uiTableEmpty}
            </td>
          </tr>
        {:else}
          {#each visibleRows as row, rowIndex (rowIndex)}
            <tr>
              {#each node.columns as col (col.key)}
                <td data-align={col.align ?? "left"} class:mono={col.mono === true}>
                  {formatCell(row[col.key])}
                </td>
              {/each}
            </tr>
          {/each}
        {/if}
      </tbody>
    </table>
  </div>
</div>
