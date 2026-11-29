import { PhotonImage } from "@silvia-odwyer/photon-node";
import type { ImageContent } from "@earendil-works/pi-ai";

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_DECODE_PIXELS = 24_000_000;

function hasExifOrientation(exif: Buffer): boolean {
  if (exif.length < 8) return true;
  const order = exif.toString("ascii", 0, 2);
  if (order !== "II" && order !== "MM") return true;
  const littleEndian = order === "II";
  const offset = littleEndian ? exif.readUInt32LE(4) : exif.readUInt32BE(4);
  if (offset > exif.length - 2) return true;
  const readShort = littleEndian ? exif.readUInt16LE.bind(exif) : exif.readUInt16BE.bind(exif);
  const end = offset + 2 + 12 * readShort(offset);
  if (end > exif.length) return true;
  for (let entry = offset + 2; entry < end; entry += 12) {
    if (readShort(entry) === 0x0112) return readShort(entry + 8) !== 1;
  }
  return false;
}

function canReencodePng(bytes: Buffer): boolean {
  if (bytes.length < 33 || !bytes.subarray(0, 8).equals(PNG_SIGNATURE)
    || bytes.toString("ascii", 12, 16) !== "IHDR" || bytes[24] > 8) return false;
  const pixels = bytes.readUInt32BE(16) * bytes.readUInt32BE(20);
  if (pixels === 0 || pixels > MAX_DECODE_PIXELS) return false;

  for (let offset = 8; offset + 12 <= bytes.length;) {
    const end = offset + 8 + bytes.readUInt32BE(offset);
    if (end + 4 > bytes.length) return false;
    const kind = bytes.toString("ascii", offset + 4, offset + 8);
    if (kind === "acTL" || kind === "iCCP") return false;
    if (kind === "eXIf" && hasExifOrientation(bytes.subarray(offset + 8, end))) return false;
    if (kind === "IEND") return true;
    offset = end + 4;
  }
  return false;
}

function canReencodeJpeg(bytes: Buffer): boolean {
  if (bytes.length < 4 || bytes.readUInt16BE(0) !== 0xffd8) return false;
  let pixels = 0;
  for (let offset = 2; offset + 4 <= bytes.length;) {
    if (bytes[offset] !== 0xff) return false;
    const marker = bytes[offset + 1];
    if (marker === 0xff) {
      offset += 1;
      continue;
    }
    if (marker === 0xda) return pixels > 0 && pixels <= MAX_DECODE_PIXELS;
    const length = bytes.readUInt16BE(offset + 2);
    const end = offset + 2 + length;
    if (length < 2 || end > bytes.length) return false;
    const segment = bytes.subarray(offset + 4, end);
    if (marker === 0xe2 && segment.toString("ascii", 0, 12) === "ICC_PROFILE\0") return false;
    if (marker === 0xe1 && segment.toString("ascii", 0, 6) === "Exif\0\0"
      && hasExifOrientation(segment.subarray(6))) return false;
    if ([0xc0, 0xc1, 0xc2].includes(marker) && segment.length >= 6 && segment[0] === 8) {
      pixels = segment.readUInt16BE(1) * segment.readUInt16BE(3);
    }
    offset = end;
  }
  return false;
}

function compressionCandidate(
  image: ImageContent,
  maxBytes: number,
  preferredBytes: number
): ImageContent | undefined {
  const checkImage = image.mimeType === "image/png" ? canReencodePng
    : image.mimeType === "image/jpeg" ? canReencodeJpeg : undefined;
  if (!checkImage) return undefined;
  const bytes = Buffer.from(image.data, "base64");
  if (!checkImage(bytes)) return undefined;

  let decoded: PhotonImage | undefined;
  try {
    decoded = PhotonImage.new_from_byteslice(bytes);
    const webp = Buffer.from(decoded.get_bytes_webp());
    const lossless = webp.length <= maxBytes && webp.length < bytes.length
      && webp.toString("ascii", 12, 16) === "VP8L" ? webp : undefined;
    if (lossless && lossless.length <= preferredBytes) {
      return { ...image, mimeType: "image/webp", data: lossless.toString("base64") };
    }

    const pixels = decoded.get_raw_pixels();
    const isOpaque = !pixels.some((channel, index) => index % 4 === 3 && channel !== 255);
    if (isOpaque) {
      const jpeg = Buffer.from(decoded.get_bytes_jpeg(95));
      if (jpeg.length <= maxBytes && jpeg.length < (lossless?.length ?? bytes.length)) {
        return { ...image, mimeType: "image/jpeg", data: jpeg.toString("base64") };
      }
    }
    if (lossless) return { ...image, mimeType: "image/webp", data: lossless.toString("base64") };
  } catch {
    return undefined;
  } finally {
    decoded?.free();
  }
}

export function prepareImageForModel(
  image: ImageContent,
  maxBytes: number,
  preferredBytes = maxBytes
): ImageContent {
  const padding = image.data.endsWith("==") ? 2 : image.data.endsWith("=") ? 1 : 0;
  const sourceBytes = Math.floor(image.data.length * 3 / 4) - padding;
  if (sourceBytes <= preferredBytes) return image;
  const compressed = compressionCandidate(image, maxBytes, preferredBytes);
  if (compressed) return compressed;
  if (sourceBytes <= maxBytes) return image;
  throw imagePayloadLimitError();
}

export function imagePayloadLimitError(): Error {
  return new Error("413 Image payload exceeds the local byte limit at original resolution.");
}
