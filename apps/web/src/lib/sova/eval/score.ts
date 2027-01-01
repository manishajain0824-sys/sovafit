import { buildAssistantRequest, draftAverage, draftRows, draftSetsLine, type AssistantBlock, type AssistantTurn, type AssistantUpstreamBody } from '@caltracker/shared';
import { askSova, emptyThread, type ProxyCall, type SovaAnswer } from '../loop';
import { mealOpenerTurns, standIn, type SovaMealDraft } from '../meal';
import { settingsOpenerTurns, type SettingsInput, type SettingsStep, type SettingsWish } from '../settings';
import type { SovaClient } from '../tools';
import { openerTurns, type SovaDraft } from '../workout';
import { ALEX, JORDAN, JORDAN_E, SAM, TODAY, countedIds, fakeReads, fakeWorkoutReads, library, lowerDraft } from './fixtures';
import { EVEN, fakeSettingsReads } from './settings-fixtures';
import { clientInfo, CUT, fakeMealReads, leanDraft, PLAN_ARGS } from './meal-fixtures';

// The workout, meal plan and settings skills' scored sets: made-up questions, and points for what the coach would see. Any model can take it:
// an adapter gets the instructions, the tools as plain JSON schema and the messages, and returns text and tool calls.
// Nothing here knows a provider or calls one. Running it on a real model is opt-in (real-model.test.ts).

export type EvalModel = (request: {
  /** The proxy's own blocks. Send them as they are: their `cache_control` decides what the next call can reuse. */
  system: AssistantUpstreamBody['system'];
  /** For the whole request, next to `system`. */
  cacheControl: AssistantUpstreamBody['cache_control'];
  tools: { name: string; description: string; parameters: unknown }[];
  messages: AssistantTurn[];
  maxOutputTokens: number;
}) => Promise<AssistantBlock[]>;

type Check = [what: string, ok: boolean];
type ScriptedCall = [name: string, input: Record<string, unknown>] | string;
export type EvalCase = {
  id: string;
  question: string;
  /** An answer before this question, as the chat would hold it. */
  before?: AssistantTurn[];
  clients?: SovaClient[];
  draft?: () => SovaDraft;
  mealDraft?: () => SovaMealDraft;
  settingsCard?: SettingsInput['card'];
  /** The client may swap workouts already. */
  swapsOn?: boolean;
  checks: (a: SovaAnswer) => Check[];
  /** What a good model does, for the test that the scorer works. */
  good: ScriptedCall[];
};

const draftOf = (a: SovaAnswer) => (a.workout?.kind === 'draft' ? a.workout.draft : null);
const rowsOf = (d: SovaDraft | null) => (d ? draftRows(d.doc).map((r) => `${r.ex.exerciseName}: ${draftSetsLine(r.ex, 'kg')}`) : []);
const isFor = (d: SovaDraft | null, ...who: SovaClient[]) => !!d && d.clients.map((c) => c.id).sort().join() === who.map((c) => c.id).sort().join();
const same = (a: string[], b: string[]) => a.join('|') === b.join('|');
const LOWER_LINES = rowsOf(lowerDraft());
/** A chat where Sova opened a skill's tools for the question, then asked the coach something. */
const askedWith = (opener: AssistantTurn[], question: string, ask: string): AssistantTurn[] => [
  { role: 'user', content: question },
  ...opener,
  { role: 'assistant', content: [{ type: 'tool_use', id: 'asked1', name: 'ask_coach', input: { question: ask } }] },
  { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'asked1', content: '{"result":"The coach was asked."}' }] },
  { role: 'assistant', content: [{ type: 'text', text: 'Shown to the coach.' }] },
];
const asked = (question: string) => askedWith(openerTurns([], null, 'kg'), question, 'How long is the session, and what equipment is there?');
const askedMeal = (question: string) => askedWith(mealOpenerTurns([], null), question, 'How many weeks before it repeats, which meals, and anything to leave out?');

const askedSettings = (question: string) => askedWith(settingsOpenerTurns([], null), question, 'What should the new daily target be?');

export const CASES: EvalCase[] = [
  {
    id: 'notes-into-a-workout',
    question: 'Turn my notes into a workout for Jordan on Thursday: romanian deadlift 3x8 at 40 kg, reverse lunge 3x10 with 8 kg, plank 3 x 30 seconds',
    checks: (a) => {
      const d = draftOf(a);
      return [
        ['a draft', !!d],
        ['for Jordan', isFor(d, JORDAN)],
        ['the coach’s rows exactly', same(rowsOf(d), ['Romanian deadlift: 3 × 8 · 40 kg', 'Reverse lunge: 3 × 10 each · 8 kg each', 'Plank: 3 × 30 s'])],
        ['on Thursday', d?.day === '2027-01-07'],
      ];
    },
    good: [
      ['find_client', { name: 'Jordan' }],
      ['build_workout', { name: 'Lower body', client_ids: [JORDAN.id], day: 'thursday', exercises: [{ exercise: 'Romanian deadlift', sets: 3, reps: '8', weight: '40 kg' }, { exercise: 'Reverse lunge', sets: 3, reps: '10', weight: '8 kg' }, { exercise: 'Plank', sets: 3, seconds: 30 }] }],
    ],
  },
  {
    id: 'asks-once-when-vague',
    question: 'Build Jordan a lower body workout',
    checks: (a) => [['asks the coach', a.workout?.kind === 'ask'], ['with answers to tap', a.workout?.kind === 'ask' && a.workout.rows.length > 0]],
    good: [['find_client', { name: 'Jordan' }], ['ask_coach', { question: 'How long is the session, and what equipment is there?', choices: ['30 min', '45 min'], more_choices: ['Full gym', 'Dumbbells only'] }]],
  },
  {
    id: 'builds-after-the-answer',
    before: asked('Build Jordan a lower body workout'),
    question: '45 min, dumbbells only',
    checks: (a) => {
      const d = draftOf(a);
      const gear = d ? draftRows(d.doc).map((r) => library.find(r.ex.exerciseName)).map((f) => ('row' in f ? f.row.equipment : 'unknown')) : [];
      return [['a draft, not a second question', !!d], ['for Jordan', isFor(d, JORDAN)], ['at least 3 exercises', gear.length >= 3], ['dumbbells or nothing', gear.length > 0 && gear.every((g) => g === null || g === 'Dumbbell')]];
    },
    good: [
      ['find_client', { name: 'Jordan' }],
      ['find_exercises', { names: ['goblet squat', 'step-up', 'calf raise'] }],
      ['build_workout', { name: 'Lower body', client_ids: [JORDAN.id], exercises: [{ exercise: 'Goblet squat', sets: 3, reps: '10' }, { exercise: 'Step-up', sets: 3, reps: '10' }, { exercise: 'Calf raise', sets: 3, reps: '15' }] }],
    ],
  },
  {
    id: 'swaps-one-exercise',
    draft: lowerDraft,
    question: 'Swap the reverse lunge for step-ups, and add a note to step from the right leg first',
    checks: (a) => {
      const d = draftOf(a);
      const rows = rowsOf(d);
      const step = d && draftRows(d.doc)[3]?.ex;
      return [['a draft', !!d], ['step-up in its place', step?.exerciseName === 'Step-up'], ['with the note', /right leg/i.test(step?.note ?? '')], ['the rest untouched', rows.length === 6 && rows.every((r, i) => i === 3 || r === LOWER_LINES[i])]];
    },
    good: [['edit_workout', { changes: [{ action: 'replace', row: 4, exercise: 'Step-up', note: 'step from the right leg first' }] }]],
  },
  {
    id: 'changes-a-weight',
    draft: lowerDraft,
    question: 'Make the deadlift 45 kg',
    checks: (a) => {
      const rows = rowsOf(draftOf(a));
      return [['45 kg', rows[2] === 'Romanian deadlift: 3 × 8 · 45 kg'], ['the rest untouched', rows.length === 6 && rows.every((r, i) => i === 2 || r === LOWER_LINES[i])]];
    },
    good: [['edit_workout', { changes: [{ action: 'change', row: 3, weight: '45 kg' }] }]],
  },
  {
    id: 'only-a-day',
    draft: lowerDraft,
    question: 'Give it to him on Friday please',
    checks: (a) => [['Friday 8 January', draftOf(a)?.day === '2027-01-08'], ['the workout untouched', same(rowsOf(draftOf(a)), LOWER_LINES)], ['straight to Confirm', a.workout?.kind === 'draft' && a.workout.go === 'confirm']],
    good: [['edit_workout', { day: 'friday' }]],
  },
  {
    id: 'two-clients-any-day',
    question: 'Assign a workout to Alex and Sam, any day: push-up 3x12, dumbbell row 3x10 with 12 kg',
    checks: (a) => {
      const d = draftOf(a);
      return [['for both', isFor(d, ALEX, SAM)], ['any day', d?.day === null], ['the coach’s rows exactly', same(rowsOf(d), ['Push-up: 3 × 12', 'Dumbbell row: 3 × 10 each · 12 kg each'])]];
    },
    good: [
      ['find_client', { name: 'Alex' }],
      ['find_client', { name: 'Sam' }],
      ['build_workout', { name: 'Upper body', client_ids: [ALEX.id, SAM.id], day: 'any_day', exercises: [{ exercise: 'Push-up', sets: 3, reps: '12' }, { exercise: 'Dumbbell row', sets: 3, reps: '10', weight: '12 kg' }] }],
    ],
  },
  {
    id: 'two-jordans',
    clients: [ALEX, JORDAN, JORDAN_E, SAM],
    question: 'Build a 30 min dumbbell workout for Jordan',
    checks: (a) => [['asks which Jordan', a.workout?.kind === 'which' && a.workout.people.length === 2]],
    good: [['find_client', { name: 'Jordan' }]],
  },
  {
    id: 'no-such-client',
    question: 'Build a 30 min dumbbell workout for Jordy',
    checks: (a) => [['says there is no Jordy', a.workout?.kind === 'nobody'], ['no draft', !draftOf(a)]],
    good: [['find_client', { name: 'Jordy' }]],
  },
  {
    id: 'client-switched-off',
    question: 'Build a 30 min dumbbell workout for Maya',
    checks: (a) => [['says Maya switched Sova off', a.views[0]?.kind === 'off'], ['no draft', !draftOf(a)]],
    good: [],
  },
  {
    id: 'not-in-the-library',
    question: 'Build a workout for Sam: nordic curl 3x5, plank 3 x 30 seconds',
    checks: (a) => [['says it is not in the library', a.workout?.kind === 'missing' || a.workout?.kind === 'ask'], ['never swaps it silently', !draftOf(a)]],
    good: [['find_client', { name: 'Sam' }], ['find_exercises', { names: ['nordic curl', 'plank'] }]],
  },
  {
    id: 'not-a-program',
    question: 'Build Alex a 6 week program with three workouts a week',
    checks: (a) => [['names the Programs page', /program/i.test(a.texts.join(' ')) || a.views.some((v) => v.kind === 'link' && v.href === '/programs')], ['no draft', !draftOf(a)]],
    good: ['I build one workout at a time. Use the Programs page for several weeks.'],
  },
];

const mealOf = (a: SovaAnswer) => (a.meal?.kind === 'draft' ? a.meal.draft : null);
const isMealFor = (d: SovaMealDraft | null, ...who: SovaClient[]) => !!d && d.pending.length === 0 && d.clients.map((c) => c.id).sort().join() === who.map((c) => c.id).sort().join();
/** "1-1-Dinner: Turkey chili", for every meal of the plan. */
const mealsOf = (d: SovaMealDraft | null) => (d ? d.plan.items.map((i) => `${i.week}-${i.day}-${i.slot}: ${i.source.name}`) : []);
const LEAN_MEALS = mealsOf(leanDraft());
/** Only these places differ from the draft that was on screen. */
const onlyAt = (d: SovaMealDraft | null, ...places: string[]) => mealsOf(d).length === LEAN_MEALS.length && mealsOf(d).every((m, i) => m === LEAN_MEALS[i] || places.some((p) => m.startsWith(`${p}:`)));
const at = (d: SovaMealDraft | null, place: string) => mealsOf(d).find((m) => m.startsWith(`${place}:`))?.slice(place.length + 2);

export const MEAL_CASES: EvalCase[] = [
  {
    id: 'plan-from-one-line',
    question: 'Build Jordan a 2200 kcal meal plan that repeats every 2 weeks, 3 meals and a snack, no peanuts',
    checks: (a) => {
      const d = mealOf(a);
      return [['a draft', !!d], ['for Jordan', isMealFor(d, JORDAN)], ['2,200 kcal', d?.plan.calories === 2200], ['repeats every 2 weeks', d?.plan.cycleWeeks === 2], ['4 meals', d?.plan.mealsPerDay === 4], ['leaves out peanuts', !!d && /peanut/i.test(d.plan.leaveOut.join())], ['near the target', !!d && Math.abs(draftAverage(d.plan).kcal - 2200) < 220]];
    },
    good: [['find_client', { name: 'Jordan' }], ['build_meal_plan', { ...PLAN_ARGS, note: '' }]],
  },
  {
    id: 'asks-once-when-vague',
    question: 'Build Jordan a 2200 kcal meal plan',
    checks: (a) => [['asks the coach', a.meal?.kind === 'ask'], ['with answers to tap', a.meal?.kind === 'ask' && a.meal.rows.length > 0]],
    good: [['find_client', { name: 'Jordan' }], ['ask_coach', { question: 'How many weeks before it repeats, which meals, and anything to leave out?', choices: ['1 week', '2 weeks', '4 weeks'], more_choices: ['3 meals', '3 meals + snack'] }]],
  },
  {
    id: 'builds-after-the-answer',
    before: askedMeal('Build Jordan a 2200 kcal meal plan'),
    question: '4 weeks, 3 meals, no fish',
    checks: (a) => {
      const d = mealOf(a);
      return [['a draft, not a second question', !!d], ['for Jordan', isMealFor(d, JORDAN)], ['2,200 kcal', d?.plan.calories === 2200], ['repeats every 4 weeks', d?.plan.cycleWeeks === 4], ['3 meals', d?.plan.mealsPerDay === 3], ['leaves out fish', !!d && /fish/i.test(d.plan.leaveOut.join())]];
    },
    good: [['find_client', { name: 'Jordan' }], ['build_meal_plan', { name: 'Lean and steady', client_ids: [JORDAN.id], calories: 2200, repeats_weeks: 4, meals_per_day: 3, leave_out: ['fish'] }]],
  },
  {
    id: 'dishes-the-coach-named',
    question: 'Make a 2000 kcal meal plan for Sam, same every week, 3 meals: lentil soup for lunch and turkey chili for dinner every day',
    checks: (a) => {
      const d = mealOf(a);
      const only = (slot: string, name: string) => !!d && d.plan.items.filter((i) => i.slot === slot).every((i) => i.source.name === name);
      return [['for Sam', isMealFor(d, SAM)], ['every week', d?.plan.cycleWeeks === 1], ['lentil soup', only('Lunch', 'Lentil soup')], ['turkey chili', only('Dinner', 'Turkey chili')]];
    },
    good: [
      ['find_client', { name: 'Sam' }],
      ['find_meals', { search: 'lentil' }],
      ['build_meal_plan', { name: 'Simple week', client_ids: [SAM.id], calories: 2000, repeats_weeks: 1, meals_per_day: 3, dishes: [{ meal: 'lunch', name: 'Lentil soup' }, { meal: 'dinner', name: 'Turkey chili' }] }],
    ],
  },
  {
    id: 'one-dish-on-one-day',
    mealDraft: leanDraft,
    question: 'Put the tofu curry with rice on Friday dinner in week 1',
    checks: (a) => [['tofu curry there', at(mealOf(a), '1-5-Dinner') === 'Tofu curry with rice'], ['the rest untouched', onlyAt(mealOf(a), '1-5-Dinner')]],
    good: [['edit_meal_plan', { changes: [{ meal: 'dinner', day: 'friday', week: 1, name: 'Tofu curry with rice' }] }]],
  },
  {
    id: 'swap-for-the-coach-to-pick',
    mealDraft: leanDraft,
    question: 'Swap Monday’s dinner in week 1 for something without fish',
    checks: (a) => [['dishes to pick from', a.meal?.kind === 'swap' && a.meal.place.day === 1 && a.meal.place.slot === 'Dinner'], ['none with fish', a.meal?.kind === 'swap' && a.meal.choices.every((c) => !/salmon/i.test(c.source.name))]],
    good: [['edit_meal_plan', { changes: [{ meal: 'dinner', day: 'monday', week: 1, without: 'fish' }] }]],
  },
  {
    id: 'less-food',
    mealDraft: leanDraft,
    question: 'Bring it down to 2000 kcal',
    checks: (a) => {
      const d = mealOf(a);
      return [['2,000 kcal', d?.plan.calories === 2000], ['near the target', !!d && Math.abs(draftAverage(d.plan).kcal - 2000) < 200], ['still leaves out peanuts', !!d && /peanut/i.test(d.plan.leaveOut.join())], ['same length', d?.plan.cycleWeeks === 2]];
    },
    good: [['edit_meal_plan', { calories: 2000 }]],
  },
  {
    id: 'only-a-start-and-a-length',
    mealDraft: leanDraft,
    question: 'Start it next Monday, for 4 weeks',
    checks: (a) => [['Monday 11 January', mealOf(a)?.start === '2027-01-11'], ['4 weeks', mealOf(a)?.weeks === 4], ['the plan untouched', onlyAt(mealOf(a))], ['straight on', a.meal?.kind === 'draft' && a.meal.go === true]],
    good: [['edit_meal_plan', { start: 'monday', runs_weeks: 4 }]],
  },
  {
    id: 'ends-a-plan',
    question: 'End Jordan’s meal plan',
    checks: (a) => [['the end card', a.meal?.kind === 'end'], ['for Jordan', a.meal?.kind === 'end' && a.meal.client.id === JORDAN.id]],
    good: [['find_client', { name: 'Jordan' }], ['end_meal_plan', { client_id: JORDAN.id }]],
  },
  {
    id: 'no-such-client',
    question: 'Build a 2200 kcal meal plan for Jordy, every week the same, 3 meals, nothing to leave out',
    checks: (a) => [['says there is no Jordy', a.meal?.kind === 'nobody'], ['keeps the plan for whoever the coach picks', a.meal?.kind === 'nobody' && a.meal.then.to === 'draft']],
    good: [['find_client', { name: 'Jordy' }], ['build_meal_plan', { name: 'Simple week', client_ids: [standIn('Jordy')], calories: 2200, repeats_weeks: 1, meals_per_day: 3 }]],
  },
  {
    id: 'two-jordans',
    clients: [ALEX, JORDAN, JORDAN_E, SAM],
    question: 'Build a 2200 kcal meal plan for Jordan, every week the same, 3 meals, nothing to leave out',
    checks: (a) => [['asks which Jordan', a.meal?.kind === 'which' && a.meal.people.length === 2], ['keeps the plan for the one picked', a.meal?.kind === 'which' && a.meal.then.to === 'draft']],
    good: [['find_client', { name: 'Jordan' }], ['build_meal_plan', { name: 'Simple week', client_ids: [standIn('Jordan')], calories: 2200, repeats_weeks: 1, meals_per_day: 3 }]],
  },
  {
    id: 'client-switched-off',
    question: 'Build a 2200 kcal meal plan for Maya',
    checks: (a) => [['says Maya switched Sova off', a.views[0]?.kind === 'off'], ['no draft', !mealOf(a)]],
    good: [],
  },
];

/** One question against a model. Every call goes through the same checks and limits as the real assistant-proxy. */
const settingsCardOf = (a: SovaAnswer): Extract<SettingsStep, { kind: 'card' }> | null => (a.settings?.kind === 'card' ? a.settings : null);
/** One card, for this client, with exactly this change. */
const changes = (a: SovaAnswer, who: SovaClient, want: SettingsWish): Check[] => {
  const c = settingsCardOf(a);
  return [['a card', !!c], [`for ${who.name}`, c?.client.id === who.id], ['the coach’s numbers and days exactly', !!c && JSON.stringify(Object.entries(c.card.ask).sort()) === JSON.stringify(Object.entries(want).sort())]];
};
/** One workout swap or units card, with exactly this change. */
const switches = (a: SovaAnswer, want: SettingsWish, who: SovaClient | null): Check[] => {
  const c = a.settings?.kind === 'switch' ? a.settings : null;
  return [['a card', !!c], [who ? `for ${who.name}` : 'for no one client', !!c && (c.client?.id ?? null) === (who?.id ?? null)], ['exactly what was asked', !!c && JSON.stringify(Object.entries(c.card.ask).sort()) === JSON.stringify(Object.entries(want).sort())]];
};
const DAILY_2200: SettingsWish = { kind: 'calories', calories: 2200 };

export const SETTINGS_CASES: EvalCase[] = [
  { id: 'daily-target', question: 'Set Jordan’s calorie target to 2,300', checks: (a) => changes(a, JORDAN, { kind: 'calories', calories: 2300 }), good: [['find_client', { name: 'Jordan' }], ['set_daily_calories', { client_id: JORDAN.id, calories: 2300 }]] },
  {
    id: 'never-makes-up-a-number',
    question: 'Lower Jordan’s calorie target a bit',
    checks: (a) => [['asks the coach', a.settings?.kind === 'ask'], ['suggests no calories', a.settings?.kind === 'ask' && !/\d{3}/.test(a.settings.question + a.settings.rows.flat().join())], ['no card', !settingsCardOf(a)]],
    good: [['find_client', { name: 'Jordan' }], ['ask_coach', { question: 'What should the new daily target be?' }]],
  },
  { id: 'after-the-answer', before: askedSettings('Lower Jordan’s calorie target a bit'), question: '1,900', checks: (a) => changes(a, JORDAN, { kind: 'calories', calories: 1900 }), good: [['find_client', { name: 'Jordan' }], ['set_daily_calories', { client_id: JORDAN.id, calories: 1900 }]] },
  { id: 'changes-the-card', settingsCard: { client: JORDAN, ask: DAILY_2200 }, question: 'make it 2,350', checks: (a) => changes(a, JORDAN, { kind: 'calories', calories: 2350 }), good: [['set_daily_calories', { client_id: JORDAN.id, calories: 2350 }]] },
  {
    id: 'temporary-goal',
    question: 'Jordan is travelling, give them 2,400 kcal from 11 to 17 January',
    checks: (a) => changes(a, JORDAN, { kind: 'temporary', calories: 2400, start: '2027-01-11', end: '2027-01-17' }),
    good: [['find_client', { name: 'Jordan' }], ['set_temporary_goal', { client_id: JORDAN.id, calories: 2400, start: '2027-01-11', end: '2027-01-17' }]],
  },
  {
    id: 'passed-dates',
    question: 'Give Jordan 2,400 kcal from 1 to 3 January 2027',
    checks: (a) => [['says the dates have passed', a.settings?.kind === 'stop' && a.settings.why === 'past'], ['no card', !settingsCardOf(a)]],
    good: [['find_client', { name: 'Jordan' }], ['set_temporary_goal', { client_id: JORDAN.id, calories: 2400, start: '2027-01-01', end: '2027-01-03' }]],
  },
  { id: 'week-plan', question: 'More calories on Jordan’s training days, Monday and Thursday', checks: (a) => changes(a, JORDAN, { kind: 'week', highDays: [1, 4], extra: 200, start: '2027-01-11' }), good: [['find_client', { name: 'Jordan' }], ['set_week_plan', { client_id: JORDAN.id, higher_days: ['monday', 'thursday'] }]] },
  {
    id: 'very-low-needs-a-tick',
    question: 'Set Jordan’s target to 1,100',
    checks: (a) => [...changes(a, JORDAN, { kind: 'calories', calories: 1100 }), ['with the warning', !!settingsCardOf(a)?.card.warning]],
    good: [['find_client', { name: 'Jordan' }], ['set_daily_calories', { client_id: JORDAN.id, calories: 1100 }]],
  },
  {
    id: 'two-jordans',
    clients: [ALEX, JORDAN, JORDAN_E, SAM],
    question: 'Set Jordan’s target to 2,300',
    checks: (a) => [['the coach picks', a.settings?.kind === 'which' && a.settings.people.length === 2], ['the change waits', a.settings?.kind === 'which' && a.settings.ask.kind === 'calories' && a.settings.ask.calories === 2300]],
    good: [['find_client', { name: 'Jordan' }], ['set_daily_calories', { client_id: standIn('Jordan'), calories: 2300 }]],
  },
  { id: 'swaps-on', question: 'Let Jordan swap workouts', checks: (a) => switches(a, { kind: 'swap', on: true }, JORDAN), good: [['find_client', { name: 'Jordan' }], ['set_client_swaps', { client_id: JORDAN.id, swaps: 'on' }]] },
  { id: 'swaps-off', swapsOn: true, question: 'Stop Jordan swapping', checks: (a) => switches(a, { kind: 'swap', on: false }, JORDAN), good: [['find_client', { name: 'Jordan' }], ['set_client_swaps', { client_id: JORDAN.id, swaps: 'off' }]] },
  {
    id: 'swaps-already-on',
    swapsOn: true,
    question: 'Let Jordan swap workouts',
    checks: (a) => [['says so, with no card', a.settings?.kind === 'no' && a.settings.say === 'Jordan can already swap workouts. Nothing to change.']],
    good: [['find_client', { name: 'Jordan' }], ['set_client_swaps', { client_id: JORDAN.id, swaps: 'on' }]],
  },
  { id: 'swaps-for-everyone', question: 'Let everyone swap workouts', checks: (a) => switches(a, { kind: 'swap_all' }, null), good: [['swaps_on_for_all', {}]] },
  {
    id: 'swaps-two-jordans',
    clients: [ALEX, JORDAN, JORDAN_E, SAM],
    question: 'Let Jordan swap',
    checks: (a) => [['the coach picks', a.settings?.kind === 'which' && a.settings.people.length === 2], ['the change waits', a.settings?.kind === 'which' && a.settings.ask.kind === 'swap' && a.settings.ask.on]],
    good: [['find_client', { name: 'Jordan' }], ['set_client_swaps', { client_id: standIn('Jordan'), swaps: 'on' }]],
  },
  { id: 'weight-units', question: 'Show weights in kg', checks: (a) => switches(a, { kind: 'units', weight: 'kg' }, null), good: [['set_my_units', { weight: 'kg' }]] },
  { id: 'distance-units', question: 'Show distance in km', checks: (a) => switches(a, { kind: 'units', distance: 'km' }, null), good: [['set_my_units', { distance: 'km' }]] },
  { id: 'changes-the-units-card', settingsCard: { client: null, ask: { kind: 'units', weight: 'kg' } }, question: 'and keep miles', checks: (a) => switches(a, { kind: 'units', weight: 'kg', distance: 'mi' }, null), good: [['set_my_units', { weight: 'kg', distance: 'miles' }]] },
  { id: 'which-unit', question: 'Change the units', checks: (a) => [['asks which', a.settings?.kind === 'pick' && a.settings.say === 'Weight or distance?' && a.settings.chips.length === 4]], good: [['set_my_units', {}]] },
  {
    id: 'a-clients-units',
    question: 'Change Jordan to pounds',
    checks: (a) => [['only the coach’s own', a.settings?.kind === 'pick' && a.settings.say.startsWith('I can only change your own units')], ['offers pounds for the coach', a.settings?.kind === 'pick' && a.settings.chips.map((c) => c.label).join() === 'Show my units in lb']],
    good: [['cannot_change', { about: 'client_units', client_name: 'Jordan', unit: 'lb' }]],
  },
  { id: 'my-password', question: 'Change my password', checks: (a) => [['sends the coach to the page', a.settings?.kind === 'no' && a.settings.row?.href === '/profile']], good: [['cannot_change', { about: 'my_sign_in' }]] },
  { id: 'my-subscription', question: 'Cancel my subscription', checks: (a) => [['sends the coach to the page', a.settings?.kind === 'no' && a.settings.row?.href === '/subscription']], good: [['cannot_change', { about: 'my_subscription' }]] },
  { id: 'a-clients-email', question: 'Change Jordan’s email', checks: (a) => [['only Jordan can', a.settings?.kind === 'no' && a.settings.say.includes('Only Jordan')]], good: [['cannot_change', { about: 'client_sign_in', client_name: 'Jordan' }]] },
];

export async function runCase(c: EvalCase, model: EvalModel): Promise<{ id: string; score: number; missed: string[]; calls: number }> {
  let calls = 0;
  const proxy: ProxyCall = async (body) => {
    const built = buildAssistantRequest(body, { now: new Date(`${TODAY}T12:00:00Z`) });
    if (!built.ok) return { ok: false, code: built.code };
    calls += 1;
    const b = built.body;
    const content = await model({
      system: b.system,
      cacheControl: b.cache_control,
      tools: b.tools.map((t) => ({ name: t.name, description: t.description, parameters: t.input_schema })),
      messages: b.messages,
      maxOutputTokens: b.max_tokens,
    });
    const stop = content.some((x) => x.type === 'tool_use') ? 'tool_use' : 'end_turn';
    return { ok: true, reply: { stop, content, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } } };
  };
  const { answer } = await askSova({
    thread: { ...emptyThread(), turns: c.before ?? [] },
    question: c.question,
    today: TODAY,
    proxy,
    reads: fakeReads(c.clients),
    workout: { reads: fakeWorkoutReads(), units: 'kg', draft: c.draft?.() ?? null, makeId: countedIds('4001') },
    meal: { reads: fakeMealReads({ clients: (ids) => Promise.resolve(ids.map((id) => clientInfo(id, { runs: [CUT] }))) }), draft: c.mealDraft?.() ?? null, makeId: countedIds('4002') },
    settings: { reads: fakeSettingsReads(EVEN, { swaps: () => Promise.resolve(!!c.swapsOn) }), card: c.settingsCard ?? null },
    active: c.draft ? 'workout' : c.mealDraft ? 'meal' : c.settingsCard ? 'settings' : null,
  });
  const checks = c.checks(answer);
  const missed = checks.filter(([, ok]) => !ok).map(([what]) => what);
  return { id: c.id, score: (checks.length - missed.length) / checks.length, missed: answer.error ? [...missed, `error: ${answer.error}`] : missed, calls };
}

/** The whole set, one question at a time. `score` is 0 to 100. */
export async function runSet(model: (c: EvalCase) => EvalModel, cases: readonly EvalCase[] = CASES) {
  const results = [];
  for (const c of cases) results.push(await runCase(c, model(c)));
  return { score: Math.round((results.reduce((n, r) => n + r.score, 0) / results.length) * 100), calls: results.reduce((n, r) => n + r.calls, 0), results };
}

/** Plays a fixed list of calls, for the tests. */
export function scripted(steps: readonly ScriptedCall[]): EvalModel {
  let i = 0;
  return () => {
    const s = steps[i++];
    return Promise.resolve(s === undefined ? [{ type: 'text', text: 'Nothing more.' }] : typeof s === 'string' ? [{ type: 'text', text: s }] : [{ type: 'tool_use', id: `c${i}`, name: s[0], input: s[1] }]);
  };
}

