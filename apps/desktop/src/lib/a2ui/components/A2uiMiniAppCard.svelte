<script lang="ts">
  import MiniAppResultCard from "../../miniapps/MiniAppResultCard.svelte";
  import type { A2uiMiniAppCardNode } from "@molibot/shared/a2ui/types";
  import type { A2uiRenderContext } from "../context";

  let {
    node,
    ctx
  }: {
    node: A2uiMiniAppCardNode;
    ctx: A2uiRenderContext;
  } = $props();

  let card = $derived({
    ...(node.icon ? { icon: node.icon } : {}),
    title: node.title,
    ...(node.subtitle ? { subtitle: node.subtitle } : {}),
    fields: node.fields,
    ...(node.link ? { link: node.link } : {})
  });
</script>

<MiniAppResultCard
  {card}
  openLabel={ctx.copy.miniAppCardOpen}
  onOpenLink={ctx.onOpenMiniAppLink ?? null}
/>
