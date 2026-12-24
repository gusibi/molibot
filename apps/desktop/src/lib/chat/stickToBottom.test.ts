import assert from "node:assert/strict";
import test from "node:test";
import {
  SCROLL_PINNED_EVENT,
  resumeStickToBottom,
  stickToBottom,
  suspendStickToBottom
} from "./stickToBottom";

class MockNode extends EventTarget {
  scrollHeight = 1000;
  clientHeight = 600;
  private _scrollTop = 400; // maxTop = 1000 - 600 = 400 (at bottom)

  get scrollTop(): number {
    return this._scrollTop;
  }
  set scrollTop(val: number) {
    const maxTop = Math.max(0, this.scrollHeight - this.clientHeight);
    this._scrollTop = Math.max(0, Math.min(val, maxTop));
  }

  scrollTo(options: { top: number; behavior?: string }): void {
    if (typeof options.top === "number") {
      this.scrollTop = options.top;
    }
  }
}

// Ensure minimal browser globals exist for the action in node test environment
if (typeof globalThis.requestAnimationFrame !== "function") {
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback): number => setTimeout(cb, 16) as unknown as number;
  globalThis.cancelAnimationFrame = (id: number): void => clearTimeout(id);
}
if (typeof globalThis.MutationObserver === "undefined") {
  class MockMutationObserver {
    observe(): void {}
    disconnect(): void {}
  }
  globalThis.MutationObserver = MockMutationObserver as unknown as typeof MutationObserver;
}
if (typeof globalThis.document === "undefined") {
  globalThis.document = {
    documentElement: { dataset: {} }
  } as unknown as Document;
}

test("suspendStickToBottom and resumeStickToBottom dispatch follow events", () => {
  const node = new MockNode();
  let suspended = false;
  let resumed = false;

  node.addEventListener("molibot:suspend-scroll-follow", () => {
    suspended = true;
  });
  node.addEventListener("molibot:resume-scroll-follow", () => {
    resumed = true;
  });

  suspendStickToBottom(node as unknown as HTMLElement);
  assert.equal(suspended, true);

  resumeStickToBottom(node as unknown as HTMLElement);
  assert.equal(resumed, true);
});

test("stickToBottom maintains pinned state during elastic bounce and subpixel settle at bottom", () => {
  const node = new MockNode();
  node.scrollHeight = 1000;
  node.clientHeight = 600;
  node.scrollTop = 400; // distanceFromBottom = 0

  const pinnedEvents: boolean[] = [];
  node.addEventListener(SCROLL_PINNED_EVENT, (event) => {
    pinnedEvents.push((event as CustomEvent<{ pinned: boolean }>).detail.pinned);
  });

  const action = stickToBottom(node as unknown as HTMLElement, { key: "session-1" });

  // 1. Upward bounce at the bottom edge (dist = 1px <= SETTLE_DISTANCE)
  // scrollTop moves from 400 to 399 (moved = -1 < 0)
  node.scrollTop = 399; // dist = 1000 - 399 - 600 = 1px
  node.dispatchEvent(new Event("scroll"));

  // Pinned state should NOT be cancelled by bottom bounce
  assert.deepEqual(pinnedEvents, []);

  // 2. User genuinely scrolls up to read history (dist = 100px > SETTLE_DISTANCE)
  node.scrollTop = 300; // dist = 100px
  node.dispatchEvent(new Event("scroll"));

  // Pinned state should now unpin
  assert.deepEqual(pinnedEvents, [false]);

  // 3. User scrolls back down towards bottom (dist = 30px <= THRESHOLD, moved > 0)
  node.scrollTop = 370; // moved = +70 > 0, dist = 30px <= 48px
  node.dispatchEvent(new Event("scroll"));

  // Pinned state should re-arm
  assert.deepEqual(pinnedEvents, [false, true]);

  // 4. User scrolls up away from bottom again
  node.scrollTop = 200;
  node.dispatchEvent(new Event("scroll"));
  assert.deepEqual(pinnedEvents, [false, true, false]);

  // 5. User clicks "Jump to latest" (resumeStickToBottom)
  resumeStickToBottom(node as unknown as HTMLElement);
  assert.deepEqual(pinnedEvents, [false, true, false, true]);

  action.destroy?.();
});

if (typeof globalThis.ResizeObserver === "undefined") {
  class MockResizeObserver {
    callback: (entries: any[]) => void;
    static instances: MockResizeObserver[] = [];
    constructor(callback: (entries: any[]) => void) {
      this.callback = callback;
      MockResizeObserver.instances.push(this);
    }
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }
  globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
}

test("stickToBottom re-anchors to bottom on resize while pinned", () => {
  const node = new MockNode();
  node.scrollHeight = 1000;
  node.clientHeight = 600;
  node.scrollTop = 400; // distanceFromBottom = 0 (pinned)

  const action = stickToBottom(node as unknown as HTMLElement, { key: "session-1" });

  // Simulate window narrowing / text re-wrapping: scrollHeight increases to 1500
  node.scrollHeight = 1500;

  // Trigger the ResizeObserver callback
  const observerInstance = (globalThis.ResizeObserver as any).instances?.at(-1);
  assert.ok(observerInstance, "ResizeObserver should be instantiated");
  observerInstance.callback([]);

  // scrollTop should immediately re-anchor to new bottom (1500 - 600 = 900)
  assert.equal(node.scrollTop, 900);

  // If user scrolls up and unpins, resize should NOT force jump to bottom
  node.scrollTop = 200;
  node.dispatchEvent(new Event("scroll"));
  node.scrollHeight = 2000;
  observerInstance.callback([]);
  assert.equal(node.scrollTop, 200);

  action.destroy?.();
});

test("stickToBottom re-arms on session key change", () => {
  const node = new MockNode();
  node.scrollHeight = 1000;
  node.clientHeight = 600;
  node.scrollTop = 100; // Far from bottom

  const pinnedEvents: boolean[] = [];
  node.addEventListener(SCROLL_PINNED_EVENT, (event) => {
    pinnedEvents.push((event as CustomEvent<{ pinned: boolean }>).detail.pinned);
  });

  const action = stickToBottom(node as unknown as HTMLElement, { key: "session-1" });

  // Scroll up to unpin
  node.scrollTop = 50;
  node.dispatchEvent(new Event("scroll"));
  assert.deepEqual(pinnedEvents, [false]);

  // Switch session
  action.update?.({ key: "session-2" });
  assert.deepEqual(pinnedEvents, [false, true]);

  // Synthetic scroll event during session DOM replacement does not unpin
  node.scrollTop = 200;
  node.scrollHeight = 3000;
  node.dispatchEvent(new Event("scroll"));
  assert.deepEqual(pinnedEvents, [false, true]);
  assert.equal(node.scrollTop, 2400);

  action.destroy?.();
});

test("stickToBottom accumulates sub-pixel steps during live streaming so integer-quantized DOM scrollTop never stalls", async () => {
  class QuantizedMockNode extends MockNode {
    override get scrollTop(): number {
      return super.scrollTop;
    }
    override set scrollTop(val: number) {
      // Simulate a browser DOM that quantizes scrollTop to integer pixels
      super.scrollTop = Math.floor(val);
    }
  }

  const node = new QuantizedMockNode();
  node.scrollHeight = 1000;
  node.clientHeight = 600;
  node.scrollTop = 400;

  const action = stickToBottom(node as unknown as HTMLElement, { key: "session-live", live: true });
  try {
    // Grow content by 24px (one streamed line wrap)
    node.scrollHeight = 1024;
    const observerInstance = (globalThis.ResizeObserver as any).instances?.at(-1);
    observerInstance.callback([]);

    // Wait a few 16ms frames for the spring to glide to the new bottom (424)
    await new Promise((resolve) => setTimeout(resolve, 260));
    assert.equal(node.scrollTop, 424);
  } finally {
    action.destroy?.();
  }
});


test("tool content replacement clamps scrollTop without releasing bottom follow", () => {
  const node = new MockNode();
  const events: boolean[] = [];
  node.addEventListener(SCROLL_PINNED_EVENT, event => events.push((event as CustomEvent).detail.pinned));
  const action = stickToBottom(node as unknown as HTMLElement, { key: "tools", live: true });
  try {
    // A running tool's tall output is replaced by a compact completed row.
    node.scrollHeight = 850;
    node.scrollTop = 250;
    node.dispatchEvent(new Event("scroll"));
    // The next tool grows the DOM before the queued browser scroll event arrives.
    node.scrollHeight = 1300;
    node.dispatchEvent(new Event("scroll"));
    assert.deepEqual(events, [], "layout changes must not be mistaken for reader intent");
    // A real upward move still gives control to the reader.
    node.scrollTop = 150;
    node.dispatchEvent(new Event("scroll"));
    assert.deepEqual(events, [false]);
  } finally { action.destroy?.(); }
});


test("touch scrolling interrupts follow even while tool layout changes", () => {
  const node = new MockNode();
  const events: boolean[] = [];
  node.addEventListener(SCROLL_PINNED_EVENT, event => events.push((event as CustomEvent).detail.pinned));
  const action = stickToBottom(node as unknown as HTMLElement, { key: "tools", live: true });
  try {
    node.dispatchEvent(new Event("touchmove"));
    node.scrollHeight = 1300;
    node.scrollTop = 300;
    node.dispatchEvent(new Event("scroll"));
    assert.deepEqual(events, [false]);
  } finally { action.destroy?.(); }
});

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("live output glides over multiple frames with a decelerating ease-out and lands at the bottom", async () => {
  const node = new MockNode();
  node.scrollHeight = 1000;
  node.clientHeight = 600;
  node.scrollTop = 400;
  const action = stickToBottom(node as unknown as HTMLElement, { key: "glide", live: true });
  const origRaf = globalThis.requestAnimationFrame;
  const positions: number[] = [];
  globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) =>
    origRaf((time: number) => {
      cb(time);
      positions.push(node.scrollTop);
    })) as typeof requestAnimationFrame;
  try {
    // Let initial positioning finish so we only observe the live growth glide.
    await wait(50);
    positions.length = 0;
    node.scrollHeight = 1060; // one wrapped streamed line (+60px)
    const observerInstance = (globalThis.ResizeObserver as any).instances?.at(-1);
    observerInstance.callback([]);
    await wait(340);
    assert.equal(node.scrollTop, 460);

    const moves: number[] = [];
    for (let i = 1; i < positions.length; i++) {
      const delta = positions[i] - positions[i - 1];
      if (delta > 0) moves.push(delta);
    }
    assert.ok(moves.length >= 5, `expected a multi-frame glide, got ${moves.length} steps`);
    assert.ok(moves[0] < 20, `first frame must not jump to the target (got ${moves[0]})`);
    const peak = Math.max(...moves);
    const peakIndex = moves.indexOf(peak);
    // The final frame snaps the invisible sub-pixel remainder (< 0.5px), so
    // assert the decelerating tail on the frames before that snap.
    const tail = moves.slice(peakIndex + 1, -1);
    assert.ok(tail.length >= 3, `expected a decelerating tail, got ${JSON.stringify(moves)}`);
    for (let i = 1; i < tail.length; i++) {
      assert.ok(
        tail[i] <= tail[i - 1] + 1e-6,
        `expected deceleration after peak: ${moves.map((n) => n.toFixed(2)).join(", ")}`
      );
    }
    assert.ok(moves.at(-1)! < 1.5, `final snap should be sub-pixel, got ${moves.at(-1)}`);
  } finally {
    globalThis.requestAnimationFrame = origRaf;
    action.destroy?.();
  }
});

test("continuous output retargets from the current position without restarting or moving backwards", async () => {
  const node = new MockNode();
  node.scrollHeight = 1000;
  node.clientHeight = 600;
  node.scrollTop = 400;
  const action = stickToBottom(node as unknown as HTMLElement, { key: "stream", live: true });
  const origRaf = globalThis.requestAnimationFrame;
  const samples: Array<{ top: number; target: number }> = [];
  globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) =>
    origRaf((time: number) => {
      cb(time);
      samples.push({ top: node.scrollTop, target: Math.max(0, node.scrollHeight - node.clientHeight) });
    })) as typeof requestAnimationFrame;
  let timer: ReturnType<typeof setInterval> | undefined;
  try {
    await wait(50);
    samples.length = 0;
    let growth = 0;
    timer = setInterval(() => {
      node.scrollHeight += 6; // fast multi-line token output
      growth += 6;
      const observerInstance = (globalThis.ResizeObserver as any).instances?.at(-1);
      observerInstance.callback([]);
    }, 16);
    await wait(220);
    clearInterval(timer);
    timer = undefined;
    await wait(320);

    assert.equal(node.scrollTop, 400 + growth, "should settle at the final bottom");
    assert.ok(samples.length >= 10, `expected live frames, got ${samples.length}`);
    const tops = samples.map((s) => s.top);
    for (let i = 1; i < tops.length; i++) {
      assert.ok(tops[i] >= tops[i - 1] - 1e-6, `scroll moved backwards: ${tops[i - 1]} -> ${tops[i]}`);
      assert.ok(tops[i] - tops[i - 1] <= 30, `single-frame jump too large: ${tops[i] - tops[i - 1]}`);
    }
    const maxLag = Math.max(...samples.map((s) => s.target - s.top));
    assert.ok(maxLag <= 48, `follow lag drifted too far behind output: ${maxLag}px`);
  } finally {
    if (timer) clearInterval(timer);
    globalThis.requestAnimationFrame = origRaf;
    action.destroy?.();
  }
});

test("upward reader scroll pauses the glide and returning to the bottom resumes following", async () => {
  const node = new MockNode();
  node.scrollHeight = 1000;
  node.clientHeight = 600;
  node.scrollTop = 400;
  const events: boolean[] = [];
  node.addEventListener(SCROLL_PINNED_EVENT, (event) => {
    events.push((event as CustomEvent<{ pinned: boolean }>).detail.pinned);
  });
  const action = stickToBottom(node as unknown as HTMLElement, { key: "interrupt", live: true });
  try {
    await wait(50);
    node.scrollHeight = 1200; // +200px burst
    const observerInstance = (globalThis.ResizeObserver as any).instances?.at(-1);
    observerInstance.callback([]);
    await wait(48);
    const during = node.scrollTop;
    assert.ok(during > 400 && during < 600, `expected a mid-glide position, got ${during}`);

    // Reader flicks upward mid-glide: the wheel gesture releases ownership immediately.
    const wheel = new Event("wheel");
    Object.defineProperty(wheel, "deltaY", { value: -40 });
    node.dispatchEvent(wheel);
    node.scrollTop = during - 40;
    node.dispatchEvent(new Event("scroll"));
    assert.deepEqual(events, [false]);
    const held = node.scrollTop;
    await wait(180);
    assert.equal(node.scrollTop, held, "paused follow must not chase output");

    // New output while unpinned leaves the reader where they are.
    node.scrollHeight += 80;
    observerInstance.callback([]);
    await wait(60);
    assert.equal(node.scrollTop, held);

    // Reader returns to the bottom: following re-arms and new output glides again.
    node.scrollTop = node.scrollHeight - node.clientHeight;
    node.dispatchEvent(new Event("scroll"));
    assert.equal(events.at(-1), true);
    node.scrollHeight += 60;
    observerInstance.callback([]);
    await wait(320);
    assert.equal(node.scrollTop, node.scrollHeight - node.clientHeight);
  } finally {
    action.destroy?.();
  }
});

test("low-performance and reduced-motion modes jump instantly instead of gliding", () => {
  const dataset = (globalThis.document as unknown as { documentElement: { dataset: Record<string, string> } }).documentElement.dataset;
  dataset.performance = "low";
  const node = new MockNode();
  node.scrollHeight = 1000;
  node.clientHeight = 600;
  node.scrollTop = 400;
  const action = stickToBottom(node as unknown as HTMLElement, { key: "instant", live: true });
  try {
    node.scrollHeight = 1120;
    const observerInstance = (globalThis.ResizeObserver as any).instances?.at(-1);
    observerInstance.callback([]);
    assert.equal(node.scrollTop, 520);
  } finally {
    delete dataset.performance;
    action.destroy?.();
  }
});
