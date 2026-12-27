<script lang="ts">
  /**
   * Thinking Loader — a small "the model is working" line, ported from
   * affectUI's ThinkingLoader (MIT, https://github.com/flohoeller/affectui).
   *
   * An eight-ray spinner and a label that rolls up on every change. A pill is
   * the signature capsule beside the reply; `plain` drops the capsule and
   * inherits the host row's rank, for the timeline summary and the pinned
   * run-status row. A caller that knows the real phase passes `label`; `phases`
   * is the fallback walk when there is no real phase to show. When done, the
   * rays swap to a check and the label settles on `doneLabel`.
   *
   * Motion stays on opacity and transform only: the old label rolls out above
   * the new one, and the box takes the incoming label's width in one frame (no
   * width glide, per DESIGN.md §Motion).
   */
  import {
    advanceThinkingStep,
    formatThoughtDuration,
    normalizeThinkingInterval,
    normalizeThinkingPhases,
    resolveThinkingLabel,
    type ThinkingDoneLabel
  } from "./thinkingLoader";

  const RAYS = [0, 1, 2, 3, 4, 5, 6, 7];

  let {
    phases = [],
    interval = 2200,
    phase = undefined,
    label = undefined,
    loop = false,
    done = false,
    doneLabel = (seconds: number) => formatThoughtDuration(seconds),
    size = "md",
    variant = "pill"
  }: {
    /** Labels to walk through one after another when no real phase is available. */
    phases?: string[];
    /** Time per phase, in ms. */
    interval?: number;
    /** Controlled index into `phases` — stops the timer on this phase. */
    phase?: number;
    /** Controlled live status label; wins over `phases` / `phase`. */
    label?: string;
    /** Start over after the last phase instead of holding it. */
    loop?: boolean;
    /** Finished: the spinner turns into a check and the label into `doneLabel`. */
    done?: boolean;
    /** Label once done — a string, or a function that gets the seconds since the loader started. */
    doneLabel?: ThinkingDoneLabel;
    size?: "sm" | "md";
    /** "pill" = bordered capsule, "plain" = just the spinner and the label. */
    variant?: "pill" | "plain";
  } = $props();

  const entries = $derived(normalizeThinkingPhases(phases));
  const intervalMs = $derived(normalizeThinkingInterval(interval));
  const hasControlledPhase = $derived(typeof phase === "number" && Number.isFinite(phase));
  const controlled = $derived(hasControlledPhase || label !== undefined);

  let step = $state(0);
  let startedAt = $state(Date.now());
  let wasDone = false;

  // Read the clock in the same update that turns done on, and restart it when
  // work starts again after a finished line.
  $effect(() => {
    if (done) {
      wasDone = true;
      return;
    }
    if (wasDone) {
      wasDone = false;
      step = 0;
      startedAt = Date.now();
    }
  });

  $effect(() => {
    if (done || controlled || entries.length < 2) return;
    const count = entries.length;
    const shouldLoop = loop;
    const id = window.setInterval(() => {
      step = advanceThinkingStep(step, count, shouldLoop);
    }, intervalMs);
    return () => window.clearInterval(id);
  });

  const text = $derived.by(() => {
    if (done) {
      const seconds = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
      return resolveThinkingLabel({ phases: entries, step, phase, label, done: true, doneLabel, elapsedSeconds: seconds });
    }
    return resolveThinkingLabel({ phases: entries, step, phase, label, done: false, doneLabel, elapsedSeconds: 0 });
  });

  // The label on screen and the one rolling out. Swapped in a pre-effect so
  // both enter the DOM in the same frame; the leaving copy is removed on
  // animationend with a timeout fallback (reduced motion never fires it).
  let previousText = "";
  let rollCount = 0;
  let rollKey = $state(0);
  let leaving = $state<{ key: number; text: string } | null>(null);
  let leavingTimer: ReturnType<typeof setTimeout> | undefined;

  function clearLeaving(key: number): void {
    if (leaving?.key !== key) return;
    if (leavingTimer) {
      clearTimeout(leavingTimer);
      leavingTimer = undefined;
    }
    leaving = null;
  }

  $effect.pre(() => {
    const next = text;
    if (next === previousText) return;
    if (previousText) {
      rollCount += 1;
      rollKey = rollCount;
      leaving = { key: rollCount, text: previousText };
      if (leavingTimer) clearTimeout(leavingTimer);
      const key = rollCount;
      leavingTimer = setTimeout(() => clearLeaving(key), 400);
    }
    previousText = next;
    return () => {
      if (leavingTimer) {
        clearTimeout(leavingTimer);
        leavingTimer = undefined;
      }
    };
  });
</script>

<span
  class="thinking-loader"
  data-size={size}
  data-variant={variant}
  data-done={done ? "" : undefined}
  role="status"
  aria-live="polite"
>
  <span class="thinking-loader-icon" aria-hidden="true">
    <svg class="thinking-loader-spinner" viewBox="0 0 16 16">
      {#each RAYS as ray (ray)}
        <line
          x1="8"
          y1="1.75"
          x2="8"
          y2="4.75"
          transform={`rotate(${ray * 45} 8 8)`}
          style={`animation-delay:${(ray - 8) * 100}ms`}
        />
      {/each}
    </svg>
    <svg class="thinking-loader-check" viewBox="0 0 16 16">
      <path d="M3.5 8.4 6.6 11.3 12.5 4.9" />
    </svg>
  </span>
  <span class="thinking-loader-text">
    {#if leaving}
      {@const leavingKey = leaving.key}
      {#key leavingKey}
        <span
          class="thinking-loader-label thinking-loader-label-leaving"
          aria-hidden="true"
          onanimationend={() => clearLeaving(leavingKey)}
        >{leaving.text}</span>
      {/key}
    {/if}
    {#key rollKey}
      <span class="thinking-loader-label" class:thinking-loader-label-entering={rollKey > 0}>
        <span class="thinking-loader-label-text">{text}</span>
        {#if !done && text}
          <span class="thinking-loader-shine" aria-hidden="true">
            <span class="thinking-loader-shine-text">{text}</span>
          </span>
        {/if}
      </span>
    {/key}
  </span>
</span>
