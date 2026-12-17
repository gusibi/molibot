import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_HUD_CORNER,
  clampHudPosition,
  cornerPosition,
  nearestHudCorner,
  normalizeHudCorner
} from "./hudCorner";

test("normalizeHudCorner falls back to top-right for unknown values", () => {
  assert.equal(normalizeHudCorner(null), DEFAULT_HUD_CORNER);
  assert.equal(normalizeHudCorner("center"), "top-right");
  assert.equal(normalizeHudCorner("bottom-left"), "bottom-left");
});

test("clampHudPosition keeps card inside overlay bounds", () => {
  const bounds = { width: 1000, height: 600 };
  const card = { width: 348, height: 120 };
  assert.deepEqual(clampHudPosition(-50, -10, bounds, card), { left: 0, top: 0 });
  assert.deepEqual(clampHudPosition(900, 580, bounds, card), { left: 652, top: 480 });
  assert.deepEqual(clampHudPosition(200, 150, bounds, card), { left: 200, top: 150 });
});

test("nearestHudCorner snaps to the quadrant containing the card center", () => {
  const bounds = { width: 1000, height: 600 };
  const card = { width: 300, height: 100 };
  assert.equal(nearestHudCorner(40, 20, bounds, card), "top-left");
  assert.equal(nearestHudCorner(600, 20, bounds, card), "top-right");
  assert.equal(nearestHudCorner(40, 420, bounds, card), "bottom-left");
  assert.equal(nearestHudCorner(600, 420, bounds, card), "bottom-right");
});

test("cornerPosition aligns each corner cleanly to bounds edges", () => {
  const bounds = { width: 1000, height: 600 };
  const card = { width: 300, height: 100 };
  assert.deepEqual(cornerPosition("top-left", bounds, card), { left: 0, top: 0 });
  assert.deepEqual(cornerPosition("top-right", bounds, card), { left: 700, top: 0 });
  assert.deepEqual(cornerPosition("bottom-left", bounds, card), { left: 0, top: 500 });
  assert.deepEqual(cornerPosition("bottom-right", bounds, card), { left: 700, top: 500 });
});
