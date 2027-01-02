import { cubicOut } from "svelte/easing";

type FlipRects = {
  from: DOMRect;
  to: DOMRect;
};

type MotionOptions = {
  disabled?: boolean;
};

function motionDisabled(): boolean {
  if (typeof window === "undefined") return true;
  return document.documentElement.dataset.performance === "low"
    || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function tokenValue(node: Element, token: string): string {
  return getComputedStyle(node).getPropertyValue(token).trim();
}

function tokenDuration(
  node: Element,
  token: "--duration-fast" | "--duration-normal" | "--duration-exit",
  disabled = false
): number {
  if (disabled || motionDisabled()) return 0;
  const raw = tokenValue(node, token);
  if (!raw) return 0;
  const value = Number.parseFloat(raw);
  if (!Number.isFinite(value)) return 0;
  return raw.endsWith("s") && !raw.endsWith("ms") ? value * 1000 : value;
}

/**
 * Converts a CSS cubic-bezier() token into a Svelte easing function so JS-driven
 * list motion follows the same curve as CSS transitions.
 */
function tokenEasing(
  node: Element,
  token: "--ease-standard" | "--ease-spring" | "--ease-exit",
  fallback: (t: number) => number
): (t: number) => number {
  const raw = tokenValue(node, token);
  const match = /^cubic-bezier\(([^)]+)\)$/.exec(raw);
  if (!match) return fallback;
  const points = match[1].split(",").map((value) => Number.parseFloat(value.trim()));
  if (points.length !== 4 || points.some((value) => !Number.isFinite(value))) return fallback;
  const [x1, y1, x2, y2] = points;
  const cubic = (c1: number, c2: number, c3: number, t: number) => ((c3 * t + c2) * t + c1) * t;
  const sampleX = (t: number) => cubic(3 * x1, 3 * x2 - 6 * x1, 3 * x1 - 3 * x2 + 1, t);
  const sampleY = (t: number) => cubic(3 * y1, 3 * y2 - 6 * y1, 3 * y1 - 3 * y2 + 1, t);
  return (t: number) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    let low = 0;
    let high = 1;
    let mid = t;
    for (let i = 0; i < 20; i++) {
      mid = (low + high) / 2;
      if (sampleX(mid) < t) low = mid;
      else high = mid;
    }
    return sampleY(mid);
  };
}

/**
 * Low-amplitude list entrance used only for data mutations, never for
 * keyboard/search-driven selection. Duration comes from the CSS Motion tokens
 * so the stylesheet stays the single timing source of truth.
 */
export function listIn(node: Element, options: MotionOptions = {}) {
  return {
    duration: tokenDuration(node, "--duration-fast", options.disabled),
    easing: tokenEasing(node, "--ease-standard", cubicOut),
    css: (t: number) => {
      const u = 1 - t;
      return `opacity: ${t}; translate: 0 ${u * 5}px; scale: ${0.99 + t * 0.01};`;
    }
  };
}

export function listOut(node: Element, options: MotionOptions = {}) {
  return {
    duration: tokenDuration(node, "--duration-exit", options.disabled),
    easing: tokenEasing(node, "--ease-exit", cubicOut),
    css: (t: number) => {
      const u = 1 - t;
      return `opacity: ${t}; translate: 0 ${u * -3}px; scale: ${0.99 + t * 0.01};`;
    }
  };
}

/**
 * FLIP retained rows after insert/remove/reorder. Uses individual translate/
 * scale properties so existing component transforms are preserved.
 */
export function listFlip(node: Element, { from, to }: FlipRects, options: MotionOptions = {}) {
  const dx = from.left - to.left;
  const dy = from.top - to.top;
  const dw = to.width ? from.width / to.width : 1;
  const dh = to.height ? from.height / to.height : 1;

  return {
    duration: tokenDuration(node, "--duration-normal", options.disabled),
    easing: tokenEasing(node, "--ease-standard", cubicOut),
    css: (t: number) => {
      const u = 1 - t;
      const sx = 1 + (dw - 1) * u;
      const sy = 1 + (dh - 1) * u;
      return `translate: ${u * dx}px ${u * dy}px; scale: ${sx} ${sy};`;
    }
  };
}

/** Snapshot element rects before a layout change, keyed by element. */
export function captureRectMap(nodes: Iterable<Element>): Map<Element, DOMRect> {
  const map = new Map<Element, DOMRect>();
  for (const node of nodes) map.set(node, node.getBoundingClientRect());
  return map;
}

/**
 * FLIP elements between two measured layouts.
 *
 * `animate:listFlip` only runs when a keyed each block reorders; this covers
 * the other case — the container's own layout changes (grid ⇄ vertical list) —
 * by transforming each element from its previous box onto its current one.
 * Transform origin is top-left so the box maps exactly onto the old rect.
 */
export function playLayoutFlip(before: Map<Element, DOMRect>): void {
  if (motionDisabled()) return;
  for (const [node, from] of before) {
    if (!(node instanceof HTMLElement) || !node.isConnected) continue;
    const to = node.getBoundingClientRect();
    const dx = from.left - to.left;
    const dy = from.top - to.top;
    const sx = to.width ? from.width / to.width : 1;
    const sy = to.height ? from.height / to.height : 1;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) continue;
    const duration = tokenDuration(node, "--duration-normal");
    if (!duration) continue;
    const easing = tokenValue(node, "--ease-spring") || "cubic-bezier(0.2, 0, 0, 1)";
    node.style.transformOrigin = "top left";
    node.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` },
        { transform: "none" }
      ],
      { duration, easing }
    );
  }
}
