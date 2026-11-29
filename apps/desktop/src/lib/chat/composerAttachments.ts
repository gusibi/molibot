import { mediaTypeFromName } from "@molibot/shared/filePreview";

const LONG_PASTE_CHARACTERS = 4_000;
const LONG_PASTE_LINES = 40;
const pastedText = new WeakMap<File, string>();

export function makePastedTextAttachment(text: string, files: readonly File[]): File | null {
  if (text.length < LONG_PASTE_CHARACTERS && text.split(/\r\n|\n|\r/).length < LONG_PASTE_LINES) return null;
  if (!text.trim()) return null;

  const names = new Set(files.map((file) => file.name));
  let name = "pasted-text.txt";
  for (let suffix = 2; names.has(name); suffix += 1) name = `pasted-text-${suffix}.txt`;
  const file = new File([text], name, { type: "text/plain" });
  pastedText.set(file, text);
  return file;
}

export function textFromPastedAttachment(file: File): string | undefined {
  return pastedText.get(file);
}

export function inferAttachmentKind(file: File): "image" | "audio" | "video" | "file" {
  const type = file.type.toLowerCase();
  if (type.startsWith("image/")) return "image";
  if (type.startsWith("audio/")) return "audio";
  if (type.startsWith("video/")) return "video";
  if (!type || type === "application/octet-stream") return mediaTypeFromName(file.name);
  return "file";
}
