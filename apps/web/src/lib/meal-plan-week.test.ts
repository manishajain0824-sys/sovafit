import { describe, expect, it } from 'vitest';
import { tapHighDay, validIsoDate, idsToAssign, prefillRun, inputsFromPlan, inputsFromSaved, DEFAULT_WEEK_INPUTS, dayTargetsForSave, dayTargetsValid, digitsOnly, parseDailyKcal, runsTo, saveLabel, shortDate, toWeekPlan, toggleHighDay } from './meal-plan-week';

const base = { clientCount: 0, inputs: DEFAULT_WEEK_INPUTS, dailyKcal: 2000, clientHasGoal: true, matchesHers: false, belowMinimumOpen: false, hadSavedInputs: false };

describe('gramsText (N8)', () => {
  it('keeps one decimal and cutting "12.5" to "2.5" stays 2.5', async () => {
    const { gramsText } = await import('./meal-plan-week');
    expect(gramsText('12.5')).toBe('12.5');
    expect(gramsText('2.5')).toBe('2.5');
    expect(gramsText('12.55')).toBe('12.5');
    expect(gramsText('1.2.3')).toBe('1.2');
    expect(gramsText('a7b')).toBe('7');
    expect(gramsText('')).toBe('');
  });
});

describe('week inputs', () => {
  it('opens on Zigzag, Sat + Sun, 25 / 50 / 10', () => {
    expect(toWeekPlan(DEFAULT_WEEK_INPUTS)).toEqual({ pattern: 'zigzag', highDays: [6, 7], extra: { protein: 25, carbs: 50, fat: 10 } });
  });
  it('tapping a target toggles a higher day; a 4th is allowed so the error can show', () => {
    expect(toggleHighDay([6, 7], 5)).toEqual([5, 6, 7]);
    expect(toggleHighDay([5, 6, 7], 6)).toEqual([5, 7]);
    expect(toggleHighDay([5, 6, 7], 1)).toEqual([1, 5, 6, 7]);
  });
  it('a bad extra is NaN (refused by the shared check); empty is 0', () => {
    const p = toWeekPlan({ ...DEFAULT_WEEK_INPUTS, extra: { protein: '', carbs: '3x', fat: '10' } });
    expect(p).toMatchObject({ extra: { protein: 0, fat: 10 } });
    expect((p as { extra: { carbs: number } }).extra.carbs).toBeNaN();
  });
  it('digits only; Daily calories reads 2,000 and empty as null', () => {
    expect(digitsOnly('3a0,0')).toBe('300');
    expect(parseDailyKcal('2,000')).toBe(2000);
    expect(parseDailyKcal('')).toBeNull();
    expect(parseDailyKcal('abc')).toBeNull();
  });
});

describe('day_targets sent on Save (answers 4 and 7)', () => {
  it('a template sends its inputs and Daily calories', () => {
    expect(dayTargetsForSave(base)).toEqual({ pattern: 'zigzag', high_days: [6, 7], extra: { protein: 25, carbs: 50, fat: 10 }, daily_kcal: 2000 });
  });
  it('an empty Daily calories is allowed: daily_kcal null', () => {
    expect(dayTargetsForSave({ ...base, dailyKcal: null })).toMatchObject({ daily_kcal: null });
  });
  it('one client with a changed plan sends inputs, no daily_kcal', () => {
    expect(dayTargetsForSave({ ...base, clientCount: 1 })).toMatchObject({ pattern: 'zigzag', daily_kcal: null });
  });
  it('Linear sends the pattern only', () => {
    expect(dayTargetsForSave({ ...base, inputs: { ...DEFAULT_WEEK_INPUTS, pattern: 'linear' } })).toEqual({ pattern: 'linear', daily_kcal: 2000 });
  });
  it('Zigzag off (under the 1,200 minimum): Linear with no higher days or extra, even with 4+ picks (client and template)', () => {
    const many = { ...DEFAULT_WEEK_INPUTS, highDays: [1, 2, 3, 4, 5] };
    const linear = { pattern: 'linear' };
    expect(dayTargetsForSave({ ...base, inputs: many, zigzagOff: true, dailyKcal: 1100 })).toEqual({ ...linear, daily_kcal: 1100 });
    expect(dayTargetsForSave({ ...base, clientCount: 1, inputs: many, zigzagOff: true })).toEqual({ ...linear, daily_kcal: null });
  });
  it('her own plan unchanged, no goal, or 2 clients: {}', () => {
    expect(dayTargetsForSave({ ...base, clientCount: 1, matchesHers: true })).toEqual({});
    expect(dayTargetsForSave({ ...base, clientCount: 1, clientHasGoal: false })).toEqual({});
    expect(dayTargetsForSave({ ...base, clientCount: 2 })).toEqual({});
  });
  it('below the minimum: absent on a plan that had inputs, {} on a new one', () => {
    expect(dayTargetsForSave({ ...base, belowMinimumOpen: true, hadSavedInputs: true })).toBeUndefined();
    expect(dayTargetsForSave({ ...base, belowMinimumOpen: true })).toEqual({});
  });
});

describe('decimal extras and scheduled higher days (review 4 and 5)', () => {
  it('a client with 12.5 g extras reads as numbers, not NaN', () => {
    const i = inputsFromPlan({ pattern: 'zigzag', highDays: [6, 7], extra: { protein: 12.5, carbs: 60, fat: 10 } }, DEFAULT_WEEK_INPUTS);
    expect(toWeekPlan(i)).toEqual({ pattern: 'zigzag', highDays: [6, 7], extra: { protein: 12.5, carbs: 60, fat: 10 } });
  });
  it('Save sends a decimal extra as it is (the database takes 0 to 300, decimals too)', () => {
    const i = inputsFromPlan({ pattern: 'zigzag', highDays: [6, 7], extra: { protein: 12.5, carbs: 60, fat: 10 } }, DEFAULT_WEEK_INPUTS);
    const out = dayTargetsForSave({ ...base, clientCount: 1, inputs: i });
    expect(dayTargetsValid(out)).toBe(true);
    expect(out).toMatchObject({ extra: { protein: 12.5 } });
  });
  it('scheduled and manual higher days survive being read and written back', () => {
    const sched = { pattern: 'zigzag' as const, highDays: [6, 7], extra: { protein: 25, carbs: 50, fat: 10 }, highDaysFrom: 'scheduled' as const };
    expect(toWeekPlan(inputsFromPlan(sched, DEFAULT_WEEK_INPUTS))).toEqual(sched);
    const man = { ...sched, highDaysFrom: 'manual' as const, manualHighDates: ['2026-12-23' as const] };
    expect(toWeekPlan(inputsFromPlan(man, DEFAULT_WEEK_INPUTS))).toEqual(man);
  });
  it('tapping a day on a scheduled week starts from the days on screen and drops the schedule', () => {
    const i = inputsFromPlan({ pattern: 'zigzag', highDays: [6, 7], extra: { protein: 25, carbs: 50, fat: 10 }, highDaysFrom: 'scheduled' }, DEFAULT_WEEK_INPUTS);
    const t = tapHighDay(i, 3, [2, 4]);
    expect(t.highDays).toEqual([2, 3, 4]);
    expect(t.highDaysFrom).toBeUndefined();
    expect(tapHighDay(DEFAULT_WEEK_INPUTS, 5, [1]).highDays).toEqual([5, 6, 7]);
  });
});

describe('18b: tapHighDay stops at 3 higher days', () => {
  const three = { ...DEFAULT_WEEK_INPUTS, pattern: 'zigzag' as const, highDays: [1, 3, 6] };
  it('a 4th day is not added, but a day can still be taken off', () => {
    expect(tapHighDay(three, 4, [1, 3, 6]).highDays).toEqual([1, 3, 6]);
    expect(tapHighDay(three, 3, [1, 3, 6]).highDays).toEqual([1, 6]);
  });
});

describe('server check of day_targets', () => {
  const ok = { pattern: 'zigzag' as const, high_days: [6, 7], extra: { protein: 25, carbs: 50, fat: 10 }, daily_kcal: 2000 };
  it('accepts absent, {} and good inputs', () => {
    expect(dayTargetsValid(undefined)).toBe(true);
    expect(dayTargetsValid({})).toBe(true);
    expect(dayTargetsValid(ok)).toBe(true);
  });
  it('18b: 4 higher days or an extra over 300 g can never be saved (the server refuses what the page already blocks)', () => {
    expect(dayTargetsValid({ ...ok, high_days: [4, 5, 6, 7] })).toBe(false);
    expect(dayTargetsValid({ ...ok, extra: { protein: 25, carbs: 400, fat: 10 } })).toBe(false);
    expect(dayTargetsValid({ ...ok, extra: { protein: -5, carbs: 50, fat: 10 } })).toBe(false);
  });
  it('Linear carries only pattern and daily_kcal: high_days or extra on Linear is refused (the database raises 22023)', () => {
    expect(dayTargetsValid({ pattern: 'linear', daily_kcal: null })).toBe(true);
    expect(dayTargetsValid({ pattern: 'linear', daily_kcal: 2000 })).toBe(true);
    expect(dayTargetsValid({ pattern: 'linear', high_days: [], daily_kcal: 2000 } as never)).toBe(false);
    expect(dayTargetsValid({ pattern: 'linear', extra: { protein: 0, carbs: 0, fat: 0 }, daily_kcal: 2000 } as never)).toBe(false);
  });
  it('daily_kcal stops at 10,000 like the database', () => {
    expect(dayTargetsValid({ ...ok, daily_kcal: 10000 })).toBe(true);
    expect(dayTargetsValid({ ...ok, daily_kcal: 10001 })).toBe(false);
  });
  it('refuses 0, 4 or repeated higher days, extras over 300 or all 0, a bad pattern', () => {
    expect(dayTargetsValid({ ...ok, high_days: [] })).toBe(false);
    expect(dayTargetsValid({ ...ok, high_days: [1, 2, 3, 4] })).toBe(false);
    expect(dayTargetsValid({ ...ok, high_days: [6, 6] })).toBe(false);
    expect(dayTargetsValid({ ...ok, extra: { protein: 301, carbs: 0, fat: 0 } })).toBe(false);
    expect(dayTargetsValid({ ...ok, extra: { protein: 0, carbs: 0, fat: 0 } })).toBe(false);
    expect(dayTargetsValid({ ...ok, pattern: 'x' as never })).toBe(false);
  });
});

describe('words', () => {
  it('Save button follows For', () => {
    expect(saveLabel([])).toBe('Save plan');
    expect(saveLabel(['Priya'])).toBe('Save and assign to Priya');
    expect(saveLabel(['Priya', 'Aanya'])).toBe('Save and assign to 2 clients');
  });
  it('Starts and the run end read as drawn', () => {
    expect(shortDate('2026-12-22')).toBe('Tue 22 Dec');
    expect(runsTo('2026-12-22', 4)).toBe('Mon 18 Jan');
  });
  it('a cleared or half typed Starts gives no end date instead of throwing', () => {
    expect(runsTo('', 4)).toBe('');
    expect(runsTo('2026-1', 4)).toBe('');
    expect(validIsoDate('2026-12-22')).toBe(true);
    expect(validIsoDate('')).toBe(false);
  });
});

describe('inputsFromPlan', () => {
  it('her Zigzag becomes the inputs; Linear keeps the typed values behind', () => {
    expect(inputsFromPlan({ pattern: 'zigzag', highDays: [7, 6], extra: { protein: 0, carbs: 60, fat: 10 } }, DEFAULT_WEEK_INPUTS)).toEqual({ pattern: 'zigzag', highDays: [6, 7], extra: { protein: '0', carbs: '60', fat: '10' } });
    expect(inputsFromPlan({ pattern: 'linear' }, DEFAULT_WEEK_INPUTS)).toEqual({ ...DEFAULT_WEEK_INPUTS, pattern: 'linear' });
  });
});

describe("inputsFromSaved", () => {
  it("copes with a saved Linear row (no high_days or extra)", () => {
    const r = inputsFromSaved({ pattern: "linear", daily_kcal: 1800 });
    expect(r?.inputs.pattern).toBe("linear");
    expect(r?.dailyText).toBe("1,800");
    expect(inputsFromSaved({ pattern: "linear", daily_kcal: null })?.dailyText).toBeNull();
  });
  it("reads saved choices", () => {
    const r = inputsFromSaved({ pattern: "zigzag", high_days: [7, 6], extra: { protein: 25, carbs: 50, fat: 10 }, daily_kcal: 2100 });
    expect(r?.inputs.highDays).toEqual([6, 7]);
    expect(r?.dailyText).toBe("2,100");
  });
  it("nothing saved or bad gives null", () => {
    expect(inputsFromSaved(null)).toBeNull();
    expect(inputsFromSaved({})).toBeNull();
    expect(inputsFromSaved({ pattern: "zigzag", high_days: [], extra: { protein: 0, carbs: 0, fat: 0 }, daily_kcal: null })).toBeNull();
  });
});

describe("edit mode clients (Luis, 22 Dec)", () => {
  const today = "2026-12-22";
  it("Runs for is the weeks left, rounded up to a listed value", () => {
    expect(prefillRun([{ clientId: "a", startsOn: "2026-12-01", endsOn: "2027-01-18" }], today)).toEqual({ startsOn: today, runWeeks: 4 });
    expect(prefillRun([{ clientId: "a", startsOn: "2026-12-01", endsOn: "2026-12-30" }], today)).toEqual({ startsOn: today, runWeeks: 2 });
    expect(prefillRun([{ clientId: "a", startsOn: "2026-12-01", endsOn: "2027-02-10" }], today)?.runWeeks).toBe(8);
  });
  it("several clients: the longest; a future start wins as Starts", () => {
    const r = prefillRun([{ clientId: "a", startsOn: "2026-12-01", endsOn: "2026-12-30" }, { clientId: "b", startsOn: "2026-12-28", endsOn: "2027-01-24" }], today);
    expect(r).toEqual({ startsOn: "2026-12-28", runWeeks: 4 });
  });
  it("no runs gives null", () => expect(prefillRun([], today)).toBeNull());
  it("added clients always; existing only on a new version or touched dates; chips removed gives none", () => {
    const o = { pickedIds: ["a", "b"], existingIds: ["a"], contentChanged: false, datesTouched: false };
    expect(idsToAssign(o)).toEqual(["b"]);
    expect(idsToAssign({ ...o, contentChanged: true })).toEqual(["a", "b"]);
    expect(idsToAssign({ ...o, datesTouched: true })).toEqual(["a", "b"]);
    expect(idsToAssign({ ...o, pickedIds: [] })).toEqual([]);
  });
});
