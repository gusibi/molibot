export const DEFAULT_MODEL_IMAGE_SIZE_KIB = 2560;
export const MIN_MODEL_IMAGE_SIZE_KIB = 256;
export const MAX_MODEL_IMAGE_SIZE_KIB = 3072;

export function isModelImageSizeKiB(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value)
    && value >= MIN_MODEL_IMAGE_SIZE_KIB && value <= MAX_MODEL_IMAGE_SIZE_KIB;
}
