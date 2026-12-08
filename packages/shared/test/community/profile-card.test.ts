import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PROFILE_CARD,
  bioProblem,
  cleanBio,
  earnedShelf,
  isBareCard,
  memberSinceLabel,
  parseProfileCard,
  settingsFromRow,
  settingsToRow,
  shelfPickedLabel,
  stickersDiscoveredLabel,
  cardStreakLabel,
  toggleShelf,
} from '../../src';

describe('defaults', () => {
  it('starts with everything off (only name and photo)', () => {
    expect(Object.entries(DEFAULT_PROFILE_CARD).filter(([k, v]) => k.startsWith('show') && v)).toEqual([]);
    expect(settingsFromRow(null)).toEqual(DEFAULT_PROFILE_CARD);
  });

  it('round-trips a row', () => {
    const s = { ...DEFAULT_PROFILE_CARD, bio: 'Hi', shelf: ['cat'], showStreak: true, showShelf: true };
    expect(settingsFromRow(settingsToRow(s))).toEqual(s);
  });
});

describe('bio', () => {
  it('accepts one short line', () => expect(bioProblem('Getting stronger for my kids.')).toBeNull());
  it('caps at 80 characters', () => {
    expect(bioProblem('a'.repeat(80))).toBeNull();
    expect(bioProblem('a'.repeat(81))).toMatch(/80/);
  });
  it('refuses links and line breaks', () => {
    expect(bioProblem('see www.example.com')).toMatch(/Links/);
    expect(bioProblem('HTTPS://x.y')).toMatch(/Links/);
    expect(bioProblem('two\nlines')).toMatch(/one line/);
  });
  it('turns pasted line breaks into spaces', () => expect(cleanBio('a\r\nb\nc')).toBe('a b c'));
});

describe('toggleShelf', () => {
  it('adds at the end and removes on a second tap', () => {
    expect(toggleShelf(['a'], 'b')).toEqual({ shelf: ['a', 'b'], full: false });
    expect(toggleShelf(['a', 'b'], 'a')).toEqual({ shelf: ['b'], full: false });
  });
  it('holds six', () => {
    const six = ['a', 'b', 'c', 'd', 'e', 'f'];
    expect(toggleShelf(six, 'g')).toEqual({ shelf: six, full: true });
    expect(toggleShelf(six, 'c').shelf).toHaveLength(5);
  });
  it('drops stickers no longer earned, in order', () => expect(earnedShelf(['c', 'x', 'a'], new Set(['a', 'c']))).toEqual(['c', 'a']));
});

describe('parseProfileCard', () => {
  const base = { user_id: 'u1', first_name: 'Dana', last_name: 'K', avatar_path: null, is_coach: false };

  it('reads a bare card', () => {
    const card = parseProfileCard(base, '2026-12-07');
    expect(card).toEqual({ userId: 'u1', name: 'Dana K', avatarPath: null, isCoach: false });
    expect(card && isBareCard(card)).toBe(true);
  });

  it('reads every switched-on field', () => {
    const card = parseProfileCard(
      {
        ...base,
        member_since: '2026-03-02T10:00:00Z',
        streak: 5,
        streak_week: '2026-11-30',
        workouts: 86,
        stickers_discovered: 23,
        bio: 'Half marathon in April',
        shelf: [{ key: 'phoenix', shiny: true }, { key: 'orca' }, { nope: 1 }],
      },
      '2026-12-07',
    );
    expect(card).toMatchObject({ streak: 5, workouts: 86, stickersDiscovered: 23, bio: 'Half marathon in April' });
    expect(card?.shelf).toEqual([
      { key: 'phoenix', shiny: true },
      { key: 'orca', shiny: false },
    ]);
    expect(card && isBareCard(card)).toBe(false);
  });

  it('shows a lapsed streak as 0', () => {
    expect(parseProfileCard({ ...base, streak: 5, streak_week: '2026-11-16' }, '2026-12-07')?.streak).toBe(0);
  });

  it('ignores anything it does not know (never weight or notes)', () => {
    const card = parseProfileCard({ ...base, weight_kg: 80, notes: 'x' }, '2026-12-07');
    expect(Object.keys(card ?? {})).toEqual(['userId', 'name', 'avatarPath', 'isCoach']);
  });

  it('is null for no card', () => {
    expect(parseProfileCard(null, '2026-12-07')).toBeNull();
    expect(parseProfileCard({ first_name: 'x' }, '2026-12-07')).toBeNull();
  });
});

describe('labels', () => {
  it('says how many stickers were discovered, with no total', () => {
    expect(stickersDiscoveredLabel(23)).toBe('23 stickers discovered');
    expect(stickersDiscoveredLabel(1)).toBe('1 sticker discovered');
  });
  it('reads the rest', () => {
    expect(memberSinceLabel('2026-03-15T12:00:00Z')).toBe('Member since March 2026');
    expect(cardStreakLabel(1)).toBe('1 week');
    expect(cardStreakLabel(5)).toBe('5 weeks');
    expect(shelfPickedLabel(4)).toBe('4 of 6 picked');
  });
});
