<script lang="ts">
  import BookOpen from "reicon-svelte/icons/BookOpen";
  import type { A2uiDigestCardNode } from "@molibot/shared/a2ui/types";
  import type { A2uiRenderContext } from "../context";

  let {
    node,
    ctx
  }: {
    node: A2uiDigestCardNode;
    ctx: A2uiRenderContext;
  } = $props();

  let isCjk = $derived(/[\u4e00-\u9fff]/.test(`${node.title}${node.summary ?? ""}`));

  function openUrl(): void {
    if (!node.url || !ctx.onAction) return;
    ctx.onAction({ kind: "open_url", url: node.url, label: node.title });
  }

  function triggerAction(): void {
    if (!node.actionPrompt || !ctx.onAction) return;
    ctx.onAction({ kind: "send_prompt", prompt: node.actionPrompt, label: node.actionLabel });
  }
</script>

<article class="a2ui-digest">
  {#if node.image}
    <div class="a2ui-digest-cover">
      <img src={node.image} alt={node.title} loading="lazy" />
    </div>
  {/if}

  <div class="a2ui-digest-content">
    <div class="a2ui-digest-eyebrow">
      {#if node.category}
        <span class="a2ui-digest-category">{node.category}</span>
      {/if}
      {#if node.source}
        <span class="a2ui-digest-source">{node.source}</span>
      {/if}
      {#if node.date}
        <span class="a2ui-digest-meta tnum">{node.date}</span>
      {/if}
      {#if node.readTime}
        <span class="a2ui-digest-meta tnum"><BookOpen size={11} aria-hidden="true" />{node.readTime}</span>
      {/if}
      {#if node.badge}
        <span class="a2ui-digest-badge">{node.badge}</span>
      {/if}
    </div>

    <h4 class="a2ui-digest-title">{node.title}</h4>

    {#if node.summary}
      <p class="a2ui-digest-summary">{node.summary}</p>
    {/if}

    {#if node.highlights?.length}
      <ul class="a2ui-digest-highlights">
        {#each node.highlights as point, idx (idx)}
          <li>{point}</li>
        {/each}
      </ul>
    {/if}

    {#if node.tags?.length || node.url || node.actionPrompt}
      <footer class="a2ui-digest-foot">
        {#if node.tags?.length}
          <div class="a2ui-digest-tags">
            {#each node.tags as tag (tag)}
              <span class="a2ui-digest-tag">{tag}</span>
            {/each}
          </div>
        {/if}
        <div class="a2ui-digest-actions">
          {#if node.url && ctx.onAction}
            <button type="button" class="a2ui-btn is-ghost" onclick={openUrl}>
              {isCjk ? "查看原文" : "Open source"}
            </button>
          {/if}
          {#if node.actionPrompt && ctx.onAction}
            <button type="button" class="a2ui-btn is-secondary" onclick={triggerAction}>
              {node.actionLabel || (isCjk ? "继续深读" : "Read deeper")}
            </button>
          {/if}
        </div>
      </footer>
    {/if}
  </div>
</article>
