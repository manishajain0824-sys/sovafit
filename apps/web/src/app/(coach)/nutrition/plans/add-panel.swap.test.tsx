// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/no-unsafe-return -- test doubles: mocked server actions return untyped promises */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AddPanel } from './add-panel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('./plans.module.css', () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
const recipe = { kind: 'recipe' as const, refId: 'r1', servingLabel: '1 serving', quantity: 1, name: 'Masala oats', kcal: 420, protein: 10, carbs: 60, fat: 8 };
const searchPlan = vi.fn();
const searchIng = vi.fn();
const openUsda = vi.fn();
vi.mock('./actions', () => ({ searchPlanSources: (...a: unknown[]) => searchPlan(...a) }));
vi.mock('../recipes/actions', () => ({ searchIngredients: (...a: unknown[]) => searchIng(...a), openUsdaIngredient: (...a: unknown[]) => openUsda(...a) }));

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.clearAllMocks();
  searchPlan.mockResolvedValue({ ok: true, recipes: [recipe], coachMeals: [] });
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute('open'); };
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const sug = (name: string, kcal: number, meta: string) => ({ item: { ...recipe, refId: name, name, kcal }, meta });
async function mount(onAdd: (i: unknown, c: boolean) => string | null, suggestions?: ReadonlyArray<{ item: typeof recipe; meta: string }>) {
  await act(async () => {
    root.render(
      <AddPanel title="Swap Monday breakfast" slot="Breakfast" canChoose swapping="Oats" onAdd={onAdd} onCancelSwap={vi.fn()} onClose={vi.fn()} current={[{ key: 'i1', name: 'Oats', kcal: 420 }]} onSwapItem={vi.fn()} onRemoveItem={vi.fn()} suggestions={suggestions} />,
    );
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
}
/** Ticks or unticks "Offer a choice", opening "Let the client choose" first. */
const offerChoice = async () => {
  if (!q('offer-choice')) await act(async () => { q('let-choose')!.click(); });
  await act(async () => { q('offer-choice')!.click(); });
};
const rowButtons = () => [...document.querySelectorAll<HTMLElement>('ul[aria-label="Recipes found"] button')].map((b) => b.textContent);

describe('Swap panel with Offer a choice (Addendum 4 v3)', () => {
  it('shows the Offer a choice box and hint but not the recipe book box; off = Swap, on = Add with the new line', async () => {
    const onAdd = vi.fn(() => null);
    await mount(onAdd);
    await act(async () => { q('let-choose')!.click(); });
    expect(q('offer-choice')).not.toBeNull();
    expect(q('book-toggle')).toBeNull();
    expect(document.body.textContent).toContain('Up to 3 options for this meal');
    expect(document.body.textContent).toContain('Pick what replaces Oats.');
    expect(rowButtons().some((t) => t?.includes('Swap'))).toBe(true);
    await offerChoice();
    expect(document.body.textContent).toContain('Pick an option to offer next to Oats.');
    expect(rowButtons().some((t) => t?.includes('Add'))).toBe(true);
    expect(rowButtons().some((t) => t?.includes('Swap'))).toBe(false);
  });

  it('a pick with the box off replaces; with it on is offered as a choice', async () => {
    const onAdd = vi.fn(() => null);
    await mount(onAdd);
    const pickRow = () => document.querySelector<HTMLElement>('ul[aria-label="Recipes found"] button')!;
    await act(async () => { pickRow().click(); });
    expect(onAdd).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'Masala oats' }), false, [1]);
    await offerChoice();
    await act(async () => { pickRow().click(); });
    expect(onAdd).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'Masala oats' }), true, [1]);
  });

  it('review 2: a cell with one meal opens with focus on the search field, never on Remove', async () => {
    await mount(vi.fn(() => null));
    expect(document.activeElement).toBe(document.querySelector('[data-testid="plan-search"]'));
  });
});

describe('Offline searches', () => {
  it('review 3: a failed recipe search shows an error and stops loading', async () => {
    searchPlan.mockRejectedValueOnce(new Error('offline'));
    await mount(vi.fn(() => null));
    expect(document.body.textContent).toMatch(/try again|went wrong|couldn|offline|search/i);
    expect(document.querySelector('ul[aria-busy="true"]')).toBeNull();
  });
  it('review 3: a failed USDA pick shows an error and stops loading', async () => {
    searchIng.mockResolvedValueOnce({ ok: true, foods: [], usda: [{ fdcId: 1, name: 'Rice', brand: null, kcal: 130 }] });
    openUsda.mockRejectedValueOnce(new Error('offline'));
    await mount(vi.fn(() => null));
    const tab = [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) => t.textContent === 'Foods')!;
    await act(async () => { tab.click(); });
    const input = q('plan-search') as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'rice');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
    const row = [...document.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent?.includes('Rice'));
    expect(row).toBeTruthy();
    await act(async () => { row!.click(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(document.querySelector('ul[aria-busy="true"]')).toBeNull();
    expect(document.body.textContent).toMatch(/try again|went wrong|couldn|search/i);
  });
  it('review 4: the Swap button names the meal for screen readers only', async () => {
    await mount(vi.fn(() => null));
    const b = document.querySelector<HTMLElement>('ul[aria-label="Recipes found"] button')!;
    expect(b.getAttribute('aria-label')).toBe('Swap Oats for Masala oats');
    expect(b.textContent).toContain('Swap');
    expect(b.textContent).not.toContain('Swap Oats');
  });
});

describe('Swap suggestions in the drawer (Addendum 5 g6)', () => {
  const three = [sug('Veg poha', 310, '310 kcal · −110'), sug('Veg upma', 380, '380 kcal · −40'), sug('Chia pudding', 460, '460 kcal · +40')];
  const setSearch = async (v: string) => {
    const input = q('plan-search') as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, v);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
  };

  it('before typing: a "Suggestions for Oats" line and up to 3 rows (name, kcal, difference, Swap) replace the recipe list; one tap swaps', async () => {
    const onAdd = vi.fn(() => null);
    await mount(onAdd, three);
    expect(q('swap-suggestions-title')?.textContent).toBe('Suggestions for Oats');
    const rows = [...document.querySelectorAll<HTMLElement>('[data-testid="swap-suggestion"]')];
    expect(rows.map((r) => r.textContent)).toEqual(['Veg poha310 kcal · −110Swap', 'Veg upma380 kcal · −40Swap', 'Chia pudding460 kcal · +40Swap']);
    expect(document.querySelector('ul[aria-label="Recipes found"]')).toBeNull();
    await act(async () => { rows[0]!.click(); });
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ name: 'Veg poha' }), false, [1]);
  });

  it('typing in the search field replaces the suggestions with the normal results; clearing it brings them back', async () => {
    await mount(vi.fn(() => null), three);
    await setSearch('oats');
    expect(q('swap-suggestions-title')).toBeNull();
    expect(document.querySelector('ul[aria-label="Recipes found"]')).not.toBeNull();
    await setSearch('');
    expect(q('swap-suggestions-title')).not.toBeNull();
  });

  it('no suggestions: the normal recipe list and no heading (as g4)', async () => {
    await mount(vi.fn(() => null), []);
    expect(q('swap-suggestions-title')).toBeNull();
    expect(document.querySelector('ul[aria-label="Recipes found"]')).not.toBeNull();
  });

  it('suggestions show on the Recipes tab only, and not while Offer a choice is on', async () => {
    await mount(vi.fn(() => null), three);
    await offerChoice();
    expect(q('swap-suggestions-title')).toBeNull();
    await offerChoice();
    expect(q('swap-suggestions-title')).not.toBeNull();
    const tab = [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) => t.textContent === 'Foods')!;
    await act(async () => { tab.click(); });
    expect(q('swap-suggestions-title')).toBeNull();
  });
});
