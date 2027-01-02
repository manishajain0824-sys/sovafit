// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assistantSwitchWords } from '@caltracker/shared';
import { JORDAN, JORDAN_E, lowerDraft, SAM, TODAY } from '@/lib/sova/eval/fixtures';
import { BITES, clientInfo, CUT, fakeMealReads, leanDraft, RECIPES } from '@/lib/sova/eval/meal-fixtures';
import type { MealReads, MealStep, SovaMealDraft } from '@/lib/sova/meal';

const rpc = vi.fn();
const invoke = vi.fn();
const askSova = vi.fn();
const planned = vi.fn();
/** What the meal card reads; a test changes it. */
let reads: MealReads;
vi.mock('@/lib/sova/history', () => ({ saveChat: () => Promise.resolve('saved') }));
vi.mock('@/lib/supabase/client', () => {
  const client = { rpc: (...a: unknown[]) => rpc(...a) as unknown, functions: { invoke: (...a: unknown[]) => invoke(...a) as unknown } };
  return { createBrowserSupabase: () => client };
});
vi.mock('next/link', () => ({
  default: ({ href, children, className, onClick }: { href: string; children: React.ReactNode; className?: string; onClick?: (e: React.MouseEvent) => void }) => (
    <a href={href} className={className} onClick={(e) => { onClick?.(e); e.preventDefault(); }}>{children}</a>
  ),
}));
vi.mock('@/lib/sova/loop', () => ({ askSova: (...a: unknown[]) => askSova(...a) as unknown, emptyThread: () => ({ turns: [], clients: [], clientText: false }) }));
vi.mock('@/lib/sova/reads', () => ({ supabaseReads: () => ({ clients: () => Promise.resolve([JORDAN, JORDAN_E, SAM]) }) }));
vi.mock('@/lib/sova/workout-reads', () => ({ supabaseWorkoutReads: () => ({ planned: (...a: unknown[]) => planned(...a) as unknown, lastTrained: () => Promise.resolve(new Map()) }) }));
vi.mock('@/lib/sova/meal-reads', () => ({
  supabaseMealReads: () => ({ recipes: () => reads.recipes(), foods: (n: string[]) => reads.foods(n), clients: (ids: string[]) => reads.clients(ids), lastTrained: () => reads.lastTrained() }),
}));

import { DraftOwner } from '@/lib/use-page-draft';
import { takeMealFromSova } from '@/lib/sova/builder-handoff';
import { SovaPanel } from './sova-panel';

const WS = '0a000000-0000-4000-8000-000000000001';
const COACH = '0c000000-0000-4000-8000-000000000009';
const onClose = vi.fn();
let host: HTMLDivElement;
let root: Root;

const flush = () => act(async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); });
const text = () => host.textContent ?? '';
const buttons = () => [...host.querySelectorAll('button')];
/** The newest tappable button with these words (or this label). */
const button = (label: string) => buttons().filter((b) => (b.textContent === label || b.getAttribute('aria-label') === label) && !b.matches(':disabled')).at(-1);
const tap = async (label: string) => {
  const b = button(label);
  if (!b) throw new Error(`no button "${label}" in: ${text()}`);
  act(() => b.click());
  await flush();
};
const setValue = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  // eslint-disable-next-line @typescript-eslint/unbound-method -- called with the element below
  const set = Object.getOwnPropertyDescriptor(proto, 'value')!.set!;
  act(() => {
    set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const box = () => host.querySelector<HTMLInputElement>('input[aria-label="Ask Sova"]')!;
const say = async (words: string) => {
  setValue(box(), words);
  act(() => void host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  await flush();
};
const answers = (...steps: MealStep[]) => {
  for (const meal of steps) askSova.mockResolvedValueOnce({ thread: { turns: [], clients: [], clientText: false }, answer: { texts: [], views: [], read: [], card: null, error: null, meal } });
};
const draftStep = (more: Partial<SovaMealDraft> = {}): MealStep => ({ kind: 'draft', draft: leanDraft(more) });
const calls = (name: string) => rpc.mock.calls.filter((c) => c[0] === name).map((c) => c[1] as Record<string, unknown>);
const sent = () => calls('assistant_assign_meal_plan') as { p_plan: { id: string; name: string }; p_clients: { client_id: string; mark: string }[]; p_starts_on: string; p_weeks: number }[];
const onCut = (ids: readonly string[]) => Promise.resolve(ids.map((id) => clientInfo(id, { runs: [CUT] })));
const online = (on: boolean) => {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => on });
  act(() => void window.dispatchEvent(new Event(on ? 'online' : 'offline')));
};
const toStart = async (more: Partial<SovaMealDraft> = {}) => {
  answers(draftStep(more));
  await say('Build a 2200 kcal meal plan for Jordan, no peanuts');
  await tap('Assign');
};
/** A draft in the chat, then its Confirm card: 4 weeks from Thursday 7 January. */
const toConfirm = async (more: Partial<SovaMealDraft> = {}) => {
  await toStart(more);
  await tap('Thu 7');
  await tap('Next');
};

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${TODAY}T10:00:00`) });
  for (const f of [rpc, invoke, askSova, planned, onClose]) f.mockReset();
  planned.mockResolvedValue([]);
  reads = fakeMealReads({ clients: onCut });
  rpc.mockResolvedValue({ data: { status: 'assigned' }, error: null });
  Element.prototype.scrollTo = vi.fn();
  window.sessionStorage.clear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(<DraftOwner userId={COACH}><SovaPanel open workspaceId={WS} units="kg" onClose={onClose} /></DraftOwner>));
  await flush();
});
afterEach(() => {
  online(true);
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe('Sova meal plan card: from a draft to the client', () => {
  it('draft, start, Confirm, done: one write, and no tap asks the model or counts a question', async () => {
    await toStart();
    expect(text()).toContain('Tap a meal to change it.');
    expect(text()).toContain('When should it start, and for how long?');
    expect(button('Next')).toBeUndefined();
    await tap('Thu 7');
    expect(text()).toContain('4 weeks: Thu 7 January to Wed 3 February');
    await tap('Next');
    expect(text()).toContain('4 weeks from Thursday');
    expect(text()).toContain('To Jordan ParkThu 7 January to Wed 3 February · repeats every 2 weeks');
    expect(text()).toContain('Leaves out: peanuts · Note Jordan sees: Drink water with every meal.');
    expect(text()).toContain('Replaces “Cut, phase 1” from 7 January. It does not come back: from 4 February Jordan has no meal plan.');
    expect(sent()).toHaveLength(0);
    await tap('Confirm');
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ p_workspace: WS, p_starts_on: '2027-01-07', p_weeks: 4, p_clients: [{ client_id: JORDAN.id, mark: `mark-${JORDAN.id}` }] });
    expect(text()).toContain('✓ Lean and steady is set for Jordan from Thursday 7 January.');
    expect([...host.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([`/nutrition/plans/${sent()[0]!.p_plan.id}`, `/clients/${JORDAN.id}/nutrition`]);
    expect(askSova).toHaveBeenCalledTimes(1);
    expect(invoke.mock.calls.filter(([, o]) => (o as { method: string }).method !== 'GET')).toEqual([]); // reading the count uses nothing
  });

  it('the last use of the day: the draft stays, and the card still saves', async () => {
    answers(draftStep());
    const given = (await askSova()) as object;
    askSova.mockReset();
    askSova.mockResolvedValueOnce({ ...given, quota: { limit: 120, left: 0, reached: 'coach_day', resetsAt: '2027-01-06T00:00:00Z' } });
    await say('Build a 2200 kcal meal plan for Jordan');
    expect(text()).toContain('That’s all 120 uses for today.');
    await tap('Assign');
    await tap('Thu 7');
    await tap('Next');
    await tap('Confirm');
    expect(sent()).toHaveLength(1);
    expect(askSova).toHaveBeenCalledTimes(1);
  });

  it('picking a client is a tap too: the model is not asked again', async () => {
    const draft = leanDraft({ clients: [], info: [], pending: [{ typed: 'Jordan', people: [JORDAN, JORDAN_E].map((client) => ({ client, line: 'Last trained yesterday' })) }] });
    answers({ kind: 'which', typed: 'Jordan', people: draft.pending[0]!.people, then: { to: 'draft', draft } });
    await say('Build a meal plan for Jordan');
    expect(text()).toContain('Two clients are called Jordan. Which one?');
    await tap(`${JORDAN_E.name}Last trained yesterday`);
    await tap('Assign');
    await tap('Thu 7');
    await tap('Next');
    await tap('Confirm');
    expect(sent()[0]!.p_clients).toEqual([{ client_id: JORDAN_E.id, mark: `mark-${JORDAN_E.id}` }]);
    expect(askSova).toHaveBeenCalledTimes(1);
  });

  it('every week and day can be seen, and one meal swapped', async () => {
    answers(draftStep());
    await say('Build a meal plan');
    await tap('Week 2');
    await tap('Wednesday');
    const dinner = buttons().find((b) => b.getAttribute('aria-label')?.startsWith('Dinner'))!;
    await tap(dinner.getAttribute('aria-label')!);
    expect(text()).toContain('Three for Wednesday (week 2) only:');
    const choice = buttons().find((b) => b.textContent.includes('Your recipe') && !b.matches(':disabled') && !b.getAttribute('aria-label'))!;
    const name = choice.querySelector('b')!.textContent;
    act(() => choice.click());
    await flush();
    expect(text()).toContain(`Done. Wednesday’s dinner is now ${name}.`);
    expect(buttons().filter((b) => b.getAttribute('aria-selected') === 'true').map((b) => b.textContent)).toEqual(['Week 2', 'Wed']);
    expect(text()).toContain('Replaced by a newer draft');
    expect(askSova).toHaveBeenCalledTimes(1);
  });

  it('search finds foods and recipes without the model', async () => {
    answers(draftStep());
    await say('Build a meal plan');
    await tap(buttons().find((b) => b.getAttribute('aria-label')?.startsWith('Snack'))!.getAttribute('aria-label')!);
    await tap('Search foods and recipes');
    setValue(host.querySelector<HTMLInputElement>('input[type="search"]')!, 'banana');
    await act(() => new Promise((r) => setTimeout(r, 300)));
    await flush();
    const hit = buttons().find((b) => b.textContent.startsWith('Banana'))!;
    expect(hit.textContent).toContain('Food database');
    act(() => hit.click());
    await flush();
    expect(text()).toContain('snack is now Banana.');
  });
});

describe('Sova meal plan card: what it stops for', () => {
  it('a dish with no ingredient list', async () => {
    const d = leanDraft();
    await toStart({ plan: { ...d.plan, items: d.plan.items.map((i) => (i.slot === 'Snack' ? { ...i, source: BITES } : i)) } });
    expect(text()).toContain('I can’t check this for peanuts: no ingredient list.');
    expect(text()).toContain('House energy bitesYour recipe · ingredients missing');
    await tap('Leave them out');
    // One snack recipe is left.
    expect(text()).toContain('Only 1 snack fits now: Greek yogurt and honey.');
    await tap('Use it');
    expect(text()).toContain('checked in every ingredient list');
    await tap('Assign');
    expect(text()).toContain('When should it start');
  });

  it('very low calories: Continue only after the tick, and Confirm says so again', async () => {
    reads = fakeMealReads({ clients: (ids) => Promise.resolve(ids.map((id) => clientInfo(id, { minCalories: 2600 }))) });
    await toConfirm();
    expect(text()).toContain('Lowest recommended for Jordan is 2,600.');
    expect(button('Continue')).toBeUndefined();
    act(() => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    await tap('Continue');
    expect(text()).toContain('under Jordan’s recommended 2,600. You ticked this.');
    await tap('Confirm');
    expect(sent()).toHaveLength(1);
  });

  it('recipes that can’t be read: says so, and the draft still works', async () => {
    answers(draftStep());
    await say('Build a meal plan');
    reads = fakeMealReads({ recipes: () => Promise.reject(new Error('x')) });
    await tap('Assign');
    expect(text()).toContain('Nothing changed. Try that again.');
    reads = fakeMealReads();
    await tap('Assign');
    expect(text()).toContain('When should it start');
  });

  it('no recipes', async () => {
    answers({ kind: 'norecipes' });
    await say('Build a meal plan');
    expect(text()).toContain('You have no recipes that fit yet.');
    expect(host.querySelector('a')!.getAttribute('href')).toBe('/nutrition/recipes');
  });
});

describe('Sova meal plan card: when Confirm does not go through', () => {
  it('no answer, then a refusal: the same ids are sent again, and nothing is called done', async () => {
    await toConfirm();
    rpc.mockResolvedValueOnce({ data: null, error: { code: '', message: 'fetch failed' } });
    await tap('Confirm');
    expect(text()).toContain('it won’t be added twice');
    rpc.mockResolvedValueOnce({ data: null, error: { code: '23514' } });
    await tap('Try again');
    expect(text()).toContain('Couldn’t save or assign. Nothing changed.');
    await tap('Try again');
    expect(new Set(sent().map((s) => s.p_plan.id)).size).toBe(1);
    expect(sent()).toHaveLength(3);
    expect(text()).toContain('✓');
  });

  it('a client who switched Sova off is taken off; something changed makes a new card', async () => {
    await toConfirm({ clients: [JORDAN, SAM] });
    rpc.mockResolvedValueOnce({ data: { status: 'off', off: [SAM.id] }, error: null });
    await tap('Confirm');
    expect(text()).toContain(assistantSwitchWords.answer('Sam'));
    reads = fakeMealReads({ clients: (ids) => Promise.resolve(ids.map((id) => clientInfo(id, { mark: 'new' }))) });
    rpc.mockResolvedValueOnce({ data: { status: 'changed', changed: [JORDAN.id] }, error: null });
    await tap('Confirm');
    expect(text()).toContain('something changed for Jordan');
    await tap('Confirm');
    expect(sent().at(-1)!.p_clients).toEqual([{ client_id: JORDAN.id, mark: 'new' }]);
  });

  it('offline, and a start that has passed', async () => {
    await toConfirm();
    online(false);
    expect(text()).toContain('You’re offline. Confirm works when you’re back.');
    expect(button('Confirm')).toBeUndefined();
    online(true);
    rpc.mockResolvedValueOnce({ data: null, error: { code: '22023', hint: 'past_day' } });
    await tap('Confirm');
    await tap('Pick a start');
    expect(text()).toContain('Pick another start');
    expect(button('Next')).toBeDefined(); // the last pick is still there
  });
});

describe('Sova meal plan card: ending a plan', () => {
  it('says what the client keeps, writes once, and the unsaved draft is still there', async () => {
    answers(draftStep(), { kind: 'end', client: JORDAN, runs: [CUT] });
    await say('Build a meal plan');
    await say('End Jordan’s meal plan');
    expect(text()).toContain('Jordan keeps today’s meals. From tomorrow there is no meal plan.');
    expect(text()).toContain('The plan stays in your library. Sova never deletes.');
    rpc.mockResolvedValueOnce({ data: null, error: { code: '42501' } });
    await tap('Confirm');
    expect(text()).toContain('Couldn’t end the plan. It is still running.');
    rpc.mockResolvedValueOnce({ data: { status: 'ended' }, error: null });
    await tap('Try again');
    expect(calls('assistant_end_meal_plan').at(-1)).toEqual({ p_workspace: WS, p_client: JORDAN.id, p_assignment: CUT.assignmentId, p_last_day: TODAY });
    expect(text()).toContain('✓ Jordan’s meal plan “Cut, phase 1” ends today.');
    await tap('Show the draft again');
    expect(button('Assign')).toBeDefined();
  });

  it('nothing to end', async () => {
    answers({ kind: 'end', client: JORDAN, runs: [] });
    await say('End Jordan’s meal plan');
    expect(text()).toContain('Jordan has no meal plan to end.');
    expect(button('Confirm')).toBeUndefined();
  });
});

describe('Sova meal plan card: around the chat', () => {
  it('typed words: looks good, and cancel; a yes never confirms', async () => {
    answers(draftStep());
    await say('Build a meal plan');
    await say('looks good');
    await tap('Thu 7');
    await tap('Next');
    askSova.mockResolvedValueOnce({ thread: { turns: [], clients: [], clientText: false }, answer: { texts: ['Press Confirm.'], views: [], read: [], card: null, error: null } });
    await say('yes');
    expect(sent()).toHaveLength(0);
    await say('cancel');
    expect(text()).toContain('Cancelled. Nothing changed.');
    await tap('Show the draft again');
    expect(button('Assign')).toBeDefined();
    expect(askSova).toHaveBeenCalledTimes(2);
  });

  it('leaving with an unsaved plan asks first, and with a workout too, asks for each', async () => {
    answers(draftStep());
    await say('Build a meal plan');
    askSova.mockResolvedValueOnce({ thread: { turns: [], clients: [], clientText: false }, answer: { texts: [], views: [], read: [], card: null, error: null, workout: { kind: 'draft', draft: lowerDraft() } } });
    await say('Build a workout for Jordan');
    expect(button('Assign')).toBeUndefined(); // only the newest card takes taps
    await tap('Close Sova');
    expect(text()).toContain('Draft workout · not saved');
    await tap('Discard');
    expect(onClose).not.toHaveBeenCalled();
    expect(text()).toContain('It isn’t saved to your meal plans.');
    await tap('Keep editing');
    act(() => buttons().find((b) => b.textContent === 'Show the draft again')!.click()); // the meal plan's: the workout's is below
    await flush();
    expect(button('Assign')).toBeDefined();
    await tap('Close Sova');
    await tap('Discard');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(text()).toContain('Hi, I’m Sova');
  });

  it('give it to more clients: the same plan, a new card for them', async () => {
    await toConfirm();
    await tap('Confirm');
    await tap('Give it to more clients');
    act(() => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    await tap('Pick a start');
    await tap('Next');
    expect(text()).toContain('Already in your meal plans.');
    await tap('Confirm');
    expect(sent()).toHaveLength(2);
    expect(sent()[1]!.p_plan.id).toBe(sent()[0]!.p_plan.id);
    expect(sent()[1]!.p_clients[0]!.client_id).not.toBe(JORDAN.id);
  });

  it('opens in the meal plan builder, unsaved, once', async () => {
    answers(draftStep());
    await say('Build a meal plan');
    act(() => [...host.querySelectorAll('a')].find((a) => a.textContent === 'Open in the meal plan builder')!.click());
    const plan = takeMealFromSova(COACH)!;
    expect(plan).toMatchObject({ name: 'Lean and steady', cycleWeeks: 2 });
    expect(plan.items).toHaveLength(56);
    expect(RECIPES.map((r) => r.versionId)).toContain(plan.items[0]!.refId);
    expect(takeMealFromSova(COACH)).toBeNull();
  });
});
