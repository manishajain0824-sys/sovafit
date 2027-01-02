import { describe, expect, it } from 'vitest';
import { storyBack, storyBar, storyClock, storyDuration, storyNext, storyPause, storyStart, storyTick, STORY_CARD_MS, type StoryState } from './story-player';

const cards = ['base', 'trail', 'goal', 'card'] as const;

describe('story player', () => {
  it('starts on the first card, playing', () => {
    expect(storyStart(4)).toEqual({ index: 0, count: 4, paused: false, elapsedMs: 0 });
  });
  it('moves on by itself when a card has played', () => {
    let s = storyStart(4);
    s = storyTick(s, STORY_CARD_MS - 1, storyDuration(cards[0]));
    expect(s.index).toBe(0);
    s = storyTick(s, 1, storyDuration(cards[0]));
    expect(s).toMatchObject({ index: 1, elapsedMs: 0 });
  });
  it('the goal and share cards wait for a tap', () => {
    expect(storyDuration('goal')).toBeNull();
    expect(storyDuration('card')).toBeNull();
    expect(storyDuration('trail', true)).toBeNull();
    expect(storyDuration('trail')).toBe(STORY_CARD_MS);
    const s = storyTick({ ...storyStart(4), index: 2 }, 60_000, storyDuration('goal'));
    expect(s.index).toBe(2);
  });
  it('pause stops the clock; play goes on from where it was', () => {
    let s = storyTick(storyStart(4), 2000, STORY_CARD_MS);
    s = storyPause(s, true);
    expect(storyTick(s, 10_000, STORY_CARD_MS)).toEqual(s);
    s = storyPause(s, false);
    expect(s.elapsedMs).toBe(2000);
  });
  it('tap right and left, never past either end', () => {
    let s = storyStart(2);
    s = storyBack(s);
    expect(s.index).toBe(0);
    s = storyNext(s);
    expect(s.index).toBe(1);
    expect(storyNext(s)).toBe(s);
    expect(storyNext(s)).toMatchObject({ index: 1 });
    expect(storyBack(s)).toMatchObject({ index: 0, elapsedMs: 0 });
  });
  it('bars: full behind, the current one filling, empty ahead', () => {
    const s = storyTick({ ...storyStart(3), index: 1 }, STORY_CARD_MS / 2, STORY_CARD_MS);
    expect([0, 1, 2].map((i) => storyBar(s, i, STORY_CARD_MS))).toEqual([1, 0.5, 0]);
    expect(storyBar({ ...s, index: 2 }, 2, null)).toBe(1);
  });
});

describe('storyClock: the auto-advance clock', () => {
  it('moves the story on by the real time between ticks, even when React runs the updater later', () => {
    let now = 1000;
    let s = storyStart(3);
    const queued: Array<(s: StoryState) => StoryState> = [];
    const tick = storyClock((f) => queued.push(f), STORY_CARD_MS, () => now);
    for (let i = 0; i < 51; i++) {
      now += 100;
      tick();
    }
    // React applies the updates after the ticks (lazy updaters): the steps must already be worked out.
    for (const f of queued) s = f(s);
    expect(s.index).toBe(1);
  });
});
