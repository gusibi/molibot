<script lang="ts">
  import IosSwitch from "../../components/ui/IosSwitch.svelte";
  import SelectControl from "../../components/ui/SelectControl.svelte";
  import type { A2uiFormCardNode } from "@molibot/shared/a2ui/types";
  import type { A2uiRenderContext } from "../context";

  let {
    node,
    ctx
  }: {
    node: A2uiFormCardNode;
    ctx: A2uiRenderContext;
  } = $props();

  let values = $state<Record<string, string | number | boolean>>({});
  let errorFieldId = $state<string | null>(null);
  let initializedSig = $state("");

  $effect(() => {
    const sig = node.fields.map((f) => `${f.id}:${String(f.defaultValue ?? "")}`).join("|");
    if (sig !== initializedSig) {
      initializedSig = sig;
      const initial: Record<string, string | number | boolean> = {};
      for (const f of node.fields) {
        if (f.defaultValue !== undefined) {
          initial[f.id] = f.defaultValue;
        } else if (f.kind === "switch") {
          initial[f.id] = false;
        } else if (f.kind === "select" && f.options?.length) {
          initial[f.id] = f.options[0].value;
        } else {
          initial[f.id] = "";
        }
      }
      values = initial;
      errorFieldId = null;
    }
  });

  let isCjk = $derived(
    /[\u4e00-\u9fff]/.test(`${node.title ?? ""}${node.fields[0]?.label ?? ""}`)
  );

  function setField(id: string, val: string | number | boolean): void {
    values = { ...values, [id]: val };
    if (errorFieldId === id) errorFieldId = null;
  }

  function handleSubmit(event: SubmitEvent): void {
    event.preventDefault();
    if (!ctx.onAction) return;
    for (const f of node.fields) {
      if (f.required && f.kind !== "switch") {
        const v = values[f.id];
        if (v === undefined || v === null || String(v).trim() === "") {
          errorFieldId = f.id;
          return;
        }
      }
    }
    const lines = node.fields.map((f) => {
      const v = values[f.id];
      const display =
        f.kind === "switch"
          ? v
            ? (isCjk ? "是" : "Yes")
            : (isCjk ? "否" : "No")
          : String(v ?? "").trim() || "—";
      return `- ${f.label}: ${display}`;
    });
    const prefix = node.submitPrompt?.trim() || (isCjk ? "已填写表单信息：" : "Submitted form:");
    ctx.onAction({
      kind: "send_prompt",
      prompt: `${prefix}\n${lines.join("\n")}`,
      label: node.submitLabel
    });
  }
</script>

<form class="a2ui-form" onsubmit={handleSubmit}>
  {#if node.title || node.description}
    <div class="a2ui-form-head">
      {#if node.title}
        <h5 class="a2ui-form-title">{node.title}</h5>
      {/if}
      {#if node.description}
        <p class="a2ui-form-desc">{node.description}</p>
      {/if}
    </div>
  {/if}

  <div class="a2ui-form-fields">
    {#each node.fields as field (field.id)}
      <div class="a2ui-form-field" class:is-switch={field.kind === "switch"} class:has-error={errorFieldId === field.id}>
        <label class="a2ui-form-label" for={`a2ui-f-${field.id}`}>
          <span>{field.label}</span>
          {#if field.required}
            <span class="a2ui-form-req" aria-hidden="true">*</span>
          {/if}
        </label>

        {#if field.kind === "switch"}
          <IosSwitch
            checked={Boolean(values[field.id])}
            ariaLabel={field.label}
            onCheckedChange={(checked) => setField(field.id, checked)}
          />
        {:else if field.kind === "select" && field.options?.length}
          <SelectControl
            value={String(values[field.id] ?? field.options[0].value)}
            options={field.options}
            ariaLabel={field.label}
            onChange={(val) => setField(field.id, val)}
          />
        {:else if field.kind === "textarea"}
          <textarea
            id={`a2ui-f-${field.id}`}
            class="a2ui-form-input is-textarea"
            rows={3}
            placeholder={field.placeholder ?? ""}
            value={String(values[field.id] ?? "")}
            oninput={(e) => setField(field.id, (e.currentTarget as HTMLTextAreaElement).value)}
          ></textarea>
        {:else}
          <input
            id={`a2ui-f-${field.id}`}
            class="a2ui-form-input"
            type={field.kind === "number" ? "number" : field.kind === "date" ? "date" : field.kind === "time" ? "time" : "text"}
            placeholder={field.placeholder ?? ""}
            value={String(values[field.id] ?? "")}
            oninput={(e) => setField(field.id, (e.currentTarget as HTMLInputElement).value)}
          />
        {/if}

        {#if field.help}
          <span class="a2ui-form-help">{field.help}</span>
        {/if}
      </div>
    {/each}
  </div>

  {#if ctx.onAction}
    <div class="a2ui-form-foot">
      <button type="submit" class="a2ui-btn is-primary">
        {node.submitLabel || (isCjk ? "提交" : "Submit")}
      </button>
    </div>
  {/if}
</form>
