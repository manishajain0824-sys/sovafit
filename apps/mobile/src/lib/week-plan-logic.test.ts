import { describe, expect, it } from 'vitest';
import { dailyTotals, groupNumber, kcalCard } from '@caltracker/shared';
import { applyFoodOps, logAgainOp } from './food-logic';
import { EMPTY_FEEDBACK, weekPlanSubtitle, EMPTY_PLAN_STATE, feedbackFor, foodDayTarget, foodOffline, foodWeekOf, goalSourceOn, parsePlanCache, trainingSetFor, needsCalendar, stretchTag, weekFeedbackOf, withPlanRead, withTrainingWeek, type PlanState } from './week-plan-logic';

const zig = { effectiveFrom: '2026-12-01', plan: { pattern: 'zigzag' as const, highDays: [5, 6], extra: { protein: 0, carbs: 60, fat: 10 } } };
const hol = { startsOn: '2026-12-09', endsOn: '2027-01-06', label: 'Holiday', targets: { calories: 2600, protein: 150, carbs: null, fat: null }, plan: { pattern: 'linear' as const } };

describe('parsePlanCache', () => {
  it('empty or broken copies are "no plan" (the Food tab as before)', () => {
    expect(parsePlanCache(null)).toEqual(EMPTY_PLAN_STATE);
    expect(parsePlanCache('{')).toEqual(EMPTY_PLAN_STATE);
    expect(parsePlanCache('[]')).toEqual(EMPTY_PLAN_STATE);
  });
  it('a copy saved before temporary calorie weeks still reads', () => {
    expect(parsePlanCache(JSON.stringify({ ...EMPTY_PLAN_STATE, records: [zig], temps: undefined }))).toEqual({ ...EMPTY_PLAN_STATE, records: [zig] });
  });
  it('reads back what was saved, dropping bad parts', () => {
    const s: PlanState = {
      records: [zig],
      temps: [hol],
      minCalories: 1300,
      trainingWeeks: { '2026-12-07': ['2026-12-07', '2026-12-09'] },
      feedback: { switches: [{ effectiveFrom: '2026-12-01', hintsOn: true, positiveOn: false }], direction: 'gain', wording: { praise_day: { title: 'A', body: 'B' } } },
    };
    expect(parsePlanCache(JSON.stringify(s))).toEqual(s);
    const bad = { records: [zig, { effectiveFrom: 'x', plan: {} }, 5], temps: [{ ...hol, endsOn: 'x' }, { ...hol, targets: null }, 7], minCalories: 'a', trainingWeeks: { nope: ['2026-12-07'], '2026-12-07': ['bad', '2026-12-08'] } };
    expect(parsePlanCache(JSON.stringify(bad))).toEqual({ records: [zig], temps: [], minCalories: null, trainingWeeks: { '2026-12-07': ['2026-12-08'] }, feedback: EMPTY_FEEDBACK });
  });
});

describe('training weeks', () => {
  it('unknown week = null (Training / rest keeps the base), known week = its dates', () => {
    const s = withTrainingWeek(EMPTY_PLAN_STATE, '2026-12-07', ['2026-12-07']);
    expect(trainingSetFor(s, '2026-12-09')).toEqual(new Set(['2026-12-07']));
    expect(trainingSetFor(s, '2026-12-14')).toBeNull();
  });
  it('keeps at most 8 weeks', () => {
    let s = EMPTY_PLAN_STATE;
    for (let i = 0; i < 10; i++) s = withTrainingWeek(s, `2026-10-${String(5 + i).padStart(2, '0')}`, []);
    expect(Object.keys(s.trainingWeeks)).toHaveLength(8);
    expect(Object.keys(s.trainingWeeks).sort()[0]).toBe('2026-10-07');
  });
});

// Critical Food journey: logging a meal works the same with a plan on, off, and offline with no saved plan. The meal goes
// through the real queue logic (logAgainOp + applyFoodOps); only the target it is measured against changes.
describe('log a meal with the weekly plan on / off / offline', () => {
  const base = { calories: 2000, protein: 150, carbs: 200, fat: 66 };
  const today = '2026-12-11'; // Fri, a higher day below
  const zigPlan: PlanState = { records: [{ effectiveFrom: '2026-12-01', plan: { pattern: 'zigzag', highDays: [5, 6], extra: { protein: 0, carbs: 60, fat: 10 } } }], temps: [], minCalories: null, trainingWeeks: {}, feedback: EMPTY_FEEDBACK };
  const item = { key: 'k', source: 'own' as const, name: 'Oats', macros: { calories: 420, protein: 15, carbs: 60, fat: 9 }, coachMealId: null, count: 1, lastEatenAt: null, lastEatenOn: null };
  const ids = { opId: 'o1', mealId: 'm1', userId: 'me', workspaceId: 'ws', now: '2026-12-11T08:00:00.000Z' };
  const shown = applyFoodOps([], [logAgainOp(item, ids, today, new Date(2026, 11, 11, 8, 0))]);

  it('the queued meal shows and counts on the day (independent of the plan)', () => {
    expect(shown).toHaveLength(1);
    expect(shown[0].pending).not.toBeNull();
    expect(dailyTotals(shown.map((m) => m.macros)).calories).toBe(420);
  });

  it('plan off: exactly the base targets, the card as before, no week view', () => {
    const t = foodDayTarget(base, EMPTY_PLAN_STATE, today);
    expect(t).toEqual({ targets: base, kind: null, floorApplied: false, highSource: null });
    expect(kcalCard(dailyTotals(shown.map((m) => m.macros)), t.targets, today, today)).toEqual(kcalCard(dailyTotals(shown.map((m) => m.macros)), base, today, today));
    expect(foodWeekOf({ targets: base, plan: EMPTY_PLAN_STATE, history: [], shown, day: today, today, knownFrom: '2026-10-01' })).toBeNull();
  });

  it('offline with no saved plan (broken or empty copy): same as plan off', () => {
    const plan = parsePlanCache(null);
    expect(foodDayTarget(base, plan, today).targets).toBe(base);
    expect(foodDayTarget(null, plan, today).targets).toBeNull();
  });

  it('plan on: the meal counts against the higher day target and in the week', () => {
    const t = foodDayTarget(base, zigPlan, today);
    expect(t.kind).toBe('higher');
    const card = kcalCard(dailyTotals(shown.map((m) => m.macros)), t.targets, today, today);
    expect(card.caption).toBe('kcal left today');
    expect(card.headline).toBe(groupNumber(t.targets!.calories! - 420));
    const week = foodWeekOf({ targets: base, plan: zigPlan, history: [], shown, day: today, today, knownFrom: '2026-10-01' })!;
    const fri = week.rows.find((r) => r.date === today)!;
    expect(fri).toMatchObject({ kind: 'higher', eaten: 420, status: 'today' });
    expect(week.loggedSoFar).toBe(420);
  });

  it('a meal in both history and the shown list counts once', () => {
    const week = foodWeekOf({ targets: base, plan: zigPlan, history: shown, shown, day: today, today, knownFrom: '2026-10-01' })!;
    expect(week.loggedSoFar).toBe(420);
  });

  it('Training / rest with the calendar unknown offline: base targets, no guess', () => {
    const tr: PlanState = { records: [{ effectiveFrom: '2026-12-01', plan: { pattern: 'training_rest', train: { protein: 0, carbs: 40, fat: 0 }, rest: { protein: 0, carbs: -40, fat: 0 } } }], temps: [], minCalories: null, trainingWeeks: {}, feedback: EMPTY_FEEDBACK };
    expect(foodDayTarget(base, tr, today).targets).toBe(base);
    expect(foodDayTarget(base, withTrainingWeek(tr, '2026-12-07', [today]), today).kind).toBe('training');
  });
});

describe('hint and praise cards', () => {
  const withFb = (over: Partial<PlanState['feedback']> = {}): PlanState => ({
    ...EMPTY_PLAN_STATE,
    feedback: { switches: [{ effectiveFrom: '2026-12-01', hintsOn: false, positiveOn: true }], direction: 'lose', wording: {}, ...over },
  });
  const d = (eaten: number | null, target = 2000) => ({ eaten, target });

  it('nothing at all until the coach has saved messages for the client', () => {
    expect(feedbackFor(EMPTY_PLAN_STATE, 'day', [d(2000)], '2026-12-09')).toBeNull();
  });
  it('praise works with hints off; hints need the switch', () => {
    expect(feedbackFor(withFb(), 'day', [d(2040)], '2026-12-09')?.title).toBe('Nailed it today');
    const week = [d(2600), d(2500), d(2700)];
    expect(feedbackFor(withFb(), 'week', week, '2026-12-09')).toBeNull();
    const on = withFb({ switches: [{ effectiveFrom: '2026-12-01', hintsOn: true, positiveOn: true }] });
    expect(feedbackFor(on, 'week', week, '2026-12-09')?.key).toBe('over_lose');
  });
  it('the switches in effect on that day apply (a later change does not rewrite an earlier week)', () => {
    const p = withFb({ switches: [{ effectiveFrom: '2026-12-08', hintsOn: false, positiveOn: false }, { effectiveFrom: '2026-12-01', hintsOn: false, positiveOn: true }] });
    expect(feedbackFor(p, 'day', [d(2000)], '2026-12-05')).not.toBeNull();
    expect(feedbackFor(p, 'day', [d(2000)], '2026-12-09')).toBeNull();
  });
  it('an unknown goal shows praise only', () => {
    const p = withFb({ direction: null, switches: [{ effectiveFrom: '2026-12-01', hintsOn: true, positiveOn: true }] });
    expect(feedbackFor(p, 'week', [d(2000), d(1990)], '2026-12-09')?.key).toBe('praise_week');
    expect(feedbackFor(p, 'week', [d(1000), d(1000)], '2026-12-09')).toBeNull();
  });
  it('the coach wording is used', () => {
    const p = withFb({ wording: { praise_day: { title: 'Great day', body: 'Well done.' } } });
    expect(feedbackFor(p, 'day', [d(2000)], '2026-12-09')).toMatchObject({ title: 'Great day', body: 'Well done.' });
  });
  it('the week card counts past logged days only: today and upcoming days are left out', () => {
    const meals = (day: string, kcal: number) => ({ id: day, eatenOn: day, macros: { calories: kcal, protein: null, carbs: null, fat: null } }) as never;
    const plan: PlanState = { ...withFb(), records: [zig] };
    const args = { targets: { calories: 2000, protein: 150, carbs: 200, fat: 67 } as never, plan, day: '2026-12-09', today: '2026-12-09', knownFrom: '2026-12-01' };
    const empty = foodWeekOf({ ...args, history: [], shown: [] })!;
    const [mon, tue] = [empty.rows[0].target!, empty.rows[1].target!];
    const week = foodWeekOf({ ...args, history: [meals('2026-12-07', mon + 10), meals('2026-12-08', tue - 10)], shown: [meals('2026-12-09', 400)] });
    expect(week).not.toBeNull();
    expect(weekFeedbackOf(plan, week!)?.key).toBe('praise_week');
  });
});

describe("weekPlanSubtitle", () => {
  it("names the pattern and when the plan began, without a stray unit", () => {
    expect(weekPlanSubtitle("Zigzag", "Mon 14 Dec")).toBe("Zigzag plan · since Mon 14 Dec");
    expect(weekPlanSubtitle("Zigzag", null)).toBe("Zigzag plan");
  });
});

describe('a temporary calorie week', () => {
  const base = { calories: 2000, protein: 150, carbs: 200, fat: 67 };
  const plan: PlanState = { ...EMPTY_PLAN_STATE, temps: [hol] };
  it('gives its own number on its days, with or without a weekly plan', () => {
    expect(foodDayTarget(base, plan, '2026-12-08')).toMatchObject({ targets: base });
    expect(foodDayTarget(base, plan, '2026-12-09').targets?.calories).toBe(2600);
    expect(foodDayTarget(base, { ...plan, records: [zig] }, '2027-01-07').stretch).toBeUndefined();
  });
  it('the tag names it and its last day', () => {
    expect(stretchTag(foodDayTarget(base, plan, '2026-12-09').stretch)).toBe('Holiday · until 6 Jan');
    expect(stretchTag({ label: null, endsOn: '2027-01-06' })).toBe('Until 6 Jan');
    expect(stretchTag(foodDayTarget(base, plan, '2026-12-08').stretch)).toBeNull();
  });
  it('asks for the workout dates only when it follows workouts, and draws its week', () => {
    // Higher days need all three grams (a check in the database).
    const zz = { ...hol, targets: { calories: 2600, protein: 150, carbs: 300, fat: 80 }, plan: { pattern: 'zigzag' as const, highDays: [5], extra: { protein: 0, carbs: 60, fat: 0 }, highDaysFrom: 'scheduled' as const } };
    expect([needsCalendar(plan), needsCalendar({ ...plan, temps: [zz] })]).toEqual([false, true]);
    const args = { targets: base, day: '2026-12-16', today: '2026-12-16', knownFrom: '2026-12-01', history: [], shown: [] };
    expect(foodWeekOf({ ...args, plan })).toBeNull();
    const week = foodWeekOf({ ...args, plan: withTrainingWeek({ ...plan, temps: [zz] }, '2026-12-14', ['2026-12-15']) })!;
    expect(week.rows.map((r) => r.kind)).toEqual(['lower', 'higher', 'lower', 'lower', 'lower', 'lower', 'lower']);
  });
});

describe('temporary weeks: who set the goal, and a failed read', () => {
  const targets = { calories: 1900, protein: 150, carbs: 180, fat: 60 };
  const s: PlanState = { ...EMPTY_PLAN_STATE, records: [zig], temps: [hol], minCalories: 1300 };
  it('"Changed by you" never stands under a stretch number', () => {
    const mine = { byClient: true, coachCalories: 1850 };
    expect(goalSourceOn(foodDayTarget(targets, s, '2026-12-10'), mine)).toBeNull();
    expect(goalSourceOn(foodDayTarget(targets, s, '2026-12-08'), mine)).toBe(mine);
  });
  it('each failed read keeps its own copy; an ended stretch goes once the read works', () => {
    expect(withPlanRead(s, { records: [], minCalories: null }, null)).toEqual({ ...s, records: [], minCalories: null });
    expect(withPlanRead(s, null, [])).toEqual({ ...s, temps: [] });
    expect(withPlanRead(s, null, null)).toEqual(s);
  });
  it('the offline mark shows for unread meals or unread temporary weeks', () => {
    expect([foodOffline('ready', false), foodOffline('loading', false)]).toEqual([false, false]);
    expect([foodOffline('ready', true), foodOffline('offline', false), foodOffline('failed', false)]).toEqual([true, true, true]);
  });
});
