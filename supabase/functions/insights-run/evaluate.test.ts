import { assert, assertEquals } from '@std/assert';
import { addDays } from '@caltracker/shared';
import { draftFor, draftWeekStart, evaluateClient, logVolume, type ClientInputs, type ClientMeta } from './evaluate.ts';

// The rules themselves are tested in packages/shared/test/insights; this proves the glue: which rules run, the days
// they see, the dedupe keys and the wording (coach-only, no cause).

const TODAY = '2026-12-17'; // a Thursday
const meta = (rules: ClientMeta['rules']): ClientMeta => ({ client_id: 'c1', first_name: 'Ana', zone: 'Europe/London', today: TODAY, joined: '2026-06-01', rules });
const empty: ClientInputs = {
  client_id: 'c1', scheduled: [], logs: [], meals: [], first_meal: null, target: null, week_plans: [], goal: null,
  weights: [], sleep: [], last_scan: null, prs: [], open_insights: 0,
};
const days = (from: string, n: number) => Array.from({ length: n }, (_, i) => addDays(from, i));
const TARGET = { calories: 2200, protein: 150, carbs: 250, fat: 70, min_calories: null };

Deno.test('logVolume uses the one volume rule: weight x reps, assisted counts nothing', () => {
  assertEquals(logVolume([['Bench press', 'weight_reps', false, 60, 10], ['Bench press', 'weight_reps', false, 60, 8]]), 1080);
  assertEquals(logVolume([['Assisted pull-up', 'weight_reps', false, 20, 10]]), 0);
});

Deno.test('rules that are off never run', () => {
  const input = { ...empty, target: TARGET, meals: days('2026-12-10', 7).map((d) => ({ d, kcal: 1500, p: 60 })), first_meal: '2026-01-01' };
  assertEquals(evaluateClient(meta({}), input), []);
  assertEquals(evaluateClient(meta({ protein_under: { pct: 80, days: 4 } }), input).map((i) => i.rule_key), ['protein_under']);
});

Deno.test('protein under target: last 7 complete days, one rolling key, coach wording', () => {
  const input = { ...empty, target: TARGET, meals: days('2026-12-10', 7).map((d, i) => ({ d, kcal: 2000, p: i < 5 ? 90 : 140 })) };
  const [item] = evaluateClient(meta({ protein_under: { pct: 80, days: 4 } }), input);
  assert(item);
  assertEquals([item.period_key, item.period_start, item.period_end, item.severity, item.sufficiency], ['current', '2026-12-10', '2026-12-16', 5, 'enough']);
  assertEquals(item.summary, 'Protein was under 80% of target on 5 of the last 7 logged days.');
  // Today is not complete: a low today does not count.
  const withToday = { ...input, meals: [...input.meals, { d: TODAY, kcal: 100, p: 1 }] };
  assertEquals(evaluateClient(meta({ protein_under: {} }), withToday)[0]?.severity, 5);
});

Deno.test('a temporary calorie week: its days count against its own goal, and a database without it still works', () => {
  const temp = { starts_on: '2026-12-10', ends_on: '2026-12-16', calories: 1100, protein_g: 80, carbs_g: 100, fat_g: 40, pattern: 'linear', high_days: null,
    high_days_from: 'weekdays', extra_protein_g: null, extra_carbs_g: null, extra_fat_g: null };
  const input = { ...empty, target: TARGET, meals: days('2026-12-10', 7).map((d) => ({ d, kcal: 1100, p: 80 })) };
  assertEquals(evaluateClient(meta({ protein_under: {} }), input).map((i) => i.rule_key), ['protein_under']);
  assertEquals(evaluateClient(meta({ protein_under: {} }), { ...input, temp_goals: [temp] }), []);
  // It ended after the first day: the other six count against the normal goal again.
  assertEquals(evaluateClient(meta({ protein_under: {} }), { ...input, temp_goals: [{ ...temp, ends_on: '2026-12-10' }] })[0]?.severity, 6);
});

Deno.test('not enough logged days: no insight', () => {
  const input = { ...empty, target: TARGET, meals: days('2026-12-14', 3).map((d) => ({ d, kcal: 1000, p: 20 })) };
  assertEquals(evaluateClient(meta({ protein_under: {} }), input), []);
});

Deno.test('same-weekday misses: keyed by weekday, dates as evidence', () => {
  // Mondays missed 4 of 5, Wednesdays all done.
  const mondays = ['2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14'];
  const weds = ['2026-11-11', '2026-11-18', '2026-11-25', '2026-12-02', '2026-12-09', '2026-12-16'];
  const scheduled = [
    ...mondays.map((d, i) => ({ d, src: null, name: 'Upper A', done: i < 2 })),
    ...weds.map((d) => ({ d, src: null, name: 'Lower A', done: true })),
  ];
  const [item] = evaluateClient(meta({ weekday_misses: { misses: 4, window: 5 } }), { ...empty, scheduled });
  assert(item);
  assertEquals([item.rule_key, item.period_key, item.period_start, item.period_end, item.severity], ['weekday_misses', 'weekday:1', '2026-11-16', '2026-12-14', 4]);
  assert(item.summary.startsWith('Monday sessions: 4 of the last 5 were not completed'));
  assert(!/because|caused|due to/i.test(item.summary));
});

Deno.test('harder at the same load: per planned workout, recent only', () => {
  const sets: ClientInputs['logs'][number]['sets'] = [['Squat', 'weight_reps', false, 100, 10]];
  const feels = [2, 2, 2, 4, 5];
  const logs = ['2026-11-19', '2026-11-26', '2026-12-03', '2026-12-10', '2026-12-15'].map((d, i) => ({ id: `l${i}`, d, feel: feels[i] ?? null, src: 'pw1', name: 'Legs', sets }));
  const [item] = evaluateClient(meta({ harder_same_load: { steps: 2, sessions: 2 } }), { ...empty, logs });
  assert(item);
  assertEquals([item.period_key, item.severity, item.period_start, item.period_end], ['workout:pw1', 5, '2026-12-10', '2026-12-15']);
  assertEquals(item.summary, 'Felt Max twice at the same load (1,000 kg total) in Legs. Their usual for this workout is OK.');
  // Last session more than 7 days ago: nothing.
  const old = logs.map((l) => ({ ...l, d: addDays(l.d, -10) }));
  assertEquals(evaluateClient(meta({ harder_same_load: {} }), { ...empty, logs: old }), []);
});

Deno.test('logging dropped and weight not-enough note', () => {
  const meals = [...days('2026-11-19', 21).map((d) => ({ d, kcal: 2000, p: 100 })), { d: '2026-12-12', kcal: 1800, p: 90 }];
  const items = evaluateClient(meta({ logging_dropped: {}, weight_vs_plan: { share_pct: 25 } }), {
    ...empty, meals, first_meal: '2026-10-01', goal: { direction: 'lose', rate_lb_week: 1 }, weights: [{ d: '2026-12-01', kg: 80 }],
  });
  assertEquals(items.map((i) => [i.rule_key, i.sufficiency]), [['logging_dropped', 'enough'], ['weight_vs_plan', 'not_enough']]);
  assertEquals(items[0]?.summary, 'Food logged on 1 of the last 7 days, after 7 of 7 in each of the 3 weeks before.');
  assert(items[1]?.summary.startsWith('Not enough data yet: 1 weigh-ins'));
});

Deno.test('weight vs plan: skipped once planned temporary weeks fill a quarter of the 21 days', () => {
  // today 2026-12-17 in meta(): the rule reads 26 Nov to 16 Dec.
  const span = days(addDays(meta({}).today, -21), 21);
  const flat = { ...empty, meals: span.map((d) => ({ d, kcal: 2000, p: 100 })), goal: { direction: 'lose' as const, rate_lb_week: 1 }, weights: span.filter((_, i) => i % 3 === 0 || i === 20).map((d) => ({ d, kg: 80 })) };
  const run = (temp_goals?: ClientInputs['temp_goals']) => evaluateClient(meta({ weight_vs_plan: { share_pct: 25 } }), { ...flat, temp_goals }).map((i) => [i.rule_key, i.sufficiency]);
  const holiday = (from: string, to: string) => ({ starts_on: from, ends_on: to, calories: 2600, protein_g: null, carbs_g: null, fat_g: null, pattern: 'linear', high_days: null,
    high_days_from: 'weekdays', extra_protein_g: null, extra_carbs_g: null, extra_fat_g: null });
  const at = (i: number) => span[i] as string;
  const raised = [['weight_vs_plan', 'enough']];
  assertEquals(run(), raised);
  assertEquals(run([holiday(at(5), at(9))]), raised); // 5 days
  assertEquals(run([holiday(at(5), at(10))]), []); // 6 days
  assertEquals(run([holiday(at(0), at(2)), holiday(at(18), at(20))]), []); // 3 + 3
  assertEquals(run([holiday(addDays(at(0), -20), at(4))]), raised); // only the 5 days inside count
});

Deno.test('new scan: keyed by scan date, only when recent', () => {
  assertEquals(evaluateClient(meta({ new_scan: {} }), { ...empty, last_scan: '2026-12-16' })[0]?.period_key, 'scan:2026-12-16');
  assertEquals(evaluateClient(meta({ new_scan: {} }), { ...empty, last_scan: '2026-12-01' }), []);
});

Deno.test('lower output with lower logged intake: last complete ISO week', () => {
  const sets: ClientInputs['logs'][number]['sets'] = [['Squat', 'weight_reps', false, 100, 10]];
  const logs = [
    ...['2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30'].flatMap((w, k) => [0, 2, 4].map((o) => ({ id: `b${k}${o}`, d: addDays(w, o), feel: 3, src: null, name: 'X', sets }))),
    { id: 'cur', d: '2026-12-09', feel: 3, src: null, name: 'X', sets },
  ];
  const meals = days('2026-12-07', 7).map((d) => ({ d, kcal: 1500, p: 100 }));
  const [item] = evaluateClient(meta({ lower_output_intake: {} }), { ...empty, logs, meals, target: TARGET });
  assert(item);
  assertEquals([item.period_key, item.period_start, item.period_end], ['week:2026-12-07', '2026-12-07', '2026-12-13']);
  assertEquals(item.summary, 'These happened in the same week: training at 33% of their 4-week baseline, and logged intake at 68% of target on 7 logged days.');
  // The coach planned that low week: eating it is not a lower intake.
  const planned = { starts_on: '2026-12-07', ends_on: '2026-12-13', calories: 1500, protein_g: 100, carbs_g: null, fat_g: null, pattern: 'linear', high_days: null,
    high_days_from: 'weekdays', extra_protein_g: null, extra_carbs_g: null, extra_fat_g: null };
  assertEquals(evaluateClient(meta({ lower_output_intake: {} }), { ...empty, logs, meals, target: TARGET, temp_goals: [planned] }), []);
});

Deno.test('weekly draft: the week Monday to Sunday, client message without health topics', () => {
  assertEquals(draftWeekStart('2026-12-20'), '2026-12-14');
  const logs = [{ id: 'a', d: '2026-12-15', feel: 4, src: null, name: 'X', sets: [] }, { id: 'b', d: '2026-12-08', feel: 2, src: null, name: 'X', sets: [] }];
  const d = draftFor(meta({ checkin_draft: {} }), { ...empty, logs, target: TARGET, weights: [{ d: '2026-12-12', kg: 80 }, { d: '2026-12-19', kg: 79.5 }] }, '2026-12-14');
  assertEquals([d.week_start, d.summary.sessionsDone, d.summary.avgFeel, d.summary.weightChangeKg], ['2026-12-14', 1, 4, -0.5]);
  assertEquals(d.message, 'Hi Ana, thanks for this week: 1 session done. How are you feeling about next week?');
  assert(!/weight|kg|kcal|missed/i.test(d.message));
});
