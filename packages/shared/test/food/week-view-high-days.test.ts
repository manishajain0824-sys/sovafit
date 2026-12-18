import { describe, expect, it } from 'vitest';
import { CLIENT_FORBIDDEN_TOPICS, findClientForbiddenTopic, findInsightBannedWord } from '../../src/insights/wording';
import { HIGH_DAY_TEXT, dayTargetView, weekPlanRecordOf, weekView, type WeekPlanDbRow, type WeekPlanRecord } from '../../src/food/week-view';

const base = { calories: 2000, protein: 150, carbs: 200, fat: 66 };
const extra = { protein: 0, carbs: 60, fat: 10 };
// Mon 7 Dec 2026 .. Sun 13 Dec; next week Mon 14 Dec
const rec = (highDaysFrom: 'scheduled' | 'manual', manualHighDates: string[] = []): WeekPlanRecord => ({
  effectiveFrom: '2026-12-01',
  plan: { pattern: 'zigzag', highDays: [5], extra, highDaysFrom, manualHighDates },
});
const floor = 1200;
const row = (over: Partial<WeekPlanDbRow>): WeekPlanDbRow => ({
  effective_from: '2026-12-01', pattern: 'zigzag', high_days: [5], extra_protein_g: 0, extra_carbs_g: 60, extra_fat_g: 10,
  train_protein_g: null, train_carbs_g: null, train_fat_g: null, rest_protein_g: null, rest_carbs_g: null, rest_fat_g: null,
  training_calories: null, training_protein_g: null, training_carbs_g: null, training_fat_g: null, rest_calories: null,
  rest_override_protein_g: null, rest_override_carbs_g: null, rest_override_fat_g: null, ...over,
});

describe('weekPlanRecordOf reads the scheduled / manual columns', () => {
  it('maps high_days_from and manual_high_dates', () => {
    expect(weekPlanRecordOf(row({ high_days_from: 'manual', manual_high_dates: ['2026-12-08'] }))?.plan).toMatchObject({ highDaysFrom: 'manual', manualHighDates: ['2026-12-08'] });
    expect(weekPlanRecordOf(row({ high_days_from: 'scheduled' }))?.plan).toMatchObject({ highDaysFrom: 'scheduled' });
  });
  it('old rows (columns absent or weekdays) stay a plain weekdays zigzag', () => {
    expect(weekPlanRecordOf(row({}))?.plan).toEqual({ pattern: 'zigzag', highDays: [5], extra });
    expect(weekPlanRecordOf(row({ high_days_from: 'bogus' }))?.plan).toEqual({ pattern: 'zigzag', highDays: [5], extra });
  });
});

describe('dayTargetView follows scheduled and manual high days', () => {
  it('scheduled: the workout days are higher, the others lower', () => {
    const wk = new Set(['2026-12-08', '2026-12-10']);
    const hi = dayTargetView(base, [rec('scheduled')], '2026-12-08', wk, floor);
    expect(hi.kind).toBe('higher');
    expect(hi.highSource).toBe('scheduled');
    expect(hi.targets?.calories).toBeGreaterThan(2000);
    const lo = dayTargetView(base, [rec('scheduled')], '2026-12-09', wk, floor);
    expect(lo.kind).toBe('lower');
    expect(lo.highSource).toBeNull();
  });
  it('manual dates this week win over the workouts and say so', () => {
    const wk = new Set(['2026-12-08']);
    const r = rec('manual', ['2026-12-11']);
    expect(dayTargetView(base, [r], '2026-12-11', wk, floor)).toMatchObject({ kind: 'higher', highSource: 'manual' });
    expect(dayTargetView(base, [r], '2026-12-08', wk, floor).kind).toBe('lower');
  });
  it('a week without manual dates falls back to the scheduled workouts', () => {
    const r = rec('manual', ['2026-12-11']);
    const next = new Set(['2026-12-15']);
    expect(dayTargetView(base, [r], '2026-12-15', next, floor)).toMatchObject({ kind: 'higher', highSource: 'scheduled' });
  });
  it('no workouts and no manual dates: the base targets (linear)', () => {
    const v = dayTargetView(base, [rec('scheduled')], '2026-12-08', new Set(), floor);
    expect(v.targets).toEqual(base);
    expect(v.highSource).toBeNull();
  });
  it('scheduled with the calendar unknown keeps the base targets; manual dates still apply', () => {
    expect(dayTargetView(base, [rec('scheduled')], '2026-12-08', null, floor).targets).toBe(base);
    expect(dayTargetView(base, [rec('manual', ['2026-12-11'])], '2026-12-11', null, floor).kind).toBe('higher');
  });
  it('weekdays zigzag is unchanged', () => {
    const v = dayTargetView(base, [{ effectiveFrom: '2026-12-01', plan: { pattern: 'zigzag', highDays: [5], extra } }], '2026-12-11', null, floor);
    expect(v).toMatchObject({ kind: 'higher', highSource: null });
  });
  it('the week view uses the same resolver', () => {
    const wk = new Set(['2026-12-08']);
    const w = weekView({ base, records: [rec('scheduled')], day: '2026-12-08', today: '2026-12-08', trainingDays: wk, kcalByDay: new Map(), knownFrom: '2026-12-01', floor });
    expect(w?.rows.find((r) => r.date === '2026-12-08')?.kind).toBe('higher');
  });
});

describe('HIGH_DAY_TEXT (client wording)', () => {
  const lines = Object.values(HIGH_DAY_TEXT);
  it.each(lines)('%s is clean', (t) => {
    expect(findInsightBannedWord(t)).toBeNull();
    expect(findClientForbiddenTopic(t)).toBeNull();
    expect(t.toLowerCase()).not.toMatch(/\b(should|must|missed|because|due to|failed)\b/);
    expect(t.length).toBeLessThanOrEqual(60);
  });
  it('mentions no forbidden topic', () => {
    for (const t of lines) for (const w of CLIENT_FORBIDDEN_TOPICS) expect(t.toLowerCase()).not.toContain(w);
  });
});
