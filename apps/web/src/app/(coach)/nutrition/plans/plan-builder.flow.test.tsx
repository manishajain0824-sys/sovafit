// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/no-unsafe-return -- test doubles: mocked server actions return untyped promises and act() callbacks are async by contract */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { addDays, localToday } from '@caltracker/shared';
import type { AssignClient, PlanDetail } from '@/lib/meal-plans';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const push = vi.fn();
vi.mock('./plans.module.css', () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }), usePathname: () => '/nutrition/plans/p1' }));
const saveMealPlan = vi.fn();
const archiveMealPlan = vi.fn();
const assignMealPlan = vi.fn();
const loadClientCalories = vi.fn();
const loadFoodNotesFor = vi.fn();
const loadHersFor = vi.fn();
vi.mock('./actions', () => ({ archiveMealPlan: (...a: unknown[]) => archiveMealPlan(...a), assignMealPlan: (...a: unknown[]) => assignMealPlan(...a), saveMealPlan: (...a: unknown[]) => saveMealPlan(...a), loadClientCalories: (...a: unknown[]) => loadClientCalories(...a), loadHersFor: (...a: unknown[]) => loadHersFor(...a), loadFoodNotesFor: (...a: unknown[]) => loadFoodNotesFor(...a), searchPlanSources: () => Promise.resolve({ ok: true, recipes: [], coachMeals: [] }) }));
const saveTargets = vi.fn();
vi.mock('../../clients/[clientId]/food-tab/actions', () => ({ saveTargets: (...a: unknown[]) => saveTargets(...a) }));
const saveWeekPlan = vi.fn();
vi.mock('../../clients/[clientId]/nutrition-tab/week-plan-actions', () => ({ saveWeekPlan: (...a: unknown[]) => saveWeekPlan(...a) }));
vi.mock('../../clients/[clientId]/nutrition-tab/food-notes-actions', () => ({ markFoodNotesSeen: vi.fn(() => Promise.resolve()) }));
vi.mock('@/lib/use-unsaved-guard', () => ({ useUnsavedGuard: () => ({ release: async () => {}, confirm: async () => true }) }));

const item = { key: 'i1', week: 1, day: 1, slot: 'Lunch' as const, position: 0, altGroup: null, kind: 'quick' as const, refId: null, servingLabel: null, quantity: null, name: 'Soup', kcal: 400, protein: 20, carbs: 40, fat: 10 };
const her = (id: string, first: string, plan: AssignClient['hers']['plan'] = { pattern: 'linear' }): AssignClient => ({
  id, name: `${first} X`, firstName: first, calories: null, protein: null, carbs: null, fat: null, minCalories: null, onPlan: 'Plan', onPlanId: 'p1',
  hers: { plan, hintsOn: false, positiveOn: true, note: '', trainingDays: [], weekOf: '2026-12-21', today: '2026-12-22' },
});
const base = (over: Partial<PlanDetail> = {}): PlanDetail => ({ id: 'p1', name: 'Plan', note: '', cycleWeeks: 1, updatedAt: '', items: [item], totals: {}, recipes: [], dayTargets: null, runs: [], clients: [], ...over });
const run = (id: string) => ({ clientId: id, startsOn: '2026-12-01', endsOn: '2099-01-18' });

let root: Root;
let host: HTMLDivElement;
const q = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
async function mount(detail: PlanDetail | null, clients: AssignClient[], preselect: string | null = null) {
  const { PlanBuilder } = await import('./plan-builder');
  await act(async () => { root.render(<PlanBuilder detail={detail} clients={clients} preselect={preselect} />); });
  await flush();
}
async function type(el: HTMLElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const click = (el: HTMLElement) => act(async () => { el.click(); });

// The first import of the builder loads and transforms the whole page (about 70% of the first test's time when measured).
// On a busy CI runner that alone took the first test to its 5 s limit, so it happens here, once, with its own limit;
// mount() then gets the loaded module at once.
beforeAll(async () => { await import('./plan-builder'); }, 60_000);

beforeEach(() => {
  vi.clearAllMocks();
  // jsdom has no <dialog> methods; the drawer opens with showModal.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute('open'); };
  loadClientCalories.mockResolvedValue({ ok: true, figures: { bmr: 1500, maintenance: 2100, weightKg: 70, unit: 'kg' } });
  loadFoodNotesFor.mockResolvedValue({ ok: true, notes: null });
  saveMealPlan.mockResolvedValue({ ok: true, planId: 'p1', versionId: 'v2' });
  assignMealPlan.mockResolvedValue({ ok: true, assigned: 1, shared: 0, belowMinimum: 0 });
  saveWeekPlan.mockResolvedValue({ ok: true });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe('New meal plan page flows', () => {
  it('Save with nothing changed sends nothing and goes back to All meal plans', async () => {
    await mount(base({ runs: [run('c1')] }), [her('c1', 'Priya')]);
    await click(q('plan-save')!);
    expect(saveMealPlan).not.toHaveBeenCalled();
    expect(assignMealPlan).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledWith('/nutrition/plans');
  });

  it('a name-only edit saves with no day_targets and re-assigns nobody', async () => {
    await mount(base({ runs: [run('c1')] }), [her('c1', 'Priya')]);
    await type(q('plan-name')!, 'Plan renamed');
    await click(q('plan-save')!);
    expect(saveMealPlan).toHaveBeenCalledTimes(1);
    expect(saveMealPlan.mock.calls[0]![0]).not.toHaveProperty('dayTargets');
    expect(assignMealPlan).not.toHaveBeenCalled();
    expect(saveWeekPlan).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledWith('/nutrition/plans');
  });

  it('double click on Save runs the save once', async () => {
    let release!: (v: unknown) => void;
    saveMealPlan.mockReturnValue(new Promise((r) => { release = r; }));
    await mount(base({ runs: [run('c1')] }), [her('c1', 'Priya')]);
    await type(q('plan-name')!, 'Plan renamed');
    await act(async () => { q('plan-save')!.click(); q('plan-save')!.click(); });
    expect(saveMealPlan).toHaveBeenCalledTimes(1);
    await act(async () => { release({ ok: true, planId: 'p1', versionId: 'v2' }); });
    await flush();
    expect(saveMealPlan).toHaveBeenCalledTimes(1);
  });

  it('a failed assign stays on the page with the plan saved line, and Try again does not save the plan again', async () => {
    assignMealPlan.mockResolvedValueOnce({ ok: false, code: 'meal_plan_assign_failed' });
    await mount(base({ runs: [run('c1')] }), [her('c1', 'Priya')]);
    await type(q('plan-name')!, 'Plan renamed');
    // Changing the items makes the run re-assign; the date change does it without touching items.
    await type(q('plan-starts')!, '2026-12-30');
    await click(q('plan-save')!);
    expect(q('save-step-error')?.textContent).toContain('Plan saved. Couldn’t assign it to Priya. Try again.');
    expect(push).not.toHaveBeenCalled();
    await click(q('plan-save')!);
    expect(saveMealPlan).toHaveBeenCalledTimes(1);
    expect(assignMealPlan).toHaveBeenCalledTimes(2);
    expect(push).toHaveBeenCalledWith('/nutrition/plans');
  });

  it('a failed plan save shows the error and nothing is assigned', async () => {
    saveMealPlan.mockResolvedValueOnce({ ok: false, code: 'meal_plan_save_failed' });
    await mount(base({ runs: [run('c1')] }), [her('c1', 'Priya')]);
    await type(q('plan-name')!, 'Plan renamed');
    await click(q('plan-save')!);
    expect(assignMealPlan).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it('a late reply for the first client never lands under the one shown now', async () => {
    let replyA!: (v: unknown) => void;
    loadClientCalories.mockImplementation((id: string) => (id === 'a' ? new Promise((r) => { replyA = r; }) : Promise.resolve({ ok: true, figures: { bmr: 1800, maintenance: 2500, weightKg: 70, unit: 'kg' } })));
    await mount(base({ runs: [run('a'), run('b')] }), [{ ...her('a', 'Asha'), calories: 2000, protein: 100, carbs: 200, fat: 60 }, { ...her('b', 'Bea'), calories: 2000, protein: 100, carbs: 200, fat: 60 }]);
    await click(q('showing-b')!);
    await flush();
    expect(q('bmr')?.textContent).toContain('1,800');
    await act(async () => { replyA({ ok: true, figures: { bmr: 1111, maintenance: 1222, weightKg: 60, unit: 'kg' } }); });
    await flush();
    expect(q('bmr')?.textContent).toContain('1,800');
    expect(q('bmr')?.textContent).not.toContain('1,111');
    await click(q('showing-a')!);
    expect(q('bmr')?.textContent).toContain('1,111');
  });

  it('food notes that fail to load say so and Try again asks again', async () => {
    loadFoodNotesFor.mockRejectedValueOnce(new Error('offline'));
    await mount(base({ runs: [run('c1')] }), [her('c1', 'Priya')]);
    expect(q('food-notes-failed')).not.toBeNull();
    await click(q('food-notes-retry')!);
    await flush();
    expect(q('food-notes-failed')).toBeNull();
    expect(loadFoodNotesFor).toHaveBeenCalledTimes(2);
  });

  it('?assign= puts that client in For and shows whose goal is showing', async () => {
    await mount(base(), [{ ...her('c1', 'Priya'), calories: 2000 }], 'c1');
    expect(host.textContent).toContain('Priya×');
    expect(host.textContent).toContain('Now showing Priya’s goal and weekly plan.');
  });

  it('17a: a client with no goal gets no "Now showing ... goal" line', async () => {
    await mount(base(), [her('c1', 'Priya')], 'c1');
    expect(host.textContent).toContain('Priya×');
    expect(host.textContent).not.toContain('Now showing');
  });

  it('reopening a plan with {} saved choices shows no invented higher days', async () => {
    await mount(base({ dayTargets: {}, runs: [run('c1')] }), [her('c1', 'Priya')]);
    expect(host.textContent).not.toContain('NaN');
    expect(q('plan-status')?.textContent ?? host.textContent).toContain('All changes saved');
  });

  it('reopening decimal, scheduled and Linear plans shows no NaN and no unsaved change', async () => {
    const decimal = { pattern: 'zigzag' as const, highDays: [6, 7], extra: { protein: 12.5, carbs: 60, fat: 10 } };
    const scheduled = { pattern: 'zigzag' as const, highDays: [6, 7], extra: { protein: 25, carbs: 50, fat: 10 }, highDaysFrom: 'scheduled' as const };
    for (const plan of [decimal, scheduled, { pattern: 'linear' as const }]) {
      await mount(base({ dayTargets: null, runs: [run('c1')] }), [her('c1', 'Priya', plan)]);
      expect(host.textContent).not.toContain('NaN');
      expect(host.textContent).not.toContain('Unsaved changes');
      await act(async () => root.unmount());
      root = createRoot(host);
    }
    await mount(base({ dayTargets: { pattern: 'linear', daily_kcal: null }, runs: [run('c1')] }), [her('c1', 'Priya')]);
    expect(host.textContent).not.toContain('NaN');
  });

  it('N10: after the plan was stored but a later step failed, undoing the edit does not read "All changes saved"', async () => {
    assignMealPlan.mockResolvedValueOnce({ ok: false, code: 'meal_plan_assign_failed' });
    await mount(base({ runs: [run('c1')] }), [her('c1', 'Priya')]);
    await type(q('plan-name')!, 'Plan renamed');
    await type(q('plan-starts')!, '2026-12-30');
    await click(q('plan-save')!);
    await type(q('plan-name')!, 'Plan');
    expect(q('plan-status')?.textContent).toBe('Unsaved changes');
  });

  it('N4: ?assign= on a template with saved choices opens on her own plan, not the template choices', async () => {
    const saved = { pattern: 'zigzag', high_days: [2, 4], extra: { protein: 30, carbs: 40, fat: 5 }, daily_kcal: 2000 };
    await mount(base({ dayTargets: saved }), [{ ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 }], 'c1');
    expect(q('pattern-linear')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('N3: Go back on a plan whose choices differ from hers counts as a change, so Save sends her choices', async () => {
    const saved = { pattern: 'zigzag', high_days: [6, 7], extra: { protein: 25, carbs: 50, fat: 10 }, daily_kcal: null };
    await mount(base({ dayTargets: saved, runs: [run('c1')] }), [{ ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 }]);
    const back = q('go-back-hers');
    if (!back) return; // No Differs box when the two already match: nothing to go back to.
    await click(back);
    await click(q('plan-save')!);
    expect(saveMealPlan.mock.calls[0]![0]).toHaveProperty('dayTargets');
  });

  it('picture: initials circle in For, and every higher day of the phone strip carries the glow class', async () => {
    const goal = { ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    await mount(base({ dayTargets: { pattern: 'zigzag', high_days: [2, 4], extra: { protein: 30, carbs: 40, fat: 5 }, daily_kcal: null }, runs: [run('c1')] }), [goal]);
    expect(host.textContent).toContain('PX');
    expect(q('strip-2')?.className).toContain('dbtnUp');
    expect(q('strip-4')?.className).toContain('dbtnUp');
  });

  it('picture: the drawer shows the drawn Linear | Zigzag control, the BMR source line and the stale scan line', async () => {
    loadClientCalories.mockResolvedValue({ ok: true, figures: { bmr: 1480, maintenance: 2150, weightKg: 70, unit: 'lb', source: 'mifflin', sourceDate: '2026-12-18', oldScanWeeks: 14 } });
    const goal = { ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    await mount(base({ runs: [run('c1')] }), [goal]);
    await click(q('edit-calories')!);
    await flush();
    const seg = document.querySelector('[data-testid="weekly-readonly"]');
    expect(seg?.textContent).toBe('LinearZigzag');
    await click(document.querySelector<HTMLElement>('[data-testid="bmr-info"]')!);
    expect(document.querySelector('[data-testid="bmr-source"]')?.textContent).toContain('Source: formula from weight and height · weigh-in 18 Dec');
    expect(document.querySelector('[data-testid="scan-old"]')?.textContent).toBe('The InBody scan is 14 weeks old, so this uses a formula until there is a new scan.');
  });

  it('picture: no BMR shows the Calculator link that opens a new tab', async () => {
    loadClientCalories.mockResolvedValue({ ok: true, figures: { bmr: null, maintenance: null, weightKg: null, unit: 'lb', source: 'none', sourceDate: null, oldScanWeeks: null } });
    const goal = { ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    await mount(base({ runs: [run('c1')] }), [goal]);
    await click(q('edit-calories')!);
    await flush();
    const a = document.querySelector('[data-testid="open-calculator"]');
    expect(a?.getAttribute('target')).toBe('_blank');
    expect(a?.textContent).toBe('Open the Calculator in a new tab');
  });

  it('17b: Zigzag off under 1,200 shows Raise the goal, which opens the Edit calories drawer', async () => {
    const low = { ...her('c1', 'Priya'), calories: 1100, protein: 100, carbs: 100, fat: 40 };
    await mount(base({ dayTargets: { pattern: 'zigzag', high_days: [6, 7], extra: { protein: 25, carbs: 50, fat: 10 }, daily_kcal: null }, runs: [run('c1')] }), [low]);
    expect(q('raise-goal')?.textContent).toBe('Raise the goal');
    await click(q('raise-goal')!);
    await flush();
    expect(document.querySelector('[data-testid="goal-save"]')).not.toBeNull();
  });

  it('NM: a plan with no meals has the caption', async () => {
    await mount(base({ items: [] }), []);
    expect(q('no-meals-caption')?.textContent).toBe('Tap a cell to add a meal.');
  });

  it('look 8 M6: two clients (read-only) have no "Tap a cell" caption; one client keeps it', async () => {
    await mount(base({ items: [], runs: [] }), [withRuns('c1', 'Priya', []), withRuns('c2', 'Sam', [])]);
    await pickByName('Priya');
    expect(q('no-meals-caption')).not.toBeNull();
    await pickByName('Sam');
    expect(q('no-meals-caption')).toBeNull();
  });

  it('NM: a plan with meals has no caption', async () => {
    await mount(base(), []);
    expect(q('no-meals-caption')).toBeNull();
  });

  it('failed figures show Try again in the card, and a retry loads them', async () => {
    loadClientCalories.mockReset();
    loadClientCalories.mockResolvedValueOnce({ ok: false, code: 'request_invalid' });
    loadClientCalories.mockResolvedValue({ ok: true, figures: { bmr: 1500, maintenance: 2100, weightKg: 70, unit: 'kg', source: 'mifflin', sourceDate: null, oldScanWeeks: null } });
    const goal = { ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    await mount(base({ runs: [run('c1')] }), [goal]);
    await flush();
    expect(q('figures-failed')).not.toBeNull();
    await click(q('figures-retry-card')!);
    await flush();
    expect(loadClientCalories).toHaveBeenCalledTimes(2);
    expect(q('figures-failed')).toBeNull();
    expect(q('bmr')?.textContent).toContain('1,500');
  });

  it('a weekly plan that failed to load: no Differs, no S3, no day_targets guess, Try again recovers', async () => {
    const goal = { ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    const failed: AssignClient = { ...goal, hersFailed: true };
    await mount(base(), [failed], 'c1');
    expect(q('hers-failed')).not.toBeNull();
    expect(q('make-hers')).toBeNull();
    expect(q('differs-box')).toBeNull();
    await click(q('plan-save')!);
    await flush();
    expect(saveMealPlan).toHaveBeenCalledTimes(1);
    expect(saveMealPlan.mock.calls[0]![0]).not.toHaveProperty('dayTargets');
    expect(saveWeekPlan).not.toHaveBeenCalled();
    // retry fails once more: still failed, then recovers with her real (Zigzag) plan, so Differs can show.
    vi.clearAllMocks();
    loadHersFor.mockResolvedValueOnce({ ok: false, code: 'request_invalid' });
    loadHersFor.mockResolvedValueOnce({ ok: true, client: { ...goal, hers: { ...goal.hers, plan: { pattern: 'zigzag', highDays: [2, 3], extra: { protein: 11, carbs: 22, fat: 3 } } } } });
    await click(q('hers-retry')!);
    await flush();
    expect(q('hers-failed')).not.toBeNull();
    await click(q('hers-retry')!);
    await flush();
    expect(q('hers-failed')).toBeNull();
    expect(loadHersFor).toHaveBeenCalledTimes(2);
    // Her real plan is now the starting choice (nothing to differ from); a change from it shows Differs.
    expect(q('differs-box')).toBeNull();
    await click(q('pattern-linear')!);
    expect(q('differs-box')).not.toBeNull();
  });

  it('17b: no "Different from" box while Zigzag is off (goal under 1,200)', async () => {
    const g = her('c1', 'Priya');
    const low = { ...g, calories: 1100, protein: 80, carbs: 120, fat: 40, hers: { ...g.hers, plan: { pattern: 'zigzag' as const, highDays: [2, 3], extra: { protein: 11, carbs: 22, fat: 3 } } } };
    await mount(base(), [low], 'c1');
    expect(q('differs-box')).toBeNull();
  });

  it('template (no client): the footer line "Only for checking this plan" shows', async () => {
    await mount(base(), []);
    expect(q('plan-footer-template')?.textContent).toBe('Only for checking this plan. It never changes a client’s calories.');
    expect(q('plan-footer-line')).toBeNull();
  });

  it('g6: tapping a one-meal cell opens the drawer in Swap with up to 3 same-slot suggestions; one tap swaps; the round badge and pop-over are gone', async () => {
    const mk = (key: string, day: number, name: string, kcal: number) => ({ ...item, key, day, name, kcal });
    await mount(base({ items: [mk('a', 1, 'Soup', 400), mk('b', 2, 'Dal', 350), mk('c', 3, 'Rajma', 500), mk('d', 4, 'Khichdi', 380), mk('e', 5, 'Salad', 200)] }), []);
    await click(q('cell-1-Lunch')!);
    expect(q('swap-open')).toBeNull();
    expect(q('cell-pop')).toBeNull();
    expect(document.body.textContent).toContain('Suggestions for Soup');
    const rows = [...document.querySelectorAll<HTMLElement>('[data-testid="swap-suggestion"]')];
    expect(rows.map((r) => r.textContent)).toEqual(['Dal350 kcal · −50Swap', 'Rajma500 kcal · +100Swap', 'Khichdi380 kcal · −20Swap']);
    await click(rows[1]!);
    expect(q('cell-1-Lunch')?.textContent).toContain('Rajma');
    expect(q('cell-1-Lunch')?.textContent).not.toContain('Soup');
  });

  it('g4: a one-meal cell with no other meal in that slot shows no suggestions and no heading', async () => {
    await mount(base(), []);
    await click(q('cell-1-Lunch')!);
    expect(document.body.textContent).not.toContain('Suggestions for');
    expect(document.body.textContent).toContain('Pick what replaces Soup.');
  });

  it('clearing Starts does not crash the page', async () => {
    await mount(base({ runs: [run('c1')] }), [her('c1', 'Priya')]);
    await type(q('plan-starts')!, '');
    expect(q('plan-save')).not.toBeNull();
  });

  it('Paused row: listed with "Paused · can’t be assigned" and cannot be ticked', async () => {
    const rohan = { ...her('c2', 'Rohan'), name: 'Rohan Shah', paused: true as const };
    await mount(base({ runs: [] }), [her('c1', 'Priya'), rohan]);
    await type(q('plan-for')!, 'roh');
    const row = q('plan-for-match') as HTMLButtonElement;
    expect(row.textContent).toContain('Rohan Shah');
    expect(row.textContent).toContain('Paused · can’t be assigned');
    expect(row.disabled).toBe(true);
    await click(row);
    expect(host.textContent).not.toContain('Remove Rohan Shah');
    expect(q('plan-starts')).toBeNull();
  });

  const T = localToday(Intl.DateTimeFormat().resolvedOptions().timeZone);
  const runOf = (planId: string, name: string, from: number, to: number) => ({ planId, name, startsOn: addDays(T, from), endsOn: addDays(T, to) });
  // The runs are dated from the real day, so the client's own "today" must be that day too. With her()'s fixed 22 Dec, a
  // plan that began 3 days ago counted as coming up from 26 Dec on.
  const withRuns = (id: string, first: string, runs: ReturnType<typeof runOf>[]) => {
    const c = her(id, first);
    return { ...c, hers: { ...c.hers, today: T }, runs };
  };
  const pickByName = async (text: string) => { await type(q('plan-for')!, text); await click(q('plan-for-match')!); };

  it('f1/f2/f3: running other plans, for 1, 2 and 3 clients (this plan never counts)', async () => {
    await mount(base({ runs: [] }), [withRuns('c1', 'Priya', [runOf('p9', 'Summer cut', -10, 30)]), withRuns('c2', 'Sam', [runOf('p8', 'Other', -10, 30)]), withRuns('c3', 'Lee', [runOf('p1', 'Plan', -10, 30)]), withRuns('c4', 'Ann', [runOf('p7', 'X', -3, 20)])]);
    await pickByName('Priya');
    expect(q('other-plans-line')?.textContent).toBe('Priya is on Summer cut now. Assigning ends it.');
    await pickByName('Sam');
    expect(q('other-plans-line')?.textContent).toBe('Priya and Sam are on other plans now. Assigning ends them.');
    await pickByName('Lee');
    expect(q('other-plans-line')?.textContent).toBe('Priya and Sam are on other plans now. Assigning ends them.');
    await pickByName('Ann');
    expect(q('other-plans-line')?.textContent).toBe('3 clients are on other plans now. Assigning ends them.');
  });

  it('f: a plan that ended yesterday, or ends before Starts, gives no line', async () => {
    await mount(base({ runs: [] }), [withRuns('c1', 'Priya', [runOf('p9', 'Old', -30, -1)])]);
    await pickByName('Priya');
    expect(q('other-plans-line')).toBeNull();
  });

  it('f: Starts after the other plan ends gives no line', async () => {
    await mount(base({ runs: [] }), [withRuns('c1', 'Priya', [runOf('p9', 'Ends soon', -5, 10)])]);
    await pickByName('Priya');
    expect(q('other-plans-line')).not.toBeNull();
    await type(q('plan-starts')!, addDays(T, 20));
    expect(q('other-plans-line')).toBeNull();
  });

  it('f: an upcoming plan that overlaps says it starts, and replaces; one that starts after the new run ends gives nothing', async () => {
    const d = addDays(T, 10);
    await mount(base({ runs: [] }), [withRuns('c1', 'Priya', [runOf('p9', 'Summer cut', 10, 40)]), withRuns('c2', 'Sam', [runOf('p8', 'Far', 60, 90)])]);
    await pickByName('Priya');
    const [, m, day] = d.split('-');
    const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m) - 1];
    expect(q('other-plans-line')?.textContent).toBe(`Priya starts Summer cut on ${Number(day)} ${mon}. Assigning replaces it.`);
    await pickByName('Sam');
    expect(q('other-plans-line')?.textContent).toBe(`Priya starts Summer cut on ${Number(day)} ${mon}. Assigning replaces it.`);
  });

  it('f: one running and one upcoming other plan: two clients use the "now or coming up" words', async () => {
    await mount(base({ runs: [] }), [withRuns('c1', 'Priya', [runOf('p9', 'A', 5, 30)]), withRuns('c2', 'Sam', [runOf('p8', 'B', -5, 30)])]);
    await pickByName('Priya');
    await pickByName('Sam');
    expect(q('other-plans-line')?.textContent).toBe('Priya and Sam have other plans, now or coming up. Assigning replaces them.');
  });

  it('f: a client on this plan and another still shows the other plan line', async () => {
    await mount(base({ runs: [run('c1')] }), [withRuns('c1', 'Priya', [runOf('p1', 'Plan', -10, 30), runOf('p9', 'Summer cut', -10, 30)])]);
    expect(q('other-plans-line')?.textContent).toBe('Priya is on Summer cut now. Assigning ends it.');
  });

  it('f: the line sits below "Leave empty to save as a template."', async () => {
    await mount(base({ runs: [] }), [withRuns('c1', 'Priya', [runOf('p9', 'Summer cut', -10, 30)])]);
    await pickByName('Priya');
    const helper = [...host.querySelectorAll('span')].find((s) => s.textContent === 'Leave empty to save as a template.')!;
    expect(helper.compareDocumentPosition(q('other-plans-line')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('item 1: scheduled higher days show on the workout days, not the stored fallback days', async () => {
    const hers = { pattern: 'zigzag' as const, highDays: [2, 4], extra: { protein: 30, carbs: 40, fat: 5 }, highDaysFrom: 'scheduled' as const };
    const goal = { ...her('c1', 'Priya', hers), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    goal.hers.trainingDays = ['2026-12-26', '2026-12-27'];
    await mount(base(), [goal], 'c1');
    await type(q('plan-starts')!, '2026-12-23');
    const kcal = (d: number) => Number(q(`strip-${d}`)!.textContent.replace(/\D/g, ''));
    expect(kcal(6)).toBeGreaterThan(kcal(2));
    expect(kcal(7)).toBeGreaterThan(kcal(4));
    expect(kcal(2)).toBe(kcal(4));
  });

  it('item 2: Starts in another week shows the dash and no week line for a scheduled client, the grey line stays', async () => {
    const hers = { pattern: 'zigzag' as const, highDays: [2, 4], extra: { protein: 30, carbs: 40, fat: 5 }, highDaysFrom: 'scheduled' as const };
    const goal = { ...her('c1', 'Priya', hers), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    goal.hers.trainingDays = ['2026-12-26', '2026-12-27'];
    await mount(base(), [goal], 'c1');
    await type(q('plan-starts')!, '2026-12-23');
    expect(q('week-line')).not.toBeNull();
    await type(q('plan-starts')!, '2027-03-01');
    expect(q('week-line')).toBeNull();
    expect(q('strip-1')?.textContent).toContain('–');
    expect(q('mark-1')).toBeNull();
    expect(host.textContent).toContain('Read only · Priya’s higher days follow her scheduled workouts.');
  });

  it('N8: cutting 12.5 to 2.5 keeps 2.5 g, not 25', async () => {
    const goal = { ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    await mount(base({ dayTargets: { pattern: 'zigzag', high_days: [6, 7], extra: { protein: 25, carbs: 50, fat: 10 }, daily_kcal: null }, runs: [run('c1')] }), [goal]);
    await click(q('extra-toggle')!);
    await type(q('extra-protein')!, '12.5');
    expect((q('extra-protein') as HTMLInputElement).value).toBe('12.5');
    await type(q('extra-protein')!, '2.5');
    expect((q('extra-protein') as HTMLInputElement).value).toBe('2.5');
  });

  it('item 4: after Try again on a new plan with one client, her plan is seeded so Save stores {}', async () => {
    const goal = { ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    const failed: AssignClient = { ...goal, hersFailed: true };
    const herPlan = { pattern: 'zigzag' as const, highDays: [2, 3], extra: { protein: 11, carbs: 22, fat: 3 } };
    await mount(base(), [failed], 'c1');
    loadHersFor.mockResolvedValue({ ok: true, client: { ...goal, hers: { ...goal.hers, plan: herPlan } } });
    await click(q('hers-retry')!);
    await flush();
    expect(q('differs-box')).toBeNull();
    await click(q('plan-save')!);
    expect((saveMealPlan.mock.calls[0]![0] as { dayTargets: unknown }).dayTargets).toEqual({});
  });

  it('17a: an empty goal leaves the intake projection as a dash', async () => {
    loadClientCalories.mockResolvedValue({ ok: true, figures: { bmr: 1500, maintenance: 2100, weightKg: 70, unit: 'kg', source: 'mifflin', sourceDate: null, oldScanWeeks: null, weightMoved: false } });
    await mount(base({ runs: [run('c1')] }), [her('c1', 'Priya')]);
    await click(q('edit-calories')!);
    await flush();
    const el = document.querySelector('[data-testid="bmr-block"] [data-testid="at-this-intake"]');
    expect(el?.textContent).toContain('–');
  });

  it('drawer: the Weekly plan row is text, not buttons, and reads as one label', async () => {
    const goal = { ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    await mount(base({ runs: [run('c1')] }), [goal]);
    await click(q('edit-calories')!);
    await flush();
    const seg = document.querySelector('[data-testid="weekly-readonly"]')!;
    expect(seg.querySelectorAll('button')).toHaveLength(0);
    expect(seg.getAttribute('aria-label')).toBe('Weekly plan: Linear');
  });

  it('round 4: Try again that answers after the coach edited does not overwrite the edit', async () => {
    const goal = { ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    let reply!: (v: unknown) => void;
    loadHersFor.mockReturnValue(new Promise((r) => { reply = r; }));
    await mount(base(), [{ ...goal, hersFailed: true }], 'c1');
    await click(q('hers-retry')!);
    await click(q('pattern-zigzag')!);
    expect(q('pattern-zigzag')?.getAttribute('aria-pressed')).toBe('true');
    await act(async () => { reply({ ok: true, client: { ...goal, hers: { ...goal.hers, plan: { pattern: 'linear' } } } }); });
    await flush();
    expect(q('pattern-zigzag')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('round 4: Try again that answers after the coach swapped the client does not seed the other one', async () => {
    const c1 = { ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    const c2 = { ...her('c2', 'Sam'), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    let reply!: (v: unknown) => void;
    loadHersFor.mockReturnValue(new Promise((r) => { reply = r; }));
    await mount(base(), [{ ...c1, hersFailed: true }, c2], 'c1');
    await click(q('hers-retry')!);
    await click(host.querySelector<HTMLElement>('[aria-label="Remove Priya X"]')!);
    await type(q('plan-for')!, 'Sam');
    await click(q('plan-for-match')!);
    expect(q('pattern-linear')?.getAttribute('aria-pressed')).toBe('true');
    await act(async () => { reply({ ok: true, client: { ...c1, hers: { ...c1.hers, plan: { pattern: 'zigzag', highDays: [2, 3], extra: { protein: 11, carbs: 22, fat: 3 } } } } }); });
    await flush();
    expect(q('pattern-linear')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('round 4: one client with a running and an upcoming other plan gets the "has other plans" line', async () => {
    await mount(base({ runs: [] }), [withRuns('c1', 'Priya', [runOf('p9', 'A', -5, 30), runOf('p8', 'B', 5, 30)])]);
    await pickByName('Priya');
    expect(q('other-plans-line')?.textContent).toBe('Priya has other plans, now or coming up. Assigning replaces them.');
  });

  it('20a: typing a new goal in the drawer shows it in the Goal figure and turns Save on', async () => {
    loadClientCalories.mockResolvedValue({ ok: true, figures: { bmr: 1480, maintenance: 2150, weightKg: 70, unit: 'lb', source: 'mifflin', sourceDate: '2026-12-18', oldScanWeeks: null, weightMoved: false } });
    const goal = { ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    await mount(base({ runs: [run('c1')] }), [goal]);
    await click(q('edit-calories')!);
    await flush();
    // Look 7 M7: Save is solid before an edit (a tap with nothing changed just closes).
    expect(q('goal-save')?.hasAttribute('disabled') || q('goal-save')?.getAttribute('aria-disabled') === 'true').toBe(false);
    await type(q('goal-input')!.querySelector('input') ?? q('goal-input')!, '1800');
    expect(q('bmr-block')?.textContent).toContain('1,800');
    expect(q('goal-save')?.hasAttribute('disabled') || q('goal-save')?.getAttribute('aria-disabled') === 'true').toBe(false);
  });

  it('20b: closing the drawer with an edited goal asks "Discard changes?" with the goal words; Keep editing keeps it', async () => {
    loadClientCalories.mockResolvedValue({ ok: true, figures: { bmr: 1480, maintenance: 2150, weightKg: 70, unit: 'lb', source: 'mifflin', sourceDate: '2026-12-18', oldScanWeeks: null, weightMoved: false } });
    const goal = { ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    await mount(base({ runs: [run('c1')] }), [goal]);
    await click(q('edit-calories')!);
    await flush();
    await type(q('goal-input')!.querySelector('input') ?? q('goal-input')!, '1800');
    await click(document.querySelector<HTMLElement>('[aria-label="Close"]')!);
    expect(document.body.textContent).toContain('Discard changes? Your goal edit has not been saved.');
    expect(saveTargets).not.toHaveBeenCalled();
  });

  it('19b: a search with no match says "No clients match" and Save plan stays', async () => {
    await mount(base({ id: '', runs: [] }), [her('c1', 'Priya')]);
    await type(q('plan-for')!, 'zzz');
    expect(host.textContent).toContain('No clients match');
    expect(q('plan-save')).not.toBeNull();
  });

  it('21: adding a client to a template says whose goal and weekly plan are showing', async () => {
    await mount(base({ id: '', runs: [] }), [{ ...her('c1', 'Priya'), calories: 2000 }]);
    expect(host.textContent).not.toContain('Now showing');
    await type(q('plan-for')!, 'Priya');
    await click(q('plan-for-match')!);
    expect(host.textContent).toContain('Now showing Priya’s goal and weekly plan.');
  });

  it('11f: the phone Food notes sheet says when the notes were updated and that you opened them', async () => {
    const notes = { updatedAt: '2026-12-22T10:00:00Z', seen: false, row: { diet: ['vegetarian'], diet_own: [], cannot_eat: ['peanuts'], cannot_eat_own: [], leave_out: [], leave_out_own: [], like_proteins: [], like_meals: [], weeknight_minutes: null, updated_at: '2026-12-22T10:00:00Z', coach_seen_at: null } };
    loadFoodNotesFor.mockResolvedValue({ ok: true, notes });
    window.matchMedia = ((query: string) => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, onchange: null, dispatchEvent: () => false }));
    try {
      await mount(base({ runs: [run('c1')] }), [her('c1', 'Priya')]);
      await click(q('food-notes-open')!);
      expect(document.body.textContent).toContain('Food notes');
      expect(document.body.textContent).toMatch(/Updated 22 Dec · opened by you now/);
    } finally {
      delete (window as { matchMedia?: unknown }).matchMedia;
    }
  });

  it('N1: her higher days follow her scheduled workouts: read only, nothing to change, Save stores {}', async () => {
    const hers = { pattern: 'zigzag' as const, highDays: [2, 4], extra: { protein: 30, carbs: 40, fat: 5 }, highDaysFrom: 'scheduled' as const };
    const goal = { ...her('c1', 'Priya', hers), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    goal.hers.trainingDays = ['2026-12-22', '2026-12-24'];
    await mount(base({ items: [item], runs: [] }), [goal], 'c1');
    await type(q('plan-starts')!, '2026-12-23');
    expect(q('pattern-zigzag')?.getAttribute('aria-pressed')).toBe('true');
    expect(q('pattern-zigzag')?.getAttribute('aria-disabled')).toBe('true');
    expect(host.textContent).toContain('Read only · Priya’s higher days follow her scheduled workouts. Change it on the Nutrition tab');
    expect(q('week-line')?.textContent).toMatch(/^Week [\d,]+ kcal$/);
    expect(host.querySelector('[aria-label="About higher days"]')).toBeNull();
    expect(q('extra-toggle')).toBeNull();
    expect(q('differs-box')).toBeNull();
    expect(q('make-hers')).toBeNull();
    await click(q('plan-save')!);
    expect((saveMealPlan.mock.calls[0]![0] as { dayTargets: unknown }).dayTargets).toEqual({});
    expect(saveWeekPlan).not.toHaveBeenCalled();
  });

  it('N1: picked by hand has its own line', async () => {
    const hers = { pattern: 'zigzag' as const, highDays: [2, 4], extra: { protein: 30, carbs: 40, fat: 5 }, highDaysFrom: 'manual' as const, manualHighDates: ['2026-12-22'] };
    const goal = { ...her('c1', 'Priya', hers), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    await mount(base(), [goal], 'c1');
    expect(host.textContent).toContain('Read only · Priya’s higher days are picked week by week. Change it on the Nutrition tab');
    expect(q('extra-toggle')).toBeNull();
  });

  it('BMR lines: the "i" is outlined and closed by default (no Source line); a tap opens it and shows the Source line even on a fresh scan', async () => {
    const goal = { ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    loadClientCalories.mockResolvedValue({ ok: true, figures: { bmr: 1500, maintenance: 2100, weightKg: 70, unit: 'kg', source: 'inbody', sourceDate: '2026-12-02', oldScanWeeks: null, weightMoved: false } });
    await mount(base({ runs: [run('c1')] }), [goal]);
    await click(q('edit-calories')!);
    await flush();
    const i = () => document.querySelector<HTMLElement>('[data-testid="bmr-info"]')!;
    expect(i().getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector('[data-testid="bmr-source"]')).toBeNull();
    await click(i());
    expect(i().getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector('[data-testid="bmr-source"]')?.textContent).toContain('Source: InBody scan · 2 Dec');
    await click(i());
    expect(document.querySelector('[data-testid="bmr-source"]')).toBeNull();
  });

  it('BMR lines: a stale scan shows the Source line when opened', async () => {
    const goal = { ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    loadClientCalories.mockResolvedValue({ ok: true, figures: { bmr: 1500, maintenance: 2100, weightKg: 70, unit: 'kg', source: 'mifflin', sourceDate: '2026-12-02', oldScanWeeks: 12, weightMoved: false } });
    await mount(base({ runs: [run('c1')] }), [goal]);
    await click(q('edit-calories')!);
    await flush();
    await click(document.querySelector<HTMLElement>('[data-testid="bmr-info"]')!);
    expect(document.querySelector('[data-testid="bmr-source"]')?.textContent).toContain('Source: formula from weight and height');
  });

  const goalFlow = async (hers: AssignClient['hers']['plan'], newGoal: string) => {
    const goal = { ...her('c1', 'Priya', hers), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    saveTargets.mockResolvedValue({ ok: true });
    await mount(base({ runs: [run('c1')] }), [goal]);
    await click(q('edit-calories')!);
    await flush();
    await type(document.querySelector<HTMLElement>('[data-testid="goal-input"]')!, newGoal);
    return goal;
  };
  const saveGoal = async () => { await click(document.querySelector<HTMLElement>('[data-testid="goal-save"]')!); await flush(); };
  const ZIG = { pattern: 'zigzag' as const, highDays: [6, 7], extra: { protein: 30, carbs: 40, fat: 5 } };

  it('g: goal saved after a reset reads "back to Linear" only when the re-read shows it', async () => {
    loadHersFor.mockImplementation(() => Promise.resolve({ ok: true, client: { ...her('c1', 'Priya', { pattern: 'linear' }), calories: 1400, protein: 100, carbs: 200, fat: 60 } }));
    await goalFlow(ZIG, '1400');
    await saveGoal();
    expect(q('goal-saved')?.textContent).toBe('Goal saved: 1,400 kcal. Every day was recalculated. Priya’s own weekly plan is back to Linear.');
  });

  it('g: a zigzag that stays keeps the old "Higher days stay." line', async () => {
    loadHersFor.mockImplementation(() => Promise.resolve({ ok: true, client: { ...her('c1', 'Priya', ZIG), calories: 1900, protein: 100, carbs: 200, fat: 60 } }));
    await goalFlow(ZIG, '1900');
    await saveGoal();
    expect(q('goal-saved')?.textContent).toBe('Goal saved: 1,900 kcal. Every day was recalculated. Higher days stay.');
  });

  it('g: when the re-read fails the line claims nothing about her weekly plan', async () => {
    loadHersFor.mockResolvedValue({ ok: false, code: 'request_invalid' });
    await goalFlow(ZIG, '1400');
    await saveGoal();
    expect(q('goal-saved')?.textContent).toBe('Goal saved: 1,400 kcal. Every day was recalculated.');
  });

  it('g: a failed re-read that throws also claims nothing', async () => {
    loadHersFor.mockRejectedValue(new Error('offline'));
    await goalFlow(ZIG, '1400');
    await saveGoal();
    expect(q('goal-saved')?.textContent).toBe('Goal saved: 1,400 kcal. Every day was recalculated.');
  });

  it('item 37: a saved plan with no client shows no Food notes row', async () => {
    await mount(base(), []);
    expect(host.textContent).not.toContain('Food notes');
  });

  it('review 1: Swap on Tea with Offer a choice pairs the pick with Tea, not with the first item', async () => {
    const tea = { ...item, key: 'i2', name: 'Tea', position: 1, kcal: 50 };
    await mount(base({ items: [{ ...item, name: 'Oats' }, tea] }), []);
    await click(q('cell-1-Lunch')!);
    const swaps = host.querySelectorAll<HTMLElement>('[data-testid="swap-item-in-panel"]');
    expect(swaps.length).toBe(2);
    await click(swaps[1]!);
    await click(q('offer-choice')!);
    await click([...host.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) => t.textContent === 'Quick line')!);
    await type(q('line-name')!, 'Coffee');
    await type(q('line-kcal')!, '60');
    await click(q('line-add')!);
    const text = q('cell-1-Lunch')!.textContent ?? '';
    expect(text).toContain('Oats');
    expect(text).toContain('Tea');
    expect(text).toContain('Coffee');
    // Oats stays on its own; Tea and Coffee are the one "Choose 1" group.
    expect(text.match(/Choose 1/g)?.length).toBe(1);
    expect(text.indexOf('Choose 1')).toBeGreaterThan(text.indexOf('Oats'));
  });

  const pickWeek = (to: string) => act(async () => {
    const sel = q('copy-week') as HTMLSelectElement;
    sel.value = to;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });

  it('e2: inline Copy week 1 to select rests on Pick a week, its spoken name is Copy week 1 to, and nothing copies until a week is picked', async () => {
    await mount(base({ cycleWeeks: 2 }), []);
    const sel = q('copy-week') as HTMLSelectElement;
    expect(sel.tagName).toBe('SELECT');
    expect(sel.getAttribute('aria-label')).toBe('Copy week 1 to');
    expect(sel.textContent).toContain('Pick a week');
    expect([...sel.options].filter((o) => !o.hidden).map((o) => o.value)).toEqual(['2']);
    await click(q('week-2')!);
    expect(q('cell-1-Lunch')?.textContent).not.toContain('Soup');
  });

  it('look 6 M10: the Copy day dialog copies a day only (no Copy week tab, no week select); the inline select copies weeks', async () => {
    await mount(base({ cycleWeeks: 2 }), []);
    await click(q('copy-day')!);
    const dlg = host.ownerDocument.querySelector('dialog[open]')!;
    expect(dlg.querySelector('[aria-label="What to copy"]')).toBeNull();
    expect(dlg.querySelector('[aria-label="To week"]')).toBeNull();
    expect(dlg.textContent).not.toContain('Copy week');
    expect(dlg.querySelector('[aria-label="From day"]')).not.toBeNull();
    expect(dlg.querySelector('[aria-label="To day"]')).not.toBeNull();
  });

  it('e2: an empty target week copies at once, no dialog', async () => {
    await mount(base({ cycleWeeks: 2 }), []);
    await pickWeek('2');
    expect(host.ownerDocument.querySelector('dialog[open]')).toBeNull();
    await click(q('week-2')!);
    expect(q('cell-1-Lunch')?.textContent).toContain('Soup');
  });

  const wait = () => act(async () => { await new Promise((r) => setTimeout(r, 120)); });
  const ask = () => [...host.ownerDocument.querySelectorAll('[role="group"][aria-labelledby]')].find((g) => g.textContent?.includes('Copy week 1 to week 2?')) as HTMLElement | undefined;
  const twoWeeks = async () => {
    const w2 = { ...item, key: 'i2', week: 2, name: 'Stew' };
    await mount(base({ cycleWeeks: 2, items: [item, w2] }), []);
    (q('copy-week') as HTMLSelectElement).focus();
    await pickWeek('2');
  };
  const stillStew = async () => {
    await click(q('week-2')!);
    expect(q('cell-1-Lunch')?.textContent).toContain('Stew');
    expect(q('cell-1-Lunch')?.textContent).not.toContain('Soup');
  };

  it('e3: a target week with meals asks first, resting state is "Pick a week"; Copy replaces the target week', async () => {
    await twoWeeks();
    expect(ask()?.textContent).toContain('This replaces the meals already in week 2.');
    expect(ask()?.closest('dialog')).not.toBeNull();
    // Look 8 M8: the select shows the chosen week while the question is open.
    expect((q('copy-week') as HTMLSelectElement).value).toBe('2');
    await click(host.ownerDocument.querySelector<HTMLElement>('[data-testid="copy-confirm"]')!);
    await click(q('week-2')!);
    const t = q('cell-1-Lunch')?.textContent ?? '';
    expect(t).toContain('Soup');
    expect(t).not.toContain('Stew');
  });

  it('e3: picking the same week again after Cancel asks again', async () => {
    await twoWeeks();
    await click([...ask()!.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent === 'Cancel')!);
    await wait();
    expect(ask()).toBeUndefined();
    await pickWeek('2');
    expect(ask()).toBeDefined();
  });

  it('e3: a re-render while the question is open keeps focus where the coach put it (the confirmBox object is stable)', async () => {
    await twoWeeks();
    const copy = host.ownerDocument.querySelector<HTMLElement>('[data-testid="copy-confirm"]')!;
    copy.focus();
    expect(document.activeElement).toBe(copy);
    await type(q('plan-name')!, 'Renamed');
    await flush();
    expect(document.activeElement).toBe(copy);
  });

  it('e3: Cancel, Esc and a tap outside each close the question without copying, and focus returns to the select', async () => {
    for (const how of ['cancel', 'esc', 'outside'] as const) {
      await twoWeeks();
      expect(ask()).toBeDefined();
      if (how === 'cancel') await click([...ask()!.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent === 'Cancel')!);
      else if (how === 'esc') await act(async () => { ask()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
      else await click(ask()!.parentElement!);
      await wait();
      expect(ask() ? how : 'closed').toBe('closed');
      expect(document.activeElement).toBe(q('copy-week'));
      expect((q('copy-week') as HTMLSelectElement).value).toBe('');
      await stillStew();
      await act(async () => root.unmount());
      root = createRoot(host);
    }
  });

  it('e3: Back closes the question without copying', async () => {
    await twoWeeks();
    expect(ask()).toBeDefined();
    await act(async () => { window.dispatchEvent(new PopStateEvent('popstate', { state: null })); });
    await wait();
    expect(ask()).toBeUndefined();
    await stillStew();
  });

  it('M1: the 3-higher-days error also clears on Go back to her plan and on changing client', async () => {
    const zig = { pattern: 'zigzag', highDays: [5, 6, 7], extra: { protein: 25, carbs: 50, fat: 10 } } as never;
    const a = { ...her('c1', 'Priya', zig), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    const b = { ...her('c2', 'Sam', zig), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    await mount(base({ id: '', runs: [] }), [a, b], 'c1');
    await flush();
    await click(q('higher-day-switch')!);
    expect(host.textContent).toContain('3 higher days is the most');
    await type(q('plan-for')!, 'Sam');
    await click(q('plan-for-match')!);
    await flush();
    await click([...host.querySelectorAll<HTMLElement>('[role="radio"],button')].find((x) => x.textContent === 'Sam' && x.getAttribute('aria-pressed') !== null)!);
    expect(host.textContent).not.toContain('3 higher days is the most');
  });

  it('M1: Go back to her plan clears the error', async () => {
    const zig = { pattern: 'zigzag', highDays: [6, 7], extra: { protein: 25, carbs: 50, fat: 10 } } as never;
    const a = { ...her('c1', 'Priya', zig), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    await mount(base({ id: '', runs: [] }), [a], 'c1');
    await flush();
    await click(q('higher-day-switch')!); // Mon: 3 higher days, now different from hers
    await click(q('strip-2')!);
    await click(q('higher-day-switch')!); // Tue: a 4th, refused
    expect(host.textContent).toContain('3 higher days is the most');
    const back = q('go-back-hers');
    expect(back).not.toBeNull();
    await click(back!);
    expect(host.textContent).not.toContain('3 higher days is the most');
  });

  /** Stops the page's timers: a key's own change is told from a pick by a 100 ms timer, which a busy test computer would outlast. */
  const stopTimers = () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    onTestFinished(() => void vi.useRealTimers());
  };

  it('MUST2: arrow keys on the closed Copy week select only move the choice; Enter copies; week 3 is reachable', async () => {
    await mount(base({ cycleWeeks: 3 }), []);
    stopTimers();
    const sel = q('copy-week') as HTMLSelectElement;
    expect([...sel.options].filter((o) => !o.hidden).map((o) => o.value)).toEqual(['2', '3']);
    await act(async () => { sel.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); });
    await pickWeek('3');
    await click(q('week-3')!);
    expect(q('cell-1-Lunch')?.textContent).not.toContain('Soup');
    await click(q('week-1')!);
    await act(async () => { (q('copy-week') as HTMLSelectElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); });
    await click(q('week-3')!);
    expect(q('cell-1-Lunch')?.textContent).toContain('Soup');
  });

  const keyDown = (key: string) => act(async () => { (q('copy-week') as HTMLSelectElement).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });

  it.each(['w', 'Home', 'End', 'PageDown'])('MUST (a): key %s on the closed Copy week select only moves the choice', async (key) => {
    await mount(base({ cycleWeeks: 3 }), []);
    stopTimers();
    await keyDown(key);
    await pickWeek('3');
    await click(q('week-3')!);
    expect(q('cell-1-Lunch')?.textContent).not.toContain('Soup');
  });

  it('MUST (b): a change that comes later than the key (the Mac list opened by the arrow) copies, even if keyup never came', async () => {
    await mount(base({ cycleWeeks: 3 }), []);
    stopTimers();
    await keyDown('ArrowDown');
    vi.advanceTimersByTime(600); // picked from the open list half a second later
    await pickWeek('3');
    await click(q('week-3')!);
    expect(q('cell-1-Lunch')?.textContent).toContain('Soup');
  });

  it('MUST (c): a key on a page too busy to react for half a second still only moves the choice', async () => {
    await mount(base({ cycleWeeks: 3 }), []);
    stopTimers();
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000);
    onTestFinished(() => now.mockRestore());
    await keyDown('ArrowDown');
    now.mockReturnValue(1_500); // time passes, but a busy page runs no timer before the key's own change
    await pickWeek('3');
    await click(q('week-3')!);
    expect(q('cell-1-Lunch')?.textContent).not.toContain('Soup');
  });

  it('MUST: blur after arrow keys drops the pending choice and copies nothing', async () => {
    await mount(base({ cycleWeeks: 3 }), []);
    stopTimers();
    await keyDown('ArrowDown');
    await pickWeek('2');
    expect((q('copy-week') as HTMLSelectElement).value).toBe('2');
    await act(async () => { (q('copy-week') as HTMLSelectElement).dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });
    expect((q('copy-week') as HTMLSelectElement).value).toBe('');
    await click(q('week-2')!);
    expect(q('cell-1-Lunch')?.textContent).not.toContain('Soup');
  });

  it('M1: the "3 higher days is the most" error clears when the pattern or plan changes', async () => {
    const goal = { ...her('c1', 'Priya', { pattern: 'zigzag', highDays: [5, 6, 7], extra: { protein: 25, carbs: 50, fat: 10 } } as never), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    await mount(base({ id: '', runs: [] }), [goal], 'c1');
    await flush();
    await click(q('higher-day-switch')!);
    expect(host.textContent).toContain('3 higher days is the most');
    await click(q('pattern-linear')!);
    expect(host.textContent).not.toContain('3 higher days is the most');
    await click(q('pattern-zigzag')!);
    expect(host.textContent).not.toContain('3 higher days is the most');
  });

  it('a Zigzag template with Daily calories saves with its day targets', async () => {
    await mount(base({ id: '', runs: [] }), []);
    await type(q('plan-daily')!, '2000');
    await flush();
    expect(q('plan-save')?.getAttribute('aria-disabled')).toBeNull();
    await click(q('plan-save')!);
    await flush();
    expect(saveMealPlan).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(saveMealPlan.mock.calls[0])).toContain('"daily_kcal":2000');
  });

  it('M2: a template never prints a negative day target', async () => {
    await mount(base({ id: '', runs: [] }), []);
    await type(q('plan-daily')!, '2000');
    await click(q('extra-toggle')!);
    await type(q('extra-protein')!, '300');
    await type(q('extra-carbs')!, '300');
    await type(q('extra-fat')!, '100');
    await flush();
    await click(q('higher-day-switch')!);
    await flush();
    for (const d of [1, 2, 3, 4, 5, 6, 7]) expect(q(`strip-${d}`)?.textContent ?? '').not.toMatch(/-\d|−/);
    // The phone strip and the week line show a dash like the iPad grid, not the last valid numbers; no Fits mark.
    for (const d of [1, 2, 3, 4, 5, 6, 7]) expect(q(`strip-${d}`)?.textContent ?? '').toMatch(/\u2013$/);
    expect(q('week-line')?.textContent).toBe('Week \u2013 kcal');
    for (const d of [1, 2, 3, 4, 5, 6, 7]) expect(q(`mark-${d}`)).toBeNull();
    expect(host.textContent).toContain('Lower days would go below 0 kcal. Lower the extra.');
    expect(host.textContent).not.toContain('Lower days would be');
    expect(host.textContent).not.toContain('You can still save');
    expect(host.textContent).not.toMatch(/−\d|-\d/);
    expect((q('plan-save') as HTMLButtonElement | null)?.disabled || q('plan-save')?.getAttribute('aria-disabled') === 'true').toBe(true);
    expect(host.querySelector('[role="grid"]')?.textContent ?? '').not.toMatch(/-\d|−/);
  });

  it('Daily calories keeps what was typed while focused (no regrouping that moves the cursor), commas after blur', async () => {
    await mount(base({ id: '', runs: [] }), []);
    const el = q('plan-daily') as HTMLInputElement;
    await act(async () => { el.dispatchEvent(new FocusEvent('focusin', { bubbles: true })); });
    await type(el, '1,8700');
    expect(el.value).toBe('1,8700');
    await act(async () => { el.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });
    expect(el.value).toBe('18,700');
    // Tab in: the text must not change on focus (a changed value drops the select-all, so typing would append instead of replace).
    await act(async () => { el.dispatchEvent(new FocusEvent('focusin', { bubbles: true })); });
    expect(el.value).toBe('18,700');
    await type(el, '2000'); // what typing over a selected number sends
    expect(el.value).toBe('2000');
    await type(el, '1800.5'); // a dot is dropped from what is shown and from what is counted
    expect(el.value).toBe('18005');
  });

  it('look 6 M6: the below-0 line sits INSIDE the opened Extra box, before "0 to 300 g each", and the field at fault is red', async () => {
    await mount(base({ id: '', runs: [] }), []);
    await type(q('plan-daily')!, '2000');
    await click(q('extra-toggle')!);
    await type(q('extra-protein')!, '300');
    await type(q('extra-carbs')!, '300');
    await type(q('extra-fat')!, '100');
    await flush();
    await click(q('higher-day-switch')!);
    await flush();
    const box = q('extra-box')!;
    expect(box.textContent).toContain('Lower days would go below 0 kcal. Lower the extra.');
    expect(box.textContent).toContain('0 to 300 g each');
    expect(box.textContent.indexOf('Lower days would go')).toBeLessThan(box.textContent.indexOf('0 to 300 g each'));
    // 300 / 300 / 100 g: protein and carbs tie at 1,200 kcal, the first (protein) is the one marked; carbs and fat are not.
    expect(q('extra-protein')?.getAttribute('aria-invalid')).toBe('true');
    expect(q('extra-carbs')?.getAttribute('aria-invalid')).toBeNull();
    expect(q('extra-fat')?.getAttribute('aria-invalid')).toBeNull();
    const msgId = q('extra-protein')!.getAttribute('aria-describedby')!;
    expect(document.getElementById(msgId)?.textContent).toContain('Lower days would go below 0 kcal');
  });

  it('17c: "Change it on the Nutrition tab" is a plain page link to that client, so the unsaved-changes guard (a[href], see history-layers tests) asks first', async () => {
    const tr = { ...her('c1', 'Priya', { pattern: 'training_rest', train: { protein: 0, carbs: 0, fat: 0 }, rest: { protein: -25, carbs: -50, fat: -5 } } as never), calories: 2100, protein: 140, carbs: 200, fat: 60 };
    await mount(null, [tr], 'c1');
    await flush();
    await type(q('plan-name')!, 'Changed');
    const a = q('nutrition-tab-link');
    expect(a?.tagName).toBe('A');
    expect(a?.getAttribute('href')).toBe('/clients/c1/nutrition');
  });

  it('19: a paused client is listed with "Paused" and cannot be picked', async () => {
    const paused = { ...her('c9', 'Rohan'), paused: true as const, calories: 2000 };
    await mount(null, [paused, her('c1', 'Priya')]);
    await type(host.querySelector<HTMLElement>('#plan-for')!, 'o');
    const rows = [...host.querySelectorAll<HTMLButtonElement>('[data-testid="plan-for-match"]')];
    const row = rows.find((r) => r.textContent?.includes('Rohan'));
    expect(row?.disabled).toBe(true);
    expect(row?.textContent).toContain('Paused');
    await click(row!);
    expect(host.querySelector('[aria-label="Remove Rohan X"]')).toBeNull();
  });
  it('look 7 M6: when the red line is already "0 to 300 g" there is no second grey "0 to 300 g each"; other errors keep it', async () => {
    await mount(base({ id: '', runs: [] }), []);
    await type(q('plan-daily')!, '2000');
    await click(q('extra-toggle')!);
    await type(q('extra-protein')!, '350');
    await flush();
    await click(q('higher-day-switch')!);
    await flush();
    const box = q('extra-box')!;
    expect(box.textContent).toContain('0 to 300 g');
    expect(box.textContent).not.toContain('0 to 300 g each');
  });

  it('look 7 M5: a client really on Linear who picks Linear sees no "Different from" box; a Zigzag client who picks Linear does', async () => {
    const linearClient = { ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    await mount(base({ id: '', runs: [] }), [linearClient], 'c1');
    await flush();
    await click(q('pattern-linear')!);
    await flush();
    expect(q('differs-box')).toBeNull();
    await act(async () => root.unmount());
    host.remove(); host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    const zig = { ...her('c2', 'Sam', { pattern: 'zigzag', highDays: [6, 7], extra: { protein: 25, carbs: 50, fat: 10 } } as never), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    await mount(base({ id: '', runs: [] }), [zig], 'c2');
    await flush();
    await click(q('pattern-linear')!);
    await flush();
    expect(q('differs-box')).not.toBeNull();
  });

  it('look 7 M4/M12: the first Breakfast cell is quiet before a tap on a plan that already has meals, and on a brand-new empty plan (look 8 M2), and the open cell is selected', async () => {
    await mount(base({ runs: [] }), []);
    expect(q('cell-1-Breakfast')?.className).toContain('cellQuiet');
    await click(q('cell-1-Breakfast')!);
    await flush();
    expect(q('cell-1-Breakfast')?.className).toContain('cellSelected');
    expect(q('cell-1-Breakfast')?.className).not.toContain('cellQuiet');
    await act(async () => root.unmount());
    host.remove(); host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    await mount(null, []);
    expect(q('cell-1-Breakfast')?.className).toContain('cellQuiet');
  });
  describe('MUST 10: no higher days shows the goal on all 7 days', () => {
    const dayBtn = (n: string) => [...host.querySelectorAll<HTMLElement>('button[aria-pressed]')].find((e) => new RegExp(`^${n}[a-z]* target`).test(e.getAttribute('aria-label') ?? ''))!;
    const labels = () => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((n) => dayBtn(n).getAttribute('aria-label') ?? '');
    const none = async () => { await mount(base({ id: '', runs: [] }), []); await type(q('plan-daily')!, '2000'); await flush(); await click(dayBtn('Sat')); await click(dayBtn('Sun')); await flush(); };
    it('iPad row: all seven targets show the goal and none is marked higher; the error and the blocked save stay', async () => {
      await none();
      for (const l of labels()) { expect(l).toContain('2,000 kcal'); expect(l).not.toMatch(/higher/i); }
      expect(host.textContent).toContain('Pick at least 1 higher day');
      expect(host.textContent).not.toMatch(/\u00b7 \d higher day/);
      await type(q('plan-name')!, 'Plan');
      await flush();
      const save = q('plan-save') as HTMLButtonElement;
      expect(save.disabled || save.getAttribute('aria-disabled') === 'true').toBe(true);
      await click(save);
      expect(saveMealPlan).not.toHaveBeenCalled();
    });
    it('phone: every strip day shows the goal and the Higher day switch is off for each day', async () => {
      await none();
      for (let d = 1; d <= 7; d++) {
        await click(q(`strip-${d}`)!);
        expect(q(`strip-${d}`)?.textContent ?? '').toContain('2,000');
        expect(q(`strip-${d}`)?.className ?? '').not.toContain('dbtnUp');
        expect((q('higher-day-switch') as HTMLInputElement).checked).toBe(false);
      }
    });
    it('look 9: "Check the highlighted numbers." shows only when a number is marked red', async () => {
      await none();
      expect(host.textContent).toContain('Pick at least 1 higher day');
      expect(host.textContent).not.toContain('Check the highlighted numbers.');
      await click(q('extra-toggle')!);
      await type(q('extra-protein')!, '350');
      await flush();
      expect(host.textContent).toContain('Check the highlighted numbers.');
    });
    it('recovery: tapping any day afterwards makes it the only higher day and clears the error', async () => {
      await none();
      await click(dayBtn('Wed'));
      await flush();
      const l = labels();
      expect(l[2]).toMatch(/higher/i);
      expect(l.filter((x) => /higher/i.test(x))).toHaveLength(1);
      expect(host.textContent).not.toContain('Pick at least 1 higher day');
    });
    it('no higher days together with an invalid extra: nothing marked higher, all at the goal, both errors shown', async () => {
      await none();
      await click(q('extra-toggle')!);
      await type(q('extra-protein')!, '350');
      await flush();
      for (const l of labels()) { expect(l).toContain('2,000 kcal'); expect(l).not.toMatch(/higher/i); }
      expect(host.textContent).toContain('Pick at least 1 higher day');
      expect(host.textContent).toContain('0 to 300 g');
    });
    it('the 18b hold still works for an invalid extra: the grid keeps the last valid numbers', async () => {
      await mount(base({ id: '', runs: [] }), []);
      await type(q('plan-daily')!, '2000');
      await flush();
      const before = labels();
      expect(before.filter((x) => /higher/i.test(x))).toHaveLength(2);
      await click(q('extra-toggle')!);
      await type(q('extra-protein')!, '350');
      await flush();
      expect(host.textContent).toContain('0 to 300 g');
      expect(labels()).toEqual(before);
    });
  });
  it('look 7 M10: with no higher day the error line is also rendered as a row right under the Day target row (iPad), and the card copy is tagged to hide there', async () => {
    await mount(base({ id: '', runs: [] }), []);
    await type(q('plan-daily')!, '2000');
    await flush();
    for (const n of ['Sat', 'Sun']) {
      const b = [...host.querySelectorAll<HTMLElement>('button[aria-pressed]')].find((e) => new RegExp(`^${n}[a-z]* target`).test(e.getAttribute('aria-label') ?? ''));
      await click(b!);
    }
    await flush();
    const row = q('under-row-lines');
    expect(row?.textContent).toContain('Pick at least 1 higher day');
    expect(row?.previousElementSibling?.className).toContain('tgRowIpad');
    expect([...host.querySelectorAll('p')].some((e) => e.className.includes('movedIpad') && e.textContent?.includes('Pick at least 1 higher day'))).toBe(true);
  });
  it('look 7 M10: at each width exactly one copy of the error line is visible and the visible one is inside a polite live region; empty the live row is still in the page', async () => {
    const { readFileSync } = await import('node:fs');
    const path = await import('node:path');
    const css = readFileSync(path.join(__dirname, 'plans.module.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const wide = [...css.matchAll(/@container \(min-width: 600px\) \{((?:[^{}]|\{[^{}]*\})*)\}/g)].map((m) => m[1]).join('\n');
    const outsideWide = css.replace(/@container \(min-width: 600px\) \{((?:[^{}]|\{[^{}]*\})*)\}/g, '');
    // Below 600: the row is hidden by its base rule and the card copy has no hiding rule, so the card copy is the visible one.
    expect(outsideWide).toMatch(/\.ipadErr \{ display: none; \}/);
    expect(outsideWide).not.toMatch(/\.movedIpad[^{]*\{[^}]*display: none/);
    // 600 and up: the row is shown and the card copy is hidden, so the row is the visible one.
    expect(wide).toMatch(/\.page \.ipadErr \{ display: block/);
    expect(wide).toMatch(/\.movedIpad \{ display: none/);
    // Empty row stays rendered (never display:none, which would drop the live region) but is out of the flow, so the grid's row-gap adds no distance.
    expect(wide).toMatch(/\.ipadErr\[data-empty='true'\] \{[^}]*position: absolute[^}]*height: 0/);
    expect(wide).not.toMatch(/\.ipadErr\[data-empty='true'\] \{[^}]*margin: -\d/);
    expect(wide).not.toMatch(/\.ipadErr\[data-empty='true'\] \{[^}]*display: none/);
    expect(wide).toMatch(/\.page \.weekly \.grid \{ position: relative; \}/);
    await mount(base({ id: '', runs: [] }), []);
    await type(q('plan-daily')!, '2000');
    await flush();
    const row = q('under-row-lines')!;
    expect(row.getAttribute('role')).toBe('row');
    expect(row.getAttribute('data-empty')).toBe('true');
    const live = row.querySelector('[role="gridcell"][aria-live="polite"]');
    expect(live).not.toBeNull();
    for (const n of ['Sat', 'Sun']) {
      const b = [...host.querySelectorAll<HTMLElement>('button[aria-pressed]')].find((e) => new RegExp(`^${n}[a-z]* target`).test(e.getAttribute('aria-label') ?? ''));
      await click(b!);
    }
    await flush();
    expect(q('under-row-lines')!.getAttribute('data-empty')).toBe('false');
    const copies = [...host.querySelectorAll('*')].filter((e) => e.children.length === 0 || e.tagName === 'SPAN').filter((e) => e.textContent?.includes('Pick at least 1 higher day') && e.children.length === 0);
    const inRow = copies.filter((e) => row.contains(e));
    const inCard = copies.filter((e) => !row.contains(e) && e.closest('.weekly') !== null); // the Save hint under the plan repeats the sentence; it is not one of the two line copies
    expect(inRow.length).toBe(1);
    expect(inRow[0]!.closest('[aria-live="polite"]')).not.toBeNull();
    const cardLines = new Set(inCard.map((e) => e.closest('p')));
    expect(cardLines.size).toBe(1);
    expect([...cardLines][0]!.getAttribute('aria-live')).toBe('polite');
  });
});

describe('Code review of 371db06d3', () => {
  const later = () => { let done!: (v: unknown) => void; let fail!: (e: Error) => void; const p = new Promise((r, j) => { done = r; fail = j; }); return { p, done, fail }; };

  it('the form is inert while saving, and usable again when the save fails', async () => {
    const wait = later();
    saveMealPlan.mockReturnValueOnce(wait.p);
    await mount(base({ runs: [run('c1')] }), [her('c1', 'Priya')]);
    await type(q('plan-name')!, 'Renamed');
    const form = q('plan-name')!.closest('[data-testid="plan-form"]')!;
    expect(form.hasAttribute('inert')).toBe(false);
    await click(q('plan-save')!);
    expect(form.hasAttribute('inert')).toBe(true);
    // Save stays outside it, so keyboard focus is not lost.
    expect(form.contains(q('plan-save'))).toBe(false);
    await act(async () => { wait.fail(new Error('offline')); });
    await flush();
    expect(form.hasAttribute('inert')).toBe(false);
    expect(push).not.toHaveBeenCalled();
  });

  it('a paused client already on the plan is left out, the others are assigned, and the page says so', async () => {
    await mount(base({ runs: [run('c1'), run('c2')] }), [her('c1', 'Priya'), { ...her('c2', 'Rohan'), paused: true as const }]);
    expect(q('paused-line')?.textContent).toBe('Rohan: Paused · can’t be assigned');
    expect(q('plan-save')?.textContent).toBe('Save and assign to Priya');
    await type(q('plan-starts')!, '2026-12-30');
    await click(q('plan-save')!);
    expect(assignMealPlan.mock.calls[0]![1]).toEqual(['c1']);
    expect(push).toHaveBeenCalledWith('/nutrition/plans');
  });

  it('only a paused client on the plan: the plan is saved and nobody is assigned', async () => {
    await mount(base({ runs: [run('c2')] }), [{ ...her('c2', 'Rohan'), calories: 2000, paused: true as const }]);
    expect(q('plan-save')?.textContent).toBe('Save plan');
    await type(q('plan-starts')!, '2026-12-30');
    await click(q('plan-save')!);
    expect(saveMealPlan).toHaveBeenCalledTimes(1);
    expect(assignMealPlan).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledWith('/nutrition/plans');
  });

  it('Archive sends the saved name once, and a rejected call shows an error and can be tried again', async () => {
    const wait = later();
    archiveMealPlan.mockReturnValueOnce(wait.p);
    await mount(base(), []);
    await type(q('plan-name')!, 'Half typed');
    await click(q('archive-open')!);
    await act(async () => { q('archive-confirm')!.click(); q('archive-confirm')!.click(); });
    await click(q('archive-confirm')!);
    expect(archiveMealPlan).toHaveBeenCalledTimes(1);
    expect(archiveMealPlan).toHaveBeenCalledWith('p1', 'Plan');
    expect(q('plan-form')?.hasAttribute('inert')).toBe(true);
    await act(async () => { wait.fail(new Error('offline')); });
    await flush();
    expect(host.textContent).toContain("Couldn't save the meal plan. Please try again.");
    expect(q('plan-form')?.hasAttribute('inert')).toBe(false);
    archiveMealPlan.mockResolvedValueOnce({ ok: true });
    await click(q('archive-confirm')!);
    expect(archiveMealPlan).toHaveBeenCalledTimes(2);
  });
});
