import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { IsoDate } from '@caltracker/shared';
import { addedMessage, failedMessage, forgetFoodLines, landsOnFood, leaveAddedLine, leaveFailedLine, lineTicket, onFoodLine, takeFoodLine } from './food-added-line';

const line = { food: 'Oat Bar', mealId: 'm1', key: 'k1', meal: 'Lunch' as const, day: '2026-12-24' as IsoDate };
const over = [{ name: 'food/add' }, { name: 'food/search' }, { name: 'food/detail' }];
const tabs = (index: number, food?: { index: number; routes: { name: string }[] }) => ({
  index: 3,
  routes: [{ name: '(tabs)', state: { index, routes: [{ name: 'today' }, { name: 'workouts' }, { name: '(food)', ...(food ? { state: food } : {}) }] } }, ...over],
});

describe('the "Added …" line on Food', () => {
  it('is handed over once', () => {
    leaveAddedLine(line);
    expect(takeFoodLine()).toEqual(line);
    expect(takeFoodLine()).toBeNull();
  });

  it('names the day only when Food shows another one', () => {
    const today = '2026-12-24' as IsoDate;
    expect(addedMessage(line, today, today)).toBe('Added Oat Bar to Lunch.');
    expect(addedMessage({ ...line, day: '2026-12-23' }, today, today)).toBe('Added Oat Bar to Lunch · Yesterday.');
    expect(addedMessage(line, '2026-12-20', today)).toBe('Added Oat Bar to Lunch · Today.');
  });

  it('only when Food is what comes back: not another tab, not My meal plan', () => {
    expect(landsOnFood(tabs(2, { index: 0, routes: [{ name: 'food' }] }))).toBe(true);
    expect(landsOnFood(tabs(2))).toBe(true); // Food's stack not touched yet: it is on Food
    expect(landsOnFood(tabs(0, { index: 0, routes: [{ name: 'food' }] }))).toBe(false);
    expect(landsOnFood(tabs(2, { index: 1, routes: [{ name: 'food' }, { name: 'meal-plan/index' }] }))).toBe(false);
    expect(landsOnFood({ index: 0, routes: [{ name: '(tabs)' }] })).toBe(false);
    expect(landsOnFood(undefined)).toBe(false);
  });
});

describe('the "Couldn\'t add …" line on Food (MJ, 24 Dec)', () => {
  const failed = { food: 'Oat Bar', item: { versionId: 'v', servingLabel: 'g', quantity: 1, key: 'k1' }, meal: 'Lunch' as const, day: '2026-12-24' as IsoDate, sentTo: null };
  it('names the meal and day only when Food shows another day', () => {
    const today = '2026-12-24' as IsoDate;
    expect(failedMessage(failed, today, today)).toBe("Couldn't add Oat Bar.");
    expect(failedMessage(failed, '2026-12-23', today)).toBe("Couldn't add Oat Bar to Lunch · Today.");
    expect(failedMessage({ ...failed, day: '2026-12-23' }, today, today)).toBe("Couldn't add Oat Bar to Lunch · Yesterday.");
  });
  it('reaches Food at once when it is in front, else waits for it', () => {
    const got: unknown[] = [];
    const stop = onFoodLine(() => got.push(takeFoodLine()));
    leaveFailedLine({ failed, userId: 'u1', workspaceId: 'w1' }, lineTicket());
    expect(got).toEqual([{ failed, userId: 'u1', workspaceId: 'w1' }]);
    stop();
    leaveFailedLine({ failed, userId: 'u1', workspaceId: 'w1' }, lineTicket());
    expect(got).toHaveLength(1);
    expect(takeFoodLine()).toEqual({ failed, userId: 'u1', workspaceId: 'w1' });
    expect(takeFoodLine()).toBeNull();
  });
  const fail = (food: string) => ({ failed: { ...failed, food, item: { ...failed.item, key: food } }, userId: 'u1', workspaceId: 'w1' });
  it('a failure not seen yet is not replaced by a later "Added …", which is not said late either', () => {
    leaveFailedLine(fail('A'), lineTicket());
    leaveAddedLine(line);
    expect(takeFoodLine()).toEqual(fail('A'));
    expect(takeFoodLine()).toBeNull();
    // The other way round: the food went in first, then the failure came.
    leaveAddedLine(line);
    leaveFailedLine(fail('A'), lineTicket());
    expect(takeFoodLine()).toEqual(fail('A'));
    expect(takeFoodLine()).toBeNull();
  });
  it('two failures come one at a time, oldest first, each with its own add; one that failed again goes first', () => {
    leaveFailedLine(fail('A'), lineTicket());
    leaveFailedLine(fail('B'), lineTicket());
    expect(takeFoodLine()).toEqual(fail('A'));
    leaveFailedLine(fail('A'), lineTicket(), true);
    expect(takeFoodLine()).toEqual(fail('A'));
    expect(takeFoodLine()).toEqual(fail('B'));
    expect(takeFoodLine()).toBeNull();
  });
  it('sign-out clears every waiting failure, and one still on its way', () => {
    const before = lineTicket();
    leaveFailedLine(fail('A'), before);
    leaveFailedLine(fail('B'), before);
    forgetFoodLines();
    leaveFailedLine(fail('C'), before, true);
    expect(takeFoodLine()).toBeNull();
  });
});

// The screens are not rendered in unit tests: these pin the order of things in the code (the simulator round shows it).
const src = (p: string) => readFileSync(join(__dirname, '../app/(app)', p), 'utf8');

describe('adding a food goes back to where it was started', () => {
  const detail = src('food/detail.tsx');
  const add = detail.slice(detail.indexOf('async function add('), detail.indexOf("const title = item?.snapshot.name"));
  it('Edit meal opens only when the add was started from it', () => {
    expect(add).toContain("if (editMealFor(type, day) === mealId) router.dismissTo({ pathname: '/food/meal'");
    expect(add).not.toContain('router.push(');
    expect(add).toContain('router.dismissAll()');
  });
  it('closed while it said "Adding…": the food is in its day, then nothing is closed and no line is left', () => {
    const stop = add.indexOf('if (!navigation.isFocused()) return;');
    expect(stop).toBeGreaterThan(add.indexOf('food?.loadDay(day)'));
    for (const later of ['router.dismissTo(', 'leaveAddedLine(', 'router.dismissAll()']) expect(add.indexOf(later), later).toBeGreaterThan(stop);
  });
  it('the line is left before the screens close, and a failed add closes nothing', () => {
    expect(add.indexOf('leaveAddedLine(')).toBeGreaterThan(-1);
    expect(add.indexOf('leaveAddedLine(')).toBeLessThan(add.indexOf('router.dismissAll()'));
    expect(add.slice(add.indexOf('} catch (e)'))).not.toMatch(/dismiss|leaveAddedLine/);
  });
  it('Food shows it with the app’s own Undo line; Undo removes by the add key and reads the day and the plan again', () => {
    const food = src('(tabs)/(food)/food.tsx');
    expect(food).toContain('takeFoodLine()');
    expect(food).toContain('<UndoToast');
    const undo = food.slice(food.indexOf('async function undoAdded('), food.indexOf('if (!food) return null;'));
    expect(undo).toContain('undoQuickAddSafely(');
    expect(undo).toContain('line.mealId, line.key, line.meal');
    expect(undo).toContain('loadDay?.(line.day)');
    // The latest reload: the day may have changed while Undo was on its way.
    expect(undo).toContain('planReload.current()');
    expect(food).toContain('planReload.current = plan.reload;');
  });
});

describe('an add that fails after its food screen was closed', () => {
  const detail = src('food/detail.tsx');
  const add = detail.slice(detail.indexOf('async function add('), detail.indexOf('const title = item?.snapshot.name'));
  const food = src('(tabs)/(food)/food.tsx');
  const again = food.slice(food.indexOf('async function tryAgain('), food.indexOf('async function undoAdded('));
  it('only with the screen gone and the add started from Food; read before the add starts', () => {
    expect(add.indexOf('const fromFood = landsOnFood(')).toBeLessThan(add.indexOf('await sendFoodAdd('));
    expect(add.slice(add.indexOf('} catch (e)'))).toContain('if (!open && fromFood) leaveFailedLine(');
  });
  it('Try again sends the very same add, then shows the Added line, or the bar again', () => {
    expect(again).toContain('const { failed: add, workspaceId } = line;');
    expect(again).toContain('loadDay?.(add.day)');
    expect(again.indexOf('showAdded(')).toBeGreaterThan(again.indexOf('if (shown.current !== line) return;'));
    expect(again.indexOf('showNext()')).toBeGreaterThan(again.indexOf('showAdded('));
    expect(again).toContain('if (shown.current === line) showFailed(line);');
    expect(again).toContain('else leaveFailedLine(line, ticket, true);');
  });
  it('a line that comes while a failure is on screen waits', () => {
    expect(food).toMatch(/const showNext = useCallback\(\(\) => \{\s+if \(shown\.current\) return;/);
  });
  it('while Try again runs the button says "Adding…", dimmed, and a second tap does nothing', () => {
    expect(again.indexOf('if (trying.current.has(add.item.key)) return;')).toBeLessThan(again.indexOf('await sendFoodAdd('));
    expect(food).toContain("busyText={failed.trying ? 'Adding…' : null}");
    const bar = readFileSync(join(__dirname, '../components/food/undo-toast.tsx'), 'utf8');
    expect(bar).toContain('disabled={busyText !== null}');
    expect(bar).toContain('(pressed || busyText !== null) && { opacity: pressedOpacity }');
    expect(bar).toContain('{busyText ?? action}');
  });
  it('the bar stays: no time limit, no swiping away; and only for the person who added', () => {
    expect(food).toMatch(/action="Try again"\s+stays/);
    expect(food).toContain('line.userId === userId');
    const bar = readFileSync(join(__dirname, '../components/food/undo-toast.tsx'), 'utf8');
    expect(bar).toContain('held || paused || stays) return;');
    expect(bar).toContain('{...(stays ? {} : swipe.handlers)}');
  });
});

describe('the light touch buzz on every way to log a meal', () => {
  it('typed on Manual, the new meal form, from my plan, and Log this', () => {
    const add = src('food/add.tsx');
    const manual = add.slice(add.indexOf('.save(null, { ...savedTime({ isNew: true, touched, day: when.day'));
    expect(manual.slice(0, manual.indexOf('router.back()'))).toContain('tapHaptic()');
    expect(src('food/meal.tsx')).toContain('if (!before) tapHaptic()');
    const plan = src('(tabs)/(food)/meal-plan/from-plan.tsx');
    expect(plan.slice(plan.indexOf('await food.save('), plan.indexOf('router.back()'))).toContain('tapHaptic()');
    const run = readFileSync(join(__dirname, 'use-meal-plan.ts'), 'utf8');
    expect(run.slice(run.indexOf('await call(mealId)'), run.indexOf('return true;'))).toContain('if (logs) tapHaptic()');
  });
});
