import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { describe, expect, it, vi } from 'vitest';
import { JORDAN, SAM, TODAY } from './eval/fixtures';
import { BITES, clientInfo, CUT, fakeMealReads, leanDraft, NO_NOTES, RECIPES, SATAY, TRAIL_MIX, TOFU } from './eval/meal-fixtures';
import type { SovaMealDraft } from './meal';
import {
  afterAssign,
  assignFrom,
  cancelMealWords,
  changeWords,
  checkLead,
  currentMeal,
  draftFlags,
  endView,
  flagWords,
  leaveThemOut,
  leaveWords,
  lowAgain,
  lowWords,
  mealAssign,
  mealCardFor,
  mealToLose,
  nextCard,
  picked,
  staleMealLine,
  ticked,
  typedMealStep,
  useEverywhere,
  type MealCard,
} from './meal-cards';
import { confirmSovaMealPlan, endSovaMealPlan } from './meal-confirm';

const NEW_ID = '00000000-0000-4002-8000-0000000000ff';
const makeId = () => NEW_ID;
const START = '2027-01-11';
/** The same plan with one dish everywhere for one meal. */
const withDish = (d: SovaMealDraft, slot: string, source: typeof BITES): SovaMealDraft => ({ ...d, plan: { ...d.plan, items: d.plan.items.map((i) => (i.slot === slot ? { ...i, source } : i)) } });
const ready = (d: SovaMealDraft): SovaMealDraft => ({ ...d, start: START, weeks: 4 });

describe('the way from a draft to Confirm', () => {
  it('always asks for the start and length, then shows Confirm', async () => {
    const d = leanDraft();
    expect(mealCardFor({ kind: 'draft', draft: d, go: false }, TODAY)).toMatchObject({ kind: 'draft', lead: 'Tap a meal to change it.' });
    expect((await assignFrom(d, fakeMealReads(), TODAY, makeId)).kind).toBe('start');
    expect(nextCard(ready(d), TODAY, 'start', makeId)).toMatchObject({ kind: 'confirm', start: START, weeks: 4, low: null });
    // "From Monday for 4 weeks" typed: both are known, so Confirm is next. A day in the past never is.
    expect(mealCardFor({ kind: 'draft', draft: ready(d), go: true }, TODAY).kind).toBe('confirm');
    expect(mealCardFor({ kind: 'draft', draft: { ...d, start: '2027-01-04', weeks: 4 }, go: true }, TODAY).kind).toBe('start');
  });

  it('a dish that can’t be checked, or has what is left out, comes first', () => {
    const unknown = withDish(leanDraft(), 'Snack', BITES);
    expect(leaveWords(leanDraft())).toBe('Leaves out: peanuts · checked in every ingredient list');
    expect(leaveWords(unknown)).toBe('Leaves out: peanuts · 1 dish to check');
    expect(nextCard(ready(unknown), TODAY, 'start', makeId).kind).toBe('check');
    expect(checkLead(draftFlags(unknown))).toBe('I can’t check this for peanuts: no ingredient list.');
    expect(draftFlags(unknown).map(flagWords)).toEqual(['Your recipe · ingredients missing']);
    const has = withDish(leanDraft(), 'Dinner', SATAY);
    expect(checkLead(draftFlags(has))).toBe('One dish has peanuts, which this plan leaves out.');
  });

  it('a client’s own allergy counts too, and is named on the card', () => {
    const d = { ...leanDraft({}, { leave_out: [] }), info: [clientInfo(JORDAN.id, { notes: { ...NO_NOTES, cannotEat: ['peanuts'] } })] };
    expect(leaveWords(d)).toContain('peanuts');
    expect(nextCard(ready(withDish(d, 'Dinner', SATAY)), TODAY, 'start', makeId).kind).toBe('check');
  });

  it('leaves the flagged dishes out, or says what little fits', () => {
    const d = withDish(leanDraft(), 'Dinner', SATAY);
    const out = leaveThemOut(d, RECIPES);
    if (out.kind !== 'draft') throw new Error(out.kind);
    expect(out.lead).toBe('Done. Left out Chicken satay.');
    expect(draftFlags(out.draft)).toEqual([]);
    const few = leaveThemOut(d, [...RECIPES.filter((r) => !r.slots.includes('Dinner') && !r.slots.includes('Lunch')), TOFU, SATAY]);
    expect(few).toMatchObject({ kind: 'short', short: [{ slot: 'Dinner', only: { name: 'Tofu curry with rice' } }] });
    const used = useEverywhere(d, 'Dinner', TOFU);
    expect(new Set(used.plan.items.filter((i) => i.slot === 'Dinner').map((i) => i.source.name))).toEqual(new Set(['Tofu curry with rice']));
  });

  it('very low calories stop at a tick, for exactly this plan', () => {
    const d = { ...ready(leanDraft()), info: [clientInfo(JORDAN.id, { minCalories: 2600 })] };
    const card = nextCard(d, TODAY, 'start', makeId);
    if (card.kind !== 'low') throw new Error(card.kind);
    expect(lowWords(d, card.low)).toMatch(/^Average [\d,]+ kcal, lowest day [\d,]+\. Lowest recommended for Jordan is 2,600\.$/);
    const ok = ticked(d, card.low);
    const confirm = nextCard(ok, TODAY, 'start', makeId);
    if (confirm.kind !== 'confirm') throw new Error(confirm.kind);
    expect(lowAgain(ok, confirm.low!)).toMatch(/^Very low: [\d,]+ kcal average, under Jordan’s recommended 2,600\. You ticked this\.$/);
    // Another floor, another person or another dish: tick again.
    expect(nextCard({ ...ok, info: [clientInfo(JORDAN.id, { minCalories: 2700 })] }, TODAY, 'start', makeId).kind).toBe('low');
    expect(nextCard({ ...ok, clients: [JORDAN, SAM] }, TODAY, 'start', makeId).kind).toBe('low');
    expect(nextCard({ ...ok, plan: { ...ok.plan, name: 'Other' } }, TODAY, 'start', makeId).kind).toBe('low');
  });

  it('reads the recipes and the clients again before Confirm', async () => {
    const d = ready(leanDraft());
    const name = d.plan.items.find((i) => i.slot === 'Dinner')!.source.name;
    const reads = fakeMealReads({
      recipes: () => Promise.resolve(RECIPES.map((r) => (r.name === name ? { ...r, versionId: NEW_ID, ingredients: [{ name: 'Peanuts', packaged: false }] } : r))),
      clients: (ids) => Promise.resolve(ids.map((id) => clientInfo(id, { runs: [CUT] }))),
    });
    expect(await assignFrom(d, reads, TODAY, makeId)).toMatchObject({ kind: 'check', draft: { info: [{ runs: [CUT] }] } });
  });

  it('a name still to pick is asked first, and picking goes on without the model', async () => {
    const d = leanDraft({ clients: [], info: [], pending: [{ typed: 'Jordan', people: [{ client: JORDAN, line: '' }, { client: SAM, line: '' }] }] });
    expect(nextCard(d, TODAY, 'draft', makeId).kind).toBe('which');
    const card = await picked(JORDAN, { to: 'draft', draft: d }, fakeMealReads(), TODAY);
    expect(card).toMatchObject({ kind: 'draft', draft: { clients: [JORDAN], pending: [], info: [{ clientId: JORDAN.id }] } });
    expect(await picked(JORDAN, { to: 'end' }, fakeMealReads({ clients: () => Promise.resolve([clientInfo(JORDAN.id, { runs: [CUT] })]) }), TODAY)).toEqual({ kind: 'end', client: JORDAN, runs: [CUT] });
  });
});

describe('what the client sees after', () => {
  const words = (runs: (typeof CUT)[], start = START) => changeWords(JORDAN, clientInfo(JORDAN.id, { runs }), start, 4, TODAY);
  it('replacing, starting over one that has not begun, and the plan after', () => {
    expect(words([CUT])).toMatchObject({ now: { title: 'Cut, phase 1', sub: 'ends 14 February' }, warn: 'Replaces “Cut, phase 1” from 11 January. It does not come back: from 8 February Jordan has no meal plan.' });
    expect(words([])).toEqual({ now: { title: 'No meal plan', sub: '' }, warn: null, after: 'From 8 February Jordan has no meal plan.' });
    expect(words([{ ...CUT, startsOn: '2027-01-18' }]).warn).toContain('“Cut, phase 1” (from 18 January) will not start.');
    expect(words([CUT, { ...CUT, assignmentId: 'x', name: 'Build', startsOn: '2027-03-01', endsOn: '2027-03-28' }]).warn).toContain('until “Build” starts on 1 March.');
  });

  it('ending a plan', () => {
    expect(endView(JORDAN, [CUT], TODAY)).toMatchObject({ lastDay: TODAY, now: 'Ends 14 Feb', next: 'Ends today', sub: 'Jordan Park · running to 14 February', words: 'Jordan keeps today’s meals. From tomorrow there is no meal plan.' });
    expect(endView(JORDAN, [{ ...CUT, startsOn: '2027-01-18' }], TODAY)).toMatchObject({ lastDay: '2027-01-17', now: 'Starts 18 Jan', next: 'Never starts' });
    expect(endView(JORDAN, [], TODAY)).toBeNull();
  });
});

describe('after Confirm', () => {
  it('a plan that was sent keeps its id for a retry, and gets a new one once it is changed', () => {
    const d = ready(leanDraft());
    const sent = afterAssign(d, { kind: 'assigned' });
    expect(nextCard(sent, TODAY, 'start', makeId)).toMatchObject({ kind: 'confirm', draft: { id: d.id, saved: true } });
    expect(nextCard({ ...sent, plan: { ...sent.plan, name: 'Lean 2' } }, TODAY, 'start', makeId)).toMatchObject({ draft: { id: NEW_ID } });
  });

  it('no answer is remembered, and a client who switched off is taken off', () => {
    const d = { ...ready(leanDraft()), clients: [JORDAN, SAM], info: [clientInfo(JORDAN.id), clientInfo(SAM.id)] };
    expect(cancelMealWords(afterAssign(d, { kind: 'unknown' }))).toContain('may have been assigned');
    expect(cancelMealWords(d)).toBe('Cancelled. Nothing changed.');
    expect(afterAssign(d, { kind: 'off', clientIds: [SAM.id] })).toMatchObject({ clients: [JORDAN], info: [{ clientId: JORDAN.id }] });
  });

  it('knows what leaving would lose', () => {
    const draft: MealCard = { kind: 'draft', draft: leanDraft(), lead: '' };
    expect(mealToLose([draft])).not.toBeNull();
    expect(mealToLose([draft, { kind: 'cancelled', draft: null }])).not.toBeNull();
    expect(mealToLose([draft, { kind: 'cancelled', draft: leanDraft() }])).toBeNull();
    expect(mealToLose([draft, { kind: 'done', draft: leanDraft(), start: START, weeks: 4 }])).toBeNull();
    expect(currentMeal([draft, { kind: 'ended', client: JORDAN, run: CUT }])).not.toBeNull();
  });

  it('typed words and old cards', () => {
    const draft: MealCard = { kind: 'draft', draft: leanDraft(), lead: '' };
    expect(['Looks good, assign it', 'looks good', 'Cancel', 'yes'].map((t) => typedMealStep(t, draft))).toEqual(['assign', 'assign', 'cancel', null]);
    expect(typedMealStep('assign it', { kind: 'end', client: JORDAN, runs: [CUT] })).toBeNull();
    expect(staleMealLine({ kind: 'check', draft: leanDraft(), flags: [] }, draft)).toBe('Replaced by a newer draft');
  });
});

describe('the two writes', () => {
  const client = (answer: unknown) => {
    const rpc = vi.fn(() => (answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer)));
    return { rpc, supabase: { rpc } as unknown as SupabaseClient<Database> };
  };
  const card = mealAssign(ready(leanDraft()), 'w', START, 4);
  const assign = (answer: unknown) => confirmSovaMealPlan(client(answer).supabase, 'w', card);

  it('assigns with the plan, the marks it was checked against, the start and the weeks', async () => {
    const { rpc, supabase } = client({ data: { status: 'assigned' }, error: null });
    expect(await confirmSovaMealPlan(supabase, 'w', card)).toEqual({ kind: 'assigned' });
    expect(rpc).toHaveBeenCalledWith('assistant_assign_meal_plan', expect.objectContaining({ p_clients: [{ client_id: JORDAN.id, mark: `mark-${JORDAN.id}` }], p_starts_on: START, p_weeks: 4 }));
  });

  it('reads every other answer, and never calls a lost one a failure', async () => {
    expect(await assign({ data: { status: 'off', off: [JORDAN.id] }, error: null })).toEqual({ kind: 'off', clientIds: [JORDAN.id] });
    expect(await assign({ data: { status: 'changed', changed: [JORDAN.id] }, error: null })).toEqual({ kind: 'changed', clientIds: [JORDAN.id] });
    expect(await assign({ data: null, error: { code: '22023', hint: 'past_day' } })).toEqual({ kind: 'failed', why: 'past_day' });
    expect(await assign({ data: null, error: { code: '', message: 'fetch' } })).toEqual({ kind: 'unknown' });
    expect(await assign(new Error('offline'))).toEqual({ kind: 'unknown' });
  });

  it('ends one client’s plan', async () => {
    const { rpc, supabase } = client({ data: { status: 'ended' }, error: null });
    expect(await endSovaMealPlan(supabase, 'w', { clientId: JORDAN.id, assignmentId: CUT.assignmentId, lastDay: TODAY })).toBe('ended');
    expect(rpc).toHaveBeenCalledWith('assistant_end_meal_plan', { p_workspace: 'w', p_client: JORDAN.id, p_assignment: CUT.assignmentId, p_last_day: TODAY });
    expect(await endSovaMealPlan(client({ data: null, error: { code: '42501' } }).supabase, 'w', { clientId: '', assignmentId: '', lastDay: TODAY })).toBe('failed');
  });
});

it('a food from the database is named by its serving', () => expect(TRAIL_MIX.serving).toBe('40 g'));
