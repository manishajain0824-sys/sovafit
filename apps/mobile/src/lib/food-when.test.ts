import { describe, expect, it } from 'vitest';
import type { HistoryMeal } from '@caltracker/shared';
import type { FoodOp, MealRecord } from './food-queue';
import { addStartWhen, copyItem, copyLabel, logAgainOp, logNowLabel, historyWithOps, mealsToCopy, msUntilMidnight, rolledToday, pickWhen, pickerDays, whenFor, whenFromParams, whenInstant, whenLabel, whenNow, whenParams, whenType, shownMealType } from './food-logic';

const local = (y: number, mo: number, d: number, h: number, mi = 0) => new Date(y, mo - 1, d, h, mi);
const TODAY = '2026-11-19';
const none = { calories: null, protein: null, carbs: null, fat: null };
const hist = (id: string, at: Date, over: Partial<HistoryMeal> = {}): HistoryMeal => ({
  id,
  eatenOn: `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`,
  eatenAt: at.toISOString(),
  name: id,
  macros: { ...none, calories: 400 },
  hasPhoto: false,
  coachMealId: null,
  ...over,
});

describe('whenNow / whenInstant', () => {
  it('reads and writes the phone clock', () => {
    const w = whenNow(local(2026, 11, 19, 13, 15));
    expect(w).toEqual({ day: TODAY, minutes: 13 * 60 + 15 });
    expect(whenInstant(w).getTime()).toBe(local(2026, 11, 19, 13, 15).getTime());
  });
  it('puts 00:30 on the new day', () => {
    expect(whenNow(local(2026, 11, 20, 0, 30))).toEqual({ day: '2026-11-20', minutes: 30 });
  });
});

describe('whenFor', () => {
  const now = local(2026, 11, 19, 13, 15);
  it('on today, uses now when it is that meal’s time', () => {
    expect(whenFor('Lunch', TODAY, now)).toEqual({ day: TODAY, minutes: 795 });
  });
  it('on today, uses the usual time of an earlier meal (the type comes from the time)', () => {
    expect(whenFor('Breakfast', TODAY, now)).toEqual({ day: TODAY, minutes: 8 * 60 });
  });
  it('on today, keeps the meal picked even when its usual time is later (Dinner at 1 pm stays Dinner)', () => {
    expect(whenFor('Dinner', TODAY, now)).toEqual({ day: TODAY, minutes: 19 * 60 });
    expect(whenLabel(whenFor('Dinner', TODAY, now), TODAY)).toBe('Dinner · Today');
    expect(whenFor('Snack', TODAY, now)).toEqual({ day: TODAY, minutes: 15 * 60 + 30 });
  });
  it('on an earlier day, uses the usual time for the meal', () => {
    expect(whenFor('Breakfast', '2026-11-18', now)).toEqual({ day: '2026-11-18', minutes: 8 * 60 });
    expect(whenFor('Lunch', '2026-11-17', now)).toEqual({ day: '2026-11-17', minutes: 12 * 60 + 30 });
    expect(whenFor('Dinner', '2026-11-16', now)).toEqual({ day: '2026-11-16', minutes: 19 * 60 });
    expect(whenFor('Snack', '2026-11-13', now)).toEqual({ day: '2026-11-13', minutes: 15 * 60 + 30 });
  });
  it('a late snack just after midnight is now', () => {
    expect(whenFor('Snack', '2026-11-20', local(2026, 11, 20, 0, 30))).toEqual({ day: '2026-11-20', minutes: 30 });
  });
});

describe('an edited meal saved as Lunch whose time reads as Breakfast (logged in another time zone)', () => {
  const now = local(2026, 11, 19, 13, 15);
  const lunchAt0730 = { day: '2026-11-17' as const, minutes: 7 * 60 + 30, mealType: 'Lunch' as const };
  it('the When label and chips say Lunch, not Breakfast', () => {
    expect(whenLabel(lunchAt0730, TODAY)).toMatch(/^Lunch · /);
    expect(whenType(lunchAt0730)).toBe('Lunch');
  });
  it('tapping Lunch or the same day changes nothing', () => {
    expect(pickWhen(lunchAt0730, { type: 'Lunch' }, now)).toBe(lunchAt0730);
    expect(pickWhen(lunchAt0730, { day: '2026-11-17' }, now)).toBe(lunchAt0730);
  });
  it('a day-only change keeps Lunch (12:30 on the new day), never Breakfast', () => {
    const w = pickWhen(lunchAt0730, { day: '2026-11-16' }, now);
    expect(w).toEqual({ day: '2026-11-16', minutes: 12 * 60 + 30 });
    expect(whenType(w)).toBe('Lunch');
  });
});

describe('shownMealType', () => {
  const w = { day: '2026-11-17' as const, minutes: 12 * 60 + 30, mealType: 'Lunch' as const };
  it('is sent only for an edit whose When was touched', () => {
    expect(shownMealType(true, true, w)).toEqual({ mealType: 'Lunch' });
    expect(shownMealType(true, false, w)).toEqual({});
    expect(shownMealType(false, true, w)).toEqual({});
  });
});

describe('pickWhen', () => {
  const now = local(2026, 11, 19, 13, 15);
  const stored = { day: '2026-11-17', minutes: 12 * 60 + 5 }; // an edited lunch, eaten at 12:05
  it('keeps the stored time when the same meal and day are tapped again', () => {
    expect(pickWhen(stored, { type: 'Lunch' }, now)).toBe(stored);
    expect(pickWhen(stored, { day: '2026-11-17' }, now)).toBe(stored);
  });
  it('a new meal type keeps the day and takes that meal’s time', () => {
    expect(pickWhen(stored, { type: 'Dinner' }, now)).toEqual({ day: '2026-11-17', minutes: 19 * 60 });
    expect(pickWhen({ day: TODAY, minutes: 600 }, { type: 'Lunch' }, now)).toEqual({ day: TODAY, minutes: 795 });
  });
  it('a new day keeps the meal type', () => {
    expect(pickWhen(stored, { day: '2026-11-18' }, now)).toEqual({ day: '2026-11-18', minutes: 12 * 60 + 30 });
    expect(pickWhen(stored, { day: TODAY }, now)).toEqual({ day: TODAY, minutes: 795 });
    expect(pickWhen({ day: TODAY, minutes: 480 }, { day: '2026-11-18' }, now)).toEqual({ day: '2026-11-18', minutes: 480 });
  });
});

describe('labels', () => {
  it('names the meal from the time', () => {
    // No time: the picker sets it from the meal and the day.
    expect(whenLabel({ day: TODAY, minutes: 795 }, TODAY)).toBe('Lunch · Today');
    expect(whenLabel({ day: '2026-11-18', minutes: 30 }, TODAY)).toBe('Snack · Yesterday');
    expect(whenLabel({ day: '2026-11-16', minutes: 1140 }, TODAY)).toBe('Dinner · Mon 16 Nov');
  });
  it('copy says yesterday only when logging today', () => {
    expect(copyLabel({ day: TODAY, minutes: 795 }, TODAY)).toBe('Copy yesterday’s lunch');
    expect(copyLabel({ day: '2026-11-18', minutes: 480 }, TODAY)).toBe('Copy breakfast from the day before');
  });
  it('offers today and the six days before', () => {
    expect(pickerDays(TODAY)).toEqual(['2026-11-19', '2026-11-18', '2026-11-17', '2026-11-16', '2026-11-15', '2026-11-14', '2026-11-13']);
  });
});

describe('mealsToCopy', () => {
  const history = [
    hist('lunch-late', local(2026, 11, 18, 14, 0)),
    hist('lunch', local(2026, 11, 18, 12, 0)),
    hist('dinner', local(2026, 11, 18, 19, 0)),
    hist('blank', local(2026, 11, 18, 12, 30), { name: null, macros: none }),
    hist('today-lunch', local(2026, 11, 19, 12, 0)),
    hist('older-lunch', local(2026, 11, 17, 12, 0)),
  ];
  it('takes the day before’s meals of the same type, earliest first', () => {
    expect(mealsToCopy(history, { day: TODAY, minutes: 795 }).map((m) => m.id)).toEqual(['lunch', 'lunch-late']);
    expect(mealsToCopy(history, { day: TODAY, minutes: 1200 }).map((m) => m.id)).toEqual(['dinner']);
    expect(mealsToCopy(history, { day: TODAY, minutes: 480 })).toEqual([]);
  });
  it('does not offer a copy again once it is on the day (also still queued), and offers only what is missing', () => {
    const w = { day: TODAY, minutes: 795 };
    const copied = [...history, hist('c1', local(2026, 11, 19, 13, 0), { name: 'lunch' }), hist('c2', local(2026, 11, 19, 13, 0), { name: 'lunch-late' })];
    expect(mealsToCopy(copied, w)).toEqual([]);
    const partial = [...history, hist('c1', local(2026, 11, 19, 13, 0), { name: 'lunch' })];
    expect(mealsToCopy(partial, w).map((m) => m.id)).toEqual(['lunch-late']);
    // a different meal type today does not count as the copy
    const dinnerOnly = [...history, hist('d', local(2026, 11, 19, 19, 0), { name: 'lunch' })];
    expect(mealsToCopy(dinnerOnly, w).map((m) => m.id)).toEqual(['lunch', 'lunch-late']);
  });
  it('logs a copy at the picked time without a photo, and an unnamed one stays unnamed', () => {
    const item = copyItem(hist('x', local(2026, 11, 18, 12, 0), { name: null, coachMealId: 'c1', hasPhoto: true }));
    const at = whenInstant({ day: TODAY, minutes: 795 });
    const op = logAgainOp(item, { opId: 'o', mealId: 'm', userId: 'u', workspaceId: 'w', now: at.toISOString() }, TODAY, at);
    expect(op.meal).toMatchObject({ name: null, eatenOn: TODAY, eatenAt: at.toISOString(), photo: null, coachMealId: 'c1', macros: { calories: 400 } });
  });
});

describe('whenParams / whenFromParams', () => {
  it('round-trips', () => {
    const w = { day: '2026-11-18', minutes: 30 };
    expect(whenFromParams(whenParams(w), TODAY)).toEqual(w);
  });
  it('refuses a future day or a bad time', () => {
    expect(whenFromParams({ day: '2026-11-20', minutes: '30' }, TODAY)).toBeNull();
    expect(whenFromParams({ day: TODAY, minutes: '1440' }, TODAY)).toBeNull();
    expect(whenFromParams({ day: TODAY }, TODAY)).toBeNull();
  });
});

describe('logNowLabel', () => {
  it('says the meal type and the day', () => {
    expect(logNowLabel('Tuna wrap', { day: TODAY, minutes: 795 }, TODAY)).toBe('Log Tuna wrap for lunch today');
    expect(logNowLabel('Oats', { day: '2026-11-18', minutes: 480 }, TODAY)).toBe('Log Oats for breakfast yesterday');
    expect(logNowLabel('Pasta', { day: '2026-11-16', minutes: 1140 }, TODAY)).toBe('Log Pasta for dinner on Mon 16 Nov');
  });
});

describe('addStartWhen (Add food opened from a meal card)', () => {
  const now = local(2026, 11, 19, 12, 40);
  it('preselects the meal: now when it is that meal today, its usual time otherwise', () => {
    expect(addStartWhen({ meal: 'Lunch' }, TODAY, now)).toEqual({ day: TODAY, minutes: 12 * 60 + 40 });
    expect(addStartWhen({ meal: 'Dinner' }, TODAY, now)).toEqual({ day: TODAY, minutes: 19 * 60 });
    expect(addStartWhen({ meal: 'Breakfast', day: '2026-11-17' }, TODAY, now)).toEqual({ day: '2026-11-17', minutes: 8 * 60 });
  });
  it('keeps the old behaviour without a meal: a past day starts at noon, today follows the clock', () => {
    expect(addStartWhen({ day: '2026-11-17' }, TODAY, now)).toEqual({ day: '2026-11-17', minutes: 12 * 60 });
    expect(addStartWhen({ day: TODAY }, TODAY, now)).toBeNull();
    expect(addStartWhen({}, TODAY, now)).toBeNull();
  });
  it('ignores an unknown meal and a future day', () => {
    expect(addStartWhen({ meal: 'Brunch' }, TODAY, now)).toBeNull();
    expect(addStartWhen({ meal: 'Lunch', day: '2026-11-25' }, TODAY, now)).toEqual({ day: TODAY, minutes: 12 * 60 + 40 });
  });
});

describe('midnight', () => {
  it('today rolls to the new day once the clock passes midnight', () => {
    expect(rolledToday('2026-11-19', local(2026, 11, 19, 23, 59))).toBe('2026-11-19');
    expect(rolledToday('2026-11-19', local(2026, 11, 20, 0, 1))).toBe('2026-11-20');
    expect(rolledToday('2026-11-19', local(2026, 11, 22, 9, 0))).toBe('2026-11-22');
  });
  it('the timer fires just after midnight', () => {
    const ms = msUntilMidnight(local(2026, 11, 19, 23, 59));
    expect(ms).toBeGreaterThan(0);
    expect(ms).toBeLessThanOrEqual(61_000);
  });
});

describe('copy once through the queue', () => {
  const w = { day: TODAY, minutes: 795 };
  const yesterday = [hist('lunch', local(2026, 11, 18, 12, 0))];
  const queued = (at: Date): FoodOp => {
    const h = hist('copy1', at, { name: 'lunch' });
    const meal: MealRecord = { id: h.id, workspaceId: 'ws', eatenAt: h.eatenAt, eatenOn: h.eatenOn, name: h.name, note: '', macros: h.macros, photo: null, coachMealId: null };
    return { opId: 'o', createdAt: h.eatenAt, state: 'sending', kind: 'save', meal, localPhoto: null, dropPaths: [] };
  };
  it('a queued copy, and the same copy after it was sent (before the refetch), both hide the row', () => {
    const op = queued(local(2026, 11, 19, 13, 0));
    expect(mealsToCopy(historyWithOps(yesterday, [op]), w)).toEqual([]);
    // sent: the queue is empty, but use-food has put the sent op into history until the refetch lands
    const afterSent = historyWithOps(yesterday, [op]);
    expect(mealsToCopy(historyWithOps(afterSent, []), w)).toEqual([]);
    // without that step the row would come back
    expect(mealsToCopy(yesterday, w).map((m) => m.id)).toEqual(['lunch']);
  });
  it('a sent delete of the copy brings the row back', () => {
    const op = queued(local(2026, 11, 19, 13, 0));
    const del: FoodOp = { opId: 'd', createdAt: op.createdAt, state: 'sending', kind: 'delete', mealId: 'copy1', dropPaths: [] };
    expect(mealsToCopy(historyWithOps(historyWithOps(yesterday, [op]), [del]), w).map((m) => m.id)).toEqual(['lunch']);
  });
});
