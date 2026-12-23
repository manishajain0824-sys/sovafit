// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/no-unsafe-return -- test doubles: mocked server actions return untyped promises and act() callbacks are async by contract */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays, localToday } from '@caltracker/shared';
import type { AssignClient, PlanDetail } from '@/lib/meal-plans';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const push = vi.fn();
vi.mock('./plans.module.css', () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }), usePathname: () => '/nutrition/plans/p1' }));
const saveMealPlan = vi.fn();
const assignMealPlan = vi.fn();
const loadClientCalories = vi.fn();
const loadFoodNotesFor = vi.fn();
const loadHersFor = vi.fn();
vi.mock('./actions', () => ({ archiveMealPlan: vi.fn(), assignMealPlan: (...a: unknown[]) => assignMealPlan(...a), saveMealPlan: (...a: unknown[]) => saveMealPlan(...a), loadClientCalories: (...a: unknown[]) => loadClientCalories(...a), loadHersFor: (...a: unknown[]) => loadHersFor(...a), loadFoodNotesFor: (...a: unknown[]) => loadFoodNotesFor(...a), searchPlanSources: () => Promise.resolve({ ok: true, recipes: [], coachMeals: [] }) }));
const saveTargets = vi.fn();
vi.mock('../../clients/[clientId]/food-tab/actions', () => ({ saveTargets: (...a: unknown[]) => saveTargets(...a) }));
const saveWeekPlan = vi.fn();
vi.mock('../../clients/[clientId]/nutrition-tab/week-plan-actions', () => ({ saveWeekPlan: (...a: unknown[]) => saveWeekPlan(...a) }));
vi.mock('../../clients/[clientId]/nutrition-tab/food-notes-actions', () => ({ markFoodNotesSeen: vi.fn(() => Promise.resolve()) }));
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


beforeEach(() => {
  vi.clearAllMocks();
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute('open'); };
  loadClientCalories.mockResolvedValue({ ok: true, figures: { bmr: 1500, maintenance: 2100, weightKg: 70, unit: 'kg' } });
  loadFoodNotesFor.mockResolvedValue({ ok: true, notes: null });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

describe('Nutrition link, real unsaved-changes guard', () => {
  it('after an edit, clicking "Change it on the Nutrition tab" asks Discard changes? and does not leave until Discard', async () => {
    const tr = { ...her('c1', 'Priya', { pattern: 'training_rest', train: { protein: 0, carbs: 0, fat: 0 }, rest: { protein: -25, carbs: -50, fat: -5 } } as never), calories: 2100, protein: 140, carbs: 200, fat: 60 };
    await mount(null, [tr], 'c1');
    await flush();
    await type(q('plan-name')!, 'Changed');
    const a = q('nutrition-tab-link')!;
    let navigated = false;
    a.addEventListener('click', (e) => { navigated = !e.defaultPrevented; e.preventDefault(); });
    await click(a);
    expect(document.body.textContent).toContain('Discard changes?');
    expect(navigated).toBe(false);
  });
});
