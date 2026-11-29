import type { AtelierClip } from "./agentAtelierMotion";

export type AtelierCharacter =
  | { kind: "pug" }
  | { kind: "robot" | "alien"; tile: number };

export function atelierCharacter(agentId: string, slot?: number): AtelierCharacter {
  if (agentId === "default" || (slot !== undefined && slot < 2)) return { kind: "pug" };

  let index = slot === undefined ? 0 : slot - 2;
  if (slot === undefined) {
    for (const character of agentId) index = (Math.imul(index, 31) + character.charCodeAt(0)) >>> 0;
  }
  const variant = Math.floor(index / 2) % 3;
  return index % 2 === 0 ? { kind: "robot", tile: variant } : { kind: "alien", tile: 3 + variant };
}

const tileSize = 256;

export function drawAtelierGuest(
  context: CanvasRenderingContext2D,
  atlas: HTMLImageElement,
  character: Exclude<AtelierCharacter, { kind: "pug" }>,
  size: number,
  clip: AtelierClip,
  elapsed: number
): void {
  const gait = Math.sin(elapsed / 53);
  if (clip === "walk") {
    context.translate(0, -Math.abs(gait) * size * .025);
    context.rotate(gait * .10);
  } else if (clip === "meadow-play") {
    context.rotate(Math.sin(elapsed / 235) * .10);
  } else if (clip === "think") {
    context.rotate(Math.sin(elapsed / 590) * .056);
  }
  context.drawImage(atlas, character.tile * tileSize, 0, tileSize, tileSize, -size / 2, -size, size, size);

  if (clip === "read") {
    context.fillStyle = "#517b74";
    context.beginPath();
    context.roundRect(-size * .20, -size * .28, size * .40, size * .19, 3);
    context.fill();
    context.fillStyle = "#f7e5c7";
    context.fillRect(-size * .16, -size * .25, size * .32, size * .035);
    context.fillStyle = "#315952";
    context.fillRect(-1, -size * .25, 2, size * .15);
  } else if (clip === "exec") {
    context.fillStyle = "#414947";
    context.beginPath();
    context.roundRect(-size * .24, -size * .102, size * .48, size * .087, 3);
    context.fill();
    for (let key = 0; key < 7; key++) {
      context.fillStyle = key === Math.floor(elapsed / 95) % 7 ? "#a5edc6" : "#dacdb2";
      context.fillRect(size * (-.21 + key * .061), -size * .079, size * .044, size * .031);
    }
  } else if (clip === "meadow-play") {
    const ballX = size * (.33 + Math.sin(elapsed / 370) * .12);
    const ballY = -size * (.075 + Math.abs(Math.sin(elapsed / 370)) * .07);
    context.fillStyle = "#b64b38";
    context.beginPath();
    context.arc(ballX, ballY, size * .082, 0, 2 * Math.PI);
    context.fill();
    context.strokeStyle = "#f6d39f";
    context.lineWidth = Math.max(1.5, size * .018);
    context.beginPath();
    context.ellipse(ballX, ballY, size * .042, size * .079, elapsed / 370, 0, 2 * Math.PI);
    context.stroke();
  }
}
