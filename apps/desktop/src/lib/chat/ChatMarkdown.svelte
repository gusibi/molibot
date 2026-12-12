<script lang="ts">
  import { onDestroy, onMount, tick } from "svelte";
  import AngleDown from "reicon-svelte/icons/AngleDown";
  import type { Translation } from "../i18n";
  import { renderMarkdown } from "../markdown";
  import { markdownBody } from "../markdownInteractions";
  import { splitDiagramBlocks } from "../artifacts/mermaidBlocks";
  import MermaidDiagram from "../artifacts/MermaidDiagram.svelte";
  import D2Diagram from "../artifacts/D2Diagram.svelte";
  import type { ComposerInvocation } from "./composerSuggestionCatalog";

  export let source: string;
  export let copy: Translation;
  export let className = "message-bubble markdown-body";
  export let onContextMenu: ((event: MouseEvent) => void) | undefined = undefined;
  export let contentKey = "answer";
  export let endpoint = "";
  export let resolveImage: ((href: string) => string | undefined) | undefined = undefined;
  export let userMessage = false;
  export let invocation: ComposerInvocation | null = null;
  export let onOpenMiniApp: ((appId: string) => void) | undefined = undefined;

  let dark = false;
  let diagrams = new Map<string, { status: "ok"; svg: string } | { status: "failed" }>();
  let renderToken = 0;
  let observer: MutationObserver | undefined;
  let root: HTMLElement;
  let headings: { level: string; label: string }[] = [];
  const outlineHeadingSelector = ":is(h1, h2, h3)[data-answer-heading]";
  $: segments = splitDiagramBlocks(source);
  $: mermaidSegments = segments.filter((segment): segment is Extract<typeof segment, { kind: "mermaid" }> => segment.kind === "mermaid");
  $: diagramKey = `${dark}:${mermaidSegments.map((segment) => `${segment.id}:${segment.content}`).join("|")}`;
  $: void collectHeadings(root, source);

  function detectDark(): void {
    const explicit = document.documentElement.getAttribute("data-resolved-appearance");
    dark = explicit === "dark" || (!explicit && matchMedia("(prefers-color-scheme: dark)").matches);
  }

  onMount(() => {
    detectDark();
    observer = new MutationObserver(detectDark);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-resolved-appearance"] });
  });
  onDestroy(() => observer?.disconnect());

  $: if (diagramKey) {
    const token = ++renderToken;
    const current = segments;
    void (async () => {
      const next = new Map<string, { status: "ok"; svg: string } | { status: "failed" }>();
      const currentMermaidSegments = current.filter((segment): segment is Extract<typeof segment, { kind: "mermaid" }> => segment.kind === "mermaid");
      if (!currentMermaidSegments.length) {
        diagrams = next;
        return;
      }
      try {
        const mermaid = (await import("mermaid")).default;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          suppressErrorRendering: true,
          theme: dark ? "dark" : "default"
        });
        for (const segment of currentMermaidSegments) {
          try {
            const { svg } = await mermaid.render(`chat-${segment.id}-${token}`, segment.content);
            next.set(segment.id, { status: "ok", svg });
          } catch { next.set(segment.id, { status: "failed" }); }
        }
      } catch {
        for (const segment of currentMermaidSegments) next.set(segment.id, { status: "failed" });
      }
      if (token === renderToken) diagrams = next;
    })();
  }

  function html(
    content: string,
    segmentIndex: number,
    imageResolver: typeof resolveImage,
    leadingInvocation: ComposerInvocation | null,
    showUserReferences: boolean,
    labels: Translation,
    openMiniAppLabel: string | undefined
  ): string {
    return renderMarkdown(content, labels.copyCode, {
      labels: {
        wrapLines: labels.wrapLines,
        previewArtifact: labels.markdownPreviewArtifact,
        openTable: labels.markdownOpenTable
      },
      resolveImage: imageResolver,
      headingPrefix: `${contentKey}-${segmentIndex}`,
      userMessage: showUserReferences,
      leadingInvocation: segmentIndex === 0 ? leadingInvocation : null,
      openMiniAppLabel
    });
  }

  function handleInvocationClick(event: MouseEvent): void {
    if (invocation?.kind === "miniapp" && event.target instanceof Element &&
      event.target.closest("button[data-open-invoked-app]")) {
      onOpenMiniApp?.(invocation.token.slice(1));
    }
  }

  async function collectHeadings(container: HTMLElement | undefined, markdown: string): Promise<void> {
    if (!container || markdown.length < 1200) {
      headings = [];
      return;
    }
    await tick();
    if (root !== container || source !== markdown) return;
    headings = Array.from(container.querySelectorAll(outlineHeadingSelector), (heading) => ({
      level: heading.tagName,
      label: heading.textContent?.trim() ?? ""
    }));
  }

  function jumpToHeading(index: number): void {
    const heading = root?.querySelectorAll<HTMLElement>(outlineHeadingSelector)[index];
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
      block: "start"
    });
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
<div class={className} use:markdownBody={copy} onclick={handleInvocationClick} oncontextmenu={onContextMenu} bind:this={root}>
  {#if headings.length >= 4}
    <details class="answer-outline">
      <summary>{copy.answerOutline}<AngleDown size={14} aria-hidden="true" /></summary>
      <nav aria-label={copy.answerOutline}>
        {#each headings as heading, index (index)}
          <button type="button" class:subheading={heading.level !== "H1"} onclick={() => jumpToHeading(index)}>{heading.label}</button>
        {/each}
      </nav>
    </details>
  {/if}
  {#each segments as segment, index (`${segment.kind}-${index}`)}
    {#if segment.kind === "markdown"}
      <div class="chat-markdown-segment">
        {@html html(segment.content, index, resolveImage, invocation, userMessage, copy, onOpenMiniApp ? copy.miniAppCardOpen : undefined)}
      </div>
    {:else}
      {#if segment.kind === "mermaid"}
        {@const rendered = diagrams.get(segment.id)}
        <MermaidDiagram source={segment.content} {rendered} {copy} />
      {:else}
        <D2Diagram source={segment.content} {copy} {endpoint} theme={dark ? "dark" : "light"} />
      {/if}
    {/if}
  {/each}
</div>
