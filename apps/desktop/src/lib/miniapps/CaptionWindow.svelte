<script lang="ts">
  import { onMount } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { listen } from "@tauri-apps/api/event";

  interface CaptionLine {
    speaker?: string;
    text: string;
    translation?: string;
  }

  interface CaptionPayload {
    visible: boolean;
    title?: string;
    lines: CaptionLine[];
  }

  let payload = $state<CaptionPayload>({ visible: false, lines: [] });
  let disposed = false;
  let unlisten: (() => void) | null = null;

  onMount(() => {
    void (async () => {
      const off = await listen<CaptionPayload>("captions-update", (event) => {
        if (!disposed) payload = event.payload;
      });
      if (disposed) {
        off();
        return;
      }
      unlisten = off;
      try {
        const current = await invoke<CaptionPayload>("caption_window_state");
        if (!disposed) payload = current;
      } catch {
        // The window renders its idle shell until the first update arrives.
      }
    })();
    return () => {
      disposed = true;
      unlisten?.();
    };
  });
</script>

{#if payload.visible && payload.lines.length}
  <section class="caption-window" data-tauri-drag-region aria-live="polite" aria-label={payload.title ?? "Live captions"}>
    <header class="caption-window-head" data-tauri-drag-region>
      <span class="caption-window-title" data-tauri-drag-region>{payload.title ?? "Live captions"}</span>
      <span class="caption-window-grip" aria-hidden="true"></span>
    </header>
    <ol class="caption-window-lines">
      {#each payload.lines as line, index (index)}
        <li class="caption-window-line" class:caption-window-line-latest={index === payload.lines.length - 1}>
          {#if line.speaker}
            <span class="caption-window-speaker">{line.speaker}</span>
          {/if}
          <span class="caption-window-text">{line.text}</span>
          {#if line.translation}
            <span class="caption-window-translation">{line.translation}</span>
          {/if}
        </li>
      {/each}
    </ol>
  </section>
{/if}

<style>
  :global(html),
  :global(body),
  :global(#app) {
    margin: 0;
    padding: 0;
    background: transparent !important;
    overflow: hidden;
    width: 100%;
    height: 100%;
  }

  .caption-window {
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 100%;
    height: 100%;
    padding: 12px 22px 16px;
    border-radius: 20px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    background: rgba(16, 17, 21, 0.82);
    box-shadow: 0 18px 50px rgba(0, 0, 0, 0.36), inset 0 1px 0 rgba(255, 255, 255, 0.09);
    backdrop-filter: blur(22px) saturate(1.35);
    -webkit-backdrop-filter: blur(22px) saturate(1.35);
    color: #f7f8fb;
    font-family: "Geist Sans", "PingFang SC", "Hiragino Sans GB", system-ui, sans-serif;
    overflow: hidden;
    user-select: none;
  }

  .caption-window-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 16px;
  }

  .caption-window-title {
    font-size: 11px;
    font-weight: 500;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: rgba(247, 248, 251, 0.56);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .caption-window-grip {
    width: 28px;
    height: 4px;
    border-radius: 999px;
    background: rgba(247, 248, 251, 0.2);
  }

  .caption-window-lines {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 0;
    padding: 0;
    list-style: none;
    min-height: 0;
    overflow: hidden;
  }

  .caption-window-line {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 8px;
    font-size: 14px;
    line-height: 1.38;
    color: rgba(247, 248, 251, 0.62);
    max-height: 42px;
    overflow: hidden;
  }

  .caption-window-line-latest {
    color: #ffffff;
    font-size: 18px;
    font-weight: 500;
    line-height: 1.35;
    max-height: 78px;
  }

  .caption-window-speaker {
    flex: none;
    padding: 1px 7px;
    border-radius: 999px;
    background: rgba(124, 162, 255, 0.22);
    color: #b9d0ff;
    font-size: 0.72em;
    font-weight: 600;
    letter-spacing: 0.01em;
  }

  .caption-window-text {
    white-space: normal;
    overflow-wrap: anywhere;
  }

  .caption-window-translation {
    display: block;
    width: 100%;
    font-size: 0.82em;
    line-height: 1.4;
    color: #a9d7c8;
  }

  @media (prefers-reduced-transparency: reduce) {
    .caption-window {
      background: #14151a;
      backdrop-filter: none;
      -webkit-backdrop-filter: none;
    }
  }
</style>
