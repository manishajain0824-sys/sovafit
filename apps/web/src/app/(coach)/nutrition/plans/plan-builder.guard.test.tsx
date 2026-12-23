// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/no-unsafe-return -- test doubles: mocked server actions return untyped promises and act() callbacks are async by contract */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
const her = (id: string, first: string, plan: AssignClient['hers']['plan'] = { pattern: 'linear' }): AssignClient => ({
  id, name: `${first} X`, firstName: first, calories: null, protein: null, carbs: null, fat: null, minCalories: null, onPlan: 'Plan', onPlanId: 'p1',
  hers: { plan, hintsOn: false, positiveOn: true, note: '', trainingDays: [], weekOf: '2026-12-21', today: '2026-12-22' },
});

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

  it('Discard on the Nutrition link question lets the link go through; Keep editing does not', async () => {
    const tr = { ...her('c1', 'Priya', { pattern: 'training_rest', train: { protein: 0, carbs: 0, fat: 0 }, rest: { protein: -25, carbs: -50, fat: -5 } } as never), calories: 2100, protein: 140, carbs: 200, fat: 60 };
    await mount(null, [tr], 'c1');
    await flush();
    await type(q('plan-name')!, 'Changed');
    const a = q('nutrition-tab-link')!;
    const went: boolean[] = [];
    a.addEventListener('click', (e) => { went.push(!e.defaultPrevented); e.preventDefault(); });
    const button = (label: string) => [...document.body.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent === label)!;
    const wait = () => act(async () => { await new Promise((r) => setTimeout(r, 150)); });
    await click(a);
    await click(button('Keep editing'));
    await wait();
    expect(went).toEqual([]); // the guard stopped the click
    await click(a);
    await click(button('Discard'));
    await wait();
    expect(went).toEqual([true]); // Discard sends the click on to the link
  });
});
