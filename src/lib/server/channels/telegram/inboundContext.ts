export interface TelegramInboundMessageLike {
  text?: string;
  caption?: string;
  quote?: {
    text?: string;
  };
  reply_to_message?: {
    message_id?: number;
    text?: string;
    caption?: string;
    from?: {
      is_bot?: boolean;
      username?: string;
      first_name?: string;
    };
  };
  forward_origin?: {
    type?: string;
    sender_user?: { username?: string; first_name?: string };
    sender_user_name?: string;
    sender_chat?: { title?: string; username?: string };
    chat?: { title?: string; username?: string };
    author_signature?: string;
  };
  sticker?: {
    emoji?: string;
    set_name?: string;
  };
  location?: {
    latitude?: number;
    longitude?: number;
  };
  video?: {
    file_id?: string;
    file_name?: string;
    mime_type?: string;
  };
  video_note?: {
    file_id?: string;
  };
  voice?: {
    file_id?: string;
  };
  audio?: {
    file_id?: string;
  };
}

function clipText(value: string, max: number): string {
  const normalized = value.replace(/\r\n?/g, "\n").trim();
  if (normalized.length <= max) return normalized;
  return `${normalized.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

export function extractTelegramQuotedContext(msg: TelegramInboundMessageLike | undefined, maxLen = 1200): string | null {
  if (!msg) return null;

  const quoteText = typeof msg.quote?.text === "string" ? msg.quote.text.trim() : "";
  if (quoteText) {
    return `[Quoted text]\n${clipText(quoteText, maxLen)}`;
  }

  const reply = msg.reply_to_message;
  if (!reply) return null;
  const replyText = String(reply.text || reply.caption || "").trim();
  if (!replyText) return null;

  const sender = reply.from?.is_bot
    ? "assistant"
    : (reply.from?.username ? `@${reply.from.username}` : reply.from?.first_name || "user");
  return `[Replying to ${sender}]\n${clipText(replyText, maxLen)}`;
}

export function extractTelegramForwardContext(msg: TelegramInboundMessageLike | undefined): string | null {
  const origin = msg?.forward_origin;
  if (!origin || !origin.type) return null;

  if (origin.type === "channel") {
    const title = origin.chat?.title || (origin.chat?.username ? `@${origin.chat.username}` : "channel");
    const author = origin.author_signature ? ` (${origin.author_signature})` : "";
    return `[Forwarded from channel: ${title}${author}]`;
  }
  if (origin.type === "chat") {
    const title = origin.sender_chat?.title || (origin.sender_chat?.username ? `@${origin.sender_chat.username}` : "chat");
    return `[Forwarded from chat: ${title}]`;
  }
  if (origin.type === "user") {
    const name = origin.sender_user?.username
      ? `@${origin.sender_user.username}`
      : origin.sender_user?.first_name || "user";
    return `[Forwarded from ${name}]`;
  }
  if (origin.type === "hidden_user" && origin.sender_user_name) {
    return `[Forwarded from ${origin.sender_user_name}]`;
  }
  return null;
}

export function extractTelegramRichFallbackText(msg: TelegramInboundMessageLike | undefined): string | null {
  if (!msg) return null;
  if (msg.voice || msg.audio) {
    return "(voice message received; transcription unavailable)";
  }
  if (msg.sticker) {
    const emoji = msg.sticker.emoji ? ` ${msg.sticker.emoji}` : "";
    return `(sticker${emoji})`;
  }
  if (msg.location && Number.isFinite(msg.location.latitude) && Number.isFinite(msg.location.longitude)) {
    return `(location: ${msg.location.latitude}, ${msg.location.longitude})`;
  }
  if (msg.video_note) {
    return "(video note received)";
  }
  if (msg.video) {
    return "(video received)";
  }
  return null;
}

export function buildTelegramEnrichedInboundText(
  cleanedText: string,
  msg: TelegramInboundMessageLike | undefined
): string {
  const prefixParts: string[] = [];
  const forward = extractTelegramForwardContext(msg);
  if (forward) prefixParts.push(forward);
  const quoted = extractTelegramQuotedContext(msg);
  if (quoted) prefixParts.push(quoted);
  if (prefixParts.length === 0) return cleanedText;
  return `${prefixParts.join("\n\n")}\n\n${cleanedText}`.trim();
}
