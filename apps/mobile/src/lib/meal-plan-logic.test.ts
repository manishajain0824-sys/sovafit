import { describe, expect, it } from 'vitest';
import { NO_RECIPE_FILTERS, swapCompareChip, setFilterRange, toggleFilterDiet, toggleFilterProtein, toggleQuickPick } from '@caltracker/shared';
import {
  addMealRoute,
  bookFromRow,
  filterBook,
  choiceFromRow,
  pickLines,
  dayCardLine,
  dayView,
  itemFromRow,
  itemLine,
  logBlockReason,
  overrideFromRow,
  planItemIds,
  pickCalls,
  planErrorText,
  reviewPicks,
  dayWhen,
  pickDayLabel,
  pickLeft,
  dayGoal,
  searchBook,
  setServings,
  slotChipLabel,
  stepServings,
  swapOptions,
  showDayCard,
  recipeMediaFromRows,
  recipeMediaOf,
  heroSlot,
  planMealChoices,
  togglePick,
  FUTURE_REASON,
  type BookRecipe,
  type EatenRow,
  type ChoiceRow,
  type ItemRow,
  type PlanData,
} from './meal-plan-logic';

// 2026-12-21 is a Monday. Plan starts that day, 1-week cycle.
const row = (id: string, day: number, slot: string, name: string, kcal: number, over: Partial<ItemRow> = {}): ItemRow => ({
  id, week: 1, day, slot, position: 0, alt_group: null, kind: 'recipe', serving_label: '1 serving', quantity: 1, name,
  kcal, protein_g: kcal / 10, carbs_g: kcal / 8, fat_g: kcal / 30, ...over,
});
const items = [
  row('b1', 3, 'Breakfast', 'Oats with berries', 380),
  row('l1', 3, 'Lunch', 'Chicken rice bowl', 457),
  row('d1', 3, 'Dinner', 'Chickpea curry', 580),
  row('s1', 3, 'Snack', 'Banana', 105, { kind: 'food' }),
  row('l2', 1, 'Lunch', 'Tuna wrap', 480),
  row('l3', 2, 'Lunch', 'Lentil soup', 430),
  row('d2', 1, 'Dinner', 'Salmon, potatoes', 620),
  row('d3', 5, 'Dinner', 'Chickpea curry', 580),
].map((r) => itemFromRow(r)!);
const data = (overrides: PlanData['overrides'] = [], choices: PlanData['choices'] = []): PlanData => ({
  assignment: { id: 'a1', name: 'Steady week', versionId: 'v1', cycleWeeks: 1, startsOn: '2026-12-21', endsOn: '2027-01-17' },
  items,
  overrides,
  choices,
});
const WED = '2026-12-23';
const eaten = (id: string, at: string, planItemId: string | null, kcal: number): EatenRow => ({ id, name: null, eatenAt: at, eatenOn: WED, planItemId, kcal, protein: 0, carbs: 0, fat: 0 });

describe('rows', () => {
  it('skips an unknown slot or kind', () => {
    expect(itemFromRow(row('x', 1, 'Brunch', 'x', 1))).toBeNull();
    expect(itemFromRow(row('x', 1, 'Lunch', 'x', 1, { kind: 'weird' }))).toBeNull();
  });
  it('reads numeric strings', () => {
    expect(itemFromRow(row('x', 1, 'Lunch', 'x', 1, { kcal: '457', protein_g: '44.5' }))).toMatchObject({ kcal: 457, protein: 44.5 });
  });
  it('reads a day change (jsonb) and a cleared slot, and drops broken entries', () => {
    const o = overrideFromRow({ day: WED, slot: 'Lunch', cleared: false, items: [{ id: 'o1', name: 'Soup', kcal: '300', protein: 10, carbs: 30, fat: 5, kind: 'quick' }, { nope: 1 }] });
    expect(o?.items).toHaveLength(1);
    expect(o?.items?.[0]).toMatchObject({ id: 'o1', kcal: 300 });
    expect(overrideFromRow({ day: WED, slot: 'Lunch', cleared: true, items: [] })).toEqual({ day: WED, slot: 'Lunch', cleared: true });
    expect(overrideFromRow({ day: WED, slot: 'Brunch', cleared: false, items: [] })).toBeNull();
  });
});

describe('logBlockReason', () => {
  it('refuses a future day, allows today and the past', () => {
    expect(logBlockReason('2026-12-24', WED)).toBe(FUTURE_REASON);
    expect(logBlockReason(WED, WED)).toBeNull();
    expect(logBlockReason('2026-12-22', WED)).toBeNull();
  });
});

describe('dayView', () => {
  it('shows the planned day with the next meal and a bar', () => {
    const v = dayView(data(), WED, WED, [eaten('m1', '2026-12-23T08:10:00', 'b1', 380)], undefined);
    expect(v.planned?.kcal).toBe(380 + 457 + 580 + 105);
    expect(v.eaten?.kcal).toBe(380);
    expect(v.barPct).toBe(25);
    expect(v.next).toBe('Next: Lunch, Chicken rice bowl');
    expect(v.slots.map((s) => [s.slot, s.state, s.open])).toEqual([
      ['Breakfast', 'as_planned', false],
      ['Lunch', 'not_logged', true],
      ['Dinner', 'not_logged', true],
      ['Snack', 'not_logged', true],
    ]);
    expect(dayCardLine(v, WED)).toBe('Next: Lunch, Chicken rice bowl');
  });
  it('has no next line on another day and blocks logging on a future day', () => {
    const v = dayView(data(), WED, '2026-12-22', [], undefined);
    expect(v.next).toBeNull();
    expect(v.slots.every((s) => s.logReason === FUTURE_REASON)).toBe(true);
    expect(v.barPct).toBe(0);
  });
  it('keeps every future day of the week open to swap and pick (only logging is blocked)', () => {
    const d = data();
    for (const day of ['2026-12-22', '2026-12-24', '2026-12-26'] as const) {
      const v = dayView(d, day, '2026-12-21', [], undefined);
      if (v.plan.free) continue;
      expect(v.slots.every((s) => s.logReason === FUTURE_REASON)).toBe(true);
      for (const s of v.slots.filter((x) => x.items.length > 0 && !x.pick)) expect(swapOptions(d, v.plan, s.slot).planned.length).toBeGreaterThan(0);
    }
  });
  it('says a free day is a free day, and everything logged when it is', () => {
    const free = dayView(data(), '2026-12-27', '2026-12-27', [], undefined);
    expect(free.plan.free).toBe(true); // Sunday has no items in this plan
    expect(dayCardLine(free, '2026-12-27')).toBe('Free day');
    const all = dayView(data(), WED, WED, [eaten('1', '2026-12-23T08:00:00', 'b1', 1), eaten('2', '2026-12-23T12:30:00', 'l1', 1), eaten('3', '2026-12-23T19:00:00', 'd1', 1), eaten('4', '2026-12-23T15:30:00', 's1', 1)], undefined);
    expect(dayCardLine(all, WED)).toBe('Everything planned today is logged');
  });
  it('a swapped meal and something else get their states and chips', () => {
    const v = dayView(data(), WED, WED, [eaten('m1', '2026-12-23T12:40:00', 'l2', 480), eaten('m2', '2026-12-23T19:10:00', null, 300)], undefined);
    expect(v.slots[1].state).toBe('swapped');
    expect(v.slots[2].state).toBe('other');
    expect(slotChipLabel('swapped')).toBe('Swapped within plan');
    expect(slotChipLabel('other')).toBe('Something else');
    expect(slotChipLabel('not_logged')).toBeNull();
  });
  it('a pick slot shows the recipe-book line next', () => {
    const d = data();
    d.items = [...d.items, itemFromRow(row('p1', 4, 'Dinner', 'Dinner pick', 650, { kind: 'pick', serving_label: null, quantity: null }))!];
    const v = dayView(d, '2026-12-24', '2026-12-24', [], undefined);
    expect(v.next).toBe('Next: Dinner, pick from your recipe book');
    expect(v.slots[2].pick).toBe(true);
    expect(itemLine(d.items[d.items.length - 1])).toBe('Any recipe, any servings');
  });
  it('a planned meal and a free meal at the same minute: the planned one leads, in either order of arrival', () => {
    const planned = eaten('p', '2026-12-23T19:00:00', 'd1', 640);
    const free = eaten('a', '2026-12-23T19:00:00', null, 19); // smaller id would win on id alone
    for (const rows of [[planned, free], [free, planned]]) {
      const v = dayView(data(), WED, WED, rows, undefined);
      expect(v.slots[2].meals.map((m) => m.id)).toEqual(['p', 'a']);
    }
  });
  it('an extra meal eaten earlier than the planned one does not take the plan row', () => {
    const early = eaten('e', '2026-12-23T17:30:00', null, 300);
    const planned = eaten('p', '2026-12-23T19:00:00', 'd1', 640);
    const v = dayView(data(), WED, WED, [early, planned], undefined);
    expect(v.slots[2].meals[0].id).toBe('p');
    expect(v.slots[2].meals.map((m) => m.id)).toEqual(['p', 'e']);
  });
  it('no planned meal: any plan item first, then the earliest, then id (ties are stable)', () => {
    const a = eaten('b', '2026-12-23T19:00:00', null, 1);
    const b = eaten('a', '2026-12-23T19:00:00', null, 1);
    const other = eaten('z', '2026-12-23T19:30:00', 'l1', 1); // a plan item of another slot
    const v1 = dayView(data(), WED, WED, [a, b, other], undefined);
    const v2 = dayView(data(), WED, WED, [other, b, a], undefined);
    expect(v1.slots[2].meals.map((m) => m.id)).toEqual(['z', 'a', 'b']);
    expect(v2.slots[2].meals.map((m) => m.id)).toEqual(['z', 'a', 'b']);
  });
  it('the plan row opens the planned meal (meals[0], what meal-plan/index.tsx and the Food plan row use)', () => {
    const v = dayView(data(), WED, WED, [eaten('a', '2026-12-23T19:00:00', null, 19), eaten('p', '2026-12-23T19:00:00', 'd1', 640)], undefined);
    expect(v.slots[2].meals[0].id).toBe('p');
    expect(v.slots[2].state).toBe('as_planned');
  });
  it('Lunch with two free meals at one minute (R4 Oat Bar and B1 test meal): same order on every read, the other stays on the card', () => {
    const oat = eaten('8c6bfde2', '2026-12-23T12:30:00', null, 260);
    const b1 = eaten('7328e38c', '2026-12-23T12:30:00', null, 120);
    for (const rows of [[oat, b1], [b1, oat]]) {
      const v = dayView(data(), WED, WED, rows, undefined);
      expect(v.slots[1].meals.map((m) => m.id)).toEqual(['7328e38c', '8c6bfde2']);
    }
  });
  it('item lines read well', () => {
    expect(itemLine(items[1])).toBe('457 kcal · 1 serving');
  });
});

describe('heroSlot', () => {
  it('is the first open meal that is one plain item, and not a recipe-book pick', () => {
    const v = dayView(data(), WED, WED, [], undefined);
    expect(heroSlot(v)?.slot).toBe('Breakfast');
  });
  it('moves on once that meal is logged', () => {
    const v = dayView(data(), WED, WED, [eaten('m1', '2026-12-23T08:10:00', 'b1', 380)], undefined);
    expect(heroSlot(v)?.slot).toBe('Lunch');
  });
  it('is null on a free day', () => {
    expect(heroSlot(dayView(data(), '2026-12-27', '2026-12-27', [], undefined))).toBeNull();
  });
});

describe('recipe media', () => {
  it('keeps the recipe version id of recipe items only', () => {
    expect(itemFromRow({ ...row('r1', 1, 'Lunch', 'Bowl', 500, { kind: 'recipe' }), recipe_version_id: 'rv1' })!.recipeVersionId).toBe('rv1');
    expect(itemFromRow(row('f1', 1, 'Lunch', 'Banana', 100, { kind: 'food' }))!.recipeVersionId).toBeNull();
  });
  it('reads the photo path and total minutes per version, and skips broken rows', () => {
    const m = recipeMediaFromRows([
      { id: 'rv1', recipe_id: 'r1', recipes: { photo_thumb_path: 'w/r-1-thumb.webp', prep_minutes: 5, cook_minutes: 10 } },
      { id: 'rv2', recipes: { photo_thumb_path: null, prep_minutes: null, cook_minutes: null } },
      { id: 'rv3', recipes: [{ photo_thumb_path: 'w/r-3-thumb.webp', prep_minutes: null, cook_minutes: 20 }] },
      { id: 'rv4', recipes: null },
      { nope: true },
    ]);
    expect(m).toEqual({
      rv1: { thumbPath: 'w/r-1-thumb.webp', minutes: 15, recipeId: 'r1' },
      rv2: { thumbPath: null, minutes: null, recipeId: null },
      rv3: { thumbPath: 'w/r-3-thumb.webp', minutes: 20, recipeId: null },
    });
  });
  it('finds the picture and minutes of an item, and nothing for items without a recipe', () => {
    const media = { rv1: { photoUrl: 'https://x/p.webp', minutes: 15, recipeId: 'r1' } };
    expect(recipeMediaOf(media, { recipeVersionId: 'rv1' })).toEqual({ photoUrl: 'https://x/p.webp', minutes: 15, recipeId: 'r1' });
    expect(recipeMediaOf(media, { recipeVersionId: 'zz' })).toEqual({ photoUrl: null, minutes: null, recipeId: null });
    expect(recipeMediaOf(media, { recipeVersionId: null })).toEqual({ photoUrl: null, minutes: null, recipeId: null });
  });
});

describe('swapOptions', () => {
  it('lists the same slot first, then other slots, without repeats or the planned meal', () => {
    const d = data();
    const day = dayView(d, WED, WED, [], undefined).plan;
    const o = swapOptions(d, day, 'Lunch');
    expect(o.planned.map((i) => i.name)).toEqual(['Chicken rice bowl']);
    expect(o.sameSlot.map((i) => i.name)).toEqual(['Tuna wrap', 'Lentil soup']);
    expect(o.other.map((i) => i.name)).toEqual(['Salmon, potatoes', 'Oats with berries', 'Chickpea curry', 'Banana']);
    expect(o.other.find((i) => i.name === 'Salmon, potatoes')?.meta).toMatch(/^620 kcal · \d+ g protein$/);
    expect(o.other.find((i) => i.name === 'Salmon, potatoes')?.slot).toBe('Dinner');
    expect(o.sameSlot[0].meta).toBe('480 kcal · 48 g protein');
  });
  it('says how each option compares with the planned meal', () => {
    const d = data();
    const day = dayView(d, WED, WED, [], undefined).plan;
    const o = swapOptions(d, day, 'Lunch');
    const planned = o.planned.reduce((n, i) => n + i.kcal, 0);
    for (const i of [...o.sameSlot, ...o.other]) expect(i.compare).toBe(swapCompareChip(planned, i.kcal));
    expect(o.sameSlot[0].compare).toBe('About the same kcal');
    const alt = data();
    alt.items = alt.items.map((i) => (i.slot === 'Lunch' && i.week === 1 ? { ...i, altGroup: 1 } : i));
    const altDay = dayView(alt, WED, WED, [], undefined).plan;
    for (const i of swapOptions(alt, altDay, 'Lunch').sameSlot) expect(i.compare).toBeNull();
  });
  it('leaves out recipe-book slots', () => {
    const d = data();
    d.items = [...d.items, itemFromRow(row('p1', 4, 'Lunch', 'Lunch pick', 500, { kind: 'pick' }))!];
    const day = dayView(d, WED, WED, [], undefined).plan;
    expect(swapOptions(d, day, 'Lunch').sameSlot.map((i) => i.name)).not.toContain('Lunch pick');
  });
});

describe('picks', () => {
  const book: BookRecipe[] = [
    { recipeId: 'r1', versionId: 'v', name: 'Chickpea curry', kcal: 580, protein: 22, carbs: 78, fat: 20, shared: true, categories: ['vegetarian', 'dinner'], prepMinutes: 10, cookMinutes: 20 },
    { recipeId: 'r2', versionId: 'v', name: 'Salmon, potatoes', kcal: 620, protein: 42, carbs: 58, fat: 24, shared: false, categories: ['fish', 'dinner'], prepMinutes: 10, cookMinutes: 35 },
    { recipeId: 'r3', versionId: 'v', name: 'Turkey chilli', kcal: 600, protein: 46, carbs: 55, fat: 18, shared: false, categories: ['turkey', 'dinner'], prepMinutes: null, cookMinutes: null },
  ];
  const pickRow = row('p1', 4, 'Dinner', 'Dinner pick', 650, { kind: 'pick', serving_label: null, quantity: null, protein_g: 45, carbs_g: 65, fat_g: 22 });
  const pd: PlanData = { ...data(), items: [itemFromRow(pickRow)!, itemFromRow(row('b9', 4, 'Breakfast', 'Oats', 400, { protein_g: 20, carbs_g: 50, fat_g: 10 }))!] };
  const day = dayView(pd, '2026-12-24', '2026-12-24', [], undefined).plan;

  it('toggles, steps and clamps servings; five picks at most', () => {
    let s = togglePick({}, 'p1', 'r1');
    expect(s).toEqual({ p1: [{ recipeId: 'r1', servings: 1 }] });
    s = setServings(s, 'p1', 'r1', 1.5);
    expect(s.p1[0].servings).toBe(1.5);
    expect(setServings(s, 'p1', 'r1', 99).p1[0].servings).toBe(20);
    expect(setServings(s, 'p1', 'r1', 0).p1[0].servings).toBe(0.25);
    // The buttons: the shared half step, up to 20. A saved 0.25 or 1.75 stays until a tap, and - never raises it.
    expect(stepServings(1, 1)).toBe(1.5);
    expect(stepServings(1, -1)).toBe(0.5);
    expect(stepServings(1.75, 1)).toBe(2);
    expect(stepServings(1.75, -1)).toBe(1.5);
    expect(stepServings(0.5, -1)).toBe(0.5);
    expect(stepServings(0.25, -1)).toBe(0.25);
    expect(stepServings(0.25, 1)).toBe(0.5);
    expect(stepServings(20, 1)).toBe(20);
    expect(stepServings(19.75, 1)).toBe(20);
    expect(togglePick(s, 'p1', 'r1')).toEqual({});
    let many = {};
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) many = togglePick(many, 'p1', id);
    expect((many as Record<string, unknown[]>).p1).toHaveLength(5);
  });
  it('searches the book by name', () => {
    expect(searchBook(book, ' CHILLI ').map((r) => r.name)).toEqual(['Turkey chilli']);
    expect(searchBook(book, '')).toHaveLength(3);
    expect(bookFromRow({ recipe_id: 'r', version_id: 'v', name: 'X', kcal: '10', protein_g: 1, carbs_g: 2, fat_g: 3, shared: null }).shared).toBe(false);
  });
  it('reads the recipe categories of a book row (unknown ones dropped, none = empty)', () => {
    const row = { recipe_id: 'r', version_id: 'v', name: 'X', kcal: 1, protein_g: 1, carbs_g: 1, fat_g: 1, shared: true };
    expect(bookFromRow({ ...row, categories: ['fish', 'venison', 'dinner'] }).categories).toEqual(['fish', 'dinner']);
    expect(bookFromRow({ ...row, categories: null }).categories).toEqual([]);
    expect(bookFromRow({ ...row, description: 'Slow lentils' }).description).toBe('Slow lentils');
    expect(bookFromRow(row).description).toBeNull();
    expect(bookFromRow(row).categories).toEqual([]);
    expect(bookFromRow({ ...row, prep_minutes: 5, cook_minutes: null })).toMatchObject({ prepMinutes: 5, cookMinutes: null });
    expect(bookFromRow(row)).toMatchObject({ prepMinutes: null, cookMinutes: null });
  });
  it('filters the book by protein source and per-serving numbers (the meal group is not used here)', () => {
    const names = (f: Parameters<typeof filterBook>[1]) => filterBook(book, f).map((r) => r.name);
    expect(names(NO_RECIPE_FILTERS)).toHaveLength(3);
    expect(names(toggleFilterProtein(NO_RECIPE_FILTERS, 'fish'))).toEqual(['Salmon, potatoes']);
    expect(names(setFilterRange(NO_RECIPE_FILTERS, 'protein', 40, null))).toEqual(['Salmon, potatoes', 'Turkey chilli']);
    expect(names(setFilterRange(toggleFilterProtein(NO_RECIPE_FILTERS, 'turkey'), 'kcal', null, 590))).toEqual([]);
    expect(names(setFilterRange(NO_RECIPE_FILTERS, 'kcal', null, 600))).toEqual(['Chickpea curry', 'Turkey chilli']);
  });
  it('filters the book by quick picks and diet (times from prep + cook; no times never match)', () => {
    const names = (f: Parameters<typeof filterBook>[1]) => filterBook(book, f).map((r) => r.name);
    expect(names(toggleQuickPick(NO_RECIPE_FILTERS, 'max_30_min'))).toEqual(['Chickpea curry']);
    expect(names(toggleQuickPick(NO_RECIPE_FILTERS, 'high_protein'))).toEqual(['Salmon, potatoes', 'Turkey chilli']);
    expect(names(toggleFilterDiet(NO_RECIPE_FILTERS, 'vegetarian'))).toEqual(['Chickpea curry']);
  });
  const goal = { kcal: 1500, protein: 100, carbs: 150, fat: 50 };

  it('says what is left today: day goal minus planned meals minus picks, whatever budget an old plan had', () => {
    const none = pickLeft(day, book, {}, goal, 'Today')!;
    expect(none.line).toBe('Today · goal 1,500 · breakfast 400');
    expect(none.left.items.map((i) => i.left)).toEqual([1100, 80, 100, 40]);
    const two = pickLeft(day, book, setServings(togglePick({}, 'p1', 'r2'), 'p1', 'r2', 2), goal, 'Today')!;
    expect(two.line).toBe('Today · goal 1,500 · with your picks');
    expect(two.left.over.map((i) => i.key)).toEqual(['kcal', 'protein', 'carbs', 'fat']);
  });
  it('shows nothing left or over without a day goal', () => {
    expect(pickLeft(day, book, {}, null, 'Today')).toBeNull();
    expect(dayGoal(null)).toBeNull();
    expect(dayGoal({ calories: 1500, protein: 100, carbs: null, fat: 50 })).toEqual({ kcal: 1500, protein: 100, carbs: null, fat: 50 });
  });
  it('reviews the day against the day goal, not the meal budget', () => {
    const r = reviewPicks(day, book, togglePick({}, 'p1', 'r1'), goal);
    expect(r.any).toBe(true);
    expect(r.meals).toHaveLength(1);
    expect(r.meals[0].total?.kcal).toBe(580);
    expect(r.meals[0]).not.toHaveProperty('hint');
    const protein = r.rows.find((x) => x.key === 'protein')!;
    expect(protein.goal).toBe(100);
    expect(protein.mine).toBe(42);
    expect(protein.fit?.kind).toBe('under');
    expect(reviewPicks(day, book, {}, goal).any).toBe(false);
  });
  it('says over on Review whenever Pick says over, with no tick', () => {
    const picks = togglePick({}, 'p1', 'r1');
    // 400 planned + 580 picked = 980: 30 over a 950 goal, which the old 10 % rule ticked as "fits".
    const tight = { kcal: 950, protein: 100, carbs: 150, fat: 60 };
    const pick = pickLeft(day, book, picks, tight, 'Today')!;
    const review = reviewPicks(day, book, picks, tight);
    expect(review.left).toEqual(pick.left);
    expect(pick.left.over.map((i) => i.key)).toContain('kcal');
    expect(review.rows.find((r) => r.key === 'kcal')!.fit).toEqual({ kind: 'over', pct: 4 });
    for (const i of pick.left.over) expect(review.rows.find((r) => r.key === i.key)!.fit?.kind).toBe('over');
  });
  it('reviews without a goal: your numbers only', () => {
    const r = reviewPicks(day, book, togglePick({}, 'p1', 'r1'), null);
    expect(r.rows.every((x) => x.goal === null && x.fit === null && x.goalPct === 0 && x.minePct === 100)).toBe(true);
  });
  it('makes one call per pick slot with picks', () => {
    expect(pickCalls(day, {})).toEqual([]);
    const s = setServings(togglePick({}, 'p1', 'r2'), 'p1', 'r2', 1.5);
    expect(pickCalls(day, s)).toEqual([{ itemId: 'p1', slot: 'Dinner', picks: [{ recipe_id: 'r2', servings: 1.5 }] }]);
  });
});

describe('planErrorText', () => {
  it('is short and kind', () => {
    expect(planErrorText(null, true)).toMatch(/No signal/);
    expect(planErrorText('PT429', false)).toMatch(/minute/);
    expect(planErrorText('42501', false)).toMatch(/no longer in your plan/);
    expect(planErrorText('x', false)).toBe("Couldn't save. Please try again.");
  });
  it('uses no banned wording', () => {
    for (const c of [null, 'PT429', '42501', '22023']) expect(planErrorText(c, false)).not.toMatch(/miss|skip|fail|cheat|fast/i);
  });
});

const swapRow = (day: string, slot: string, id: string, name: string): ChoiceRow => ({ day, slot, kind: 'swap', plan_item_id: id, item: { id, slot, kind: 'recipe', name, kcal: 430, protein: 40, carbs: 50, fat: 9, serving_label: '1 serving', quantity: 1 }, picks: null });

describe('choices (swap and pick are stored, not logged)', () => {
  it('reads a swap snapshot and a pick list, and drops broken rows', () => {
    const s = choiceFromRow(swapRow(WED, 'Lunch', 'l3', 'Lentil soup'));
    expect(s).toMatchObject({ day: WED, slot: 'Lunch', kind: 'swap', planItemId: 'l3', item: { id: 'l3', name: 'Lentil soup', kcal: 430, protein: 40 }, picks: [] });
    const p = choiceFromRow({ day: WED, slot: 'Dinner', kind: 'pick', plan_item_id: 'p1', item: null, picks: [{ recipe_id: 'r1', servings: 1.5 }, { nope: 1 }] });
    expect(p).toMatchObject({ kind: 'pick', item: null, picks: [{ recipeId: 'r1', servings: 1.5 }] });
    expect(choiceFromRow({ ...swapRow(WED, 'Brunch', 'x', 'x') })).toBeNull();
    expect(choiceFromRow({ day: WED, slot: 'Lunch', kind: 'swap', plan_item_id: 'x', item: null, picks: null })).toBeNull();
    expect(choiceFromRow({ day: WED, slot: 'Lunch', kind: 'other', plan_item_id: 'x', item: null, picks: null })).toBeNull();
  });
  it('a swapped slot shows the chosen meal, marks it, and logs the choice', () => {
    const c = choiceFromRow(swapRow(WED, 'Lunch', 'l3', 'Lentil soup'))!;
    const v = dayView(data([], [c]), WED, WED, [eaten('1', '2026-12-23T08:00:00', 'b1', 380)], undefined);
    const lunch = v.slots[1];
    expect(lunch.swapped).toBe(true);
    expect(lunch.shown.map((i) => i.name)).toEqual(['Lentil soup']);
    expect(lunch.several).toBe(false);
    expect(lunch.logItemId).toBe('l3');
    expect(lunch.open).toBe(true);
    expect(v.next).toBe('Next: Lunch, Lentil soup');
    expect(v.slots[0].swapped).toBe(false);
    expect(v.slots[0].logItemId).toBe('b1');
  });
  it('choices count as plan items, so eating the chosen meal reads "swapped"', () => {
    const c = choiceFromRow(swapRow(WED, 'Lunch', 'zz', 'Elsewhere soup'))!;
    expect(planItemIds(data([], [c])).has('zz')).toBe(true);
    const v = dayView(data([], [c]), WED, WED, [eaten('1', '2026-12-23T12:30:00', 'zz', 430)], undefined);
    expect(v.slots[1].state).toBe('swapped');
  });
  it('a pick slot with picks shows them and logs the pick item; without picks there is nothing to log', () => {
    const d = data();
    d.items = [...d.items, itemFromRow(row('p1', 4, 'Dinner', 'Dinner pick', 650, { kind: 'pick', serving_label: null, quantity: null }))!];
    const none = dayView(d, '2026-12-24', '2026-12-24', [], undefined).slots[2];
    expect(none.logItemId).toBeNull();
    const c = choiceFromRow({ day: '2026-12-24', slot: 'Dinner', kind: 'pick', plan_item_id: 'p1', item: null, picks: [{ recipe_id: 'r1', servings: 2 }] })!;
    d.choices = [c];
    const v = dayView(d, '2026-12-24', '2026-12-24', [], undefined);
    const dinner = v.slots[2];
    expect(dinner.pick).toBe(true);
    expect(dinner.choice).toBe(c);
    expect(dinner.logItemId).toBe('p1');
    expect(v.next).toBe('Next: Dinner, your picks');
    const book = [bookFromRow({ recipe_id: 'r1', version_id: 'v', name: 'Salmon, potatoes', kcal: 600, protein_g: 40, carbs_g: 50, fat_g: 20, shared: true })];
    expect(pickLines(c, book)).toEqual([{ name: 'Salmon, potatoes', servings: 2, text: 'Salmon, potatoes · 2 servings' }]);
    expect(pickLines(c, [])).toEqual([{ name: 'Recipe', servings: 2, text: 'Recipe · 2 servings' }]);
  });
  it('a choice belongs to its own day only', () => {
    const c = choiceFromRow(swapRow(WED, 'Lunch', 'l3', 'Lentil soup'))!;
    const v = dayView(data([], [c]), '2026-12-24', WED, [], undefined);
    expect(v.slots.every((s) => !s.swapped)).toBe(true);
  });
  it('logging a future day is blocked even with a choice; swap and pick stay open', () => {
    const c = choiceFromRow(swapRow('2026-12-24', 'Lunch', 'l3', 'Lentil soup'))!;
    const v = dayView(data([], [c]), '2026-12-24', WED, [], undefined);
    expect(v.slots[1].logReason).toBe(FUTURE_REASON);
    expect(v.slots[1].swapped).toBe(true);
  });
});

describe('addMealRoute', () => {
  it('sends search, scan and recipes to their screens and type-macros to the Add sheet with a start step', () => {
    expect(addMealRoute('search', '2026-12-20')).toEqual({ pathname: '/food/search', params: { day: '2026-12-20' } });
    expect(addMealRoute('scan', '2026-12-20')).toEqual({ pathname: '/food/scan', params: { day: '2026-12-20' } });
    expect(addMealRoute('recipes', '2026-12-20')).toEqual({ pathname: '/recipes', params: { day: '2026-12-20' } });
    expect(addMealRoute('manual', '2026-12-20')).toEqual({ pathname: '/food/add', params: { day: '2026-12-20', start: 'manual' } });
  });
});

describe('planMealChoices (free day, From my plan)', () => {
  it('lists every plan meal once, in plan order, and leaves out recipe-book picks', () => {
    const d = data();
    d.items = [...d.items, { ...d.items[0], id: 'p1', kind: 'pick', name: 'Pick from your recipe book' }];
    const out = planMealChoices(d);
    expect(out.map((o) => o.name)).toEqual(['Tuna wrap', 'Salmon, potatoes', 'Lentil soup', 'Oats with berries', 'Chicken rice bowl', 'Chickpea curry', 'Banana']);
    expect(out.find((o) => o.name === 'Chickpea curry')).toMatchObject({ kcal: 580, slot: 'Dinner' });
  });
});

describe('showDayCard (one Next card on the Food tab)', () => {
  it('hides the day card while the Next up hero shows, and in Week view', () => {
    const hero = {} as never;
    expect(showDayCard(false, hero)).toBe(false);
    expect(showDayCard(true, null)).toBe(false);
  });
  it('shows it when there is no Next up meal', () => {
    expect(showDayCard(false, null)).toBe(true);
  });
});

describe('foodNamesByPosition', () => {
  it('lists a meal\'s foods in the order they were added, whatever order the database returns', async () => {
    const { foodNamesByPosition } = await import('./meal-plan-logic');
    expect(foodNamesByPosition([{ name: 'Eggs', position: 2 }, { name: 'Oats', position: 0 }, { name: 'Milk', position: 1 }])).toEqual(['Oats', 'Milk', 'Eggs']);
    expect(foodNamesByPosition([])).toEqual([]);
  });
});

describe('pickDayLabel', () => {
  it('says Today for today, else the weekday', () => {
    expect(pickDayLabel('2026-12-30', '2026-12-30')).toBe('Today');
    expect(pickDayLabel('2027-01-04', '2026-12-30')).toBe('Monday');
    expect(dayWhen('Today')).toBe('today');
    expect(dayWhen('Monday')).toBe('on Monday');
  });
});
