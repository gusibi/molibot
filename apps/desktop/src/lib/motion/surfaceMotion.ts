import { cubicIn, cubicOut } from "svelte/easing";

function motionDisabled(): boolean {
  if (typeof window === "undefined") return true;
  return document.documentElement.dataset.performance === "low"
    || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function tokenDuration(node: Element, token: "--duration-instant" | "--duration-exit" | "--duration-fast" | "--duration-normal"): number {
  if (motionDisabled()) return 0;
  const raw = getComputedStyle(node).getPropertyValue(token).trim();
  if (!raw) return 0;
  const value = Number.parseFloat(raw);
  if (!Number.isFinite(value)) return 0;
  return raw.endsWith("s") && !raw.endsWith("ms") ? value * 1000 : value;
}

/**
 * Floating dock pill (Jump to latest / Attention) entrance & snappy exit.
 * Uses standalone `translate` and `scale` so host `transform: translateX(-50%)`
 * stays untouched.
 */
export function dockIn(node: Element) {
  return {
    duration: tokenDuration(node, "--duration-fast"),
    easing: cubicOut,
    css: (t: number) => {
      const u = 1 - t;
      return `opacity: ${t}; translate: 0 ${u * 6}px; scale: ${0.97 + t * 0.03};`;
    }
  };
}

export function dockOut(node: Element) {
  return {
    duration: tokenDuration(node, "--duration-exit"),
    easing: cubicIn,
    css: (t: number) => {
      const u = 1 - t;
      return `opacity: ${t}; translate: 0 ${u * 5}px; scale: ${0.97 + t * 0.03};`;
    }
  };
}

/** Transient toast / action feedback entrance & snappy exit. */
export function toastIn(node: Element) {
  return {
    duration: tokenDuration(node, "--duration-fast"),
    easing: cubicOut,
    css: (t: number) => {
      const u = 1 - t;
      return `opacity: ${t}; translate: 0 ${u * 6}px; scale: ${0.98 + t * 0.02};`;
    }
  };
}

export function toastOut(node: Element) {
  return {
    duration: tokenDuration(node, "--duration-exit"),
    easing: cubicIn,
    css: (t: number) => {
      const u = 1 - t;
      return `opacity: ${t}; translate: 0 ${u * 4}px; scale: ${0.98 + t * 0.02};`;
    }
  };
}

/** Compact inline status row (e.g. RunStatusBar) soft entrance & exit. */
export function statusRowIn(node: Element) {
  return {
    duration: tokenDuration(node, "--duration-fast"),
    easing: cubicOut,
    css: (t: number) => {
      const u = 1 - t;
      return `opacity: ${t}; translate: 0 ${u * 3}px;`;
    }
  };
}

export function statusRowOut(node: Element) {
  return {
    duration: tokenDuration(node, "--duration-exit"),
    easing: cubicIn,
    css: (t: number) => {
      const u = 1 - t;
      return `opacity: ${t}; translate: 0 ${u * 2}px;`;
    }
  };
}
