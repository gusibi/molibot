import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { Message } from "@earendil-works/pi-ai";
import type { SessionFileEntry } from "./session.js";

export function sessionImagesDir(contextFile: string): string {
  return contextFile.replace(/\.jsonl?$/, ".images");
}

function hash(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function saveImage(dir: string, bytes: Buffer): string {
  const digest = hash(bytes);
  const file = join(dir, digest);
  if (!existsSync(file)) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const temp = join(dir, randomUUID());
    try {
      writeFileSync(temp, bytes, { mode: 0o600, flag: "wx" });
      renameSync(temp, file);
    } finally {
      rmSync(temp, { force: true });
    }
  }
  return digest;
}

type ImageBlock = { type: "image"; mimeType: string; data: unknown };
type ImageTransform = (block: ImageBlock) => ImageBlock;

// Restrict the disk codec to image content blocks. Tool arguments and results'
// arbitrary details may contain user JSON that resembles an image reference.
function mapMessage(message: AgentMessage, transform: ImageTransform) {
  if ((message.role !== "user" && message.role !== "toolResult") || !Array.isArray(message.content)) return message;
  return { ...message, content: message.content.map(block => block?.type === "image" ? transform(block) : block) };
}

function mapEntry(entry: SessionFileEntry, transform: ImageTransform) {
  if (entry.type === "message") return { ...entry, message: mapMessage(entry.message, transform) };
  if (entry.type === "compaction") return { ...entry, keptMessages: entry.keptMessages.map(m => mapMessage(m, transform)) };
  return entry;
}

// Rewriting a header or marking delivery also rewrites the JSONL. Keep legacy
// inline blocks in those existing entries; newly appended entries use references.
const inlineSource = new WeakMap<ImageBlock, string>();
const restoredRefs = new WeakMap<ImageBlock, { dir: string; digest: string }>();

function encoder(file: string, preserveLegacy = false): ImageTransform {
  const dir = sessionImagesDir(file);
  return block => {
    if (preserveLegacy && inlineSource.get(block) === dir) return block;
    const source = restoredRefs.get(block);
    if (source?.dir === dir) {
      // Preserve field order (source identity comparisons use JSON.stringify).
      return Object.fromEntries(Object.keys(block).map(key =>
        [key, key === "data" ? { sha256: source.digest } : Reflect.get(block, key)]
      )) as ImageBlock;
    }
    if (typeof block.data !== "string") return block;
    const bytes = Buffer.from(block.data, "base64");
    // Preserve noncanonical legacy/provider data exactly.
    if (bytes.toString("base64") !== block.data) return block;
    return { ...block, data: { sha256: saveImage(dir, bytes) } };
  };
}

// Metadata and transcript scans should not read historical image bytes. Resolve
// the digest only when a caller accesses the model-facing data property.
function decoder(file: string): ImageTransform {
  const dir = sessionImagesDir(file);
  return block => {
    const ref = block.data;
    if (typeof ref === "string") inlineSource.set(block, dir);
    if (!ref || typeof ref !== "object" || !("sha256" in ref)) return block;
    const digest = ref.sha256;
    if (typeof digest === "string" && /^[a-f0-9]{64}$/.test(digest)) restoredRefs.set(block, { dir, digest });
    function setData(value: string) {
      restoredRefs.delete(block);
      Object.defineProperty(block, "data", { value, enumerable: true, writable: true, configurable: true });
    }
    Object.defineProperty(block, "data", {
      set: setData,
      enumerable: true, configurable: true,
      get() {
        if (typeof digest !== "string" || !/^[a-f0-9]{64}$/.test(digest)) throw new Error("Invalid session image reference");
        const bytes = readFileSync(join(dir, digest));
        if (hash(bytes) !== digest) throw new Error("Session image checksum mismatch");
        const data = bytes.toString("base64");
        setData(data);
        return data;
      }
    });
    return block;
  };
}

export function serializeImageEntries(file: string, entries: SessionFileEntry[], preserveLegacy = false): string {
  const encode = encoder(file, preserveLegacy);
  return entries.map(entry => JSON.stringify(mapEntry(entry, encode))).join("\n") + "\n";
}

export function restoreImageEntries(file: string, entries: SessionFileEntry[]): SessionFileEntry[] {
  const decode = decoder(file);
  // mapEntry replaces the disk reference with a lazy Base64 string property.
  return entries.map(entry => mapEntry(entry, decode)) as SessionFileEntry[];
}

export function writeImageSnapshot(file: string, messages: AgentMessage[]): void {
  const encode = encoder(file);
  writeFileSync(file, JSON.stringify(messages.map(message => mapMessage(message, encode)), null, 2), "utf8");
}

export function restoreImageSnapshot(file: string, messages: AgentMessage[]): AgentMessage[] {
  const decode = decoder(file);
  return messages.map(message => mapMessage(message, decode)) as AgentMessage[];
}

export function materializeSessionImages(message: Message): Message {
  if ((message.role !== "user" && message.role !== "toolResult") || !Array.isArray(message.content)) return message;
  // Pi's history store copies strict JSON without invoking getters.
  const resolveImage = (block: (typeof message.content)[number]) => {
    if (block.type !== "image" || !Object.getOwnPropertyDescriptor(block, "data")?.get) return block;
    try {
      return { ...block };
    } catch (cause) {
      throw new Error("Failed to restore a historical session image", { cause });
    }
  };
  return { ...message, content: message.content.map(resolveImage) };
}
