// The year recap's story player: cards play one after another by themselves, tap right or left to move, hold (or the
// pause button) to stop the clock. Pure, so the timing is tested; the screen only feeds it ticks.
import type { RecapStage } from '@caltracker/shared';

/** How long a stage plays before the next one (about a minute for twelve stages). */
export const STORY_CARD_MS = 5000;

export type StoryState = { index: number; count: number; paused: boolean; elapsedMs: number };

export const storyStart = (count: number): StoryState => ({ index: 0, count, paused: false, elapsedMs: 0 });

/**
 * The goal (it has buttons) and the trail card wait for a tap; so does everything while a screen reader is on (nothing
 * moves on by itself). null = no clock.
 */
export function storyDuration(stage: RecapStage | undefined, screenReader = false): number | null {
  return screenReader || stage === 'goal' || stage === 'card' || stage === undefined ? null : STORY_CARD_MS;
}

export function storyTick(s: StoryState, dtMs: number, durationMs: number | null): StoryState {
  if (s.paused || durationMs === null) return s;
  const elapsedMs = s.elapsedMs + dtMs;
  if (elapsedMs < durationMs) return { ...s, elapsedMs };
  return s.index + 1 < s.count ? { ...s, index: s.index + 1, elapsedMs: 0 } : { ...s, elapsedMs: durationMs };
}

export const storyPause = (s: StoryState, paused: boolean): StoryState => (s.paused === paused ? s : { ...s, paused });

export const storyNext = (s: StoryState): StoryState => (s.index + 1 < s.count ? { ...s, index: s.index + 1, elapsedMs: 0 } : s);

export const storyBack = (s: StoryState): StoryState => ({ ...s, index: Math.max(0, s.index - 1), elapsedMs: 0 });

/** How full bar `i` is (0–1). A card with no clock shows full once reached. */
export function storyBar(s: StoryState, i: number, durationMs: number | null): number {
  if (i < s.index) return 1;
  if (i > s.index) return 0;
  return durationMs === null ? 1 : Math.min(1, s.elapsedMs / durationMs);
}

/**
 * One tick of the auto-advance clock: the time since the last tick is worked out now, before the state update, so a
 * lazy updater that React runs later still gets the real step (phone check 1 Jan 2027: it always got 0).
 */
export function storyClock(setStory: (update: (s: StoryState) => StoryState) => void, durationMs: number | null, now: () => number = Date.now) {
  let last = now();
  return () => {
    const t = now();
    const dt = t - last;
    last = t;
    setStory((s) => storyTick(s, dt, durationMs));
  };
}
