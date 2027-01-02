import {
  COLORS,
  defineExpression,
  EXPRESSIONS,
  SHAPES,
  type ColorId,
  type ColorValue,
  type ExpressionId,
  type ExpressionValue,
  type ShapeId,
  type ShapeValue
} from "@meowsora/bloub-core";
import type { MaterialId } from "@meowsora/bloub-svelte";
import { PUG_BODY_DARK, PUG_BODY_LIGHT, pugColor, pugFace, pugShape, pugDogShape, schnauzerShape, catShape } from "./pugCharacter";

export type MomoAvatarShape = ShapeId | "pug" | "pug-dog" | "schnauzer" | "cat";
export type MomoAvatarMaterial = MaterialId;
export type MomoAvatarColor = ColorId | "pug";
export type MomoAvatarExpression = ExpressionId | "pug";
export type SuperMomoAvatarPose = "idle" | "listen" | "think" | "work" | "concern";

/** Settings only sets the resting (idle) face; runtime states use their own expression. */
export const SUPER_MOMO_POSE_EXPRESSION: Record<Exclude<SuperMomoAvatarPose, "idle">, ExpressionId> = {
  listen: "curious",
  think: "unsure",
  work: "focus",
  concern: "concern"
};

export interface MomoAvatarSettings {
  shape: MomoAvatarShape;
  material: MomoAvatarMaterial;
  color: MomoAvatarColor;
  expression: MomoAvatarExpression;
}

export const MOMO_AVATAR_STORAGE_KEY = "molibot-desktop-momo-avatar";

/** The plush puppy is MOMO's default look until the user picks another. */
export const DEFAULT_MOMO_AVATAR: MomoAvatarSettings = {
  shape: "pug",
  material: "plush",
  color: "pug",
  expression: "pug"
};

export const MOMO_AVATAR_SHAPES: readonly MomoAvatarShape[] = ["pug", "pug-dog", "schnauzer", "cat", ...SHAPES.map((shape) => shape.id)];
export const MOMO_AVATAR_MATERIALS: readonly MomoAvatarMaterial[] = ["flat", "plush", "sticker", "matrix"];
export const MOMO_AVATAR_COLORS: readonly MomoAvatarColor[] = ["pug", ...COLORS.map((color) => color.id)];
export const MOMO_AVATAR_EXPRESSIONS: readonly MomoAvatarExpression[] = ["pug", ...EXPRESSIONS.map((expression) => expression.id)];

export interface MomoAvatarColorSwatch {
  id: MomoAvatarColor;
  light: string;
  dark: string;
  /** Check-glyph color over the light and dark swatch fills. */
  onLight: string;
  onDark: string;
}

function relativeLuminance(hex: string): number {
  const value = Number.parseInt(hex.slice(1), 16);
  const channels = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map((channel) => {
    const scaled = channel / 255;
    return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function swatchInk(light: string, dark: string): Pick<MomoAvatarColorSwatch, "onLight" | "onDark"> {
  const ink = (hex: string) => (relativeLuminance(hex) > 0.36 ? "#21130c" : "#ffffff");
  return { onLight: ink(light), onDark: ink(dark) };
}

export const MOMO_AVATAR_SWATCHES: readonly MomoAvatarColorSwatch[] = [
  { id: "pug", light: PUG_BODY_LIGHT, dark: PUG_BODY_DARK, ...swatchInk(PUG_BODY_LIGHT, PUG_BODY_DARK) },
  ...COLORS.map((color) => ({ id: color.id, light: color.light, dark: color.dark, ...swatchInk(color.light, color.dark) }))
];

function pick<T extends string>(allowed: readonly T[], value: unknown, fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

export function normalizeMomoAvatarSettings(value: unknown): MomoAvatarSettings {
  const record = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  return {
    shape: pick(MOMO_AVATAR_SHAPES, record.shape, DEFAULT_MOMO_AVATAR.shape),
    material: pick(MOMO_AVATAR_MATERIALS, record.material, DEFAULT_MOMO_AVATAR.material),
    color: pick(MOMO_AVATAR_COLORS, record.color, DEFAULT_MOMO_AVATAR.color),
    expression: pick(MOMO_AVATAR_EXPRESSIONS, record.expression, DEFAULT_MOMO_AVATAR.expression)
  };
}

export function parseMomoAvatarSettings(raw: string | null | undefined): MomoAvatarSettings {
  if (!raw) return { ...DEFAULT_MOMO_AVATAR };
  try {
    return normalizeMomoAvatarSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_MOMO_AVATAR };
  }
}

export function isDefaultMomoAvatar(settings: MomoAvatarSettings): boolean {
  return (
    settings.shape === DEFAULT_MOMO_AVATAR.shape
    && settings.material === DEFAULT_MOMO_AVATAR.material
    && settings.color === DEFAULT_MOMO_AVATAR.color
    && settings.expression === DEFAULT_MOMO_AVATAR.expression
  );
}

export function resolveMomoAvatarShape(settings: MomoAvatarSettings): ShapeValue {
  switch (settings.shape) {
    case "pug": return pugShape;
    case "pug-dog": return pugDogShape;
    case "schnauzer": return schnauzerShape;
    case "cat": return catShape;
    default: return settings.shape;
  }
}

export function resolveMomoAvatarColor(settings: MomoAvatarSettings): ColorValue {
  return settings.color === "pug" ? pugColor : settings.color;
}

export function resolveMomoAvatarExpression(settings: MomoAvatarSettings): ExpressionValue {
  return settings.expression === "pug" ? pugFace : settings.expression;
}

export function resolveMomoAvatarPoseExpression(
  settings: MomoAvatarSettings,
  pose: SuperMomoAvatarPose
): ExpressionValue {
  const face = pose === "idle" ? resolveMomoAvatarExpression(settings) : SUPER_MOMO_POSE_EXPRESSION[pose];
  // Keep the eyes on either side of the pug's raised nose, even in focus and concern.
  return settings.shape === "pug-dog" ? defineExpression({ from: face, gap: 0.97 }) : face;
}
