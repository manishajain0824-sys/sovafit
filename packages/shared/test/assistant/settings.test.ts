import { describe, expect, it } from 'vitest';
import {
  ASSISTANT_SETTINGS_PROMPT,
  ASSISTANT_TOOLS,
  CannotChangeArgs,
  SetCaloriesArgs,
  SetTemporaryGoalArgs,
  SetWeekPlanArgs,
  assistantToolDefinitions,
  buildAssistantRequest,
  numberSaid,
  settingsCard,
  settingsDates,
  settingsWeekStart,
  wantsMealPlan,
  wantsSettings,
  wantsWorkout,
  type SettingsAsk,
  type SettingsFacts,
} from '../../src/index';

const ID = '11111111-1111-4111-8111-111111111111';
const FRIDAY = '2027-01-01';
const facts = (over: Partial<SettingsFacts> = {}): SettingsFacts => ({
  today: FRIDAY,
  target: { calories: 2200, protein: 150, carbs: 240, fat: 70 },
  minCalories: null,
  plans: [],
  temps: [],
  trainingDays: [],
  meal: null,
  mark: 'm1',
  ...over,
});
const zigzag = { effectiveFrom: '2026-12-07', plan: { pattern: 'zigzag' as const, highDays: [1], extra: { protein: 0, carbs: 60, fat: 0 } } };
const temp = (startsOn: string, endsOn: string, calories = 2400) => ({ startsOn, endsOn, label: null, targets: { calories, protein: 150, carbs: 240, fat: 70 }, plan: { pattern: 'linear' as const } });
const card = (ask: SettingsAsk, f = facts()) => {
  const r = settingsCard(ask, f, 'Jordan Park');
  if (!r.ok) throw new Error(r.why);
  return r.card;
};
const why = (ask: SettingsAsk, f = facts()) => {
  const r = settingsCard(ask, f, 'Jordan Park');
  return r.ok ? null : r;
};

describe('settings arguments', () => {
  it('reads what a small model sends and refuses the rest', () => {
    expect(SetCaloriesArgs.parse({ client_id: ID.toUpperCase(), calories: '2,200' })).toEqual({ client_id: ID, calories: 2200 });
    expect(SetCaloriesArgs.safeParse({ client_id: ID, calories: 200 }).success).toBe(false);
    expect(SetCaloriesArgs.safeParse({ client_id: ID, calories: 2200, min_calories: 0 }).success).toBe(false);
    expect(SetTemporaryGoalArgs.parse({ client_id: ID, calories: 2400, start: '2027-01-11', end: '2027-01-17' }).end).toBe('2027-01-17');
    expect(SetTemporaryGoalArgs.safeParse({ client_id: ID, calories: 2400, start: 'any_day', end: '2027-01-17' }).success).toBe(false);
    expect(SetWeekPlanArgs.parse({ client_id: ID, higher_days: ['Thursday', 'monday', 'monday'], extra_calories: null })).toEqual({ client_id: ID, higher_days: [1, 4], extra_calories: 200 });
    expect(SetWeekPlanArgs.parse({ client_id: ID, higher_days: ['friday'], start: 'Monday' })).toMatchObject({ higher_days: [5], start: 'monday' });
    expect(SetWeekPlanArgs.safeParse({ client_id: ID, higher_days: ['monday', 'tuesday', 'wednesday', 'thursday'] }).success).toBe(false);
    expect(CannotChangeArgs.safeParse({ about: 'delete_client' }).success).toBe(false);
  });

  it('knows a clear request to change a setting', () => {
    for (const q of [
      'Set Jordan’s calorie target to 2,200',
      'Set Jordan\'s target to 1,100',
      'Jordan is travelling, give them 2,400 from 11 to 17 January',
      'More on Jordan’s training days, Monday and Thursday',
      'Give Jordan 200 extra on Mondays',
      'Set a temporary goal of 2,400 for Sam next week',
      'Change Sam’s week plan',
      'Change my password',
      'Cancel my subscription',
      'Change Jordan’s email',
      'Turn off my two-step sign-in',
    ]) expect(wantsSettings(q), q).toBe(true);
    for (const q of [
      'Who needs me today?',
      'What is Jordan’s calorie target?',
      'How do I change my password?',
      'Build a 2 week meal plan at 2,200 calories for Jordan',
      'Give Sam 2,200 kcal a day, no fish',
      'Build a leg day for Jordan on Monday',
      'Assign Jordan squats 3x10 on Monday',
      'End Jordan’s meal plan',
      'Message Jordan about their calorie target',
      'Email Jordan about Monday',
      'Reply to Sam',
    ]) expect(wantsSettings(q), q).toBe(false);
    // The other two skills keep what was theirs.
    expect(wantsMealPlan('Set Jordan’s calorie target to 2,200')).toBe(false);
    expect(wantsWorkout('Set Jordan’s target to 1,100')).toBe(false);
  });

  it('takes a number only if the coach typed it', () => {
    const said = 'Set Jordan to 2,200, then 1900 later and 2.4k next week';
    for (const n of [2200, 1900, 2400]) expect(numberSaid(n, said)).toBe(true);
    for (const n of [220, 200, 3500]) expect(numberSaid(n, said)).toBe(false);
  });
});

describe('dates', () => {
  it('reads two days on the client’s calendar', () => {
    expect(settingsDates('2027-01-11', '2027-01-17', FRIDAY)).toEqual({ ok: true, start: '2027-01-11', end: '2027-01-17' });
    expect(settingsDates('monday', 'sunday', FRIDAY)).toEqual({ ok: true, start: '2027-01-04', end: '2027-01-10' });
    expect(settingsDates('today', 'today', FRIDAY)).toEqual({ ok: true, start: FRIDAY, end: FRIDAY });
    // A day that has passed is for the card to say, not an error.
    expect(settingsDates('2026-12-20', '2026-12-26', FRIDAY)).toMatchObject({ ok: true });
    expect(settingsDates('2027-01-17', '2027-01-11', FRIDAY)).toMatchObject({ ok: false });
    expect(settingsDates('2027-02-30', '2027-03-01', FRIDAY)).toMatchObject({ ok: false });
    expect(settingsDates('2027-01-01', '2027-01-29', FRIDAY)).toMatchObject({ ok: false });
    expect(settingsDates('2028-06-01', '2028-06-02', FRIDAY)).toMatchObject({ ok: false });
  });
  it('starts a week plan on a Monday', () => {
    expect(settingsWeekStart(FRIDAY)).toBe('2027-01-04');
    expect(settingsWeekStart('2027-01-04')).toBe('2027-01-04');
  });
});

describe('the daily target card', () => {
  const ask: SettingsAsk = { kind: 'calories', calories: 2200 };
  it('shows before, after and what else it touches', () => {
    const c = card(ask, facts({ target: { calories: 2000, protein: 150, carbs: 240, fat: 70 }, plans: [zigzag], meal: { name: 'Lean and steady', average: 2200 } }));
    expect(c).toMatchObject({
      label: 'Change a nutrition target',
      lead: 'Check it, then press Confirm.',
      sub: 'Daily calories, from today',
      note: 'Protein, carbs and fat grams stay the same. The week plan builds on the new number.',
      tint: 'Jordan’s meal plan “Lean and steady” averages 2,200.',
      was: [{ label: 'Now', text: '2,000 kcal' }, { label: 'New', text: '2,200 kcal' }],
      warning: null,
      confirm: 'Confirm',
      after: 'Jordan will see the new target.',
      mark: 'm1',
    });
  });
  it('says only what is true for this client', () => {
    expect(card(ask, facts({ target: null })).was![0]!.text).toBe('Not set');
    expect(card(ask, facts({ target: null })).note).toBeNull();
    expect(card({ kind: 'calories', calories: 2000 }).note).toBe('Protein, carbs and fat grams stay the same.');
    // A day of the week plan would go under the lowest: the app then drops that plan, so the card says it first.
    expect(card({ kind: 'calories', calories: 1700 }, facts({ target: { calories: 2000, protein: 150, carbs: 240, fat: 70 }, plans: [{ ...zigzag, plan: { ...zigzag.plan, highDays: [1, 2, 3], extra: { protein: 0, carbs: 200, fat: 0 } } }] })).note).toBe(
      'Protein, carbs and fat grams stay the same. The week plan doesn’t fit the new number, so every day goes back to the same calories.',
    );
    expect(card({ kind: 'calories', calories: 2000 }, facts({ temps: [temp('2026-12-28', '2027-01-17')] })).sub).toBe('Daily calories, from 18 January, after the temporary goal');
  });
  it('asks for a tick below the lowest recommended, or after a big drop', () => {
    expect(card({ kind: 'calories', calories: 1100 })).toMatchObject({
      label: 'Very low calories',
      lead: null,
      warning: '1,100 kcal is below the lowest recommended for Jordan, 1,200.',
      confirm: 'Yes, set 1,100 kcal',
      after: 'The button stays off until you tick. Sova never suggests going lower.',
    });
    expect(card({ kind: 'calories', calories: 1400 }, facts({ minCalories: 1500, target: { calories: 1600, protein: null, carbs: null, fat: null } })).warning).toBe('1,400 kcal is below the lowest recommended for Jordan, 1,500.');
    expect(card({ kind: 'calories', calories: 1500 })).toMatchObject({ label: 'Big drop', warning: '2,200 to 1,500 is 32% lower in one step.', confirm: 'Confirm' });
    // 25% is the line; a hair under it is an ordinary change.
    expect(card({ kind: 'calories', calories: 1650 }).warning).not.toBeNull();
    expect(card({ kind: 'calories', calories: 1651 }).warning).toBeNull();
  });
  it('says when it is that already', () => {
    expect(why(ask)).toMatchObject({ why: 'same', say: 'Jordan’s daily target is already 2,200 kcal.' });
  });
});

describe('the temporary goal card', () => {
  const ask: SettingsAsk = { kind: 'temporary', calories: 2400, start: '2027-01-11', end: '2027-01-17' };
  it('shows the usual number, the new one and when it ends', () => {
    expect(card(ask, facts({ plans: [zigzag] }))).toMatchObject({
      label: 'Set a temporary goal',
      sub: 'Mon 11 to Sun 17 January',
      was: [{ label: 'Usual', text: '2,200 kcal' }, { label: 'That week', text: '2,400 kcal' }],
      tint: 'Replaces the week plan from 11 to 17 January. It comes back on 18 January.',
      after: 'Jordan will see it.',
    });
    expect(card(ask).tint).toBe('Replaces the usual target from 11 to 17 January. It comes back on 18 January.');
    const one = card({ ...ask, end: ask.start });
    expect([one.sub, one.was![1]!.label, one.tint]).toEqual(['Mon 11 January', 'That day', 'Replaces the usual target on 11 January. It comes back on 12 January.']);
    expect(card({ ...ask, end: '2027-02-02' })).toMatchObject({ sub: 'Mon 11 January to Tue 2 February', tint: 'Replaces the usual target from 11 January to 2 February. It comes back on 3 February.' });
  });
  it('asks for a tick when it is low', () => {
    expect(card({ ...ask, calories: 1000 })).toMatchObject({ label: 'Temporary goal too low', warning: '1,000 kcal from 11 to 17 January is below Jordan’s recommended 1,200.', confirm: 'Confirm' });
    expect(card({ ...ask, calories: 1500 }).label).toBe('Big drop');
  });
  it('stops at days that have passed, are taken, or have no usual target', () => {
    expect(why({ ...ask, start: '2026-12-20', end: '2026-12-26' })).toMatchObject({ why: 'past', say: 'Those dates have passed. Pick dates from today.' });
    expect(why({ ...ask, start: '2026-12-30', end: '2027-01-05' })).toMatchObject({ why: 'past', say: 'That start date has passed. Pick dates from today.' });
    expect(why(ask, facts({ temps: [temp('2027-01-14', '2027-01-20')] }))).toMatchObject({
      why: 'overlap',
      say: 'Jordan already has a temporary goal, 14 to 20 January. Pick other dates, or change that one in nutrition.',
    });
    expect(why(ask, facts({ target: null }))).toMatchObject({ why: 'no_target' });
  });
});

describe('the week plan card', () => {
  const ask: SettingsAsk = { kind: 'week', highDays: [1, 4], extra: 200, start: '2027-01-04' };
  it('shows every day and a week total that stays the same', () => {
    const c = card(ask);
    expect(c).toMatchObject({
      label: 'Change the week plan',
      lead: 'I moved 80 kcal each from the other five days, so the week stays the same.',
      sub: 'Calories for each day, starting Monday 4 January',
      total: '15,400 → 15,400',
      warning: null,
      after: 'Jordan will see it. Nothing changes until you press Confirm.',
    });
    expect(c.days).toEqual([
      { day: 'Monday', text: '2,200 → 2,400' },
      { day: 'Tuesday', text: '2,200 → 2,120' },
      { day: 'Wednesday', text: '2,200 → 2,120' },
      { day: 'Thursday', text: '2,200 → 2,400' },
      { day: 'Friday', text: '2,200 → 2,120' },
      { day: 'Saturday', text: '2,200 → 2,120' },
      { day: 'Sunday', text: '2,200 → 2,120' },
    ]);
  });
  it('starts from the plan in force, and says "about" when the shares are not equal', () => {
    const c = card({ ...ask, highDays: [1], extra: 100 }, facts({ plans: [zigzag] }));
    expect(c.days![0]).toEqual({ day: 'Monday', text: '2,440 → 2,300' });
    expect(c.lead).toBe('I moved about 17 kcal each from the other six days, so the week stays the same.');
  });
  it('asks for a tick when the other days get low', () => {
    const c = card(ask, facts({ target: { calories: 1230, protein: 90, carbs: 120, fat: 40 } }));
    expect(c).toMatchObject({ label: 'Low days', lead: null, warning: 'The week total is unchanged, but the other days drop to 1,150, below Jordan’s recommended 1,200.' });
  });
  it('says so when a temporary goal covers some of those days', () => {
    expect(card(ask, facts({ temps: [temp('2027-01-06', '2027-01-08')] })).tint).toBe('The temporary goal from 6 to 8 January still wins on its days.');
  });
  it('stops when it cannot be saved', () => {
    expect(why(ask, facts({ target: { calories: 2200, protein: 150, carbs: null, fat: 70 } }))).toMatchObject({ why: 'no_target', say: 'Jordan needs daily calories, protein, carbs and fat before I can change single days. Add them in nutrition.' });
    expect(why(ask, facts({ target: { calories: 2200, protein: 150, carbs: 10, fat: 70 } }))).toMatchObject({ why: 'no_target' });
    expect(why({ ...ask, start: '2026-12-28' })).toMatchObject({ why: 'past' });
    expect(why({ ...ask, highDays: [1] }, facts({ plans: [{ effectiveFrom: '2026-12-07', plan: { pattern: 'zigzag', highDays: [1], extra: { protein: 0, carbs: 50, fat: 0 } } }] }))).toMatchObject({ why: 'same' });
  });
});

describe('the settings skill is loaded only when needed', () => {
  const open = [
    { role: 'assistant', content: [{ type: 'tool_use', id: 's1', name: 'open_settings', input: {} }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 's1', content: '{}' }] },
  ];
  const build = (messages: unknown[]) => {
    const r = buildAssistantRequest({ today: '2027-01-05', messages }, { now: new Date('2027-01-05T10:00:00Z') });
    if (!r.ok) throw new Error(r.code);
    return r.body;
  };
  const ask = { role: 'user', content: 'Set Jordan’s calorie target to 2,200' };
  const MINE = ['set_daily_calories', 'set_temporary_goal', 'set_week_plan', 'set_client_swaps', 'swaps_on_for_all', 'set_my_units', 'cannot_change'];

  it('comes with its own tools and instructions, and no other skill’s', () => {
    const body = build([ask, ...open]);
    const names = body.tools.map((t) => t.name);
    for (const n of [...MINE, 'find_client', 'ask_coach']) expect(names).toContain(n);
    for (const n of ['build_workout', 'build_meal_plan', 'end_meal_plan']) expect(names).not.toContain(n);
    expect(body.system.map((b) => b.text)).toContain(ASSISTANT_SETTINGS_PROMPT);
    const before = build([ask]);
    for (const n of MINE) expect(before.tools.map((t) => t.name)).not.toContain(n);
    expect(before.tools.map((t) => t.name)).toContain('open_settings');
  });

  it('leaves out thinking from before it was opened', () => {
    const think = { type: 'thinking', thinking: 'x', signature: 'sig' };
    const body = build([ask, { role: 'assistant', content: [think, ...(open[0]!.content as object[])] }, open[1]]);
    expect(JSON.stringify(body.messages)).not.toContain('"sig"');
  });

  it('stays small, and has no tool that reaches sign-in, billing, deletion or who sees what', () => {
    const size = (b: unknown) => JSON.stringify(b).length;
    expect(size(assistantToolDefinitions(['settings'])) - size(assistantToolDefinitions()) + ASSISTANT_SETTINGS_PROMPT.length).toBeLessThan(6500);
    const mine = ASSISTANT_TOOLS.filter((t) => t.skill === 'settings');
    expect(mine.map((t) => t.name)).toEqual(MINE);
    expect(mine.flatMap((t) => (t.action ? [t.action] : []))).toEqual(['setCalories', 'setTemporaryGoal', 'setWeekPlan', 'setClientSwaps', 'swapsOnForAll', 'setMyUnits']);
  });
});
