import assert from "node:assert/strict";
import test from "node:test";
import { TelegramMediaGroupBuffer } from "$lib/server/channels/telegram/mediaGroup.js";
import {
  buildTelegramEnrichedInboundText,
  extractTelegramForwardContext,
  extractTelegramQuotedContext,
  extractTelegramRichFallbackText
} from "$lib/server/channels/telegram/inboundContext.js";
import {
  buildTelegramForceReplyMarkup,
  buildTelegramInteractionKeyboard,
  summarizeTelegramCallbackToast
} from "$lib/server/channels/telegram/interaction.js";
import { TELEGRAM_GROUP_MENU_COMMANDS } from "$lib/server/channels/telegram/commands.js";
import type { InteractionInputPrompt, InteractionView } from "$lib/server/agent/interactions/types.js";

test("TelegramMediaGroupBuffer batches entries by group key and sorts by messageId", async () => {
  const flushed: Array<number[]> = [];
  const buffer = new TelegramMediaGroupBuffer<string>(25, (entries) => {
    flushed.push(entries.map((entry) => entry.messageId));
  });

  buffer.add("chat1:grpA", { ctx: "second", messageId: 12 });
  buffer.add("chat1:grpA", { ctx: "first", messageId: 11 });
  buffer.add("chat1:grpA", { ctx: "third", messageId: 13 });

  await new Promise((resolve) => setTimeout(resolve, 60));
  buffer.dispose();

  assert.deepEqual(flushed, [[11, 12, 13]]);
});

test("inboundContext extracts Telegram native quote over full reply and preserves forward origin", () => {
  const quoteText = extractTelegramQuotedContext({
    quote: { text: "specific highlighted phrase" },
    reply_to_message: { text: "full original message", from: { username: "alice" } }
  });
  assert.equal(quoteText, "[Quoted text]\nspecific highlighted phrase");

  const replyText = extractTelegramQuotedContext({
    reply_to_message: { text: "previous answer", from: { is_bot: true } }
  });
  assert.equal(replyText, "[Replying to assistant]\nprevious answer");

  const forward = extractTelegramForwardContext({
    forward_origin: { type: "channel", chat: { title: "Tech Daily" }, author_signature: "Editor" }
  });
  assert.equal(forward, "[Forwarded from channel: Tech Daily (Editor)]");

  const enriched = buildTelegramEnrichedInboundText("explain this", {
    quote: { text: "highlighted line" },
    forward_origin: { type: "channel", chat: { title: "News" } }
  });
  assert.equal(enriched, "[Forwarded from channel: News]\n\n[Quoted text]\nhighlighted line\n\nexplain this");
});

test("extractTelegramRichFallbackText covers sticker, location, video, and video_note", () => {
  assert.equal(extractTelegramRichFallbackText({ sticker: { emoji: "🔥" } }), "(sticker 🔥)");
  assert.equal(extractTelegramRichFallbackText({ location: { latitude: 31.23, longitude: 121.47 } }), "(location: 31.23, 121.47)");
  assert.equal(extractTelegramRichFallbackText({ video: { file_id: "v1" } }), "(video received)");
  assert.equal(extractTelegramRichFallbackText({ video_note: { file_id: "vn1" } }), "(video note received)");
});

test("Telegram interaction helpers support ForceReply, selected badges, compact nav rows, and toast summaries", () => {
  const input: InteractionInputPrompt = {
    requestId: "req-1",
    kind: "run.steer",
    title: "Adjust current task",
    body: "Enter new instructions.",
    cancelToken: "tok-cancel",
    expiresAt: Date.now() + 60_000
  };
  assert.deepEqual(buildTelegramForceReplyMarkup(input), {
    force_reply: true,
    selective: true,
    input_field_placeholder: "Adjust current task"
  });

  const view: InteractionView = {
    surface: "models",
    title: "Models",
    sections: [{
      rows: [{
        label: "Claude Sonnet",
        selected: true,
        actions: [{ label: "Select", token: "m1", style: "primary" }]
      }]
    }],
    actions: [
      { label: "Prev", token: "p1" },
      { label: "Menu", token: "menu" },
      { label: "Next", token: "p2" }
    ]
  };
  const keyboard = buildTelegramInteractionKeyboard(view);
  assert.equal(keyboard.inline_keyboard[0]?.[0]?.text, "✓ Select: Claude Sonnet");
  assert.equal(keyboard.inline_keyboard[1]?.length, 3);

  assert.equal(summarizeTelegramCallbackToast({ kind: "notice", message: "Switched to Claude Sonnet" }), "Switched to Claude Sonnet");
  assert.equal(summarizeTelegramCallbackToast({ kind: "view", view }), "Models");
  assert.ok(TELEGRAM_GROUP_MENU_COMMANDS.some((item) => item.command === "menu"));
});
