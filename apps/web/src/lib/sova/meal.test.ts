import { buildAssistantRequest, type AssistantBlock, type AssistantTurn } from '@caltracker/shared';
import { describe, expect, it, vi } from 'vitest';
import { ALEX, JORDAN, JORDAN_E, MAYA, SAM, TODAY, countedIds, fakeReads, fakeWorkoutReads, lowerDraft } from './eval/fixtures';
import { clientInfo, CUT, fakeMealReads, leanDraft, NO_NOTES, PLAN_ARGS, RECIPES } from './eval/meal-fixtures';
import { askSova, emptyThread, type ProxyCall, type SovaThread } from './loop';
import type { MealReads, SovaMealDraft } from './meal';
import type { SovaReads } from './tools';

const call = (id: string, name: string, input: Record<string, unknown>): AssistantBlock => ({ type: 'tool_use', id, name, input });
const text = (t: string): AssistantBlock => ({ type: 'text', text: t });

function ask(question: string, replies: AssistantBlock[][], more: { thread?: SovaThread; reads?: SovaReads; mealReads?: Partial<MealReads>; draft?: SovaMealDraft; withWorkout?: boolean } = {}) {
  const sent: AssistantTurn[][] = [];
  const questions: string[] = [];
  const proxy: ProxyCall = (body) => {
    sent.push(structuredClone(body.messages));
    questions.push(body.question);
    const content = replies[sent.length - 1];
    if (!content) return Promise.resolve({ ok: false, code: 'provider_unavailable' });
    return Promise.resolve({ ok: true, reply: { stop: content.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn', content, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }, quota: { limit: 120, left: 120 - sent.length, reached: null, resetsAt: null } });
  };
  return askSova({
    thread: more.thread ?? emptyThread(),
    question,
    today: TODAY,
    proxy,
    reads: more.reads ?? fakeReads(),
    workout: { reads: fakeWorkoutReads(), units: 'kg', draft: more.withWorkout ? lowerDraft() : null, makeId: countedIds('4001') },
    meal: { reads: fakeMealReads(more.mealReads), draft: more.draft ?? null, makeId: countedIds('4002') },
    active: more.draft ? 'meal' : null,
  }).then((r) => ({ ...r, sent, questions }));
}

describe('asking Sova for a meal plan', () => {
  it('opens the tools from the coach’s words and ends at the draft: no more model calls', async () => {
    const { answer, sent } = await ask('Build a 2200 kcal meal plan for Jordan, no peanuts', [[call('a', 'find_client', { name: 'Jordan' })], [call('b', 'build_meal_plan', PLAN_ARGS)]]);
    expect(sent).toHaveLength(2);
    expect(JSON.stringify(sent[0])).toContain('open_meal_planner');
    expect(answer.texts).toEqual([]);
    expect(answer.workout).toBeUndefined();
    expect(answer.meal).toMatchObject({ kind: 'draft', draft: { clients: [JORDAN], pending: [], revised: false, tainted: false } });
  });

  /** The tools the model would get with these messages. */
  const toolsFor = (messages: AssistantTurn[]) => {
    const built = buildAssistantRequest({ today: TODAY, messages }, { now: new Date(`${TODAY}T12:00:00Z`) });
    if (!built.ok) throw new Error(built.code);
    return built.body.tools.map((t) => t.name);
  };

  it('a question for the coach ends there, and the tools stay open from the first call until the plan is built', async () => {
    const one = await ask('Build Jordan a 2200 kcal meal plan', [[call('a', 'ask_coach', { question: 'How many weeks before it repeats?' })]]);
    expect(one.sent).toHaveLength(1);
    const two = await ask('2 weeks', [[text('And anything to leave out?')]], { thread: one.thread });
    const three = await ask('no peanuts', [[call('b', 'find_client', { name: 'Jordan' })], [call('c', 'build_meal_plan', PLAN_ARGS)]], { thread: two.thread });
    for (const { sent } of [one, two, three]) for (const messages of sent) expect(toolsFor(messages)).toContain('build_meal_plan');
    expect(three.sent).toHaveLength(2);
    expect(three.answer.meal?.kind).toBe('draft');
  });

  it('the answer to a meal question stays with meals, even after a workout in the same chat', async () => {
    const workout = await ask('Build a workout for Jordan', [[call('w', 'ask_coach', { question: 'How long?' })]]);
    const meal = await ask('Build a meal plan for Jordan instead', [[call('a', 'ask_coach', { question: 'How many calories?' })]], { thread: workout.thread });
    const last = await ask('2200', [[call('b', 'build_meal_plan', PLAN_ARGS)]], { thread: meal.thread });
    expect(last.sent).toHaveLength(1);
    expect(toolsFor(last.sent[0]!)).toContain('build_meal_plan');
    expect(last.answer.meal?.kind).toBe('draft');
  });

  it('every call id in a long chat of meals and workouts is different: the provider refuses a repeated one', async () => {
    let thread = emptyThread();
    for (let i = 0; i < 12; i++) {
      const r = i % 3 === 2
        ? await ask('Build a workout for Jordan', [[call(`w${i}`, 'ask_coach', { question: 'How long?' })]], { thread })
        : await ask('Build a meal plan for Jordan', [[call(`f${i}`, 'find_client', { name: 'Jordan' })], [call(`b${i}`, 'build_meal_plan', PLAN_ARGS)]], { thread });
      thread = r.thread;
      const ids = r.sent.at(-1)!.flatMap((t) => (t.role === 'assistant' ? t.content.flatMap((b) => (b.type === 'tool_use' ? [b.id] : [])) : []));
      expect(new Set(ids).size, `question ${i + 1}`).toBe(ids.length);
    }
  });

  it('all calls of one question carry one id, and the count comes back with the card', async () => {
    const { questions, quota } = await ask('Build a meal plan for Jordan', [[call('a', 'find_client', { name: 'Jordan' })], [call('b', 'build_meal_plan', PLAN_ARGS)]]);
    expect(questions).toHaveLength(2);
    expect(new Set(questions).size).toBe(1);
    expect(quota?.left).toBe(118);
  });

  it('a chat about something else never loads the tools, and a workout question never opens the planner', async () => {
    expect(JSON.stringify((await ask('Who needs me today?', [[text('No one.')]])).sent)).not.toContain('open_meal_planner');
    expect(JSON.stringify((await ask('Build a workout for Jordan', [[text('ok')]])).sent)).not.toContain('open_meal_planner');
  });

  it('never sends a client’s food notes, lowest calories or current plan to the model', async () => {
    const mealReads = { clients: (ids: readonly string[]) => Promise.resolve(ids.map((id) => clientInfo(id, { minCalories: 1457, notes: { ...NO_NOTES, own: ['celery'], cannotEat: ['fish'] }, runs: [CUT] }))) };
    const { answer, thread, sent } = await ask('Build a meal plan for Jordan', [[call('b', 'build_meal_plan', { ...PLAN_ARGS, leave_out: [] })]], { mealReads });
    const step = answer.meal;
    if (step?.kind !== 'draft') throw new Error('no draft');
    expect(step.draft.info[0]!.minCalories).toBe(1457);
    expect(step.draft.plan.items.some((i) => i.source.name.startsWith('Salmon'))).toBe(false); // used to choose dishes
    const next = await ask('Make it 2000 kcal', [[text('ok')]], { mealReads, draft: step.draft, thread });
    expect(JSON.stringify([sent, next.sent])).not.toMatch(/celery|1457|Cut, phase 1|cannot_eat|fish/i);
  });

  it('a change goes to the draft on screen, even with a workout draft in the chat', async () => {
    const { answer, sent } = await ask('Use the tofu curry on Friday', [[call('a', 'edit_meal_plan', { changes: [{ meal: 'dinner', day: 'friday', week: 1, name: 'Tofu curry with rice' }] })]], { draft: leanDraft(), withWorkout: true });
    expect(JSON.stringify(sent[0])).not.toContain('Romanian deadlift');
    const step = answer.meal;
    if (step?.kind !== 'draft') throw new Error('no draft');
    expect(step.draft.revised).toBe(true);
    expect(step.draft.plan.items.find((i) => i.week === 1 && i.day === 5 && i.slot === 'Dinner')!.source.name).toBe('Tofu curry with rice');
  });

  it('a swap with no dish named gives three to pick from, and leaves out what the coach said for it', async () => {
    const draft = leanDraft();
    const { answer } = await ask('Swap Monday’s dinner, no fish', [[call('a', 'edit_meal_plan', { changes: [{ meal: 'dinner', day: 'monday', without: 'fish' }] })]], { draft });
    const step = answer.meal;
    if (step?.kind !== 'swap') throw new Error(`no swap: ${step?.kind}`);
    expect(step.place).toEqual({ week: 1, day: 1, slot: 'Dinner' });
    expect(step.choices.length).toBeGreaterThan(1);
    expect(step.choices.map((c) => c.source.name).join()).not.toContain('Salmon');
    expect(step.draft.plan).toBe(draft.plan); // nothing changed yet
  });

  it('only a start and a length: straight on to the next card, the plan untouched', async () => {
    const draft = leanDraft();
    const { answer } = await ask('From Monday for 4 weeks please', [[call('a', 'edit_meal_plan', { start: 'monday', runs_weeks: 4 })]], { draft });
    expect(answer.meal).toMatchObject({ kind: 'draft', go: true, draft: { start: '2027-01-11', weeks: 4 } });
  });

  it('no recipe at all fits', async () => {
    const { answer } = await ask('Build a meal plan for Jordan', [[call('a', 'build_meal_plan', PLAN_ARGS)]], { mealReads: { recipes: () => Promise.resolve([]) } });
    expect(answer.meal).toEqual({ kind: 'norecipes' });
  });

  it('a failed read is an error for the model, not a crash', async () => {
    const { sent } = await ask('Build a meal plan for Jordan', [[call('a', 'find_meals', {})], [text('Try again.')]], { mealReads: { recipes: vi.fn(() => Promise.reject(new Error('x'))) } });
    expect(JSON.stringify(sent[1]!.at(-1))).toContain('read_failed');
  });
});

describe('what goes back after a meal plan step', () => {
  /** Jordan's notes leave out fish and eggs: the app's own pick is then the other dishes. */
  const notes = { ...NO_NOTES, own: ['salmon', 'eggs'] };
  const mealReads = { clients: (ids: readonly string[]) => Promise.resolve(ids.map((id) => clientInfo(id, { notes }))) };
  const DISH = new RegExp(RECIPES.map((r) => r.name).join('|'));

  it('no dish, portion or average goes with the open draft, and only "card shown" after a build', async () => {
    const draft = leanDraft();
    for (const question of ['Make the plan 3 weeks', 'What is in this meal plan?']) {
      const { sent } = await ask(question, [[text('It is on the card.')]], { draft, mealReads });
      const all = JSON.stringify(sent);
      expect(all).toContain('On the card shown to the coach.');
      expect(all).not.toMatch(DISH);
      expect(all).not.toMatch(/average|kcal|x1\.5|\bw1\b/);
    }
    const built = await ask('Build a 2200 kcal meal plan for Jordan, no peanuts', [[call('b', 'build_meal_plan', PLAN_ARGS)]], { mealReads });
    expect(JSON.stringify(built.thread.turns)).not.toMatch(DISH);
  });

  it('nor with the problems of a change', async () => {
    const { sent } = await ask('Change the meal plan', [[call('a', 'edit_meal_plan', { changes: [{ meal: 'Lunch', name: 'Pizza' }] })], [text('I can’t find it.')]], { draft: leanDraft(), mealReads });
    expect(JSON.stringify(sent[1]!.at(-1))).toContain('fix_these');
    expect(JSON.stringify(sent[1])).not.toMatch(DISH);
  });

  it('asks the coach when no recipe fits the client', async () => {
    const only = { clients: (ids: readonly string[]) => Promise.resolve(ids.map((id) => clientInfo(id, { notes: { ...NO_NOTES, own: ['oats', 'eggs'] } }))) };
    const { answer, sent } = await ask('Build a meal plan for Jordan', [[call('a', 'build_meal_plan', PLAN_ARGS)]], { mealReads: only });
    expect(answer.meal).toEqual({ kind: 'norecipes' });
    expect(sent).toHaveLength(1);
  });

  it('a dish the coach names is used, and checked on the card', async () => {
    const dishes = [{ meal: 'Dinner', name: 'Salmon, potatoes and greens' }];
    const built = await ask('Build it with the salmon for dinner', [[call('a', 'build_meal_plan', { ...PLAN_ARGS, dishes })]], { mealReads });
    expect(built.answer.meal?.kind).toBe('draft');
    expect(JSON.stringify(built.thread.turns)).not.toMatch(/ has |choose another|eggs/i);
    const changed = await ask('Put the salmon on Monday', [[call('a', 'edit_meal_plan', { changes: [{ meal: 'Dinner', day: 'monday', name: 'Salmon, potatoes and greens' }] })]], { draft: leanDraft(), mealReads });
    expect(changed.answer.meal?.kind).toBe('draft');
    expect(JSON.stringify(changed.thread.turns)).not.toMatch(/ has |choose another|eggs/i);
  });

  it('the coach’s own word for a dish still finds it, and an unclear one is asked about', async () => {
    const draft = leanDraft();
    expect(draft.plan.items.some((i) => i.source.name === 'Lentil soup')).toBe(true);
    const { answer } = await ask('Swap the lentils for the chicken bowl', [[call('a', 'edit_meal_plan', { changes: [{ replace: 'lentil', name: 'Chicken and rice bowl' }] })]], { draft });
    if (answer.meal?.kind !== 'draft') throw new Error(answer.meal?.kind);
    expect(answer.meal.draft.plan.items.some((i) => i.source.name === 'Lentil soup')).toBe(false);
    const unclear = await ask('Swap the pizza for the chicken bowl', [[call('a', 'edit_meal_plan', { changes: [{ replace: 'pizza', name: 'Chicken and rice bowl' }] })]], { draft });
    expect(unclear.answer.meal).toMatchObject({ kind: 'ask', rows: [] });
    expect(JSON.stringify(unclear.thread.turns)).not.toMatch(/Lentil soup|not sure/);
  });
});

describe('who a meal plan can be for', () => {
  it('a client who switched Sova off: no draft, and nothing is sent', async () => {
    const named = await ask('Build a meal plan for Maya', []);
    expect(named.sent).toEqual([]);
    const byId = await ask('Build a meal plan for everyone', [[call('a', 'build_meal_plan', { ...PLAN_ARGS, client_ids: [JORDAN.id, MAYA.id] })]]);
    expect(byId.answer.meal).toBeUndefined();
    expect(byId.answer.views[0]).toMatchObject({ kind: 'off', clientId: MAYA.id });
  });

  it('two Jordans: the plan is drafted once, and the coach picks the person afterwards without the model', async () => {
    const reads = fakeReads([ALEX, JORDAN, JORDAN_E, SAM]);
    const first = await ask('Build a meal plan for Jordan', [[call('a', 'find_client', { name: 'Jordan' })]], { reads });
    const standIn = JSON.stringify(first.sent[1]!.at(-1)).match(/00000000-0000-4000-8000-[0-9a-f]{12}/)![0];
    const { answer } = await ask('Build a meal plan for Jordan', [[call('a', 'find_client', { name: 'Jordan' })], [call('b', 'build_meal_plan', { ...PLAN_ARGS, client_ids: [standIn] })]], { reads });
    expect(answer.meal).toMatchObject({ kind: 'which', typed: 'Jordan', then: { to: 'draft', draft: { clients: [], pending: [{ typed: 'Jordan' }] } } });
    // Even when the model picked one itself.
    const picked = await ask('Build a meal plan for Jordan', [[call('a', 'build_meal_plan', PLAN_ARGS)]], { reads });
    expect(picked.answer.meal?.kind).toBe('which');
    const clear = await ask('Build a meal plan for Jordan Park', [[call('a', 'build_meal_plan', PLAN_ARGS)]], { reads });
    expect(clear.answer.meal?.kind).toBe('draft');
  });

  it('ending a plan only draws a card', async () => {
    const { answer } = await ask('End Jordan’s meal plan', [[call('a', 'end_meal_plan', { client_id: JORDAN.id })]], { mealReads: { clients: (ids) => Promise.resolve(ids.map((id) => clientInfo(id, { runs: [CUT] }))) } });
    expect(answer.meal).toEqual({ kind: 'end', client: JORDAN, runs: [CUT] });
  });
});

describe('one client’s data never reaches another', () => {
  it('with another client’s messages in the chat, the plan is written again without them', async () => {
    const thread: SovaThread = { turns: [{ role: 'user', content: 'How is Sam?' }, { role: 'assistant', content: [text('SECRET about Sam')] }], clients: [SAM.id], details: [SAM.id], clientText: true };
    const { answer, sent } = await ask('Build a meal plan for Jordan', [[call('a', 'build_meal_plan', { ...PLAN_ARGS, note: 'from the first try' })], [call('b', 'build_meal_plan', { ...PLAN_ARGS, note: '' })]], { thread });
    expect(JSON.stringify(sent[1])).not.toContain('SECRET');
    expect(answer.meal).toMatchObject({ kind: 'draft', draft: { plan: { note: '' }, tainted: false } });
  });

  it('the note may not name another client, and client-written words are marked', async () => {
    const no = await ask('Build a meal plan for Jordan', [[call('a', 'build_meal_plan', { ...PLAN_ARGS, note: 'Same as Sam.' })], [text('Sorry.')]]);
    expect(no.answer.meal).toBeUndefined();
    const reads = fakeReads(undefined, { messages: () => Promise.resolve([{ from: 'client' as const, at: '2027-01-04T10:00:00Z', text: 'I like tofu' }]) });
    const { answer } = await ask('Build a meal plan for Jordan from his messages', [[call('a', 'get_client_messages', { client_id: JORDAN.id })], [call('b', 'build_meal_plan', PLAN_ARGS)]], { reads });
    expect(answer.meal).toMatchObject({ kind: 'draft', draft: { tainted: true } });
  });
});
