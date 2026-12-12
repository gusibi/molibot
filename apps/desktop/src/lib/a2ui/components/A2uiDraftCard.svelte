<script lang="ts">
  import Check from "reicon-svelte/icons/Check";
  import Copy from "reicon-svelte/icons/Copy";
  import Edit from "reicon-svelte/icons/Edit";
  import Send from "reicon-svelte/icons/Send";
  import type { A2uiDraftCardNode } from "@molibot/shared/a2ui/types";
  import type { A2uiRenderContext } from "../context";

  let {
    node,
    ctx
  }: {
    node: A2uiDraftCardNode;
    ctx: A2uiRenderContext;
  } = $props();

  let draftText = $state("");
  let editing = $state(false);
  let copied = $state(false);
  let initializedBody = $state("");

  $effect(() => {
    if (node.body !== initializedBody) {
      initializedBody = node.body;
      draftText = node.body;
    }
  });

  let isCjk = $derived(
    /[\u4e00-\u9fff]/.test(`${node.channel ?? ""}${node.subject ?? ""}${node.body}`)
  );
  let canEdit = $derived(node.editable !== false);

  async function copyDraft(): Promise<void> {
    try {
      await navigator.clipboard.writeText(draftText);
      copied = true;
      setTimeout(() => {
        copied = false;
      }, 1600);
    } catch {
      // Clipboard unavailable in restricted context
    }
  }

  function triggerPrimary(): void {
    if (!ctx.onAction) return;
    const base = node.primaryActionPrompt?.trim() || (isCjk ? "按以下草稿执行发送：" : "Proceed with this draft:");
    ctx.onAction({
      kind: "send_prompt",
      prompt: `${base}\n\n${draftText}`,
      label: node.primaryActionLabel
    });
  }

  function triggerSecondary(): void {
    if (!ctx.onAction) return;
    const base = node.secondaryActionPrompt?.trim() || (isCjk ? "请帮我调整这条草稿的语气：" : "Please revise this draft:");
    ctx.onAction({
      kind: "fill_prompt",
      prompt: `${base}\n\n${draftText}`,
      label: node.secondaryActionLabel
    });
  }
</script>

<div class="a2ui-draft" data-tone={node.tone ?? "neutral"}>
  <header class="a2ui-draft-head">
    <div class="a2ui-draft-meta">
      {#if node.channel}
        <span class="a2ui-draft-channel">{node.channel}</span>
      {/if}
      {#if node.recipient}
        <span class="a2ui-draft-recipient">{isCjk ? "收件：" : "To: "}{node.recipient}</span>
      {/if}
      {#if node.badge}
        <span class="a2ui-draft-badge">{node.badge}</span>
      {/if}
    </div>
    <div class="a2ui-draft-tools">
      {#if canEdit}
        <button
          type="button"
          class="a2ui-draft-tool"
          class:is-active={editing}
          aria-label={isCjk ? "编辑草稿" : "Edit draft"}
          onclick={() => (editing = !editing)}
        >
          <Edit size={13} aria-hidden="true" />
          <span>{editing ? (isCjk ? "完成" : "Done") : (isCjk ? "微调" : "Edit")}</span>
        </button>
      {/if}
      <button
        type="button"
        class="a2ui-draft-tool"
        aria-label={isCjk ? "复制正文" : "Copy draft"}
        onclick={() => void copyDraft()}
      >
        {#if copied}
          <Check size={13} aria-hidden="true" />
          <span>{isCjk ? "已复制" : "Copied"}</span>
        {:else}
          <Copy size={13} aria-hidden="true" />
          <span>{isCjk ? "复制" : "Copy"}</span>
        {/if}
      </button>
    </div>
  </header>

  {#if node.subject}
    <div class="a2ui-draft-subject">{node.subject}</div>
  {/if}

  <div class="a2ui-draft-body">
    {#if editing}
      <textarea
        class="a2ui-draft-textarea"
        bind:value={draftText}
        rows={Math.min(12, Math.max(3, draftText.split("\n").length + 1))}
      ></textarea>
    {:else}
      <pre class="a2ui-draft-preview">{draftText}</pre>
    {/if}
  </div>

  {#if ctx.onAction && (node.primaryActionLabel || node.primaryActionPrompt || node.secondaryActionLabel || node.secondaryActionPrompt)}
    <footer class="a2ui-draft-foot">
      {#if node.secondaryActionLabel || node.secondaryActionPrompt}
        <button type="button" class="a2ui-btn is-secondary" onclick={triggerSecondary}>
          {node.secondaryActionLabel || (isCjk ? "修改语气" : "Revise")}
        </button>
      {/if}
      {#if node.primaryActionLabel || node.primaryActionPrompt}
        <button type="button" class="a2ui-btn is-primary" onclick={triggerPrimary}>
          <Send size={13} aria-hidden="true" />
          <span>{node.primaryActionLabel || (isCjk ? "确认发送" : "Confirm & send")}</span>
        </button>
      {/if}
    </footer>
  {/if}
</div>
