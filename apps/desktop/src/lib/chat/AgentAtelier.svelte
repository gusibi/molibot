<script lang="ts">
  import ChevronLeft from "reicon-svelte/icons/ChevronLeft";
  import ChevronRight from "reicon-svelte/icons/ChevronRight";
  import { onMount } from "svelte";
  import { drawAtelierGuest, type AtelierCharacter } from "./agentAtelierCast";
  import type { Translation } from "../i18n";
  import {
    assignAtelierSpots, atelierEntrance, atelierFrame, atelierLayout, atelierVolley, atelierPageSize, atelierHeight, atelierWidth,
    type AtelierClip, type AtelierSpot
  } from "./agentAtelierMotion";

  interface Member {
    id: string;
    name: string;
    character: AtelierCharacter;
    task: string;
    action: string;
    clip: AtelierClip;
    working: boolean;
    needsApproval: boolean;
  }

  interface Actor {
    character: AtelierCharacter;
    spot: AtelierSpot;
    from: AtelierSpot | null;
    movedAt: number;
    travelMs: number;
    clip: AtelierClip;
    clipStartedAt: number;
    settledAt: number;
  }

  let { members, copy, selectedId, onSelect }: {
    members: Member[];
    copy: Translation;
    selectedId: string;
    onSelect: (id: string) => void;
  } = $props();

  const width = atelierWidth;
  const cell = 192;
  const height = atelierHeight;
  const room = "./agent-atelier/open-office.png";
  let canvas: HTMLCanvasElement;
  let foreground = $state<(Member | null)[]>([]);
  let lounge = $state<(Member | null)[]>([]);
  let workSlots: (string | null)[] = [];
  let restSlots: (string | null)[] = [];
  let displayedPage: number | null = null;
  const actors = new Map<string, Actor>();
  const allWorking = $derived(members.filter((member) => member.working)
    .sort((left, right) => Number(right.needsApproval) - Number(left.needsApproval)));
  const approvalCount = $derived(allWorking.filter((member) => member.needsApproval).length);
  const orderedMembers = $derived([...allWorking, ...members.filter((member) => !member.working)]);
  let jobPage = $state(0);
  const pageCount = $derived(Math.max(1, Math.ceil(orderedMembers.length / atelierPageSize)));
  const currentPage = $derived(Math.min(jobPage, pageCount - 1));
  const memberPage = $derived(orderedMembers.slice(currentPage * atelierPageSize, (currentPage + 1) * atelierPageSize));
  const workingPage = $derived(memberPage.filter((member) => member.working));
  const restingPage = $derived(memberPage.filter((member) => !member.working));
  const layout = $derived(atelierLayout(workingPage.length, restingPage.length));

  function selectFromRoster(id: string) {
    const index = orderedMembers.findIndex((member) => member.id === id);
    if (index !== -1) jobPage = Math.floor(index / atelierPageSize);
    onSelect(id);
  }

  function poseAt(actor: Actor, now: number, reduced: boolean): AtelierSpot {
    if (!actor.from || reduced) return actor.spot;
    const progress = Math.max(0, Math.min(1, (now - actor.movedAt) / actor.travelMs));
    const { from, spot } = actor;
    return {
      x: from.x + (spot.x - from.x) * progress,
      y: from.y + (spot.y - from.y) * progress - Math.abs(Math.sin(progress * 3 * Math.PI)) * 15 * Math.sin(progress * Math.PI),
      size: from.size + (spot.size - from.size) * progress
    };
  }

  $effect(() => {
    if (jobPage >= pageCount) jobPage = pageCount - 1;
  });

  $effect(() => {
    const pageChanged = displayedPage !== currentPage;
    const byId = new Map(members.map((member) => [member.id, member]));
    workSlots = assignAtelierSpots(workSlots, workingPage.map((member) => member.id), layout.work.length);
    restSlots = assignAtelierSpots(restSlots, restingPage.map((member) => member.id), layout.rest.length);
    const nextForeground = workSlots.map((id) => id ? byId.get(id) ?? null : null);
    const nextLounge = restSlots.map((id) => id ? byId.get(id) ?? null : null);
    const visible = new Set<string>();
    const now = performance.now();

    function place(seats: (Member | null)[], spots: readonly AtelierSpot[], working: boolean) {
      seats.forEach((member, index) => {
        if (!member) return;
        visible.add(member.id);
        const previous = actors.get(member.id);
        const spot = spots[index];
        const activity = spot.activity;
        const clip = working ? member.clip : activity === "ball" ? "meadow-play"
          : activity === "ping-pong" || activity === "bike" ? "walk" : "idle";
        const sameSpot = previous?.spot.x === spot.x && previous.spot.y === spot.y && previous.spot.size === spot.size;
        const from = pageChanged ? null : sameSpot ? previous.from :
          previous ? poseAt(previous, now, false) : working ? atelierEntrance : null;
        const travelMs = from ? Math.min(1350, 540 + Math.hypot(spot.x - from.x, spot.y - from.y)) : 0;
        actors.set(member.id, {
          character: member.character,
          spot,
          from,
          movedAt: sameSpot ? previous.movedAt : now,
          travelMs,
          clip,
          settledAt: sameSpot ? previous.settledAt : now + travelMs,
          clipStartedAt: previous?.clip === clip ? previous.clipStartedAt : now
        });
      });
    }

    place(nextForeground, layout.work, true);
    place(nextLounge, layout.rest, false);
    for (const id of actors.keys()) {
      if (!visible.has(id)) actors.delete(id);
    }
    foreground = nextForeground;
    lounge = nextLounge;
    displayedPage = currentPage;
  });

  onMount(() => {
    const context = canvas.getContext("2d");
    if (!context) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const atlas = new Image();
    atlas.src = "./agent-atelier/pugs.webp";
    const guests = new Image();
    guests.src = "./agent-atelier/guests.webp";
    let frameHandle = 0;
    let lastDraw = -Infinity;
    let visible = true;

    function draw(now: number) {
      frameHandle = requestAnimationFrame(draw);
      if (!visible || now - lastDraw < (motion.matches ? 80 : 24)) return;
      lastDraw = now;
      if (!atlas.complete || !atlas.naturalWidth || !context) return;
      context.clearRect(0, 0, width, height);
      const poses = Array.from(actors.values(), (actor) => ({ actor, ...poseAt(actor, now, motion.matches) }));
      poses.sort((left, right) => left.y - right.y);
      const players = poses.filter(({ actor }) => actor.spot.activity === "ping-pong");
      const rallyStart = Math.max(...players.map(({ actor }) => actor.settledAt));
      const volley = players.length === 2 && (motion.matches || now >= rallyStart)
        ? atelierVolley(now, motion.matches ? now : rallyStart, motion.matches) : null;
      for (const { actor, x, y, size } of poses) {
        const character = actor.character;
        if (character.kind !== "pug" && (!guests.complete || !guests.naturalWidth)) continue;
        const moving = !motion.matches && actor.from && now - actor.movedAt < actor.travelMs;
        const activity = actor.spot.activity;
        const paddlePlayer = activity === "ping-pong" ? Number(actor.spot.x > width * .8) : -1;
        const swing = volley?.striker === paddlePlayer ? volley.swing : 0;
        const clip = moving ? "walk" : motion.matches && actor.clip === "meadow-play" ? "idle" : actor.clip;
        const elapsed = moving ? now - actor.movedAt : activity === "ping-pong" ? swing * 180 : now - actor.clipStartedAt;
        const frame = atelierFrame(clip, motion.matches ? 0 : elapsed);
        context.fillStyle = "rgba(50, 39, 24, .18)";
        context.beginPath();
        context.ellipse(x, y - size * .06, size * .35, size * .065, 0, 0, 2 * Math.PI);
        context.fill();
        context.save();
        const cycling = !moving && activity === "bike";
        const cycleAngle = motion.matches ? 0 : elapsed / 175;
        context.translate(x, y - (cycling ? Math.abs(Math.sin(cycleAngle)) * 3 : 0));
        if (!motion.matches && !moving && activity === "sofa") {
          context.scale(1, 1 + Math.sin(elapsed / 650) * .021);
        }
        const facingLeft = moving && actor.from ? actor.spot.x < actor.from.x : paddlePlayer === 1 || activity === "bike";
        if (facingLeft) context.scale(-1, 1);
        if (character.kind === "pug") {
          context.drawImage(atlas, frame % 8 * cell, Math.floor(frame / 8) * cell, cell, cell,
            -size / 2, -size, size, size);
        } else {
          drawAtelierGuest(context, guests, character, size, clip, motion.matches ? 0 : elapsed);
        }
        context.restore();
        if (cycling) {
          const crankX = 1319;
          const crankY = 245;
          const pedalX = crankX + Math.cos(cycleAngle) * 9;
          const pedalY = crankY + Math.sin(cycleAngle) * 9;
          context.strokeStyle = "#97a59d";
          context.lineWidth = 2;
          context.beginPath();
          context.moveTo(crankX, crankY);
          context.lineTo(pedalX, pedalY);
          context.lineTo(pedalX + 7, pedalY);
          context.stroke();
        }
        if (volley && paddlePlayer >= 0 && !moving) {
          context.save();
          context.translate(x + (paddlePlayer === 0 ? 29 : -26), y - 28);
          context.rotate((paddlePlayer === 0 ? 1 : -1) * (.4 - swing * 1.15));
          context.fillStyle = "#503820";
          context.fillRect(-2, 0, 4, 12);
          context.fillStyle = "#b44637";
          context.beginPath();
          context.ellipse(0, -6, 8, 10, 0, 0, Math.PI * 2);
          context.fill();
          context.restore();
        }
      }
      if (volley) {
        context.fillStyle = "#fff9ed";
        context.strokeStyle = "#986742";
        context.lineWidth = 1;
        context.beginPath();
        context.arc(volley.x, volley.y, 4, 0, 2 * Math.PI);
        context.fill();
        context.stroke();
      }
    }

    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; });
    observer.observe(canvas);
    frameHandle = requestAnimationFrame(draw);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frameHandle);
    };
  });
</script>

{#snippet memberDetails(member: Member)}
  <strong>{member.name}</strong>
  {#if member.task}<span title={member.task}>{member.task}</span>{/if}
  {#if member.action}<small title={member.action}>{member.action}</small>{/if}
{/snippet}

<div class="atelier">
  <div class="atelier-scene" style:aspect-ratio={`${width} / ${height}`} style:background-image={"url(" + room + ")"}>
    <div class="atelier-summary">
      <span><i class:lit={allWorking.length > 0}></i>{allWorking.length} {copy.agentStudioWorkingCount}</span>
      {#if approvalCount}
        <span class="atelier-approval">{copy.waitingApproval} · {approvalCount}</span>
      {:else if !allWorking.length}
        <span>{copy.agentAtelierQuiet}</span>
      {/if}
    </div>
    <canvas bind:this={canvas} {width} {height} aria-hidden="true"></canvas>
    {#each foreground as member, index}
      {@const spot = layout.work[index]}
      {#if member && spot}
        <button type="button" class="atelier-actor working" data-character={member.character.kind}
          style:left={spot.x / width * 100 + "%"}
          style:top={spot.y / height * 100 + "%"}
          style:height={spot.size / height * 88 + "%"}
          aria-pressed={selectedId === member.id} onclick={() => onSelect(member.id)}
        ><span>{member.name}</span></button>
      {/if}
    {/each}
    {#each lounge as member, index}
      {@const spot = layout.rest[index]}
      {#if member && spot?.activity}
        {@const activity = spot.activity === "ping-pong" ? copy.agentAtelierPingPong
          : spot.activity === "ball" ? copy.agentAtelierPlayBall
          : spot.activity === "bike" ? copy.agentAtelierBike : copy.agentAtelierSofa}
        <button type="button" class="atelier-actor resting" data-character={member.character.kind} data-activity={spot.activity} title={`${member.name} · ${activity}`}
          style:left={spot.x / width * 100 + "%"}
          style:top={spot.y / height * 100 + "%"}
          style:height={spot.size / height * 88 + "%"}
          aria-pressed={selectedId === member.id} onclick={() => onSelect(member.id)}
        ><span>{member.name}</span></button>
      {/if}
    {/each}
  </div>

  {#if workingPage.length}
    <ul class="atelier-jobs" style:--job-columns={Math.min(workingPage.length, 3)} aria-label={copy.agentStudioWorking}>
      {#each foreground.filter((member) => member !== null) as member (member.id)}
        <li><button type="button" class="atelier-job" aria-pressed={selectedId === member.id} onclick={() => onSelect(member.id)}>
          {@render memberDetails(member)}
        </button></li>
      {/each}
    </ul>
  {/if}
  {#if pageCount > 1}
    <nav class="atelier-pages" aria-label={copy.agentCityRosterTitle}>
      <button type="button" aria-label={copy.agentAtelierPrevious} disabled={currentPage === 0}
        onclick={() => jobPage = currentPage - 1}><ChevronLeft size={14} aria-hidden="true" /></button>
      <span aria-live="polite">{currentPage * atelierPageSize + 1}–{Math.min(orderedMembers.length, (currentPage + 1) * atelierPageSize)} / {orderedMembers.length}</span>
      <button type="button" aria-label={copy.agentAtelierNext} disabled={currentPage === pageCount - 1}
        onclick={() => jobPage = currentPage + 1}><ChevronRight size={14} aria-hidden="true" /></button>
    </nav>
  {/if}
  <details>
    <summary>{copy.agentCityRosterTitle} <span>{members.length}</span></summary>
    <ul class="atelier-members">
      {#each members as member (member.id)}
        <li><button type="button" aria-pressed={selectedId === member.id} onclick={() => selectFromRoster(member.id)}>
          <strong>{member.name}</strong><small>{member.action}</small>
        </button></li>
      {/each}
    </ul>
  </details>
</div>

<style>
  .atelier { border: 1px solid var(--separator); border-radius: 14px; background: var(--card-bg); overflow: hidden; container-type: inline-size; }
  .atelier-scene { isolation: isolate; position: relative; background: #384b42 center / 100% 100% no-repeat; }
  canvas { position: absolute; inset: 0; display: block; width: 100%; height: 100%; pointer-events: none; }
  .atelier-summary { position: absolute; z-index: 1; top: 12px; left: 12px; display: grid; gap: .15rem; padding: 5px 9px; border-radius: 7px; background: #182925eb; color: #f2f6f1; font-size: var(--fs-meta); line-height: var(--lh-meta); }
  .atelier-approval { color: #ffd7a0; font-weight: 650; }
  .atelier-summary span:first-child { font-weight: 650; }
  .atelier-summary i { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: #aebbb4; margin-inline-end: .4rem; }
  .atelier-summary i.lit { background: #93d1ae; }
  .atelier-actor { position: absolute; width: 11%; height: 13%; border: 0; border-radius: 15%; padding: 0; transform: translate(-50%, -100%); background: transparent; cursor: pointer; }
  .atelier-actor span { position: absolute; top: 100%; left: 50%; transform: translateX(-50%); width: max-content; max-width: 15cqi; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; padding: 1px 7px; border-radius: 6px; background: #263f34; color: #f9faf2; pointer-events: none; font-size: var(--fs-meta); line-height: var(--lh-meta); }
  .atelier-actor.resting { width: 6.5%; }
  .atelier-actor.resting span { background: #23362fed; color: #f9faf2; opacity: 0; }
  .atelier-actor:is(:hover, :focus-visible, [aria-pressed="true"]) { z-index: 1; }
  .atelier-actor:is(:hover, :focus-visible, [aria-pressed="true"]) span { opacity: 1; }
  .atelier-actor[aria-pressed="true"] span { outline: 2px solid var(--accent); outline-offset: 2px; }
  .atelier-jobs, .atelier-members { list-style: none; padding: 0; margin: 0; }
  .atelier-jobs { display: grid; grid-template-columns: repeat(var(--job-columns), minmax(0, 1fr)); }
  .atelier-job, .atelier-members button { display: grid; text-align: start; width: 100%; min-width: 0; gap: .15rem; background: transparent; color: var(--label-primary); border: 0; padding: 10px 14px; font-size: var(--fs-label); line-height: var(--lh-label); }
  .atelier-job { border-inline-start: 1px solid var(--separator); border-block-start: 1px solid var(--separator); height: 100%; }
  .atelier-job span, .atelier-job small, .atelier-members small { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  small { color: var(--label-secondary); font-size: var(--fs-meta); line-height: var(--lh-meta); }
  .atelier-job[aria-pressed="true"], .atelier-members button[aria-pressed="true"] { background: var(--selection-bg); color: var(--on-selection); }
  button:focus-visible, summary:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .atelier-pages { display: flex; justify-content: flex-end; align-items: center; gap: .6rem; padding: 6px 14px; border-top: 1px solid var(--separator); font-size: var(--fs-meta); line-height: var(--lh-meta); color: var(--label-secondary); }
  .atelier-pages button { display: inline-flex; align-items: center; justify-content: center; border: 1px solid var(--separator); border-radius: 6px; background: var(--fill); color: var(--label-primary); inline-size: 28px; block-size: 28px; cursor: pointer; }
  .atelier-pages button:disabled { opacity: .45; }
  details { border-top: 1px solid var(--separator); }
  summary { padding: 9px 14px; cursor: pointer; color: var(--label-secondary); font-size: var(--fs-label); line-height: var(--lh-label); }
  summary span { margin-inline-start: .35rem; }
  .atelier-members { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); }
  @container (max-width: 520px) {
    .atelier-jobs { grid-template-columns: minmax(0, 1fr); }
  }
</style>
