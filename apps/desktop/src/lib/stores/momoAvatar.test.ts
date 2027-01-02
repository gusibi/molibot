import assert from "node:assert/strict";
import test from "node:test";

(globalThis as any).$state = Object.assign(<T>(value: T): T => value, {
  raw: <T>(value: T): T => value
});
const catalog = await import("../superMomo/avatarCatalog");
const { pugColor, pugFace, pugShape } = await import("../superMomo/pugCharacter");
const { createMomoAvatarStore } = await import("./momoAvatar.svelte.js");

function storage(initial: Record<string, string> = {}) {
  const values = new Map<string, string>(Object.entries(initial));
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value)
  };
}

test("defaults to the plush pug avatar", () => {
  assert.deepEqual(catalog.DEFAULT_MOMO_AVATAR, {
    shape: "pug",
    material: "plush",
    color: "pug",
    expression: "pug"
  });
  const store = createMomoAvatarStore(storage());
  assert.deepEqual({ ...store.state }, catalog.DEFAULT_MOMO_AVATAR);
  assert.equal(catalog.isDefaultMomoAvatar(store.state), true);
});

test("catalog exposes the pug plus Bloub built-ins", () => {
  assert.equal(catalog.MOMO_AVATAR_SHAPES[0], "pug");
  for (const id of ["circle", "cloud", "octopus", "flower"]) {
    assert.ok(catalog.MOMO_AVATAR_SHAPES.includes(id as any), id);
  }
  assert.deepEqual([...catalog.MOMO_AVATAR_MATERIALS], ["flat", "plush", "sticker", "matrix"]);
  assert.equal(catalog.MOMO_AVATAR_COLORS[0], "pug");
  for (const id of ["ink", "orange", "blue", "pink"]) {
    assert.ok(catalog.MOMO_AVATAR_COLORS.includes(id as any), id);
  }
  assert.equal(catalog.MOMO_AVATAR_EXPRESSIONS[0], "pug");
  for (const id of ["natural", "smile", "surprise", "drowsy"]) {
    assert.ok(catalog.MOMO_AVATAR_EXPRESSIONS.includes(id as any), id);
  }
  assert.equal(catalog.MOMO_AVATAR_SWATCHES.length, catalog.MOMO_AVATAR_COLORS.length);
  for (const swatch of catalog.MOMO_AVATAR_SWATCHES) {
    assert.match(swatch.light, /^#[0-9a-f]{6}$/i, swatch.id);
    assert.match(swatch.dark, /^#[0-9a-f]{6}$/i, swatch.id);
    assert.match(swatch.onLight, /^#[0-9a-f]{6}$/i, swatch.id);
    assert.match(swatch.onDark, /^#[0-9a-f]{6}$/i, swatch.id);
  }
  assert.equal(catalog.resolveMomoAvatarShape({ ...catalog.DEFAULT_MOMO_AVATAR, shape: "pug" }), pugShape);
  assert.equal(catalog.resolveMomoAvatarShape({ ...catalog.DEFAULT_MOMO_AVATAR, shape: "circle" }), "circle");
  assert.equal(catalog.resolveMomoAvatarColor({ ...catalog.DEFAULT_MOMO_AVATAR, color: "pug" }), pugColor);
  assert.equal(catalog.resolveMomoAvatarColor({ ...catalog.DEFAULT_MOMO_AVATAR, color: "blue" }), "blue");
  assert.equal(catalog.resolveMomoAvatarExpression({ ...catalog.DEFAULT_MOMO_AVATAR, expression: "pug" }), pugFace);
  assert.equal(catalog.resolveMomoAvatarExpression({ ...catalog.DEFAULT_MOMO_AVATAR, expression: "smile" }), "smile");
});

test("runtime states override the default expression and derive the avatar pose", async () => {
  const settings = catalog.DEFAULT_MOMO_AVATAR;
  assert.equal(catalog.resolveMomoAvatarPoseExpression(settings, "idle"), pugFace);
  assert.equal(catalog.resolveMomoAvatarPoseExpression(settings, "listen"), "curious");
  assert.equal(catalog.resolveMomoAvatarPoseExpression(settings, "think"), "unsure");
  assert.equal(catalog.resolveMomoAvatarPoseExpression(settings, "work"), "focus");
  assert.equal(catalog.resolveMomoAvatarPoseExpression(settings, "concern"), "concern");
  assert.equal(catalog.resolveMomoAvatarPoseExpression({ ...settings, expression: "smile" }, "idle"), "smile");
  assert.equal(catalog.resolveMomoAvatarPoseExpression({ ...settings, expression: "smile" }, "work"), "focus");

  const { superMomoAvatarPose } = await import("../superMomo/viewState.svelte.js");
  const base = { stateView: null as any, sending: false, sendError: "" };
  assert.equal(superMomoAvatarPose(base as any), "idle");
  assert.equal(superMomoAvatarPose({ ...base, sending: true } as any), "think");
  assert.equal(superMomoAvatarPose({ ...base, sendError: "failed" } as any), "concern");
  assert.equal(superMomoAvatarPose({
    ...base,
    stateView: { requests: [{ status: "running" }], clarifications: [] }
  } as any), "work");
  assert.equal(superMomoAvatarPose({
    ...base,
    stateView: { requests: [{ status: "waiting_approval" }], clarifications: [] }
  } as any), "listen");
  assert.equal(superMomoAvatarPose({
    ...base,
    stateView: { requests: [{ status: "failed" }], clarifications: [] }
  } as any), "concern");
});

test("parsing keeps valid fields and falls back for unknown or malformed values", () => {
  assert.deepEqual(catalog.parseMomoAvatarSettings(null), catalog.DEFAULT_MOMO_AVATAR);
  assert.deepEqual(catalog.parseMomoAvatarSettings("not json"), catalog.DEFAULT_MOMO_AVATAR);
  assert.deepEqual(catalog.parseMomoAvatarSettings("null"), catalog.DEFAULT_MOMO_AVATAR);
  assert.deepEqual(
    catalog.parseMomoAvatarSettings(JSON.stringify({ shape: "cloud", material: "plush", color: "blue", expression: "smile" })),
    { shape: "cloud", material: "plush", color: "blue", expression: "smile" }
  );
  assert.deepEqual(
    catalog.parseMomoAvatarSettings(JSON.stringify({ shape: "unknown", material: "glitter", color: 42, expression: null })),
    catalog.DEFAULT_MOMO_AVATAR
  );
  assert.deepEqual(
    catalog.normalizeMomoAvatarSettings({ shape: "square", material: "sticker", color: "pink", expression: "wink" }),
    { shape: "pug", material: "sticker", color: "pink", expression: "pug" }
  );
});

test("updates persist per device and restore on restart", () => {
  const local = storage();
  const store = createMomoAvatarStore(local);
  store.update({ shape: "octopus", material: "flat", color: "pink", expression: "curious" });
  assert.deepEqual({ ...store.state }, { shape: "octopus", material: "flat", color: "pink", expression: "curious" });
  assert.equal(catalog.isDefaultMomoAvatar(store.state), false);
  assert.deepEqual(JSON.parse(local.values.get(catalog.MOMO_AVATAR_STORAGE_KEY) ?? "null"), {
    shape: "octopus",
    material: "flat",
    color: "pink",
    expression: "curious"
  });

  const restarted = createMomoAvatarStore(local);
  assert.deepEqual({ ...restarted.state }, { shape: "octopus", material: "flat", color: "pink", expression: "curious" });

  restarted.update({ material: "sticker" });
  assert.deepEqual(
    { ...createMomoAvatarStore(local).state },
    { shape: "octopus", material: "sticker", color: "pink", expression: "curious" }
  );

  restarted.reset();
  assert.deepEqual({ ...restarted.state }, catalog.DEFAULT_MOMO_AVATAR);
  assert.equal(catalog.isDefaultMomoAvatar(restarted.state), true);
  assert.deepEqual({ ...createMomoAvatarStore(local).state }, catalog.DEFAULT_MOMO_AVATAR);
});

test("invalid updates clamp to defaults and storage failures do not throw", () => {
  const local = storage();
  const store = createMomoAvatarStore(local);
  store.update({ shape: "not-a-shape" as any });
  assert.equal(store.state.shape, "pug");
  assert.equal(store.state.material, "plush");
  const broken = {
    getItem: () => {
      throw new Error("denied");
    },
    setItem: () => {
      throw new Error("quota");
    }
  };
  const fallback = createMomoAvatarStore(broken);
  assert.equal(fallback.state.material, "plush");
  assert.doesNotThrow(() => fallback.update({ material: "matrix" }));
  assert.equal(fallback.state.material, "matrix");
});

test("pet shapes survive reload and keep the selected finish, color and expression", () => {
  const local = storage();
  const store = createMomoAvatarStore(local);
  for (const shape of ["pug", "pug-dog", "schnauzer", "cat"] as const) {
    store.update({ shape, material: "sticker", color: "gray", expression: "smile" });
    const { state } = createMomoAvatarStore(local);
    assert.deepEqual({ ...state }, { shape, material: "sticker", color: "gray", expression: "smile" });
    const head = catalog.resolveMomoAvatarShape(state);
    assert.equal(typeof head, "object");
    assert.ok(typeof head !== "string" && "name" in head && head.name === shape);
  }
});

test("the puppy's floppy ears are part of the material silhouette on both sides", () => {
  const { radii } = pugShape;
  const side = radii.length / 2;
  const tip = Math.round(radii.length * 0.04);
  assert.ok(radii[0] > 1.3 && radii[tip] > 1.2);
  assert.ok(radii[tip] > radii[radii.length - tip]);
  assert.ok(Math.abs(radii[tip] - radii[side - tip]) < 1e-6);
  assert.ok(radii[radii.length / 8] < 1.1, "the ear ends above the cheek");
});
