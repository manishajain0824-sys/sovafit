import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createFoodDayReset } from './food-day-reset';

// MJ, 24 Dec: Food has no Today button. The Today icon, or 30 minutes away, puts it back on today; nothing else does.
const MIN = 60_000;
const FOOD = ['(app)', '(tabs)', '(food)', 'food'];
const WORKOUTS = ['(app)', '(tabs)', 'workouts'];
const ADD = ['(app)', 'food', 'add'];

/** Food open on Wednesday (a day picked there). */
function onWednesday() {
  const r = createFoodDayReset();
  r.route(FOOD);
  r.opened();
  r.dayPicked();
  /** Away for `min` minutes; true = Food goes to today on coming back. */
  const away = (min: number, at: { visible?: boolean; sheetOpen?: boolean } = {}) => {
    r.appState('background', 0);
    return r.appState('active', min * MIN, { visible: at.visible ?? true, sheetOpen: at.sheetOpen ?? false });
  };
  return { r, away };
}

describe('Food goes back to today', () => {
  it('after a tap on the Today icon, the next time Food opens, once', () => {
    const { r } = onWednesday();
    r.todayTapped();
    r.route(['(app)', '(tabs)', 'today']);
    r.route(FOOD);
    expect(r.opened()).toBe(true);
    r.dayPicked();
    r.route(WORKOUTS);
    expect(r.opened()).toBe(false);
  });
  it('keeps the picked day after Workouts, Community or You', () => {
    for (const tab of ['workouts', 'community', 'progress']) {
      const { r } = onWednesday();
      r.route(['(app)', '(tabs)', tab]);
      r.route(FOOD);
      expect(r.opened()).toBe(false);
    }
  });
  it('after 30 minutes away, not after 29', () => {
    expect(onWednesday().away(29)).toBe(false);
    expect(onWednesday().away(30)).toBe(true);
  });
  it('30 minutes away on another tab: today when Food opens', () => {
    const { r, away } = onWednesday();
    r.route(WORKOUTS);
    expect(away(45, { visible: false })).toBe(false);
    r.route(FOOD);
    expect(r.opened()).toBe(true);
  });
  it('short breaks do not add up, and a glance at the app switcher is not a break', () => {
    const { r, away } = onWednesday();
    expect(away(20)).toBe(false);
    expect(away(20)).toBe(false);
    r.appState('inactive', 0);
    expect(r.appState('active', 60 * MIN, { visible: true, sheetOpen: false })).toBe(false);
  });
});

describe('a screen over Food where nothing is logged', () => {
  const over = (segments: string[]) => {
    const { r, away } = onWednesday();
    r.route(segments);
    return { r, away };
  };
  const PLAN = ['(app)', '(tabs)', '(food)', 'meal-plan', 'index'];
  it('My meal plan or Goals: Back shows today after 30 minutes, the picked day after 29', () => {
    for (const screen of [PLAN, ['(app)', 'food', 'goals'], ['(app)', 'food', 'notes'], ['(app)', 'progress-detail', 'food']]) {
      const long = over(screen);
      expect(long.away(30, { visible: false })).toBe(false);
      long.r.route(FOOD);
      expect(long.r.opened()).toBe(true);
      const short = over(screen);
      short.away(29, { visible: false });
      short.r.route(FOOD);
      expect(short.r.opened()).toBe(false);
    }
  });
  it('the logging screens of the meal plan, recipes and coach meals keep the day', () => {
    const recipe = ['(app)', 'recipes', '[id]'];
    for (const path of [[[...PLAN.slice(0, 4), 'review']], [[...PLAN.slice(0, 4), 'pick']], [recipe], [PLAN, recipe], [['(app)', 'recipes']], [['(app)', 'coach-meals', '[id]']], [PLAN, [...PLAN.slice(0, 4), 'swap']], [[...PLAN.slice(0, 4), 'from-plan']], [ADD, ['(app)', 'recipes', '[id]']]]) {
      const { r, away } = onWednesday();
      path.forEach((s) => r.route(s));
      away(45, { visible: false });
      r.route(FOOD);
      expect(r.opened()).toBe(false);
    }
  });
  it("My meal plan's Log this / Swap sheet keeps the day while it is open, not after it closed", () => {
    for (const open of [true, false]) {
      const { r, away } = over(PLAN);
      r.planSheetOpen(true);
      r.planSheetOpen(open);
      away(45, { visible: false });
      r.planSheetOpen(false);
      r.route(FOOD);
      expect(r.opened()).toBe(!open);
      r.route(WORKOUTS);
      r.route(FOOD);
      expect(r.opened()).toBe(open);
    }
  });
  it('an add-food screen that was closed before does not count', () => {
    const { r, away } = over(ADD);
    r.route(FOOD);
    r.opened();
    r.route(PLAN);
    away(45, { visible: false });
    r.route(FOOD);
    expect(r.opened()).toBe(true);
  });
});

it('two Food screens open: the hidden one does not use up the reset, whichever is asked first', () => {
  for (const hiddenFirst of [true, false]) {
    const { r } = onWednesday();
    r.appState('background', 0);
    const ask = (visible: boolean) => r.appState('active', 45 * MIN, { visible, sheetOpen: false });
    const got = hiddenFirst ? [ask(false), ask(true)] : [ask(true), ask(false)];
    expect(got).toEqual(hiddenFirst ? [false, true] : [true, false]);
  }
});

it('a clock moved back while away counts as a long break', () => {
  const { r } = onWednesday();
  r.appState('background', 60 * MIN);
  expect(r.appState('active', 0, { visible: true, sheetOpen: false })).toBe(true);
});

describe('never while a sheet or an add-food screen is open', () => {
  it('an add-food screen keeps its day, also right after it closes; the next time Food opens it is today', () => {
    const { r, away } = onWednesday();
    r.route(ADD);
    expect(away(45, { visible: false })).toBe(false);
    r.route(FOOD);
    expect(r.opened()).toBe(false); // the food just logged for Wednesday stays in view
    r.route(WORKOUTS);
    r.route(FOOD);
    expect(r.opened()).toBe(true);
  });
  it('the same for a sheet on the Food screen, and for an add-food screen opened from it', () => {
    const { r, away } = onWednesday();
    expect(away(45, { sheetOpen: true })).toBe(false);
    r.route(ADD);
    r.route(FOOD);
    expect(r.opened()).toBe(false);
    expect(away(5)).toBe(false);
    r.route(WORKOUTS);
    r.route(FOOD);
    expect(r.opened()).toBe(true);
  });
  it('a day picked after that is a new choice and stays', () => {
    const { r, away } = onWednesday();
    away(45, { sheetOpen: true });
    r.dayPicked();
    r.route(WORKOUTS);
    r.route(FOOD);
    expect(r.opened()).toBe(false);
  });
});

describe('wiring', () => {
  const read = (p: string) => readFileSync(join(__dirname, '../app/(app)/(tabs)', p), 'utf8');
  it('the Today icon tells it, and the Food screen has no Today button', () => {
    expect(read('_layout.tsx')).toContain('listeners={{ tabPress: () => foodDayReset.todayTapped() }}');
    const food = read('(food)/food.tsx');
    expect(food).not.toContain('food-jump-today');
    expect(food).toContain('foodDayReset.opened()');
    expect(food).toContain('onPick={pickDay}');
    expect(food).toContain('sheetOpen: sheetOpen.current || menuOpen.current');
    expect(food).toContain('onMenuOpen={onMenuOpen}');
    expect(read('(food)/meal-plan/index.tsx')).toContain('foodDayReset.planSheetOpen(sheetOpen)');
  });
});
