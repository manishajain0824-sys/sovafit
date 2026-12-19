import { describe, expect, it } from 'vitest';
import type { ReactionRow } from '@caltracker/shared';
import { chipAccessibilityLabel, commentChipLabel, reactionChips, whoReacted } from './reaction-chips';

const row = (userId: string, reaction: ReactionRow['reaction'], createdAt = '2026-11-20T10:00:00Z', name = userId): ReactionRow => ({ userId, reaction, createdAt, name });

describe('reactionChips', () => {
  it('has no chips with no reactions', () => {
    expect(reactionChips([], 'me')).toEqual([]);
  });

  it('makes one chip per emoji with at least one reaction, with its count', () => {
    const chips = reactionChips([row('a', 'fire'), row('b', 'fire'), row('a', 'heart')], 'me');
    expect(chips.map((c) => [c.key, c.emoji, c.count])).toEqual([
      ['fire', '🔥', 2],
      ['heart', '❤️', 1],
    ]);
  });

  it('orders by count, most first; ties keep the fixed emoji order', () => {
    const chips = reactionChips([row('a', 'party'), row('a', 'heart'), row('b', 'clap'), row('c', 'clap'), row('d', 'clap')], 'me');
    expect(chips.map((c) => c.key)).toEqual(['clap', 'heart', 'party']);
  });

  it('flags my own chips', () => {
    const chips = reactionChips([row('me', 'muscle'), row('a', 'muscle'), row('a', 'fire')], 'me');
    expect(chips.map((c) => [c.key, c.mine])).toEqual([
      ['muscle', true],
      ['fire', false],
    ]);
  });

  it('counts a person once per emoji', () => {
    expect(reactionChips([row('a', 'fire', '2026-11-20T10:00:00Z'), row('a', 'fire', '2026-11-20T11:00:00Z')], 'me')[0].count).toBe(1);
  });
});

describe('whoReacted', () => {
  it('lists "You" first, then the others newest first', () => {
    const rows = [row('a', 'fire', '2026-11-20T09:00:00Z', 'Asha'), row('me', 'fire', '2026-11-20T10:00:00Z', 'Me Real'), row('b', 'fire', '2026-11-20T11:00:00Z', 'Ben')];
    expect(whoReacted(rows, 'me', 'fire')).toEqual(['You', 'Ben', 'Asha']);
  });

  it('has no You when I did not react, and ignores other emoji', () => {
    const rows = [row('a', 'fire', undefined, 'Asha'), row('b', 'heart', undefined, 'Ben')];
    expect(whoReacted(rows, 'me', 'fire')).toEqual(['Asha']);
  });

  it('is empty for an emoji nobody used', () => {
    expect(whoReacted([], 'me', 'fire')).toEqual([]);
  });
});

describe('chipAccessibilityLabel', () => {
  const chip = (mine: boolean) => reactionChips([row(mine ? 'me' : 'a', 'muscle'), row('b', 'muscle')], 'me')[0];
  it('says the emoji name, the count and whether I reacted', () => {
    expect(chipAccessibilityLabel(chip(true))).toBe('muscle, 2, you reacted');
    expect(chipAccessibilityLabel(chip(false))).toBe('muscle, 2');
  });
});

describe('commentChipLabel', () => {
  it('shows the word with no comments, and the count after', () => {
    expect(commentChipLabel(0)).toEqual({ text: '💬 Comment', accessibilityLabel: 'Comment' });
    expect(commentChipLabel(1)).toEqual({ text: '💬 1', accessibilityLabel: '1 comment' });
    expect(commentChipLabel(12)).toEqual({ text: '💬 12', accessibilityLabel: '12 comments' });
  });
});
