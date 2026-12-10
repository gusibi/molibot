<script lang="ts">
  import type { A2uiComparisonNode, A2uiTableCellValue } from "@molibot/shared/a2ui/types";

  let { node }: { node: A2uiComparisonNode } = $props();

  function formatCell(val: A2uiTableCellValue | undefined): string {
    if (val === null || val === undefined) return "—";
    return String(val);
  }
</script>

<div class="a2ui-comparison-wrap">
  <table class="a2ui-comparison">
    <thead>
      <tr>
        <th class="a2ui-comparison-criteria"></th>
        {#each node.items as item (item.id)}
          <th class="a2ui-comparison-col" class:highlight={item.highlight}>
            <div class="a2ui-comparison-col-head">
              <span class="a2ui-comparison-col-title">{item.title}</span>
              {#if item.badge}
                <span class="a2ui-comparison-badge">{item.badge}</span>
              {/if}
            </div>
            {#if item.subtitle}
              <span class="a2ui-comparison-col-sub">{item.subtitle}</span>
            {/if}
          </th>
        {/each}
      </tr>
    </thead>
    <tbody>
      {#each node.rows as row, idx (row.label + idx)}
        <tr>
          <th class="a2ui-comparison-row-label" scope="row">{row.label}</th>
          {#each node.items as item (item.id)}
            {@const val = row.values[item.id]}
            <td class="a2ui-comparison-cell tnum" class:highlight={item.highlight}>
              {#if val === true}
                <span class="a2ui-comparison-bool is-yes" aria-label="Yes">✓</span>
              {:else if val === false}
                <span class="a2ui-comparison-bool is-no" aria-label="No">✗</span>
              {:else}
                {formatCell(val)}
              {/if}
            </td>
          {/each}
        </tr>
      {/each}
    </tbody>
  </table>
</div>
