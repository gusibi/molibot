import type { ActionReturn } from "svelte/action";

const ACTIVE_SELECTOR =
  ".segmented-item.active, .segmented-item[aria-selected='true'], .segmented-item[aria-checked='true'], .segmented-item[aria-pressed='true']";

/**
 * Drives a GPU-composited sliding pill indicator inside a `.segmented` control.
 *
 * Instead of animating `left` or `width` (which triggers layout every frame) or
 * `scaleX` (which stretches rounded corners), the indicator spans the track's
 * inner box and transitions `clip-path: inset(0px <right>px 0px <left>px round <radius>)`.
 * That keeps border-radius crisp across variable-width labels, survives mid-flight
 * retargeting, and never causes reflow.
 *
 * Active-state changes are detected both through Svelte's action `update` and a
 * MutationObserver, so controls whose tab markup is owned by a headless library
 * (e.g. bits-ui Tabs) glide without extra wiring. First placement and resize snap
 * so the pill never flies in from the edge on mount or window resize.
 */
export function slidingIndicator(node: HTMLElement, activeKey?: unknown): ActionReturn<unknown> {
  let frame = 0;
  let readyFrame = 0;
  let currentKey = activeKey;
  let lastActive: HTMLElement | null = null;
  let lastLeft = "";
  let lastRight = "";

  const findActive = (): HTMLElement | null => node.querySelector<HTMLElement>(ACTIVE_SELECTOR);

  const measure = (instant: boolean): void => {
    const active = findActive();
    if (!active) {
      node.removeAttribute("data-indicator-ready");
      lastActive = null;
      return;
    }
    const style = getComputedStyle(node);
    const padLeft = Number.parseFloat(style.paddingLeft) || 0;
    const padRight = Number.parseFloat(style.paddingRight) || 0;
    const innerWidth = node.clientWidth - padLeft - padRight;
    if (innerWidth <= 0) return;

    const left = `${Math.max(0, active.offsetLeft - padLeft).toFixed(2)}px`;
    const right = `${Math.max(0, innerWidth - (active.offsetLeft - padLeft + active.offsetWidth)).toFixed(2)}px`;
    if (!instant && left === lastLeft && right === lastRight) return;
    lastActive = active;
    lastLeft = left;
    lastRight = right;

    if (instant) {
      node.dataset.indicatorSnap = "true";
    }
    node.style.setProperty("--seg-left", left);
    node.style.setProperty("--seg-right", right);

    if (instant) {
      // Force one style commit while snapped, then re-enable smooth gliding.
      cancelAnimationFrame(readyFrame);
      readyFrame = requestAnimationFrame(() => {
        delete node.dataset.indicatorSnap;
        node.dataset.indicatorReady = "true";
      });
    } else if (node.dataset.indicatorReady !== "true") {
      cancelAnimationFrame(readyFrame);
      readyFrame = requestAnimationFrame(() => {
        node.dataset.indicatorReady = "true";
      });
    }
  };

  const scheduleMeasure = (instant: boolean): void => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => measure(instant));
  };

  let resizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver(() => scheduleMeasure(true));
    resizeObserver.observe(node);
  }

  let mutationObserver: MutationObserver | null = null;
  if (typeof MutationObserver !== "undefined") {
    mutationObserver = new MutationObserver(() => {
      if (findActive() !== lastActive) scheduleMeasure(false);
    });
    mutationObserver.observe(node, {
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "aria-selected", "aria-checked", "aria-pressed"]
    });
  }

  scheduleMeasure(true);

  return {
    update(nextKey?: unknown) {
      if (nextKey === currentKey) return;
      currentKey = nextKey;
      scheduleMeasure(false);
    },
    destroy() {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(readyFrame);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
    }
  };
}
