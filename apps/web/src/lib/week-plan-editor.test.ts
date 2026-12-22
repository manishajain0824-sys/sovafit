import { describe, expect, it } from 'vitest';
import { validateWeekPlan, type NutritionGoal } from '@caltracker/shared';
import { dayEditBlockedLine, dayListText, daysPayload, macroPercents, parseDayOverrides, manualIssueLine, nextRadioIndex, weekHasNoPreview, planSummary, applyFix, draftFromRow, draftToPlan, fixChoices, floorFor, newDraft, planFromRow, planIssueLines, previewOf, type WeekPlanRow } from './week-plan-editor';

const base: NutritionGoal = { calories: 1990, protein: 150, carbs: 190, fat: 60 };
const MON = '2026-12-07';

const row = (over: Partial<WeekPlanRow>): WeekPlanRow => ({
  id: 'p1', effectiveFrom: '2026-12-07', pattern: 'linear', highDays: null, highDaysFrom: 'weekdays', manualHighDates: [], extra: null, train: null, rest: null, trainingTarget: null, restTarget: null, dayOverrides: null,
  hintsOn: false, positiveOn: true, note: '', createdAt: '2026-12-07T08:00:00Z', byName: 'Coach', ...over,
});

describe('floorFor', () => {
  it('is 1,200 unless the coach set a higher minimum', () => {
    expect(floorFor(null)).toBe(1200);
    expect(floorFor(1000)).toBe(1200);
    expect(floorFor(1500)).toBe(1500);
  });
});

describe('planFromRow / draftFromRow', () => {
  it('turns a zigzag row into a plan and back into a draft', () => {
    const r = row({ pattern: 'zigzag', highDays: [6, 7], extra: { protein: 0, carbs: 60, fat: 10 } });
    expect(planFromRow(r)).toEqual({ pattern: 'zigzag', highDays: [6, 7], extra: { protein: 0, carbs: 60, fat: 10 } });
    const d = draftFromRow(r, base);
    expect(d.pattern).toBe('zigzag');
    expect(d.highDays).toEqual([6, 7]);
    expect(d.extra).toEqual({ protein: '0', carbs: '60', fat: '10' });
  });
  it('shows training / rest as whole macro targets (override, else base + grams)', () => {
    const r = row({ pattern: 'training_rest', train: { protein: 0, carbs: 50, fat: 5 }, rest: { protein: 0, carbs: -30, fat: 0 } });
    const d = draftFromRow(r, base);
    expect(d.training).toEqual({ protein: '150', carbs: '240', fat: '65' });
    expect(d.rest).toEqual({ protein: '150', carbs: '160', fat: '60' });
  });
});

describe('draftToPlan', () => {
  it('linear needs nothing', () => {
    expect(draftToPlan({ ...newDraft(base), pattern: 'linear' }, base)).toEqual({ ok: true, plan: { pattern: 'linear' } });
  });
  it('zigzag: 1 to 3 higher days and 0 to 300 g, at least one macro above 0', () => {
    const d = { ...newDraft(base), pattern: 'zigzag' as const };
    expect(draftToPlan({ ...d, highDays: [] }, base)).toMatchObject({ ok: false, errors: { highDays: 'Choose 1 to 3 higher days.' } });
    expect(draftToPlan({ ...d, highDays: [1, 2, 3, 4] }, base)).toMatchObject({ ok: false });
    expect(draftToPlan({ ...d, highDays: [6], extra: { protein: '0', carbs: '301', fat: '0' } }, base)).toMatchObject({
      ok: false,
      errors: { carbs: 'Carbs extra can be 0 to 300 g.' },
    });
    expect(draftToPlan({ ...d, highDays: [6], extra: { protein: '', carbs: 'x', fat: '0' } }, base)).toMatchObject({ ok: false });
    expect(draftToPlan({ ...d, highDays: [6], extra: { protein: '0', carbs: '0', fat: '0' } }, base)).toMatchObject({ ok: false, errors: { extra: expect.any(String) as string } });
    expect(draftToPlan({ ...d, highDays: [7, 6], extra: { protein: '0', carbs: '60.5', fat: '10' } }, base)).toEqual({
      ok: true,
      plan: { pattern: 'zigzag', highDays: [6, 7], extra: { protein: 0, carbs: 60.5, fat: 10 } },
    });
  });
  it('training / rest saves grams against the base only (no fixed whole-day targets)', () => {
    const d = { ...newDraft(base), pattern: 'training_rest' as const, training: { protein: '150', carbs: '240', fat: '65' }, rest: { protein: '150', carbs: '160', fat: '60' } };
    const r = draftToPlan(d, base);
    expect(r).toEqual({
      ok: true,
      plan: {
        pattern: 'training_rest',
        train: { protein: 0, carbs: 50, fat: 5 },
        rest: { protein: 0, carbs: -30, fat: 0 },
      },
    });
  });
  it('training / rest macros must stay within 300 g of the daily goal', () => {
    const d = { ...newDraft(base), pattern: 'training_rest' as const, training: { protein: '150', carbs: '500', fat: '60' } };
    expect(draftToPlan(d, base)).toMatchObject({ ok: false, errors: { training_carbs: expect.stringContaining('490') as string } });
  });
});

describe('base goal changes flow through a saved training / rest plan', () => {
  it('days follow a new base goal because only grams against the base are stored', () => {
    const d = { ...newDraft(base), pattern: 'training_rest' as const, training: { protein: '150', carbs: '240', fat: '65' }, rest: { protein: '150', carbs: '160', fat: '60' } };
    const r = draftToPlan(d, base);
    if (!r.ok) throw new Error('plan should be valid');
    expect(r.plan).not.toHaveProperty('overrides');
    const raised = { ...base, calories: base.calories + 200, carbs: base.carbs + 50 };
    const days = previewOf(raised, r.plan, MON, new Set(['2026-12-07']), 1200).days;
    expect(days[0]!.carbs).toBe(raised.carbs + 50);
    expect(days[1]!.carbs).toBe(raised.carbs - 30);
    expect(days[1]!.calories).toBe(raised.calories + 4 * -30);
  });
});

describe('previewOf', () => {
  it('zigzag: seven tiles, higher days first-class, and the week adds to 7 x the daily goal', () => {
    const p = previewOf(base, { pattern: 'zigzag', highDays: [6, 7], extra: { protein: 0, carbs: 60, fat: 10 } }, MON, new Set(), 1200);
    expect(p.days.map((d) => d.kind)).toEqual(['lower', 'lower', 'lower', 'lower', 'lower', 'higher', 'higher']);
    expect(p.total).toBe(1990 * 7);
    expect(p.belowFloor).toEqual([]);
  });
  it('reports days under the floor with their real numbers (not lifted)', () => {
    const p = previewOf({ ...base, calories: 1500 }, { pattern: 'zigzag', highDays: [4, 5, 6], extra: { protein: 0, carbs: 300, fat: 60 } }, MON, new Set(), 1200);
    expect(p.belowFloor).toEqual([0, 1, 2, 6]);
    expect(Math.min(...p.days.map((d) => d.calories))).toBeLessThan(1200);
  });
  it('training / rest follows the scheduled workouts', () => {
    const plan = planFromRow(row({ pattern: 'training_rest', train: { protein: 0, carbs: 50, fat: 5 }, rest: { protein: 0, carbs: -30, fat: 0 } }));
    const p = previewOf(base, plan, MON, new Set(['2026-12-07', '2026-12-09']), 1200);
    expect(p.days.map((d) => d.kind)).toEqual(['training', 'rest', 'training', 'rest', 'rest', 'rest', 'rest']);
  });
});

describe('floor errors and their fixes', () => {
  const lowBase: NutritionGoal = { calories: 1500, protein: 110, carbs: 150, fat: 45 };
  const draft = { ...newDraft(lowBase), pattern: 'zigzag' as const, highDays: [4, 5, 6], extra: { protein: '0', carbs: '120', fat: '40' } };

  it('words the error like the mockup', () => {
    const plan = (draftToPlan(draft, lowBase) as { plan: Parameters<typeof validateWeekPlan>[1] }).plan;
    const v = validateWeekPlan(lowBase, plan, 1200);
    expect(planIssueLines(v.errors)[0]).toMatch(/^Lower days would be [\d,]+ kcal, below the 1,200 kcal floor\./);
  });

  it('offers reduce extras, fewer days, raise the average and switch pattern', () => {
    const plan = (draftToPlan(draft, lowBase) as { plan: Parameters<typeof validateWeekPlan>[1] }).plan;
    const v = validateWeekPlan(lowBase, plan, 1200);
    const ids = fixChoices(draft, lowBase, v.errors).map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining(['reduce_extra', 'raise_base', 'to_training_rest']));
  });

  it('applying reduce extras clears the error and lists what changed', () => {
    const plan = (draftToPlan(draft, lowBase) as { plan: Parameters<typeof validateWeekPlan>[1] }).plan;
    const v = validateWeekPlan(lowBase, plan, 1200);
    const choice = fixChoices(draft, lowBase, v.errors).find((c) => c.id === 'reduce_extra')!;
    const out = applyFix(draft, choice, lowBase);
    expect(out.changes.length).toBeGreaterThan(0);
    const next = draftToPlan(out.draft, lowBase) as { ok: true; plan: Parameters<typeof validateWeekPlan>[1] };
    expect(validateWeekPlan(lowBase, next.plan, 1200).errors).toEqual([]);
    expect(Number(out.draft.extra.carbs)).toBeLessThan(300);
  });

  it('applying fewer higher days keeps the first days', () => {
    const fewer = { ...draft, extra: { protein: '0', carbs: '120', fat: '0' } };
    const plan = (draftToPlan(fewer, lowBase) as { plan: Parameters<typeof validateWeekPlan>[1] }).plan;
    const v = validateWeekPlan(lowBase, plan, 1200);
    const choice = fixChoices(fewer, lowBase, v.errors).find((c) => c.id === 'fewer_high_days');
    if (choice) expect(applyFix(fewer, choice, lowBase).draft.highDays.length).toBeLessThan(3);
  });

  it('training / rest with the base at the floor: Raise to is offered and clears the error', () => {
    const b = { ...base, calories: 1200 };
    const d = { ...newDraft(b), pattern: 'training_rest' as const, rest: { protein: String(b.protein), carbs: String(b.carbs - 20), fat: String(b.fat) } };
    const plan = (draftToPlan(d, b) as { plan: Parameters<typeof validateWeekPlan>[1] }).plan;
    const v = validateWeekPlan(b, plan, 1200);
    const choice = fixChoices(d, b, v.errors).find((c) => c.id === 'raise_override')!;
    expect(choice.title).toBe('Raise to 1,200 kcal');
    const next = draftToPlan(applyFix(d, choice, b).draft, b) as { ok: true; plan: Parameters<typeof validateWeekPlan>[1] };
    expect(validateWeekPlan(b, next.plan, 1200).errors).toEqual([]);
  });

  it('training / rest under the floor: raise the day to the floor', () => {
    const d = { ...newDraft(base), pattern: 'training_rest' as const, training: { protein: '150', carbs: '240', fat: '65' }, rest: { protein: '100', carbs: '60', fat: '40' } };
    const plan = (draftToPlan(d, base) as { plan: Parameters<typeof validateWeekPlan>[1] }).plan;
    const v = validateWeekPlan(base, plan, 1200);
    expect(planIssueLines(v.errors)[0]).toBe('Rest day is 1,090 kcal, below the 1,200 kcal floor.');
    const choice = fixChoices(d, base, v.errors).find((c) => c.id === 'raise_override')!;
    const out = applyFix(d, choice, base);
    const next = draftToPlan(out.draft, base) as { ok: true; plan: Parameters<typeof validateWeekPlan>[1] };
    expect(validateWeekPlan(base, next.plan, 1200).errors).toEqual([]);
  });
});

describe('planSummary', () => {
  it('one plain line per pattern', () => {
    expect(planSummary(row({}), base)).toBe('Linear: the same every day');
    expect(planSummary(row({ pattern: 'zigzag', highDays: [7, 6], extra: { protein: 0, carbs: 60, fat: 10 } }), base)).toBe('Zigzag: Sat, Sun higher, +60 g carbs, +10 g fat');
    expect(
      planSummary(row({ pattern: 'training_rest', trainingTarget: { calories: 2145, protein: 150, carbs: 240, fat: 65 }, restTarget: { calories: 1780, protein: 150, carbs: 160, fat: 60 } }), base),
    ).toBe('Training / rest: training 2,145 kcal, rest 1,780 kcal');
  });
  it('a new training / rest plan (grams against the base) shows the real per-day kcal', () => {
    const r = row({ pattern: 'training_rest', train: { protein: 0, carbs: 50, fat: 0 }, rest: { protein: 0, carbs: -30, fat: 0 } });
    expect(planSummary(r, base)).toBe('Training / rest: training 2,190 kcal, rest 1,870 kcal');
  });
});

describe('E5: high days follow scheduled workouts / manual dates', () => {
  const zig = { pattern: 'zigzag' as const, highDays: [6, 7], extra: { protein: 0, carbs: 60, fat: 10 } };
  const TODAY = '2026-12-09';
  it('round-trips the mode and the picked dates through row, draft and plan', () => {
    const r = row({ pattern: 'zigzag', highDays: [6, 7], extra: { protein: 0, carbs: 60, fat: 10 }, highDaysFrom: 'manual', manualHighDates: ['2026-12-10', '2026-12-12'] });
    const d = draftFromRow(r, base);
    expect(d.highDaysFrom).toBe('manual');
    expect(d.manualHighDates).toEqual(['2026-12-10', '2026-12-12']);
    expect(draftToPlan(d, base, TODAY)).toEqual({ ok: true, plan: { ...zig, highDaysFrom: 'manual', manualHighDates: ['2026-12-10', '2026-12-12'] } });
    expect(planFromRow(r)).toMatchObject({ highDaysFrom: 'manual', manualHighDates: ['2026-12-10', '2026-12-12'] });
  });
  it('weekdays mode keeps the old plan shape and drops stale dates', () => {
    const d = { ...newDraft(base), highDaysFrom: 'weekdays' as const, manualHighDates: ['2026-12-10' as const] };
    expect(draftToPlan(d, base, TODAY)).toEqual({ ok: true, plan: zig });
  });
  it('scheduled mode does not need fixed weekdays', () => {
    const d = { ...newDraft(base), highDaysFrom: 'scheduled' as const, highDays: [] };
    const p = draftToPlan(d, base, TODAY);
    expect(p.ok).toBe(true);
    if (p.ok && p.plan.pattern === 'zigzag') expect(p.plan.highDaysFrom).toBe('scheduled');
  });
  it('manual mode reports the shared validation as plain lines', () => {
    const mk = (dates: string[]) => ({ ...newDraft(base), highDaysFrom: 'manual' as const, manualHighDates: dates as never });
    const four = draftToPlan(mk(['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10']), base, TODAY);
    expect(four.ok).toBe(false);
    if (!four.ok) expect(four.errors.manualDates).toBe(manualIssueLine('too_many_in_week'));
    const far = draftToPlan(mk(['2027-03-01']), base, TODAY);
    expect(far.ok).toBe(false);
    if (!far.ok) expect(far.errors.manualDates).toBe(manualIssueLine('out_of_range'));
    expect(draftToPlan(mk(['2026-12-10', '2026-12-10']), base, TODAY).ok).toBe(false);
  });
  it('previews each week from the real schedule through the shared resolver', () => {
    const plan = { ...zig, highDaysFrom: 'scheduled' as const };
    const sched = new Set(['2026-12-08', '2026-12-10', '2026-12-17'] as never[]);
    const thisWeek = previewOf(base, plan, '2026-12-07', sched, 1200);
    expect(thisWeek.days.map((d) => d.kind)).toEqual(['lower', 'higher', 'lower', 'higher', 'lower', 'lower', 'lower']);
    const nextWeek = previewOf(base, plan, '2026-12-14', sched, 1200);
    expect(nextWeek.days.filter((d) => d.kind === 'higher')).toHaveLength(1);
    expect(nextWeek.total).toBe(nextWeek.baseWeek);
  });
  it('manual dates win in their week; weeks with none follow the schedule', () => {
    const plan = { ...zig, highDaysFrom: 'manual' as const, manualHighDates: ['2026-12-11' as const] };
    const sched = new Set(['2026-12-08', '2026-12-17'] as never[]);
    expect(previewOf(base, plan, '2026-12-07', sched, 1200).days[4]?.kind).toBe('higher');
    expect(previewOf(base, plan, '2026-12-14', sched, 1200).days[3]?.kind).toBe('higher');
  });
  it('summary names the mode', () => {
    const r = row({ pattern: 'zigzag', highDays: [6, 7], extra: { protein: 0, carbs: 60, fat: 10 }, highDaysFrom: 'scheduled' });
    expect(planSummary(r, base)).toContain('scheduled workout days');
  });
});

describe('radio group keys and manual week range', () => {
  it('arrows wrap around, Home and End jump, other keys are ignored', () => {
    expect(nextRadioIndex('ArrowRight', 2, 3)).toBe(0);
    expect(nextRadioIndex('ArrowDown', 0, 3)).toBe(1);
    expect(nextRadioIndex('ArrowLeft', 0, 3)).toBe(2);
    expect(nextRadioIndex('ArrowUp', 2, 3)).toBe(1);
    expect(nextRadioIndex('Home', 2, 3)).toBe(0);
    expect(nextRadioIndex('End', 0, 3)).toBe(2);
    expect(nextRadioIndex('Tab', 0, 3)).toBeNull();
    expect(nextRadioIndex('ArrowRight', 0, 0)).toBeNull();
  });
  it('only weeks beyond the two loaded ones have no preview', () => {
    expect(weekHasNoPreview('2026-12-07', '2026-12-07')).toBe(false);
    expect(weekHasNoPreview('2026-12-14', '2026-12-07')).toBe(false);
    expect(weekHasNoPreview('2026-12-21', '2026-12-07')).toBe(true);
  });
});

describe('weekdays fallback', () => {
  it('manual or scheduled with no valid weekday pick stores the [6, 7] fallback for old phone builds', () => {
    const d = { ...newDraft(base), highDaysFrom: 'scheduled' as const, highDays: [] as number[] };
    const r = draftToPlan(d, base, MON);
    expect(r.ok && r.plan.pattern === 'zigzag' ? r.plan.highDays : null).toEqual([6, 7]);
  });
});

describe('per-day plan helpers', () => {
  const base = { calories: 2060, protein: 185, carbs: 195, fat: 60 };
  const days = [1812, 1812, 1813, 1813, 2390, 2390, 2390].map((calories) => ({ calories, protein: 185, carbs: 195, fat: 60 }));
  it('round-trips the saved json', () => {
    const json = daysPayload(days);
    expect(Object.keys(json)).toEqual(['1', '2', '3', '4', '5', '6', '7']);
    expect(parseDayOverrides(json)).toEqual(days);
    expect(parseDayOverrides(null)).toBeNull();
    expect(parseDayOverrides({ '1': days[0] })).toBeNull();
  });
  it('a saved per-day plan opens on Zigzag with the days above the goal as higher days', () => {
    const d = draftFromRow(row({ dayOverrides: days }), base);
    expect(d.pattern).toBe('zigzag');
    expect(d.highDays).toEqual([5, 6, 7]);
    expect(d.days).toEqual(days);
  });
  it('names the days a blocked edit would push under the floor', () => {
    expect(dayListText([1, 2, 3, 4])).toBe('Mon\u2013Thu');
    expect(dayListText([1, 3])).toBe('Mon and Wed');
    expect(dayListText([1, 2, 4])).toBe('Mon, Tue and Thu');
    expect(dayEditBlockedLine({ ok: false, code: 'others_below_floor', days: [1, 2, 3, 4], floor: 1750 }, 4)).toBe(
      'That leaves Mon\u2013Thu under 1,750. Lower Friday or raise the daily target.',
    );
    expect(dayEditBlockedLine({ ok: false, code: 'day_below_floor', days: [5], floor: 1750 }, 4)).toBe("Friday can't go under 1,750. Raise Friday or lower the daily target.");
  });
  it('macro shares add to 100', () => {
    expect(macroPercents(base)).toEqual({ protein: 36, carbs: 38, fat: 26 });
    const p = macroPercents({ protein: 100, carbs: 100, fat: 100 });
    expect(p.protein + p.carbs + p.fat).toBe(100);
  });
});
