import clips from "./agentAtelierClips.json";

export type AtelierClip = keyof typeof clips;

export type LoungeActivity = "sofa" | "ball" | "ping-pong" | "bike";

export interface AtelierSpot {
  x: number;
  y: number;
  size: number;
  activity?: LoungeActivity;
}

// Anchors follow the tabletop and lounge positions in open-office.png.
const workSpots: readonly AtelierSpot[] = [
  { x: 732, y: 747, size: 150 },
  { x: 444, y: 747, size: 150 },
  { x: 1015, y: 747, size: 150 },
  { x: 152, y: 747, size: 150 },
  { x: 1294, y: 747, size: 150 },
  { x: 729, y: 532, size: 135 },
  { x: 466, y: 532, size: 135 },
  { x: 989, y: 532, size: 135 },
  { x: 201, y: 532, size: 135 },
  { x: 1259, y: 532, size: 135 }
];
const blueSofa: AtelierSpot = { x: 502, y: 249, size: 100, activity: "sofa" };
const orangeSofa: AtelierSpot = { x: 799, y: 260, size: 100, activity: "sofa" };
const playRug: AtelierSpot = { x: 641, y: 375, size: 110, activity: "ball" };

const pingPongSpots: readonly AtelierSpot[] = [
  { x: 1003, y: 227, size: 98, activity: "ping-pong" },
  { x: 1205, y: 330, size: 104, activity: "ping-pong" }
];
const moreLoungeSpots: readonly AtelierSpot[] = [
  { x: 1326, y: 224, size: 76, activity: "bike" },
  { x: 149, y: 246, size: 83, activity: "sofa" },
  { x: 493, y: 325, size: 91, activity: "sofa" },
  { x: 913, y: 343, size: 92, activity: "sofa" },
  { x: 410, y: 272, size: 92, activity: "sofa" }
];

export const atelierWidth = 1440;
export const atelierHeight = 960;
export const atelierPageSize = 10;
export const atelierEntrance = blueSofa;

export function atelierLayout(working: number, resting: number) {
  const activities = resting >= 4
    ? [blueSofa, orangeSofa, ...pingPongSpots, playRug, ...moreLoungeSpots]
    : [blueSofa, orangeSofa, playRug];
  return { work: workSpots.slice(0, working), rest: activities.slice(0, resting) };
}

const volleyMs = 1120;
export function atelierVolley(now: number, startedAt: number, reduced: boolean) {
  const elapsed = Math.max(0, now - startedAt);
  const turn = Math.floor(elapsed / volleyMs) % 2;
  const phase = reduced ? .48 : (elapsed % volleyMs) / volleyMs;
  // The ball crosses the net, then takes one short bounce before the return.
  const bounceAt = .77;
  const arc = phase < bounceAt
    ? 44 * Math.sin(Math.PI * phase / bounceAt)
    : 15 * Math.sin(Math.PI * (phase - bounceAt) / (1 - bounceAt));
  const fromX = turn === 0 ? 1040 : 1170;
  const fromY = turn === 0 ? 200 : 291;
  const toX = turn === 0 ? 1170 : 1040;
  const toY = turn === 0 ? 291 : 200;
  return {
    x: fromX + (toX - fromX) * phase,
    y: fromY + (toY - fromY) * phase - arc,
    striker: turn,
    swing: reduced ? 0 : Math.max(0, 1 - phase * 5)
  };
}

const loopLengths = Object.fromEntries(
  Object.entries(clips).map(([name, clip]) => [name, clip.durations.reduce((sum, duration) => sum + duration, 0)])
);

export function atelierFrame(clip: AtelierClip, elapsed: number): number {
  const { start, durations } = clips[clip];
  let remaining = Math.max(0, elapsed) % loopLengths[clip];
  for (let index = 0; index < durations.length; index++) {
    if (remaining < durations[index]) return start + index;
    remaining -= durations[index];
  }
  return start;
}

export function assignAtelierSpots(previous: readonly (string | null)[], ids: readonly string[], count: number) {
  const candidates = new Set(ids);
  const slots = Array.from({ length: count }, (_, index) => {
    const id = previous[index];
    return id && candidates.delete(id) ? id : null;
  });
  for (let index = 0; index < count && candidates.size; index++) {
    if (slots[index] !== null) continue;
    const id = candidates.values().next().value!;
    slots[index] = id;
    candidates.delete(id);
  }
  return slots;
}
