import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WeekPlan } from '@caltracker/shared';
import { clashOf, clientDays, datesProblem, readTempGoals, spanWords, stretchLine, stretchPlanCaption, stretchRange, stretchWords, stretchZigzag, tempRowOf, type TempGoalRow } from './temp-goals';

const LINEAR: WeekPlan = { pattern: 'linear' };
const ZIG: WeekPlan = { pattern: 'zigzag', highDays: [6, 7], extra: { protein: 0, carbs: 100, fat: 0 } };
const row = (id: string, startsOn: string, endsOn: string, label: string | null = null): TempGoalRow => ({ id, startsOn, endsOn, label, targets: { calories: 2300, protein: 150, carbs: 200, fat: 60 }, plan: LINEAR });

type Result = { data: unknown; error: { code?: string; message: string } | null };
const db = (results: Record<string, Result>) => ({
  from: (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'order', 'limit', 'in', 'gte', 'lte']) q[m] = () => q;
    q.maybeSingle = () => Promise.resolve(results[table]);
    q.then = (ok: (v: unknown) => unknown) => Promise.resolve(results[table]).then(ok);
    return q;
  },
}) as never;
const ok = (data: unknown): Result => ({ data, error: null });

describe('words', () => {
  it('names a stretch: label, dates, calories; without a label only dates and calories; one day once', () => {
    expect(stretchLine(row('a', '2026-12-24', '2027-01-06', 'Holiday'))).toBe('Holiday\u00a0· 24\u00a0Dec\u00a0– 6\u00a0Jan\u00a0· 2,300\u00a0kcal'); // breaks after a dot or the dash, never inside a date
    expect(stretchLine(row('a', '2026-12-24', '2027-01-06'))).toBe('24\u00a0Dec\u00a0– 6\u00a0Jan\u00a0· 2,300\u00a0kcal');
    expect(stretchRange({ startsOn: '2026-12-24', endsOn: '2026-12-24' })).toBe('24 Dec');
  });
  it('says how long: weeks when whole, else days', () => {
    expect([1, 7, 10, 14, 28].map(spanWords)).toEqual(['this day', 'this week', 'these 10 days', 'these 2 weeks', 'these 4 weeks']);
  });
  it('captions a zigzag with its high days, Linear with nothing', () => {
    expect(stretchPlanCaption({ ...ZIG, highDays: [7, 6] })).toBe('Zigzag · High days Sat + Sun');
    expect(stretchPlanCaption({ ...ZIG, highDaysFrom: 'scheduled' })).toBe('Zigzag · High days = workout days');
    expect(stretchPlanCaption(LINEAR)).toBeNull();
  });
});

describe('dates', () => {
  it('today to 4 weeks is fine; a day before today, a day too long and a reversed pair are not', () => {
    const t = '2026-12-22';
    expect(datesProblem('2026-12-22', '2027-01-18', t)).toBeNull();
    expect(datesProblem('2026-12-22', '2027-01-19', t)).toBe('length');
    expect(datesProblem('2026-12-21', '2026-12-25', t)).toBe('start');
    expect(datesProblem('2026-12-25', '2026-12-24', t)).toBe('length');
    expect(datesProblem('', '2026-12-24', t)).toBe('empty');
  });
  it('clashes on one shared day, never with itself or a neighbour', () => {
    const rows = [row('h', '2026-12-28', '2027-01-10')];
    expect(clashOf(rows, '2026-12-24', '2026-12-28', null)?.id).toBe('h');
    expect(clashOf(rows, '2026-12-24', '2026-12-27', null)).toBeNull();
    expect(clashOf(rows, '2026-12-24', '2026-12-28', 'h')).toBeNull();
  });
});

describe('stretchZigzag', () => {
  it("takes the client's own high days; Linear and training / rest clients get a new plan's defaults", () => {
    expect(stretchZigzag({ ...ZIG, highDays: [2] })).toMatchObject({ highDays: [2], extra: { carbs: 100 } });
    expect(stretchZigzag({ ...ZIG, highDaysFrom: 'scheduled' })).toMatchObject({ highDaysFrom: 'scheduled' });
    expect(stretchZigzag(LINEAR)).toMatchObject({ pattern: 'zigzag', highDays: [6, 7] });
  });
});

describe('stretchWords', () => {
  const base = { calories: 1900, protein: 120, carbs: 200, fat: 60 };
  const p = { base, from: '2026-12-24', to: '2027-01-06', floor: 1200, figures: null };
  const under = 'Below the recommended minimum of 1,200 kcal a day. You can still save it.';
  it('Linear warns under the minimum, not at it', () => {
    expect(stretchWords({ ...p, kcal: 1200, plan: LINEAR }).warnings).toEqual([]);
    expect(stretchWords({ ...p, kcal: 1199, plan: LINEAR }).warnings).toEqual([under]);
  });
  it('a zigzag whose average is above the minimum but whose low day is under it warns too', () => {
    // 100 g carbs more on 2 days is 160 kcal less on each of the other 5: 1,300 gives 1,140 low days.
    expect(stretchWords({ ...p, kcal: 1300, plan: ZIG })).toMatchObject({ belowMinimum: true, warnings: [under] });
    expect(stretchWords({ ...p, kcal: 1300, plan: LINEAR }).belowMinimum).toBe(false);
    expect(stretchWords({ ...p, kcal: 1400, plan: ZIG }).belowMinimum).toBe(false);
  });
  it("uses the client's own, higher minimum", () => {
    expect(stretchWords({ ...p, floor: 1500, kcal: 1450, plan: LINEAR }).warnings).toEqual(['Below the recommended minimum of 1,500 kcal a day. You can still save it.']);
  });
});

describe('reads', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-22T20:00:00Z')); });
  afterEach(() => { vi.useRealTimers(); });
  const members = ok([{ user_id: 's', role: 'staff' }, { user_id: 'o', role: 'owner' }]);
  const zones = (c: string | null, o: string | null, s: string | null) => ({ workspace_members: members, profiles: ok([{ id: 's', time_zone: s }, { id: 'o', time_zone: o }, { id: 'c', time_zone: c }]) });

  it("today is the client's, else the owner's, else staff's; 'UTC' counts as not set, as in the database", async () => {
    expect(await clientDays(db(zones('Asia/Kolkata', 'America/New_York', null)), 'w', 'c')).toEqual({ today: '2026-12-23', earliest: '2026-12-23' });
    expect((await clientDays(db(zones('UTC', 'America/New_York', 'Asia/Kolkata')), 'w', 'c')).today).toBe('2026-12-22');
    expect((await clientDays(db(zones(null, 'not/a-zone', 'Asia/Kolkata')), 'w', 'c')).today).toBe('2026-12-23');
  });
  it('no zone at all: the day after UTC today, and UTC today may still be running', async () => {
    expect(await clientDays(db(zones(null, 'UTC', null)), 'w', 'c')).toEqual({ today: '2026-12-23', earliest: '2026-12-22' });
  });

  const tables = () => ({
    ...zones('Asia/Kolkata', null, null),
    nutrition_targets: ok({ calories: 1900, protein_g: '120', carbs_g: 200, fat_g: 60, min_calories: 1400 }),
    nutrition_week_plans: ok([]),
    nutrition_temp_goals: ok([{ id: 't1', starts_on: '2026-12-24', ends_on: '2027-01-06', label: null, calories: 2300, protein_g: null, carbs_g: null, fat_g: null, pattern: 'linear', high_days: null, high_days_from: 'weekdays', extra_protein_g: null, extra_carbs_g: null, extra_fat_g: null }]),
  });
  it('reads the stretches with their ids, the minimum and the normal plan', async () => {
    expect(await readTempGoals(db(tables()), 'w', 'c')).toMatchObject({ today: '2026-12-23', floor: 1400, base: { calories: 1900, protein: 120 }, plan: { pattern: 'linear' }, rows: [{ id: 't1', startsOn: '2026-12-24' }] });
  });
  it('before the migration there are none; any other failure is an error, not "none"', async () => {
    expect((await readTempGoals(db({ ...tables(), nutrition_temp_goals: { data: null, error: { code: 'PGRST205', message: 'x' } } }), 'w', 'c')).rows).toEqual([]);
    await expect(readTempGoals(db({ ...tables(), nutrition_temp_goals: { data: null, error: { message: 'boom' } } }), 'w', 'c')).rejects.toThrow('boom');
  });
  it('a row the shared rule cannot read is left out', () => {
    expect(tempRowOf({ id: 'x', starts_on: 'nope' } as never)).toBeNull();
  });
});
