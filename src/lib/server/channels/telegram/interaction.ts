import { InlineKeyboard } from "grammy";
import type {
  InteractionButton,
  InteractionInputPrompt,
  InteractionOutcome,
  InteractionView
} from "$lib/server/agent/interactions/types.js";

function compact(value: string, max = 120): string {
  const normalized = String(value ?? "").replace(/\s+/g, " ").trim();
  return normalized.length <= max ? normalized : `${normalized.slice(0, Math.max(0, max - 1))}…`;
}

export function formatTelegramInteractionView(view: InteractionView): string {
  const blocks: string[] = [`*${view.title}*`];
  if (view.body) blocks.push(view.body);
  for (const section of view.sections ?? []) {
    if (section.title) blocks.push(`*${section.title}*`);
    if (section.body) blocks.push(section.body);
    const rows = (section.rows ?? []).map((row) => {
      const mark = row.selected ? "✓ " : "";
      const detail = row.detail ? ` — ${compact(row.detail)}` : "";
      return `- ${mark}${row.label}${detail}`;
    });
    if (rows.length) blocks.push(rows.join("\n"));
  }
  if (view.note) blocks.push(`_${view.note}_`);
  return blocks.join("\n\n");
}

function formatButtonLabel(button: InteractionButton, selected = false): string {
  const base = button.label.trim();
  if (selected && !base.startsWith("✓")) {
    return `✓ ${base}`;
  }
  if (button.style === "danger" && !/^[🗑⚠✕✖❌🛑]/.test(base)) {
    return `⚠ ${base}`;
  }
  return base;
}

function addButtons(keyboard: InlineKeyboard, buttons: InteractionButton[], maxPerRow = 2): void {
  const enabled = buttons.filter((button) => Boolean(button.token && !button.disabledReason));
  if (enabled.length === 0) return;

  let column = 0;
  for (const button of enabled) {
    keyboard.text(button.label, `ix:${button.token}`);
    column += 1;
    if (column >= maxPerRow) {
      keyboard.row();
      column = 0;
    }
  }
  if (column !== 0) keyboard.row();
}

export function buildTelegramInteractionKeyboard(view: InteractionView): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  for (const section of view.sections ?? []) {
    for (const row of section.rows ?? []) {
      if (!row.actions?.length) continue;
      addButtons(
        keyboard,
        row.actions.map((action) => ({
          ...action,
          label: formatButtonLabel(
            {
              ...action,
              label: row.actions?.length === 1 ? `${action.label}: ${compact(row.label, 34)}` : action.label
            },
            Boolean(row.selected && row.actions?.length === 1)
          )
        })),
        row.actions.length === 1 ? 1 : 2
      );
    }
    if (section.actions?.length) {
      addButtons(
        keyboard,
        section.actions.map((action) => ({ ...action, label: formatButtonLabel(action) })),
        2
      );
    }
  }
  if (view.actions?.length) {
    // Bottom navigation/global actions look cleaner in compact rows of up to 3.
    addButtons(
      keyboard,
      view.actions.map((action) => ({ ...action, label: formatButtonLabel(action) })),
      view.actions.length <= 3 ? 3 : 2
    );
  }
  return keyboard;
}

export function formatTelegramInputPrompt(input: InteractionInputPrompt): string {
  return `*${input.title}*\n\n${input.body}\n\n_Reply directly to submit, or send /cancel to abort._`;
}

export function buildTelegramInputKeyboard(input: InteractionInputPrompt): InlineKeyboard {
  return new InlineKeyboard().text("Cancel / 取消", `ix:${input.cancelToken}`);
}

export function buildTelegramForceReplyMarkup(input: InteractionInputPrompt): {
  force_reply: true;
  selective: true;
  input_field_placeholder: string;
} {
  return {
    force_reply: true,
    selective: true,
    input_field_placeholder: compact(input.title, 64)
  };
}

export function summarizeTelegramCallbackToast(outcome: InteractionOutcome): string {
  if (outcome.kind === "notice") {
    return compact(outcome.message, 180);
  }
  if (outcome.kind === "input") {
    return compact(outcome.input.title, 180);
  }
  return compact(outcome.view.title, 180);
}
