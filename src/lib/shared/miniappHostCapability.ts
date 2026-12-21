export const MINIAPP_HOST_CAPABILITY_PROTOCOL = "molibot-miniapp-host-capability" as const;
export const MINIAPP_HOST_CAPABILITY_VERSION = 1 as const;

export type MiniAppAudioSource = "microphone" | "system";

export interface MiniAppCaptionLine {
  speaker?: string;
  text: string;
  translation?: string;
}

export type MiniAppHostCapabilityRequest =
  | {
      protocol: typeof MINIAPP_HOST_CAPABILITY_PROTOCOL;
      version: typeof MINIAPP_HOST_CAPABILITY_VERSION;
      requestId: string;
      action: "audio.start";
      meetingId: string;
      trackId: string;
      source?: MiniAppAudioSource;
    }
  | {
      protocol: typeof MINIAPP_HOST_CAPABILITY_PROTOCOL;
      version: typeof MINIAPP_HOST_CAPABILITY_VERSION;
      requestId: string;
      action: "audio.pause" | "audio.resume" | "audio.stop" | "audio.status";
    }
  | {
      protocol: typeof MINIAPP_HOST_CAPABILITY_PROTOCOL;
      version: typeof MINIAPP_HOST_CAPABILITY_VERSION;
      requestId: string;
      action: "file.save";
      filename: string;
      dataUrl: string;
    }
  | {
      protocol: typeof MINIAPP_HOST_CAPABILITY_PROTOCOL;
      version: typeof MINIAPP_HOST_CAPABILITY_VERSION;
      requestId: string;
      action: "captions.show";
      title?: string;
      lines: MiniAppCaptionLine[];
    }
  | {
      protocol: typeof MINIAPP_HOST_CAPABILITY_PROTOCOL;
      version: typeof MINIAPP_HOST_CAPABILITY_VERSION;
      requestId: string;
      action: "captions.hide";
    };

export interface MiniAppHostCapabilityResult {
  protocol: typeof MINIAPP_HOST_CAPABILITY_PROTOCOL;
  version: typeof MINIAPP_HOST_CAPABILITY_VERSION;
  requestId: string;
  type: "result";
  ok: boolean;
  payload?: Record<string, unknown>;
  error?: string;
}

export type MiniAppHostCapabilityParseResult =
  | { ok: true; value: MiniAppHostCapabilityRequest }
  | { ok: false; reason: string };

function validToken(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

export function parseMiniAppHostCapabilityMessage(value: unknown): MiniAppHostCapabilityParseResult {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false, reason: "message must be an object" };
  const raw = value as Record<string, unknown>;
  if (raw.protocol !== MINIAPP_HOST_CAPABILITY_PROTOCOL || raw.version !== MINIAPP_HOST_CAPABILITY_VERSION) {
    return { ok: false, reason: "unsupported protocol" };
  }
  if (!validToken(raw.requestId)) return { ok: false, reason: "invalid requestId" };
  if (raw.action === "audio.start") {
    if (!validToken(raw.meetingId) || !validToken(raw.trackId)) return { ok: false, reason: "invalid audio target" };
    if (raw.source !== undefined && raw.source !== "microphone" && raw.source !== "system") {
      return { ok: false, reason: "invalid audio source" };
    }
    return { ok: true, value: {
      protocol: MINIAPP_HOST_CAPABILITY_PROTOCOL,
      version: MINIAPP_HOST_CAPABILITY_VERSION,
      requestId: raw.requestId,
      action: raw.action,
      meetingId: raw.meetingId,
      trackId: raw.trackId,
      ...(raw.source ? { source: raw.source } : {})
    } };
  }
  if (["audio.pause", "audio.resume", "audio.stop", "audio.status"].includes(String(raw.action))) {
    return { ok: true, value: {
      protocol: MINIAPP_HOST_CAPABILITY_PROTOCOL,
      version: MINIAPP_HOST_CAPABILITY_VERSION,
      requestId: raw.requestId,
      action: raw.action as "audio.pause" | "audio.resume" | "audio.stop" | "audio.status"
    } };
  }
  if (raw.action === "file.save") {
    if (typeof raw.filename !== "string" || !raw.filename.trim() || raw.filename.length > 255) {
      return { ok: false, reason: "invalid filename" };
    }
    if (typeof raw.dataUrl !== "string" || !raw.dataUrl.trim()) {
      return { ok: false, reason: "invalid dataUrl" };
    }
    return { ok: true, value: {
      protocol: MINIAPP_HOST_CAPABILITY_PROTOCOL,
      version: MINIAPP_HOST_CAPABILITY_VERSION,
      requestId: raw.requestId,
      action: "file.save",
      filename: raw.filename.trim(),
      dataUrl: raw.dataUrl
    } };
  }
  if (raw.action === "captions.show") {
    if (raw.title !== undefined && (typeof raw.title !== "string" || raw.title.length > 120)) {
      return { ok: false, reason: "invalid caption title" };
    }
    if (!Array.isArray(raw.lines) || raw.lines.length === 0 || raw.lines.length > 4) {
      return { ok: false, reason: "captions must contain 1-4 lines" };
    }
    const lines: MiniAppCaptionLine[] = [];
    for (const entry of raw.lines) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return { ok: false, reason: "invalid caption line" };
      const line = entry as Record<string, unknown>;
      if (typeof line.text !== "string" || !line.text.trim() || line.text.length > 600) {
        return { ok: false, reason: "invalid caption text" };
      }
      if (line.speaker !== undefined && (typeof line.speaker !== "string" || line.speaker.length > 80)) {
        return { ok: false, reason: "invalid caption speaker" };
      }
      if (line.translation !== undefined && (typeof line.translation !== "string" || line.translation.length > 600)) {
        return { ok: false, reason: "invalid caption translation" };
      }
      lines.push({
        text: line.text.trim(),
        ...(typeof line.speaker === "string" && line.speaker.trim() ? { speaker: line.speaker.trim() } : {}),
        ...(typeof line.translation === "string" && line.translation.trim() ? { translation: line.translation.trim() } : {})
      });
    }
    return { ok: true, value: {
      protocol: MINIAPP_HOST_CAPABILITY_PROTOCOL,
      version: MINIAPP_HOST_CAPABILITY_VERSION,
      requestId: raw.requestId,
      action: "captions.show",
      ...(typeof raw.title === "string" && raw.title.trim() ? { title: raw.title.trim() } : {}),
      lines
    } };
  }
  if (raw.action === "captions.hide") {
    return { ok: true, value: {
      protocol: MINIAPP_HOST_CAPABILITY_PROTOCOL,
      version: MINIAPP_HOST_CAPABILITY_VERSION,
      requestId: raw.requestId,
      action: "captions.hide"
    } };
  }
  return { ok: false, reason: "unsupported action" };
}

export function miniAppHostCapabilityResult(
  requestId: string,
  result: { ok: true; payload?: Record<string, unknown> } | { ok: false; error: string }
): MiniAppHostCapabilityResult {
  return {
    protocol: MINIAPP_HOST_CAPABILITY_PROTOCOL,
    version: MINIAPP_HOST_CAPABILITY_VERSION,
    requestId,
    type: "result",
    ...result
  };
}
