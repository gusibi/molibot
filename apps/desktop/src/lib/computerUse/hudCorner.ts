export type HudCorner = "top-left" | "top-right" | "bottom-left" | "bottom-right";

export const DEFAULT_HUD_CORNER: HudCorner = "top-right";

export const HUD_CORNERS: readonly HudCorner[] = [
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right"
];

export function normalizeHudCorner(value: string | null | undefined): HudCorner {
  return value === "top-left" || value === "top-right" || value === "bottom-left" || value === "bottom-right"
    ? value
    : DEFAULT_HUD_CORNER;
}

export interface HudRectSize {
  width: number;
  height: number;
}

export interface HudPoint {
  left: number;
  top: number;
}

export function clampHudPosition(
  left: number,
  top: number,
  bounds: HudRectSize,
  card: HudRectSize
): HudPoint {
  const maxLeft = Math.max(0, bounds.width - card.width);
  const maxTop = Math.max(0, bounds.height - card.height);
  return {
    left: Math.min(maxLeft, Math.max(0, left)),
    top: Math.min(maxTop, Math.max(0, top))
  };
}

export function cornerPosition(
  corner: HudCorner,
  bounds: HudRectSize,
  card: HudRectSize
): HudPoint {
  const maxLeft = Math.max(0, bounds.width - card.width);
  const maxTop = Math.max(0, bounds.height - card.height);
  return {
    left: corner.endsWith("right") ? maxLeft : 0,
    top: corner.startsWith("bottom") ? maxTop : 0
  };
}

export function nearestHudCorner(
  left: number,
  top: number,
  bounds: HudRectSize,
  card: HudRectSize
): HudCorner {
  const centerX = left + card.width / 2;
  const centerY = top + card.height / 2;
  const horizontal = centerX >= bounds.width / 2 ? "right" : "left";
  const vertical = centerY >= bounds.height / 2 ? "bottom" : "top";
  return `${vertical}-${horizontal}` as HudCorner;
}
