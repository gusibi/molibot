/**
 * One shared tenth-second clock for every live Tool Call Card, including the
 * retry card. Previously each running card opened its own 100ms interval (and
 * the retry row a second 1s interval); concurrent tools and subagents
 * multiplied timers for what is the same wall clock.
 *
 * A card subscribes while it is running and releases on settle/unmount; the
 * shared interval starts with the first subscriber and stops with the last.
 */
export const liveActivityClock = $state({ now: Date.now() });

const TICK_MS = 100;

let subscribers = 0;
let timer: number | undefined;

export function watchLiveActivityClock(): () => void {
  subscribers += 1;
  if (subscribers === 1) {
    liveActivityClock.now = Date.now();
    timer = window.setInterval(() => {
      liveActivityClock.now = Date.now();
    }, TICK_MS);
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    subscribers = Math.max(0, subscribers - 1);
    if (subscribers === 0 && timer !== undefined) {
      window.clearInterval(timer);
      timer = undefined;
    }
  };
}
