import { defineColor, defineExpression, defineShape } from "@meowsora/bloub-core";

export const PUG_BODY_LIGHT = "#F1C58E";
export const PUG_BODY_DARK = "#E2AF77";

/** Rounded head profiles share the same animated coat as the built-in shapes. */
function head(width: number, height: number, power: number) {
  return (angle: number) =>
    1 / (Math.abs(Math.cos(angle) / width) ** power + Math.abs(Math.sin(angle) / height) ** power) ** (1 / power);
}

// Mirror a single ear across the vertical axis so the coat follows both tips.
function ears(angle: number, center: number, width: number) {
  const distance = Math.abs(Math.acos(Math.cos(angle + Math.PI / 2)) - center);
  return distance < width ? Math.cos(distance / width * Math.PI / 2) ** 2 : 0;
}

const puppyHead = head(0.99, 1.02, 2.25);
// A long slope from crown to ear and a tight turn under its tip.
// Angles run from the horizontal towards the chin, mirrored on the left.
function puppyRadius(angle: number) {
  const side = Math.asin(Math.sin(angle));
  const face = puppyHead(angle) * (1 + 0.08 * Math.sin(angle) * Math.cos(angle) ** 2);
  const offset = side - 0.115;
  const width = offset < 0 ? 0.93 : 0.26;
  if (Math.abs(offset) >= width) return face;
  const curve = Math.cos(offset / width * Math.PI / 2);
  return face + 0.4 * curve ** (offset < 0 ? 0.86 : 0.48);
}

const pugHead = head(1.12, 0.99, 2.65);
const terrierHead = head(0.96, 1.05, 3.3);
const catHead = head(1.12, 0.88, 2.3);

export const pugColor = defineColor({
  name: "pug-fawn",
  body: PUG_BODY_LIGHT,
  eyes: "#21130C",
  dark: { body: PUG_BODY_DARK, eyes: "#140C08" }
});

// Keep the stored "pug" ID so existing selections get the new puppy silhouette.
export const pugShape = defineShape({
  name: "pug",
  radius: puppyRadius,
  faceY: -0.1,
  travel: [0.4, 0.24],
  color: pugColor
});

// High folded ears, broad cheeks and a short distance from eyes to nose.
export const pugDogShape = defineShape({
  name: "pug-dog",
  radius: (angle) => pugHead(angle) + 0.27 * ears(angle, 1, 0.43),
  faceY: -0.075,
  travel: [0.25, 0.16],
  color: pugColor
});

export const pugFace = defineExpression({
  name: "pug",
  from: "natural",
  gap: 0.73,
  gaze: { yaw: 2, pitch: 3, roll: 0 },
  both: { width: 0.33, height: 0.35, oval: 0.95, bend: 0, dy: 0.02 }
});

// Keep gaze within the space between the brows and muzzle for each pet.
export const schnauzerShape = defineShape({
  name: "schnauzer",
  radius: (angle) => terrierHead(angle) + 0.2 * ears(angle, 0.89, 0.32),
  faceY: -0.1,
  travel: [0.4, 0.24]
});

export const catShape = defineShape({
  name: "cat",
  radius: (angle) => catHead(angle) + 0.52 * ears(angle, 0.7, 0.34),
  shiftY: 0.1,
  faceY: -0.06,
  travel: [0.28, 0.18]
});
