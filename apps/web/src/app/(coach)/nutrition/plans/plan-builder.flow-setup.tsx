// Everything the two plan-builder.flow test files share: the mocked server actions and router, and the page mounted fresh
// for each test. Two files, so they can run beside each other.
/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/no-unsafe-return -- test doubles: mocked server actions return untyped promises and act() callbacks are async by contract */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, vi } from 'vitest';
import type { AssignClient, PlanDetail } from '@/lib/meal-plans';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export const push = vi.fn();
vi.mock('./plans.module.css', () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }), usePathname: () => '/nutrition/plans/p1' }));
export const saveMealPlan = vi.fn();
export const archiveMealPlan = vi.fn();
export const assignMealPlan = vi.fn();
export const loadClientCalories = vi.fn();
export const loadFoodNotesFor = vi.fn();
export const loadHersFor = vi.fn();
vi.mock('./actions', () => ({ archiveMealPlan: (...a: unknown[]) => archiveMealPlan(...a), assignMealPlan: (...a: unknown[]) => assignMealPlan(...a), saveMealPlan: (...a: unknown[]) => saveMealPlan(...a), loadClientCalories: (...a: unknown[]) => loadClientCalories(...a), loadHersFor: (...a: unknown[]) => loadHersFor(...a), loadFoodNotesFor: (...a: unknown[]) => loadFoodNotesFor(...a), searchPlanSources: () => Promise.resolve({ ok: true, recipes: [], coachMeals: [] }) }));
export const saveTargets = vi.fn();
vi.mock('../../clients/[clientId]/food-tab/actions', () => ({ saveTargets: (...a: unknown[]) => saveTargets(...a) }));
export const saveWeekPlan = vi.fn();
vi.mock('../../clients/[clientId]/nutrition-tab/week-plan-actions', () => ({ saveWeekPlan: (...a: unknown[]) => saveWeekPlan(...a) }));
vi.mock('../../clients/[clientId]/nutrition-tab/food-notes-actions', () => ({ markFoodNotesSeen: vi.fn(() => Promise.resolve()) }));
vi.mock('@/lib/use-unsaved-guard', () => ({ useUnsavedGuard: () => ({ release: async () => {}, confirm: async () => true }) }));

export const item = { key: 'i1', week: 1, day: 1, slot: 'Lunch' as const, position: 0, altGroup: null, kind: 'quick' as const, refId: null, servingLabel: null, quantity: null, name: 'Soup', kcal: 400, protein: 20, carbs: 40, fat: 10 };
export const her = (id: string, first: string, plan: AssignClient['hers']['plan'] = { pattern: 'linear' }): AssignClient => ({
  id, name: `${first} X`, firstName: first, calories: null, protein: null, carbs: null, fat: null, minCalories: null, onPlan: 'Plan', onPlanId: 'p1',
  hers: { plan, hintsOn: false, positiveOn: true, note: '', trainingDays: [], weekOf: '2026-12-21', today: '2026-12-22' },
});
export const base = (over: Partial<PlanDetail> = {}): PlanDetail => ({ id: 'p1', name: 'Plan', note: '', cycleWeeks: 1, updatedAt: '', items: [item], totals: {}, recipes: [], dayTargets: null, runs: [], clients: [], ...over });
export const run = (id: string) => ({ clientId: id, startsOn: '2026-12-01', endsOn: '2099-01-18' });

export let root: Root;
export let host: HTMLDivElement;
export const q = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
export const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
export async function mount(detail: PlanDetail | null, clients: AssignClient[], preselect: string | null = null) {
  const { PlanBuilder } = await import('./plan-builder');
  await act(async () => { root.render(<PlanBuilder detail={detail} clients={clients} preselect={preselect} />); });
  await flush();
}
export async function type(el: HTMLElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
export const click = (el: HTMLElement) => act(async () => { el.click(); });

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

/** Within one test: a new React root on the same page, or on a page of its own. */
export const newRoot = () => { root = createRoot(host); };
export const newPage = () => { host = document.createElement('div'); document.body.appendChild(host); newRoot(); };
