<script lang="ts">
  import type { A2uiAgendaNode } from "@molibot/shared/a2ui/types";

  let { node }: { node: A2uiAgendaNode } = $props();
</script>

<ol class="a2ui-agenda">
  {#each node.items as item, idx (item.time + item.title + idx)}
    <li class="a2ui-agenda-item" data-status={item.status ?? "pending"}>
      <span class="a2ui-agenda-time tnum">{item.time}</span>
      <span class="a2ui-agenda-dot" aria-hidden="true"></span>
      <div class="a2ui-agenda-body">
        <div class="a2ui-agenda-head">
          <strong class="a2ui-agenda-title">{item.title}</strong>
          {#if item.location}
            <span class="a2ui-agenda-location">{item.location}</span>
          {/if}
        </div>
        {#if item.detail}
          <p class="a2ui-agenda-detail">{item.detail}</p>
        {/if}
        {#if item.attendees?.length}
          <div class="a2ui-agenda-attendees">
            {#each item.attendees as person, pIdx (person + pIdx)}
              <span class="a2ui-agenda-attendee">{person}</span>
            {/each}
          </div>
        {/if}
      </div>
    </li>
  {/each}
</ol>
