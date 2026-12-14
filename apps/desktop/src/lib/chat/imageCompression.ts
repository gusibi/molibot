/**
 * Client-side downscaling for composer images. Screenshots arrive at 2–3 MB
 * each (often ~2880px wide), so a handful of them exceeds the server's
 * multipart limit before the user has typed anything. Re-encoding here keeps
 * the pending-size readout honest and the upload under the cap.
 *
 * Compression runs on the rendered image, never on the source bytes: files
 * that cannot be decoded, are already small, or would come out larger are
 * returned untouched.
 */

export interface ImageCompressionOptions {
  /** Longest edge of the re-encoded image, in pixels. */
  maxEdge?: number;
  /** JPEG quality for opaque images (0–1). */
  quality?: number;
  /** Files at or below this size are left untouched, in bytes. */
  minBytes?: number;
}

export const IMAGE_COMPRESSION_DEFAULTS = {
  maxEdge: 2048,
  // Screenshots are mostly text; 0.9 keeps glyph edges crisp while still
  // cutting a Retina capture by roughly an order of magnitude.
  quality: 0.9,
  minBytes: 512 * 1024
} as const;

/**
 * Animated GIFs would lose their frames, SVG is vector, and TIFF/HEIC decode
 * support varies between WebViews; those keep their original bytes.
 */
const COMPRESSIBLE_IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/avif"
]);

/** Whether this attachment is a large raster image worth re-encoding. */
export function isCompressibleImage(
  file: Pick<File, "type" | "size">,
  minBytes: number = IMAGE_COMPRESSION_DEFAULTS.minBytes
): boolean {
  return COMPRESSIBLE_IMAGE_TYPES.has(file.type.toLowerCase()) && file.size > minBytes;
}

/** Fits `width × height` inside a `maxEdge` square; never upscales. */
export function fitWithin(
  width: number,
  height: number,
  maxEdge: number
): { width: number; height: number } {
  if (width <= 0 || height <= 0 || maxEdge <= 0) return { width: 0, height: 0 };
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale))
  };
}

/** Keeps the name when the extension already matches the encoded format. */
export function compressedFileName(name: string, mime: string): string {
  const extension = mime === "image/jpeg" ? "jpg" : "png";
  const current = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? "";
  const matches = mime === "image/jpeg"
    ? current === "jpg" || current === "jpeg"
    : current === "png";
  if (matches) return name;
  const stem = name.replace(/\.[^./\\]+$/, "") || "image";
  return `${stem}.${extension}`;
}

interface DecodedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  dispose(): void;
}

async function decodeImage(file: File): Promise<DecodedImage | null> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        dispose: () => bitmap.close()
      };
    } catch {
      // Fall through to the <img> path; the bitmap may reject a format the
      // element decoder still handles.
    }
  }
  if (typeof document === "undefined") return null;
  return new Promise<DecodedImage | null>((resolve) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    const settle = (value: DecodedImage | null) => {
      URL.revokeObjectURL(url);
      resolve(value);
    };
    image.onload = () => settle({
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      dispose: () => {}
    });
    image.onerror = () => settle(null);
    image.src = url;
  });
}

const ALPHA_SAMPLE_EDGE = 64;

/** `true` = transparency, `false` = opaque, `null` = unreadable pixels. */
function detectTransparency(
  source: CanvasImageSource,
  width: number,
  height: number
): boolean | null {
  if (typeof document === "undefined") return null;
  const sample = document.createElement("canvas");
  const scale = Math.min(1, ALPHA_SAMPLE_EDGE / Math.max(width, height));
  sample.width = Math.max(1, Math.round(width * scale));
  sample.height = Math.max(1, Math.round(height * scale));
  const context = sample.getContext("2d");
  if (!context) return null;
  context.drawImage(source, 0, 0, sample.width, sample.height);
  try {
    const pixels = context.getImageData(0, 0, sample.width, sample.height).data;
    for (let index = 3; index < pixels.length; index += 4) {
      if (pixels[index] < 255) return true;
    }
    return false;
  } catch {
    // Cross-origin decode tainted the canvas; stay lossless rather than risk
    // flattening transparency.
    return null;
  }
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mime: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, mime, quality));
}

/**
 * Re-encodes one image, or returns it unchanged when compression is not
 * worthwhile. Never throws: an attachment must always remain attachable.
 */
export async function compressImageFile(
  file: File,
  options: ImageCompressionOptions = {}
): Promise<File> {
  const maxEdge = options.maxEdge ?? IMAGE_COMPRESSION_DEFAULTS.maxEdge;
  const quality = options.quality ?? IMAGE_COMPRESSION_DEFAULTS.quality;
  const minBytes = options.minBytes ?? IMAGE_COMPRESSION_DEFAULTS.minBytes;
  if (!isCompressibleImage(file, minBytes) || typeof document === "undefined") return file;

  const decoded = await decodeImage(file);
  if (!decoded) return file;
  try {
    const target = fitWithin(decoded.width, decoded.height, maxEdge);
    if (target.width === 0 || target.height === 0) return file;

    const transparency = detectTransparency(decoded.source, decoded.width, decoded.height);
    const outputMime = transparency === false ? "image/jpeg" : "image/png";

    const canvas = document.createElement("canvas");
    canvas.width = target.width;
    canvas.height = target.height;
    const context = canvas.getContext("2d");
    if (!context) return file;
    // JPEG has no alpha; a transparent PNG flattened to black would mangle
    // logos and dark-mode captures.
    if (outputMime === "image/jpeg") {
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, target.width, target.height);
    }
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(decoded.source, 0, 0, target.width, target.height);

    const blob = await canvasToBlob(canvas, outputMime, quality);
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], compressedFileName(file.name, outputMime), {
      type: outputMime,
      lastModified: file.lastModified
    });
  } catch {
    return file;
  } finally {
    decoded.dispose();
  }
}

/** Compresses a batch in parallel; non-images pass straight through. */
export async function compressImageFiles(
  files: File[],
  options: ImageCompressionOptions = {}
): Promise<File[]> {
  // Each decoded screenshot holds a full RGBA canvas; keep the peak bounded
  // when someone drops a whole folder at once.
  const results = new Array<File>(files.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < files.length) {
      const index = next;
      next += 1;
      try {
        results[index] = await compressImageFile(files[index], options);
      } catch {
        results[index] = files[index];
      }
    }
  };
  const parallel = Math.max(1, Math.min(3, files.length));
  await Promise.all(Array.from({ length: parallel }, () => worker()));
  return results;
}
