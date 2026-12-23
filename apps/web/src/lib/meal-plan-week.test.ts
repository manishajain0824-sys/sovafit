import { describe, expect, it } from 'vitest';
import { idsToAssign, prefillRun, inputsFromPlan, inputsFromSaved, DEFAULT_WEEK_INPUTS, dayTargetsForSave, dayTargetsValid, digitsOnly, parseDailyKcal, runsTo, saveLabel, shortDate, toWeekPlan, toggleHighDay } from './meal-plan-week';

const base = { clientCount: 0, inputs: DEFAULT_WEEK_INPUTS, dailyKcal: 2000, clientHasGoal: true, matchesHers: false, belowMinimumOpen: false, hadSavedInputs: false };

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
    expect(dayTargetsForSave({ ...base, inputs: { ...DEFAULT_WEEK_INPUTS, pattern: 'linear' } })).toEqual({ pattern: 'linear', high_days: [], extra: { protein: 0, carbs: 0, fat: 0 }, daily_kcal: 2000 });
  });
  it('Zigzag off (under the 1,200 minimum): Linear with no higher days or extra, even with 4+ picks (client and template)', () => {
    const many = { ...DEFAULT_WEEK_INPUTS, highDays: [1, 2, 3, 4, 5] };
    const linear = { pattern: 'linear', high_days: [], extra: { protein: 0, carbs: 0, fat: 0 } };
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

describe('server check of day_targets', () => {
  const ok = { pattern: 'zigzag' as const, high_days: [6, 7], extra: { protein: 25, carbs: 50, fat: 10 }, daily_kcal: 2000 };
  it('accepts absent, {} and good inputs', () => {
    expect(dayTargetsValid(undefined)).toBe(true);
    expect(dayTargetsValid({})).toBe(true);
    expect(dayTargetsValid(ok)).toBe(true);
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
});

describe('inputsFromPlan', () => {
  it('her Zigzag becomes the inputs; Linear keeps the typed values behind', () => {
    expect(inputsFromPlan({ pattern: 'zigzag', highDays: [7, 6], extra: { protein: 0, carbs: 60, fat: 10 } }, DEFAULT_WEEK_INPUTS)).toEqual({ pattern: 'zigzag', highDays: [6, 7], extra: { protein: '0', carbs: '60', fat: '10' } });
    expect(inputsFromPlan({ pattern: 'linear' }, DEFAULT_WEEK_INPUTS)).toEqual({ ...DEFAULT_WEEK_INPUTS, pattern: 'linear' });
  });
});

describe("inputsFromSaved", () => {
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
