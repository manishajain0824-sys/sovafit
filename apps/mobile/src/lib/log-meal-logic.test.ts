import { describe, expect, it } from 'vitest';
import type { MealSearchItem } from '@caltracker/shared';
import { CREATE_ENTRIES, LOG_CHIPS, assignedMeals, dayChipOf, dayForChip, goToDateLabel, kcalLabel, loggedMeals, mealSlot, recipeRowMeta, savedRecipes, sheetDays } from './log-meal-logic';
import { pickWhen, whenFor, whenLabel } from './food-logic';
import type { RecipeItem } from './recipes-logic';

const item = (over: Partial<MealSearchItem> & { name: string }): MealSearchItem => ({
  key: over.key ?? over.name,
  source: 'own',
  macros: { calories: 300, protein: 20, carbs: 30, fat: 10 },
  coachMealId: null,
  count: 1,
  lastEatenAt: null,
  lastEatenOn: null,
  ...over,
});
const recipe = (name: string, kcal: number): RecipeItem => ({
  id: name,
  name,
  ownerRole: 'coach',
  ownerId: null,
  versionId: 'v',
  yieldServings: 1,
  gramsPerServing: 100,
  perServing: { kcal, protein: 1, carbs: 1, fat: 1, fiber: 0 },
  howTo: '',
  description: null,
  cookedWeightG: null,
  categories: [],
  prepMinutes: null,
  cookMinutes: null,
  photo: null,
  updatedAt: '2026-12-01T00:00:00Z',
  sharedAt: null,
});

describe('log meal tabs data', () => {
  it('Assigned is only the coach meals', () => {
    const list = [item({ name: 'Mine' }), item({ name: 'Oats', source: 'coach', coachMealId: 'c1' })];
    expect(assignedMeals(list).map((i) => i.name)).toEqual(['Oats']);
  });

  it('Logged meals: own meals only, newest first', () => {
    const list = [
      item({ name: 'Old', lastEatenAt: '2026-12-01T12:00:00Z' }),
      item({ name: 'New', lastEatenAt: '2026-12-10T12:00:00Z' }),
      item({ name: 'Coach', source: 'coach' }),
    ];
    expect(loggedMeals(list, '').map((i) => i.name)).toEqual(['New', 'Old']);
  });

  it('Logged meals narrow by the typed name and never include coach meals', () => {
    const list = [item({ name: 'Protein shake' }), item({ name: 'Paneer wrap' }), item({ name: 'Protein bar', source: 'coach' })];
    expect(loggedMeals(list, 'shake').map((i) => i.name)).toEqual(['Protein shake']);
  });

  it('a row shows kcal, not a date; a meal without calories shows none', () => {
    expect(kcalLabel(item({ name: 'A', macros: { calories: 319.6, protein: null, carbs: null, fat: null }, lastEatenOn: '2026-12-10' }))).toBe('320 kcal');
    expect(kcalLabel(item({ name: 'B', macros: { calories: null, protein: 5, carbs: null, fat: null } }))).toBeNull();
  });

  it('the meal word comes from the time last eaten; none when never eaten', () => {
    expect(mealSlot(item({ name: 'A' }))).toBeNull();
    expect(mealSlot(item({ name: 'B', lastEatenAt: 'not a date' }))).toBeNull();
    expect(mealSlot(item({ name: 'C', lastEatenAt: new Date(2026, 11, 10, 8, 0).toISOString() }))).toBe('Breakfast');
    expect(mealSlot(item({ name: 'D', lastEatenAt: new Date(2026, 11, 10, 19, 0).toISOString() }))).toBe('Dinner');
  });

  it('recipes narrow by name and read "kcal · 1 serving"', () => {
    const rs = [recipe('Chicken rice bowl', 520), recipe('Berry oat bowl', 380)];
    expect(savedRecipes(rs, 'berry').map((r) => r.name)).toEqual(['Berry oat bowl']);
    expect(savedRecipes(rs, '')).toHaveLength(2);
    expect(recipeRowMeta(rs[0])).toBe('520 kcal · 1 serving');
  });
});

describe('day chips', () => {
  const today = '2026-12-24';
  it('Today and Yesterday are the first two days; anything else is a picked date', () => {
    expect(dayChipOf('2026-12-24', today)).toBe('today');
    expect(dayChipOf('2026-12-23', today)).toBe('yesterday');
    expect(dayChipOf('2026-12-22', today)).toBe('other');
    expect(dayChipOf('2026-12-25', today)).toBe('other');
  });
  it('a chip picks its day, across a month and year edge', () => {
    expect(dayForChip('today', today)).toBe('2026-12-24');
    expect(dayForChip('yesterday', today)).toBe('2026-12-23');
    expect(dayForChip('yesterday', '2027-01-01')).toBe('2026-12-31');
  });
  it('Go to date shows the picked date only when it is not today or yesterday', () => {
    expect(goToDateLabel(today, today)).toBe('Go to date');
    expect(goToDateLabel('2026-12-23', today)).toBe('Go to date');
    expect(goToDateLabel('2026-12-20', today)).not.toBe('Go to date');
  });
});

describe('log meal title and sheet', () => {
  const today = '2026-12-19'; // a Saturday
  it('has the three chips and the three Create entries, Manual only through Create', () => {
    expect(LOG_CHIPS.map((c) => c.label)).toEqual(['Recent', 'Assigned', 'Saved']);
    expect(LOG_CHIPS.map((c) => c.key)).not.toContain('manual');
    expect(CREATE_ENTRIES.map((c) => c.label)).toEqual(['Custom food', 'New meal', 'Type calories']);
  });
  it('offers today, yesterday and two earlier days', () => {
    expect(sheetDays(today)).toEqual([
      { day: '2026-12-19', top: 'Today', sub: 'Sat 19' },
      { day: '2026-12-18', top: 'Yesterday', sub: 'Fri 18' },
      { day: '2026-12-17', top: 'Thu', sub: '17' },
      { day: '2026-12-16', top: 'Wed', sub: '16' },
    ]);
  });
  it('keeps a day picked from the calendar visible in the fourth slot', () => {
    const days = sheetDays(today, '2026-12-14');
    expect(days.map((d) => d.day)).toEqual(['2026-12-19', '2026-12-18', '2026-12-17', '2026-12-14']);
    expect(days[3]).toEqual({ day: '2026-12-14', top: 'Mon', sub: '14' });
    expect(sheetDays(today, '2026-12-16').map((d) => d.day)).toContain('2026-12-16');
  });
  it('crosses a month and year end', () => {
    expect(sheetDays('2027-01-01').map((d) => d.day)).toEqual(['2027-01-01', '2026-12-31', '2026-12-30', '2026-12-29']);
  });
  it('titles the screen "Dinner · Yesterday" and does not change what a pick saves', () => {
    const now = new Date(2026, 11, 19, 10, 0);
    const lunchToday = whenFor('Lunch', today, now);
    const picked = pickWhen(lunchToday, { type: 'Dinner', day: '2026-12-18' }, now);
    expect(whenLabel(picked, today)).toBe('Dinner · Yesterday');
    expect(picked).toEqual(whenFor('Dinner', '2026-12-18', now));
    expect(whenLabel(pickWhen(picked, { day: '2026-12-17' }, now), today)).toBe('Dinner · Thu 17 Dec');
  });
});
