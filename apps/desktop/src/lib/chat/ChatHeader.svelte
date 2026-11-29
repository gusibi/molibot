<script lang="ts">
  import { onDestroy } from "svelte";
  import type { Snippet } from "svelte";
  import { emptyWindowHeader, windowHeader } from "./windowHeader";

  /**
   * A page publishes its identity through this component instead of rendering
   * its own title bar. It renders nothing: the session head lives inside the
   * content card (`ChatSessionHead`), so the pane owns its title in one surface
   * and no page repeats a header row. Pages keep ownership of their title state
   * and action handlers.
   */
  let {
    title,
    sourceLabel = "",
    agentLabel = "",
    agentAvatar = "",
    onAgentClick = null,
    subtitle = "",
    searching = false,
    actions = null
  }: {
    title: string;
    sourceLabel?: string;
    agentLabel?: string;
    agentAvatar?: string;
    onAgentClick?: (() => void) | null;
    subtitle?: string;
    searching?: boolean;
    actions?: Snippet | null;
  } = $props();

  const owner = Symbol("window-header");

  $effect(() => {
    windowHeader.set({ title, sourceLabel, agentLabel, agentAvatar, onAgentClick, subtitle, searching, actions, owner });
  });

  onDestroy(() => {
    windowHeader.update((current) => current.owner === owner ? { ...emptyWindowHeader } : current);
  });
</script>
