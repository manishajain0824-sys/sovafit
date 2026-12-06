import { describe, expect, it } from 'vitest';
import type { ReactionRow } from '@caltracker/shared';
import {
  BUBBLE,
  QUICK_REACTION,
  bubbleItemLabel,
  bubbleLayout,
  bubbleRelease,
  emojiIndexAt,
  feedChipSummary,
  movedTooFar,
} from './reaction-bubble-logic';

const row = (userId: string, reaction: ReactionRow['reaction'], createdAt = '2026-11-20T10:00:00Z'): ReactionRow => ({
  userId,
  reaction,
  createdAt,
  name: userId,
});

const screen = { width: 390, height: 844, safeTop: 47, safeBottom: 34 };

describe('bubble size', () => {
  it('fits six 44 pt emojis in 296 pt, inside a 390 pt phone with 16 pt gutters', () => {
    expect(BUBBLE.width).toBe(296);
    expect(BUBBLE.item).toBe(44);
    expect(BUBBLE.width).toBeLessThanOrEqual(390 - 2 * BUBBLE.gutter);
  });
});

describe('bubbleLayout', () => {
  it('sits right above the chip, left edges lined up, when there is room', () => {
    const l = bubbleLayout({ x: 32, y: 400, width: 80, height: 44 }, screen);
    expect(l.placement).toBe('above');
    expect(l.left).toBe(32);
    expect(l.top).toBe(400 - BUBBLE.gap - BUBBLE.height);
  });

  it('flips below the chip near the top of the screen (less than 72 pt under the status bar)', () => {
    const l = bubbleLayout({ x: 32, y: 47 + 60, width: 80, height: 44 }, screen);
    expect(l.placement).toBe('below');
    expect(l.top).toBe(47 + 60 + 44 + BUBBLE.gap);
  });

  it('stays above at exactly 72 pt of room', () => {
    expect(bubbleLayout({ x: 32, y: 47 + 72, width: 80, height: 44 }, screen).placement).toBe('above');
  });

  it('keeps inside the 16 pt gutters', () => {
    expect(bubbleLayout({ x: 300, y: 400, width: 80, height: 44 }, screen).left).toBe(390 - 16 - BUBBLE.width);
    expect(bubbleLayout({ x: 4, y: 400, width: 80, height: 44 }, screen).left).toBe(16);
  });

  it('with a comment box to avoid, sits above the whole comment, not above the chip', () => {
    const l = bubbleLayout({ x: 60, y: 500, width: 80, height: 44 }, screen, { y: 400, height: 150 });
    expect(l.placement).toBe('above');
    expect(l.top + BUBBLE.height + BUBBLE.gap).toBe(400);
  });

  it('with a comment box to avoid, flips below its bottom edge when there is no room above', () => {
    const l = bubbleLayout({ x: 60, y: 150, width: 80, height: 44 }, screen, { y: 60, height: 120 });
    expect(l.placement).toBe('below');
    expect(l.top).toBe(60 + 120 + BUBBLE.gap);
  });

  it('works out each emoji’s centre for the finger and the name label', () => {
    const l = bubbleLayout({ x: 32, y: 400, width: 80, height: 44 }, screen);
    expect(l.centers).toHaveLength(6);
    expect(l.centers[0]).toBe(32 + BUBBLE.padding + BUBBLE.item / 2);
    expect(l.centers[1] - l.centers[0]).toBe(BUBBLE.item + BUBBLE.itemGap);
  });
});

describe('emojiIndexAt', () => {
  const l = bubbleLayout({ x: 32, y: 400, width: 80, height: 44 }, screen);
  const midY = l.top + BUBBLE.height / 2;

  it('finds the emoji under the finger', () => {
    expect(emojiIndexAt({ x: l.centers[0], y: midY }, l)).toBe(0);
    expect(emojiIndexAt({ x: l.centers[3], y: midY }, l)).toBe(3);
    expect(emojiIndexAt({ x: l.centers[5] + 10, y: midY }, l)).toBe(5);
  });

  it('counts the gap between two emojis as the nearer one', () => {
    const between = (l.centers[1] + l.centers[2]) / 2 - 1;
    expect(emojiIndexAt({ x: between, y: midY }, l)).toBe(1);
  });

  it('is forgiving above and below the bubble (the finger hides it)', () => {
    expect(emojiIndexAt({ x: l.centers[2], y: l.top - 20 }, l)).toBe(2);
    expect(emojiIndexAt({ x: l.centers[2], y: l.top + BUBBLE.height + 20 }, l)).toBe(2);
  });

  it('is none away from the bubble', () => {
    expect(emojiIndexAt({ x: l.centers[2], y: l.top - 80 }, l)).toBeNull();
    expect(emojiIndexAt({ x: l.centers[2], y: l.top + BUBBLE.height + 80 }, l)).toBeNull();
    expect(emojiIndexAt({ x: l.left - 30, y: midY }, l)).toBeNull();
    expect(emojiIndexAt({ x: l.left + BUBBLE.width + 30, y: midY }, l)).toBeNull();
  });
});

describe('movedTooFar', () => {
  it('cancels the hold once the finger moves more than 10 pt (the feed scrolls instead)', () => {
    expect(movedTooFar({ x: 0, y: 0 }, { x: 6, y: 6 })).toBe(false);
    expect(movedTooFar({ x: 0, y: 0 }, { x: 0, y: 12 })).toBe(true);
  });
});

describe('bubbleRelease', () => {
  it('picks the emoji under the finger', () => {
    expect(bubbleRelease({ hovered: 2, slid: true })).toEqual({ kind: 'pick', index: 2 });
  });
  it('stays open when the finger lifts without sliding, so one can be tapped', () => {
    expect(bubbleRelease({ hovered: null, slid: false })).toEqual({ kind: 'stay' });
  });
  it('closes with no change when the finger lifts away from the bubble', () => {
    expect(bubbleRelease({ hovered: null, slid: true })).toEqual({ kind: 'close' });
  });
});

describe('feedChipSummary', () => {
  it('reads "+ React" with no reactions; a tap adds muscle', () => {
    const s = feedChipSummary([], 'me');
    expect(QUICK_REACTION).toBe('muscle');
    expect(s.text).toBe('+ React');
    expect(s.mine).toBe(false);
    expect(s.accessibilityLabel).toBe('No reactions yet');
    expect(s.accessibilityHint).toBe('Double-tap to react with muscle');
  });

  it('shows the top two with counts, most first', () => {
    const s = feedChipSummary([row('a', 'heart'), row('b', 'heart'), row('c', 'heart'), row('a', 'fire'), row('b', 'fire'), row('c', 'clap')], 'me');
    expect(s.text).toBe('❤️ 3 · 🔥 2');
    expect(s.mine).toBe(false);
    expect(s.accessibilityLabel).toBe('Reactions: heart 3, fire 2, clap 1');
  });

  it('always shows my reactions, and is marked mine', () => {
    const s = feedChipSummary([row('a', 'heart'), row('b', 'heart'), row('a', 'fire'), row('b', 'fire'), row('me', 'party')], 'me');
    expect(s.text).toBe('🎉 1 · ❤️ 2');
    expect(s.mine).toBe(true);
    expect(s.accessibilityLabel).toBe('Reactions: heart 2, fire 2, party 1. Yours: party');
  });

  it('shows all of mine when I used several', () => {
    const s = feedChipSummary([row('me', 'heart'), row('me', 'muscle'), row('me', 'laugh'), row('a', 'fire')], 'me');
    expect(s.text).toBe('❤️ 1 · 💪 1 · 😂 1');
  });

  it('says a tap removes my muscle when I have it', () => {
    expect(feedChipSummary([row('me', 'muscle')], 'me').accessibilityHint).toBe('Double-tap to remove your muscle reaction');
  });
});

describe('bubbleItemLabel', () => {
  it('reads like the other reaction buttons', () => {
    expect(bubbleItemLabel({ label: 'heart' }, false)).toBe('React with heart');
    expect(bubbleItemLabel({ label: 'fire' }, true)).toBe('Remove your fire reaction');
  });
});
