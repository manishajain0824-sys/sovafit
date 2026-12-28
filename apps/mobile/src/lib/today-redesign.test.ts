import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { MealMacros } from '@caltracker/shared';
import {
  communityHeadline,
  doneLine,
  foodCard,
  foodLine,
  restNextText,
  stickerTile,
  streakTile,
  tilesShow,
  todayCards,
  newCountLabel,
  nextUpDay,
  programChip,
  welcome,
  workoutFacts,
} from './today-logic';

const macros = (calories: number | null, protein: number | null): MealMacros => ({ calories, protein, carbs: null, fat: null });

describe('welcome', () => {
  it('welcomes by first name, or plainly while it isn’t known', () => {
    expect(welcome('Pat Jones')).toBe('Welcome, Pat');
    expect(welcome(null)).toBe('Welcome');
    expect(welcome('  ')).toBe('Welcome');
  });
});

describe('workout card', () => {
  it('words the rest day and done row', () => {
    // A no-break space after the dot: a wrapped line breaks before the dot, never after it.
    expect(restNextText('Upper Body', '2026-11-25', '2026-11-23')).toBe('Upper Body ·\u00A0Wednesday');
    expect(restNextText('Lower', '2026-12-08', '2026-11-23')).toBe('Lower ·\u00A0Tue 8 Dec');
    expect(doneLine('17 of 19 sets', 2, '46 min')).toBe('17 of 19 sets · 2 new bests');
    expect(doneLine(null, 0, '46 min')).toBe('46 min');
    // An extra workout keeps its time beside the sets, as on the Workouts card.
    expect(doneLine('3 of 3 sets', null, '40 min', true)).toBe('3 of 3 sets · 40 min');
    expect(doneLine('3 of 3 sets', 1, '40 min', true)).toBe('3 of 3 sets · 40 min · 1 new best');
    expect(doneLine(null, null, '40 min', true)).toBe('40 min');
  });

  it('food line: what is left against targets, plain numbers without them', () => {
    const m = (calories: number, protein: number) => ({ macros: { calories, protein, carbs: null, fat: null } as MealMacros });
    const t = { calories: 2000, protein: 150, carbs: null, fat: null };
    expect(foodLine([m(450, 58)], t).label).toBe('1,550 kcal left, 92 g protein to go');
    expect(foodLine([m(1240, 86)], null).label).toBe('1,240 kcal, 86 g protein today');
    expect(foodLine([m(2140, 160)], t).label).toBe('140 kcal above target, 160 g protein · target hit');
  });

  it('labels a program day, and nothing for a one-off workout', () => {
    expect(programChip({ week: 2, day: 1 })).toBe('Week 2 · Day 1');
    expect(programChip(null)).toBeNull();
  });
});

describe('rest day', () => {
  it('names the next workout’s weekday within the coming week', () => {
    expect(nextUpDay('2026-11-11', '2026-11-10')).toBe('Wednesday');
    expect(nextUpDay('2026-11-16', '2026-11-10')).toBe('Monday');
  });

  it('uses the date further out', () => {
    expect(nextUpDay('2026-11-17', '2026-11-10')).toBe('Tue 17 Nov');
  });

  it('switches from weekday to date between 6 and 7 days ahead', () => {
    // 6 days ahead is still this coming week; 7 days ahead is the same weekday as today, so it needs the date.
    expect(nextUpDay('2026-11-16', '2026-11-10')).toBe('Monday');
    expect(nextUpDay('2026-11-17', '2026-11-10')).toBe('Tue 17 Nov');
    expect(nextUpDay('2026-11-11', '2026-11-10')).toBe('Wednesday');
  });
});

describe('food card', () => {
  const targets = { calories: 2100, protein: 170, carbs: null, fat: null };

  it('shows calories and protein against the targets, with bars', () => {
    const c = foodCard(
      [
        { name: 'Breakfast', macros: macros(540, 40) },
        { name: 'Lunch', macros: macros(700, 56) },
      ],
      targets,
    );
    expect(c.calories).toEqual({ value: '1,240 / 2,100', fraction: 1240 / 2100, label: 'Calories 1,240 of 2,100 kcal' });
    expect(c.protein).toEqual({ value: '96 / 170 g', fraction: 96 / 170, label: 'Protein 96 of 170 g' });
    expect(c.meals).toBe('2 meals logged · Breakfast, Lunch');
  });

  it('caps a bar at full and leaves it out without a target', () => {
    const c = foodCard([{ name: null, macros: macros(2500, 20) }], { calories: 2000, protein: null, carbs: null, fat: null });
    expect(c.calories.fraction).toBe(1);
    expect(c.protein).toEqual({ value: '20 g', fraction: null, label: 'Protein 20 g' });
    expect(c.meals).toBe('1 meal logged · Meal');
  });

  it('says when nothing is logged yet, and names each meal once', () => {
    expect(foodCard([], null).meals).toBe('No meals logged yet');
    expect(foodCard([], null).calories).toEqual({ value: '0 kcal', fraction: null, label: 'Calories 0 kcal' });
    expect(
      foodCard(
        [
          { name: 'Snack', macros: macros(100, 1) },
          { name: ' snack ', macros: macros(100, 1) },
          { name: 'Dinner', macros: macros(100, 1) },
        ],
        null,
      ).meals,
    ).toBe('3 meals logged · Snack, Dinner');
  });
});

describe('today cards', () => {
  const base = { workoutIds: ['w1'], statuses: {}, coachWorkoutId: null, hasNext: false };

  it('(a) a workout today, not started', () => {
    expect(todayCards(base)).toEqual([{ kind: 'start', id: 'w1' }]);
  });

  it('(b) a rest day with a workout coming', () => {
    expect(todayCards({ ...base, workoutIds: [], hasNext: true })).toEqual([{ kind: 'rest-next' }]);
  });

  it('(c) a rest day with nothing planned', () => {
    expect(todayCards({ ...base, workoutIds: [] })).toEqual([{ kind: 'rest-none' }]);
  });

  it('in progress and done, one card per workout', () => {
    expect(
      todayCards({ ...base, workoutIds: ['w1', 'w2', 'w3'], statuses: { w1: { kind: 'done' }, w2: { kind: 'in_progress' } } }),
    ).toEqual([
      { kind: 'done', id: 'w1' },
      { kind: 'in-progress', id: 'w2' },
      { kind: 'start', id: 'w3' },
    ]);
  });

  it('the coach logging it wins over the phone’s own status', () => {
    expect(todayCards({ ...base, statuses: { w1: { kind: 'in_progress' } }, coachWorkoutId: 'w1' })).toEqual([{ kind: 'coach', id: 'w1' }]);
  });

  it('a next workout never replaces today’s workout', () => {
    expect(todayCards({ ...base, hasNext: true })).toEqual([{ kind: 'start', id: 'w1' }]);
  });

  it('reads the exercises, and the sets once the plan is in (no time estimate)', () => {
    expect(workoutFacts(5, { min: 18, max: 18 })).toEqual(['5 exercises', '18 sets']);
    expect(workoutFacts(5, { min: 18, max: 19 })).toEqual(['5 exercises', '18–19 sets']);
    expect(workoutFacts(1, null)).toEqual(['1 exercise']);
  });
});

describe('streak tile', () => {
  const week = (done: number, planned: number, extra: number, streak: number) => ({ done, planned, extra, streak });

  it('reads the streak in weeks and done of planned, with one mark per planned workout', () => {
    expect(streakTile(week(1, 3, 0, 1))).toEqual({
      big: '1 week',
      caption: '1 of 3 this week',
      marks: { total: 3, filled: 1 },
      label: 'Streak: 1 week. 1 of 3 this week',
    });
    expect(streakTile(week(0, 2, 0, 0))).toMatchObject({ big: '0 weeks', caption: '0 of 2 this week', marks: { total: 2, filled: 0 } });
    expect(streakTile(week(4, 4, 1, 6))).toMatchObject({ big: '6 weeks', caption: '4 of 4 this week', marks: { total: 4, filled: 4 } });
  });

  it('caps the marks at a week of days', () => {
    expect(streakTile(week(9, 10, 0, 2)).marks).toEqual({ total: 7, filled: 7 });
  });

  it('counts the workouts done when nothing is planned', () => {
    expect(streakTile(week(0, 0, 2, 3))).toMatchObject({ big: '3 weeks', caption: '2 this week', marks: null });
  });

  it('never says “None planned”: a nudge with nothing planned or done', () => {
    expect(streakTile(week(0, 0, 0, 1))).toMatchObject({ big: '1 week', caption: 'Keep it up', marks: null });
    expect(streakTile(week(0, 0, 0, 0))).toMatchObject({ big: '0 weeks', caption: 'Finish 1 this week', marks: null });
  });
});

describe('sticker tile', () => {
  it('shows the newest sticker by name', () => {
    expect(stickerTile({ name: 'Bison', shiny: false })).toEqual({ name: 'Bison', caption: null, label: 'Newest sticker: Bison' });
    expect(stickerTile({ name: 'Corgi', shiny: true })).toEqual({ name: 'Corgi', caption: 'Shiny', label: 'Newest sticker: Corgi, shiny' });
  });

  it('says how to get the first one', () => {
    expect(stickerTile(null)).toEqual({
      name: null,
      caption: 'Log your first workout to get a sticker',
      label: 'Newest sticker: none yet. Log your first workout to get a sticker',
    });
  });
});

describe('what the Streak and Newest sticker tiles show', () => {
  it('"Updating…" while the latest workout is uploading or being awarded, else the numbers', () => {
    expect(tilesShow({ updating: true, behind: false })).toBe('updating');
    expect(tilesShow({ updating: false, behind: false })).toBe('numbers');
  });

  it('offline with a finished workout still on the phone: no saved numbers (they are behind it), the tiles\' own "Shows when you’re online."', () => {
    expect(tilesShow({ updating: false, behind: true })).toBe('online-only');
    const cards = readFileSync(new URL('../components/today/today-cards.tsx', import.meta.url), 'utf8');
    const tiles = cards.slice(cards.indexOf('export function TodayTiles('), cards.indexOf('// ---- Community (TD1)'));
    expect(tiles).toContain('const show = tilesShow(facts, afterUpload);');
    // Both tiles: the same words as when there is nothing saved to show, and no new ones.
    expect(tiles.split("show === 'online-only' ? (\n          onlineOnly\n        ) : ").length - 1).toBe(2);
    expect(tiles.split('Shows when you’re online.').length - 1).toBe(1);
    // The saved sticker is not the tile's picture then, and the saved streak is not spoken.
    expect(tiles).toContain("icon={newest && show === 'numbers' ? null : <PawIcon color={colors.primary} />}");
    expect(tiles).toContain("label={show === 'updating' ? 'Streak: updating' : show === 'numbers' ? (streak?.label ?? 'Streak') : 'Streak'}");
    expect(tiles).toContain("label={show === 'updating' ? 'Newest sticker: updating' : show === 'numbers' ? (sticker?.label ?? 'Newest sticker') : 'Newest sticker'}");
  });
});

describe('community peek', () => {
  it('keeps a sentence that already names the poster', () => {
    expect(communityHeadline({ author: 'Sam', snippet: 'Sam set 2 new PRs 🏆' })).toBe('Sam set 2 new PRs 🏆');
    expect(communityHeadline({ author: 'You', snippet: 'You earned the Corgi sticker' })).toBe('You earned the Corgi sticker');
  });

  it('puts the first name before a plain post', () => {
    expect(communityHeadline({ author: 'Sam Lee', snippet: 'Morning lift done' })).toBe('Sam: Morning lift done');
    expect(communityHeadline({ author: 'Luca Banks · Coach', snippet: 'Happy Diwali' })).toBe('Luca: Happy Diwali');
    expect(communityHeadline({ author: 'Sam Lee', snippet: 'Shared a photo' })).toBe('Sam shared a photo');
    expect(communityHeadline({ author: 'Sam Lee', snippet: '' })).toBe('Sam posted');
  });

  it('counts what is new', () => {
    expect(newCountLabel(3)).toBe('3 new');
    expect(newCountLabel(120)).toBe('99+ new');
    expect(newCountLabel(0)).toBeNull();
  });
});

