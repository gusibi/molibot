<script lang="ts">
  import Check from "reicon-svelte/icons/Check";
  import ChevronLeft from "reicon-svelte/icons/ChevronLeft";
  import ChevronRight from "reicon-svelte/icons/ChevronRight";
  import AudioPlayer from "../../components/AudioPlayer.svelte";
  import type { A2uiFlashcardNode } from "@molibot/shared/a2ui/types";
  import type { A2uiRenderContext } from "../context";

  let {
    node,
    ctx
  }: {
    node: A2uiFlashcardNode;
    ctx: A2uiRenderContext;
  } = $props();

  let index = $state(0);
  let flipped = $state(false);
  let mastered = $state<Set<number>>(new Set());

  let total = $derived(node.cards.length);
  let safeIndex = $derived(Math.min(Math.max(0, index), Math.max(0, total - 1)));
  let current = $derived(node.cards[safeIndex]);
  let isCjk = $derived(
    /[\u4e00-\u9fff]/.test(`${node.deck ?? ""}${current?.back ?? ""}`)
  );

  function go(delta: number): void {
    if (total <= 1) return;
    index = (safeIndex + delta + total) % total;
    flipped = false;
  }

  function markMastered(known: boolean): void {
    const next = new Set(mastered);
    if (known) next.add(safeIndex);
    else next.delete(safeIndex);
    mastered = next;
    if (safeIndex + 1 < total) {
      index = safeIndex + 1;
      flipped = false;
    } else if (ctx.onAction && node.actionPrompt) {
      ctx.onAction({
        kind: "send_prompt",
        prompt: `${node.actionPrompt} (${next.size}/${total})`
      });
    }
  }
</script>

{#if current}
  <div class="a2ui-flashcard">
    <div class="a2ui-flashcard-head">
      <span class="a2ui-flashcard-deck">{node.deck || (isCjk ? "学习卡片" : "Flashcards")}</span>
      <div class="a2ui-flashcard-stats tnum">
        {#if mastered.size > 0}
          <span class="a2ui-flashcard-mastered">
            <Check size={11} aria-hidden="true" />
            {mastered.size}/{total}
          </span>
        {/if}
        <span class="a2ui-flashcard-pos">{safeIndex + 1} / {total}</span>
      </div>
    </div>

    <button
      type="button"
      class="a2ui-flashcard-stage"
      class:is-flipped={flipped}
      aria-label={flipped ? (isCjk ? "翻回正面" : "Show front") : (isCjk ? "点击翻面查看答案" : "Flip card")}
      onclick={() => (flipped = !flipped)}
    >
      <div class="a2ui-flashcard-face">
        <div class="a2ui-flashcard-face-top">
          <span class="a2ui-flashcard-side">{flipped ? (isCjk ? "释义" : "Back") : (isCjk ? "正面" : "Front")}</span>
          {#if current.tag}
            <span class="a2ui-flashcard-tag">{current.tag}</span>
          {/if}
        </div>
        {#if !flipped}
          <div class="a2ui-flashcard-front">{current.front}</div>
          {#if current.frontHint}
            <div class="a2ui-flashcard-hint">{current.frontHint}</div>
          {/if}
          <div class="a2ui-flashcard-cue">{isCjk ? "点击翻面" : "Click to flip"}</div>
        {:else}
          <div class="a2ui-flashcard-back">{current.back}</div>
          {#if current.example}
            <p class="a2ui-flashcard-example">{current.example}</p>
          {/if}
        {/if}
      </div>
    </button>

    {#if current.audioSrc}
      <div class="a2ui-flashcard-audio">
        <AudioPlayer src={current.audioSrc} title={current.front} labels={ctx.copy} />
      </div>
    {/if}

    <div class="a2ui-flashcard-foot">
      <div class="a2ui-flashcard-nav">
        <button
          type="button"
          class="a2ui-flashcard-nav-btn"
          disabled={total <= 1}
          aria-label={isCjk ? "上一张" : "Previous"}
          onclick={() => go(-1)}
        >
          <ChevronLeft size={14} aria-hidden="true" />
        </button>
        <button
          type="button"
          class="a2ui-flashcard-nav-btn"
          disabled={total <= 1}
          aria-label={isCjk ? "下一张" : "Next"}
          onclick={() => go(1)}
        >
          <ChevronRight size={14} aria-hidden="true" />
        </button>
      </div>

      <div class="a2ui-flashcard-rate">
        <button type="button" class="a2ui-btn is-ghost" onclick={() => markMastered(false)}>
          {isCjk ? "再练一次" : "Review again"}
        </button>
        <button type="button" class="a2ui-btn is-primary" onclick={() => markMastered(true)}>
          {isCjk ? "记住了" : "Got it"}
        </button>
      </div>
    </div>
  </div>
{/if}
