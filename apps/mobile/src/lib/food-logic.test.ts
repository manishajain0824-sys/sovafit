import { describe, expect, it } from 'vitest';
import { addDays, dayStrip, mealSearchItems, nutrientsOf } from '@caltracker/shared';
import { PILL_COUNT, oldestDay, pillDays, stepDay, MAX_WEEKS_BACK, historySince, historyWithOps, logAgainOp, mealDaysOf, msUntilMidnight, savedTime, FOOD_CACHE_DAYS, emptyFoodCache, parseFoodCache, withDay, withoutDeleted, withTargets, applyFoodOps, buildDeleteOp, buildSaveOp, clampDay, copyItem, mealsOutsidePlan, defaultMinutes, mealInstant, minutesOf, stepMinutes, timeLabel } from './food-logic';
import { asStoredMealType, type FoodOp, type MealRecord } from './food-queue';
import { mealFields } from './food-send';

const none = { calories: null, protein: null, carbs: null, fat: null };
const meal = (id: string, over: Partial<MealRecord> = {}): MealRecord => ({
  id,
  workspaceId: 'ws',
  eatenAt: '2026-11-07T12:00:00.000Z',
  eatenOn: '2026-11-07',
  name: null,
  note: '',
  macros: { ...none, protein: 20 },
  photo: null,
  coachMealId: null,
  ...over,
});
const save = (m: MealRecord, opId: string, state: 'sending' | 'failed' = 'sending'): FoodOp => ({
  opId,
  createdAt: '2026-11-07T12:00:00.000Z',
  state,
  kind: 'save',
  meal: m,
  localPhoto: null,
  dropPaths: [],
});

describe('withoutDeleted', () => {
  const del: FoodOp = { opId: 'o1', createdAt: '', state: 'sending', kind: 'delete', mealId: 'a', dropPaths: [] };
  it('hides a meal while its delete waits and after it was sent, and shows it again when the delete is dropped', () => {
    const rows = [{ id: 'a' }, { id: 'b' }];
    expect(withoutDeleted(rows, [del], new Set())).toEqual([{ id: 'b' }]);
    expect(withoutDeleted(rows, [], new Set(['a']))).toEqual([{ id: 'b' }]);
    expect(withoutDeleted(rows, [save(meal('a'), 'o2')], new Set())).toEqual(rows);
  });
});

describe('applyFoodOps', () => {
  it('shows queued saves at once, replacing the server copy, in order', () => {
    const out = applyFoodOps([meal('a'), meal('b')], [save(meal('a', { note: 'edited' }), 'o1'), save(meal('c'), 'o2')]);
    expect(out.map((m) => [m.id, m.note, m.pending])).toEqual([
      ['a', 'edited', 'sending'],
      ['b', '', null],
      ['c', '', 'sending'],
    ]);
  });
  it('hides a meal deleted on the phone, even before the server knows', () => {
    const del: FoodOp = { opId: 'o2', createdAt: '', state: 'sending', kind: 'delete', mealId: 'a', dropPaths: [] };
    expect(applyFoodOps([meal('a')], [save(meal('a', { note: 'x' }), 'o1'), del])).toEqual([]);
  });
  it('marks a meal whose save failed', () => {
    expect(applyFoodOps([], [save(meal('a'), 'o1', 'failed')])[0].pending).toBe('failed');
  });
  it('carries the local photo of a queued save', () => {
    const op = { ...save(meal('a'), 'o1'), localPhoto: { id: 'p', fullUri: 'full.webp', thumbUri: 'thumb.webp', ext: 'webp' as const } };
    expect(applyFoodOps([], [op])[0].localPhoto?.thumbUri).toBe('thumb.webp');
  });
});

describe('logAgainOp unnamed', () => {
  it('saves null, not the display title', () => {
    const item = { key: 'k', source: 'own' as const, name: 'Lunch', unnamed: true, macros: { ...none, calories: 400 }, coachMealId: null, count: 1, lastEatenAt: null, lastEatenOn: null };
    const op = logAgainOp(item, { opId: 'o', mealId: 'm', userId: 'me', workspaceId: 'ws', now: '2026-11-07T12:00:00.000Z' }, '2026-11-07', new Date(2026, 10, 7, 12));
    expect(op.kind === 'save' && op.meal.name).toBeNull();
    expect(op.meal.hasItems).toBe(false);
  });
});

describe('buildSaveOp', () => {
  const ids = { opId: 'op', mealId: 'm1', userId: 'me', workspaceId: 'ws', now: '2026-11-07T12:00:00.000Z' };
  const draft = { day: '2026-11-07', minutes: 8 * 60 + 15, name: '  Lunch ', note: ' tasty ', macros: { ...none, protein: 30 } };
  const local = { id: 'p', fullUri: 'f.webp', thumbUri: 't.webp', ext: 'webp' as const };

  it('makes a new meal with a trimmed name and note, at the chosen local time', () => {
    const op = buildSaveOp(null, draft, { kind: 'none' }, ids);
    if (op.kind !== 'save') throw new Error('save expected');
    expect(op.meal).toMatchObject({ id: 'm1', workspaceId: 'ws', eatenOn: '2026-11-07', name: 'Lunch', note: 'tasty', photo: null });
    expect(minutesOf(op.meal.eatenAt)).toBe(8 * 60 + 15);
    expect(op.dropPaths).toEqual([]);
  });
  it('carries the typed label numbers into the saved meal, and none when there are none', () => {
    const withLabel = buildSaveOp(null, { ...draft, label: { fiber: 4 } }, { kind: 'none' }, ids);
    expect(withLabel.kind === 'save' && withLabel.meal.label).toEqual({ fiber: 4 });
    const without = buildSaveOp(null, draft, { kind: 'none' }, ids);
    expect(without.kind === 'save' && 'label' in without.meal).toBe(false);
    const empty = buildSaveOp(null, { ...draft, label: {} }, { kind: 'none' }, ids);
    expect(empty.kind === 'save' && 'label' in empty.meal).toBe(false);
  });
  it('an edit that does not touch the label keeps the numbers the meal has', () => {
    const before = meal('a', { label: { sugar: 18 } });
    expect(buildSaveOp(before, draft, { kind: 'keep' }, ids).meal.label).toEqual({ sugar: 18 });
    expect(buildSaveOp(before, { ...draft, label: { sugar: 5 } }, { kind: 'keep' }, ids).meal.label).toEqual({ sugar: 5 });
  });
  it('an edit saved without a number takes it off the day\'s numbers too, and says so until it is sent', () => {
    const before = meal('a', { label: { sugar: 18, fiber: 3 }, nutrients: nutrientsOf({ sugar: 18, fiber: 3 }) });
    const first = buildSaveOp(before, { ...draft, label: { fiber: 3 } }, { kind: 'keep' }, ids).meal;
    expect(first).toMatchObject({ label: { fiber: 3 }, labelOff: ['sugar'], nutrients: nutrientsOf({ fiber: 3 }) });
    // No signal: a second edit before the first was sent still clears it.
    expect(buildSaveOp(first, draft, { kind: 'keep' }, ids).meal).toMatchObject({ label: { fiber: 3 }, labelOff: ['sugar'] });
    const last = buildSaveOp(meal('a', { label: { sugar: 18 } }), { ...draft, label: {} }, { kind: 'keep' }, ids).meal;
    expect(last.labelOff).toEqual(['sugar']);
    expect('label' in last).toBe(false);
    expect('labelOff' in buildSaveOp(before, draft, { kind: 'keep' }, ids).meal).toBe(false);
  });
  it('marks a save of an existing meal as an edit, and not a new one', () => {
    expect(buildSaveOp(meal('a'), draft, { kind: 'keep' }, ids).edit).toBe(true);
    expect(buildSaveOp(null, draft, { kind: 'none' }, ids).edit).toBeUndefined();
  });
  it('treats a blank name as no name', () => {
    const op = buildSaveOp(null, { ...draft, name: '   ' }, { kind: 'none' }, ids);
    expect(op.kind === 'save' && op.meal.name).toBeNull();
  });
  it('points a new photo at the meal\'s own folder and remembers its size', () => {
    const op = buildSaveOp(null, draft, { kind: 'new', local, width: 1200, height: 1600 }, ids);
    if (op.kind !== 'save') throw new Error('save expected');
    expect(op.meal.photo).toEqual({ path: 'ws/me/m1-p.webp', thumbPath: 'ws/me/m1-p-thumb.webp', width: 1200, height: 1600 });
    expect(op.localPhoto).toEqual(local);
  });
  it('a new meal has no foods; an edit keeps what the meal said (so offline Edit does not wait for a foods list)', () => {
    const fresh = buildSaveOp(null, draft, { kind: 'none' }, ids);
    expect(fresh.kind === 'save' && fresh.meal.hasItems).toBe(false);
    const withFoods = buildSaveOp(meal('a', { hasItems: true }), draft, { kind: 'none' }, ids);
    expect(withFoods.kind === 'save' && withFoods.meal.hasItems).toBe(true);
    const unknown = buildSaveOp(meal('b'), draft, { kind: 'none' }, ids);
    expect(unknown.kind === 'save' && 'hasItems' in unknown.meal).toBe(false);
  });
  it('keeps the meal id and photo on an edit', () => {
    const before = meal('old', { photo: { path: 'ws/me/old.jpg', thumbPath: 'ws/me/old-thumb.jpg', width: 10, height: 10 } });
    const op = buildSaveOp(before, draft, { kind: 'keep' }, ids);
    if (op.kind !== 'save') throw new Error('save expected');
    expect(op.meal.id).toBe('old');
    expect(op.meal.photo).toEqual(before.photo);
    expect(op.dropPaths).toEqual([]);
  });
  it('drops the old files when the photo is removed or replaced', () => {
    const before = meal('old', { photo: { path: 'ws/me/old.jpg', thumbPath: 'ws/me/old-thumb.jpg', width: 10, height: 10 } });
    const removed = buildSaveOp(before, draft, { kind: 'none' }, ids);
    expect(removed.dropPaths).toEqual(['ws/me/old.jpg', 'ws/me/old-thumb.jpg']);
    const replaced = buildSaveOp(before, draft, { kind: 'new', local, width: 5, height: 5 }, ids);
    expect(replaced.dropPaths).toEqual(['ws/me/old.jpg', 'ws/me/old-thumb.jpg']);
    // Same type: the new photo still has its own files, and the old ones go.
    const sameType = buildSaveOp(before, draft, { kind: 'new', local: { ...local, ext: 'jpg' }, width: 5, height: 5 }, ids);
    expect(sameType.meal.photo?.path).toBe('ws/me/old-p.jpg');
    expect(sameType.dropPaths).toEqual(['ws/me/old.jpg', 'ws/me/old-thumb.jpg']);
  });
});

describe('buildDeleteOp', () => {
  it('deletes the meal and its photo files', () => {
    const m = meal('a', { photo: { path: 'p.webp', thumbPath: 'p-thumb.webp', width: 1, height: 1 } });
    expect(buildDeleteOp(m, 'op', 'now')).toEqual({ opId: 'op', createdAt: 'now', state: 'sending', kind: 'delete', mealId: 'a', dropPaths: ['p.webp', 'p-thumb.webp'] });
  });
});

describe('meal times', () => {
  it('builds the instant from a local day and minutes, and reads the minutes back', () => {
    const at = mealInstant('2026-11-07', 19 * 60 + 5);
    expect(minutesOf(at)).toBe(19 * 60 + 5);
    expect(new Date(at).getDate()).toBe(7);
  });
  it('defaults to now today, and to lunch’s usual time on an earlier day', () => {
    const now = new Date(2026, 10, 7, 8, 42);
    expect(defaultMinutes('2026-11-07', '2026-11-07', now)).toBe(8 * 60 + 42);
    expect(defaultMinutes('2026-11-05', '2026-11-07', now)).toBe(12 * 60 + 30);
  });
  it('steps by 15 minutes within the day', () => {
    expect(stepMinutes(8 * 60 + 7, 1)).toBe(8 * 60 + 15);
    expect(stepMinutes(8 * 60 + 7, -1)).toBe(8 * 60);
    expect(stepMinutes(8 * 60, -1)).toBe(7 * 60 + 45);
    expect(stepMinutes(5, -1)).toBe(0);
    expect(stepMinutes(23 * 60 + 50, 1)).toBe(23 * 60 + 59);
  });
  it('labels minutes as a 12-hour time', () => {
    expect(timeLabel(0)).toBe('12:00 am');
    expect(timeLabel(12 * 60 + 30)).toBe('12:30 pm');
    expect(timeLabel(19 * 60 + 5)).toBe('7:05 pm');
  });
});

describe('clampDay', () => {
  it('never goes past today', () => {
    expect(clampDay('2026-11-08', '2026-11-07')).toBe('2026-11-07');
    expect(clampDay('2026-11-01', '2026-11-07')).toBe('2026-11-01');
  });
});

describe('food cache', () => {
  it('reads back what was written, and starts empty on anything unreadable', () => {
    const c = withTargets(withDay(emptyFoodCache(), '2026-11-07', [meal('a')]), { ...none, calories: 2000 });
    expect(parseFoodCache(JSON.stringify(c))).toEqual(c);
    expect(parseFoodCache('nope')).toEqual(emptyFoodCache());
    expect(parseFoodCache(null)).toEqual(emptyFoodCache());
    expect(parseFoodCache(JSON.stringify({ days: { '2026-11-07': [{ id: 1 }] } }))).toEqual({ targets: null, days: { '2026-11-07': [] }, history: [], coachMeals: [] });
  });
  it('keeps only the most recent days', () => {
    let c = emptyFoodCache();
    for (let d = 1; d <= 30; d++) c = withDay(c, `2026-10-${String(d).padStart(2, '0')}`, []);
    expect(Object.keys(c.days)).toHaveLength(FOOD_CACHE_DAYS);
    expect(Object.keys(c.days).sort()[0]).toBe(`2026-10-${String(31 - FOOD_CACHE_DAYS).padStart(2, '0')}`);
  });
});

describe('msUntilMidnight', () => {
  it('counts to just after the next midnight', () => {
    expect(msUntilMidnight(new Date(2026, 10, 7, 23, 59, 0))).toBe(61_000);
    expect(msUntilMidnight(new Date(2026, 10, 7, 0, 0, 0, 500))).toBeGreaterThan(23 * 3600_000);
  });
});

describe('savedTime', () => {
  const lateNight = { isNew: true, touched: false, day: '2026-11-07', minutes: 23 * 60 + 58, openedOn: '2026-11-07' };
  const afterMidnight = new Date(2026, 10, 8, 0, 3);
  it('saves an untouched new meal at the moment of saving, on the new day if midnight passed', () => {
    expect(savedTime(lateNight, afterMidnight)).toEqual({ day: '2026-11-08', minutes: 3 });
  });
  it('keeps a time the person picked, on its day', () => {
    expect(savedTime({ ...lateNight, touched: true, minutes: 22 * 60 }, afterMidnight)).toEqual({ day: '2026-11-07', minutes: 22 * 60 });
  });
  it('keeps an edit, and a new meal on an earlier day, as given', () => {
    expect(savedTime({ ...lateNight, isNew: false }, afterMidnight)).toEqual({ day: '2026-11-07', minutes: 23 * 60 + 58 });
    expect(savedTime({ ...lateNight, day: '2026-11-05', minutes: 720 }, afterMidnight)).toEqual({ day: '2026-11-05', minutes: 720 });
  });
});

describe('coach meal link', () => {
  const ids = { opId: 'o', mealId: 'new', userId: 'u', workspaceId: 'ws', now: '2026-11-09T12:00:00.000Z' };
  const draft = { day: '2026-11-09', minutes: 600, name: 'Protein oats', note: '', macros: { calories: 450, protein: 35, carbs: 52, fat: 11 } };
  it('a new meal from a coach meal carries the link', () => {
    expect(buildSaveOp(null, { ...draft, coachMealId: 'c1' }, { kind: 'none' }, ids).meal.coachMealId).toBe('c1');
  });
  it('an edit keeps the link when the draft passes it through', () => {
    const before = meal('a', { coachMealId: 'c1' });
    expect(buildSaveOp(before, draft, { kind: 'keep' }, ids).meal.coachMealId).toBe('c1');
    expect(buildSaveOp(before, { ...draft, coachMealId: null }, { kind: 'keep' }, ids).meal.coachMealId).toBeNull();
  });
  it('log again makes a new meal now, with the name, numbers and link but no photo or note', () => {
    const item = { key: 'k', source: 'own' as const, name: 'Greek yogurt bowl', macros: { calories: 320, protein: 28, carbs: null, fat: null }, coachMealId: 'c2', count: 3, lastEatenAt: null, lastEatenOn: null };
    const now = new Date(2026, 10, 9, 8, 30);
    const op = logAgainOp(item, ids, '2026-11-09', now);
    expect(op.meal).toMatchObject({ id: 'new', name: 'Greek yogurt bowl', note: '', photo: null, coachMealId: 'c2', eatenOn: '2026-11-09', macros: item.macros });
    expect(op.meal.eatenAt).toBe(now.toISOString());
    expect(op.localPhoto).toBeNull();
    expect(op.dropPaths).toEqual([]);
  });
});

describe('logging a typed meal again keeps its label numbers', () => {
  const ids = { opId: 'o', mealId: 'new', userId: 'u', workspaceId: 'ws', now: '2026-11-09T12:00:00.000Z' };
  const label = { sugar: 18, addedSugar: 6, fiber: 4, satFat: 2, sodium: 480 };
  const typed = { id: 'm', eatenOn: '2026-11-08', eatenAt: '2026-11-08T12:00:00.000Z', name: 'Bar', macros: { ...none, calories: 200 }, hasPhoto: false, coachMealId: null, label };
  const again = (item: Parameters<typeof logAgainOp>[0]) => logAgainOp(item, ids, '2026-11-09', new Date(2026, 10, 9, 8, 30)).meal;
  it('from the search list, and from Copy', () => {
    const found = mealSearchItems([typed], [], '2026-11-09')[0];
    expect(found && again(found).label).toEqual(label);
    expect(again(copyItem(typed)).label).toEqual(label);
  });
  it('takes the latest meal of the kind, and none when that one had none', () => {
    const later = { ...typed, id: 'n', eatenOn: '2026-11-09', eatenAt: '2026-11-09T07:00:00.000Z' };
    const newest = mealSearchItems([typed, { ...later, label: { fiber: 1 } }], [], '2026-11-09')[0];
    expect(newest?.label).toEqual({ fiber: 1 });
    const bare = { ...typed, id: 'n', eatenOn: later.eatenOn, eatenAt: later.eatenAt, label: undefined };
    const noneLeft = mealSearchItems([typed, bare], [], '2026-11-09')[0];
    expect(noneLeft && 'label' in again(noneLeft)).toBe(false);
  });
  it('from a meal still waiting to be sent, and after an edit that did not read them', () => {
    expect(historyWithOps([], [save(meal('q', { label }), 'o1')])[0]?.label).toEqual(label);
    expect(historyWithOps([typed], [save(meal('m'), 'o2')])[0]?.label).toEqual(label);
  });
  it('never the numbers an edit was saved without', () => {
    const one = historyWithOps([typed], [save(meal('m', { labelOff: ['sugar', 'addedSugar'] }), 'o3')])[0];
    expect(one?.label).toEqual({ fiber: 4, satFat: 2, sodium: 480 });
    const all = historyWithOps([{ ...typed, label: { sugar: 18 } }], [save(meal('m', { labelOff: ['sugar'] }), 'o4')]);
    expect(all[0] && 'label' in all[0]).toBe(false);
    const found = mealSearchItems(all, [], '2026-11-09')[0];
    expect(found && 'label' in again(found)).toBe(false);
  });
});

describe('history', () => {
  const h = (id: string, eatenOn: string) => ({ id, eatenOn, eatenAt: `${eatenOn}T12:00:00.000Z`, name: 'x', macros: { ...none, calories: 1 }, hasPhoto: false, coachMealId: null });
  it('applies queued saves and deletes, so the strip shows a queued meal at once', () => {
    const del: FoodOp = { opId: 'd', createdAt: '', state: 'sending', kind: 'delete', mealId: 'a', dropPaths: [] };
    const out = historyWithOps([h('a', '2026-11-05'), h('b', '2026-11-06')], [save(meal('c', { eatenOn: '2026-11-08' }), 'o1'), del]);
    expect(out.map((m) => m.id).sort()).toEqual(['b', 'c']);
    expect([...mealDaysOf(out)].sort()).toEqual(['2026-11-06', '2026-11-08']);
  });
  it('reads old cached meals without a coach link', () => {
    const old: Record<string, unknown> = { ...meal('a') };
    delete old.coachMealId;
    const c = parseFoodCache(JSON.stringify({ targets: null, days: { '2026-11-07': [old] } }));
    expect(c.days['2026-11-07']?.[0]?.coachMealId).toBeNull();
    expect(c.history).toEqual([]);
    expect(c.coachMeals).toEqual([]);
  });
});

describe('strip paging and history window', () => {
  it('the oldest day the strip can page to is inside the fetched history, so it gets its dot', () => {
    const today = '2026-11-09';
    const oldest = dayStrip(today, new Set(), MAX_WEEKS_BACK)[0]?.day ?? today;
    expect(oldest >= historySince(today)).toBe(true);
  });
});

describe('Food day pills', () => {
  const today = '2026-12-19';
  it('shows four days ending on the selected one', () => {
    const pills = pillDays('2026-12-17', today, new Set(['2026-12-15']));
    expect(pills.map((p) => p.day)).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17']);
    expect(pills).toHaveLength(PILL_COUNT);
    expect(pills[1]?.hasMeals).toBe(true);
    expect(pills.some((p) => p.isToday)).toBe(false);
  });
  it('marks today and never shows a later day', () => {
    expect(pillDays(today, today, new Set()).at(-1)?.isToday).toBe(true);
    expect(pillDays('2027-01-05', today, new Set()).at(-1)?.day).toBe(today);
  });
  it('never shows a pill older than the oldest day', () => {
    const first = pillDays(oldestDay(today), today, new Set());
    expect(first[0]?.day).toBe(oldestDay(today));
    expect(first.at(-1)?.day).toBe(addDays(oldestDay(today), PILL_COUNT - 1));
    expect(pillDays(addDays(oldestDay(today), 1), today, new Set())[0]?.day).toBe(oldestDay(today));
  });
  it('steps a day at a time, stopping at today and at the oldest day', () => {
    expect(stepDay('2026-12-18', 1, today)).toBe(today);
    expect(stepDay(today, 1, today)).toBe(today);
    expect(stepDay(today, -1, today)).toBe('2026-12-18');
    expect(stepDay(oldestDay(today), -1, today)).toBe(oldestDay(today));
  });
});

describe('meal type and time-zone safe edits (food step 2 app step)', () => {
  const ids = { opId: 'op', mealId: 'm1', userId: 'me', workspaceId: 'ws', now: '2026-11-07T12:00:00.000Z' };
  const base = { name: '', note: '', macros: { ...none, protein: 30 } };
  const saved = (op: FoodOp) => {
    if (op.kind !== 'save') throw new Error('save expected');
    return op.meal;
  };

  it('a new meal is stored as the meal its clock time falls in (the 11:00 rule)', () => {
    const at = (minutes: number) => saved(buildSaveOp(null, { ...base, day: '2026-11-07', minutes }, { kind: 'none' }, ids)).mealType;
    expect([at(10 * 60 + 59), at(11 * 60), at(16 * 60), at(19 * 60), at(23 * 60)]).toEqual(['breakfast', 'lunch', 'snack', 'dinner', 'snack']);
  });
  it('log again and copy store the type of the time they are logged at', () => {
    const item = { key: 'k', source: 'own' as const, name: 'Oats', macros: { ...none, calories: 300 }, coachMealId: null, count: 1, lastEatenAt: null, lastEatenOn: null };
    expect(saved(logAgainOp(item, ids, '2026-11-07', new Date(2026, 10, 7, 8, 0))).mealType).toBe('breakfast');
    expect(saved(logAgainOp(item, ids, '2026-11-07', new Date(2026, 10, 7, 13, 0))).mealType).toBe('lunch');
  });
  it('an edit that keeps the time keeps the stored instant, day and type, even when the phone zone moved', () => {
    // Logged on 18 Nov local time elsewhere: the stored day is 18 Nov although this phone now shows it on 19 Nov.
    const before = meal('m1', { eatenAt: new Date(2026, 10, 19, 1, 30).toISOString(), eatenOn: '2026-11-18', mealType: 'dinner' });
    const op = buildSaveOp(before, { ...base, day: before.eatenOn, minutes: minutesOf(before.eatenAt) }, { kind: 'keep' }, ids);
    expect(saved(op)).toMatchObject({ eatenAt: before.eatenAt, eatenOn: '2026-11-18', mealType: 'dinner' });
  });
  it('an edit that moves the time gets the new instant and the type of the new time', () => {
    const before = meal('m1', { eatenAt: new Date(2026, 10, 7, 8, 0).toISOString(), mealType: 'breakfast' });
    const op = buildSaveOp(before, { ...base, day: '2026-11-07', minutes: 13 * 60 }, { kind: 'keep' }, ids);
    expect(saved(op).mealType).toBe('lunch');
    expect(minutesOf(saved(op).eatenAt)).toBe(13 * 60);
  });
  it('a meal with no known type is saved without one, so a stored value is never cleared', () => {
    const before = meal('m1', { eatenAt: new Date(2026, 10, 7, 8, 0).toISOString() });
    const op = buildSaveOp(before, { ...base, day: '2026-11-07', minutes: 8 * 60 }, { kind: 'keep' }, ids);
    expect('mealType' in saved(op)).toBe(false);
    expect('meal_type' in mealFields(op)).toBe(false);
  });
  it('a chip picked on purpose wins when its usual time equals the time shown (Lunch 15:30 in New York, Snack picked)', () => {
    const before = meal('m1', { eatenAt: new Date(2026, 10, 7, 15, 30).toISOString(), mealType: 'lunch' });
    const op = buildSaveOp(before, { ...base, day: '2026-11-07', minutes: 15 * 60 + 30, mealType: 'Snack' }, { kind: 'keep' }, ids);
    expect(saved(op)).toMatchObject({ eatenAt: before.eatenAt, mealType: 'snack' });
    expect(mealFields(op).meal_type).toBe('snack');
  });
  it('a day-only edit of a mismatched meal keeps its type and sends 12:30 on the new day', () => {
    const before = meal('m1', { eatenAt: new Date(2026, 10, 7, 7, 30).toISOString(), mealType: 'lunch' });
    const op = buildSaveOp(before, { ...base, day: '2026-11-06', minutes: 12 * 60 + 30, mealType: 'Lunch' }, { kind: 'keep' }, ids);
    expect(saved(op)).toMatchObject({ eatenOn: '2026-11-06', mealType: 'lunch' });
    expect(minutesOf(saved(op).eatenAt)).toBe(12 * 60 + 30);
    expect(mealFields(op)).toMatchObject({ meal_type: 'lunch', eaten_on: '2026-11-06' });
  });
  it('an untouched mismatched meal saved as shown stays as stored, time and all', () => {
    const before = meal('m1', { eatenAt: new Date(2026, 10, 7, 7, 30).toISOString(), mealType: 'lunch' });
    const op = buildSaveOp(before, { ...base, day: '2026-11-07', minutes: 7 * 60 + 30, mealType: 'Lunch' }, { kind: 'keep' }, ids);
    expect(saved(op)).toMatchObject({ eatenAt: before.eatenAt, mealType: 'lunch' });
  });
  it('a time-unchanged edit of a meal read with a null type is saved without the field', () => {
    const before = meal('m1', { eatenAt: new Date(2026, 10, 7, 8, 0).toISOString(), mealType: null });
    const op = buildSaveOp(before, { ...base, day: '2026-11-07', minutes: 8 * 60 }, { kind: 'keep' }, ids);
    expect('mealType' in saved(op)).toBe(false);
    expect('meal_type' in mealFields(op)).toBe(false);
  });
  it('the type goes into the save, and a read value is checked', () => {
    const op = buildSaveOp(null, { ...base, day: '2026-11-07', minutes: 12 * 60 }, { kind: 'none' }, ids);
    expect(mealFields(op).meal_type).toBe('lunch');
    expect(asStoredMealType('brunch')).toBeNull();
    expect(asStoredMealType('dinner')).toBe('dinner');
  });
});

describe('mealsOutsidePlan', () => {
  const m = (id: string, calories: number) => ({ id, macros: { calories } });
  const groups = [
    { type: 'Breakfast' as const, meals: [], calories: 0 },
    { type: 'Lunch' as const, meals: [m('a', 300), m('b', 200)], calories: 500 },
  ];
  const planned = new Set(['Lunch']);
  it('hides only the meal a closed plan row shows and keeps a second meal in that slot', () => {
    const out = mealsOutsidePlan(groups, [{ open: false, meals: [{ id: 'a' }, { id: 'b' }] }], planned);
    expect(out.map((g) => [g.type, g.meals.map((x) => x.id), g.calories])).toEqual([['Breakfast', [], 0], ['Lunch', ['b'], 200]]);
  });
  it('keeps a meal logged offline in a planned slot that still shows as open', () => {
    const out = mealsOutsidePlan(groups, [{ open: true, meals: [{ id: 'a' }] }], planned);
    expect(out[1]?.meals.map((x) => x.id)).toEqual(['a', 'b']);
    expect(out[1]?.calories).toBe(500);
  });
  it('drops a planned group once its only meal is shown and keeps empty unplanned groups', () => {
    const one = [{ type: 'Breakfast' as const, meals: [], calories: 0 }, { type: 'Lunch' as const, meals: [m('a', 300)], calories: 300 }];
    expect(mealsOutsidePlan(one, [{ open: false, meals: [{ id: 'a' }] }], planned).map((g) => g.type)).toEqual(['Breakfast']);
  });
});
