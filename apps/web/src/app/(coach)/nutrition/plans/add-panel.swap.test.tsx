// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/require-await -- test doubles: mocked server actions return untyped promises */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('./plans.module.css', () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
const recipe = { kind: 'recipe' as const, refId: 'r1', servingLabel: '1 serving', quantity: 1, name: 'Masala oats', kcal: 420, protein: 10, carbs: 60, fat: 8 };
vi.mock('./actions', () => ({ searchPlanSources: () => Promise.resolve({ ok: true, recipes: [recipe], coachMeals: [] }) }));
vi.mock('../recipes/actions', () => ({ searchIngredients: vi.fn(), openUsdaIngredient: vi.fn() }));

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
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
async function mount(onAdd: (i: unknown, c: boolean) => string | null) {
  const { AddPanel } = await import('./add-panel');
  await act(async () => {
    root.render(
      <AddPanel title="Swap Monday breakfast" slot="Breakfast" canChoose swapping="Oats" onAdd={onAdd} onCancelSwap={vi.fn()} onClose={vi.fn()} current={[{ key: 'i1', name: 'Oats', kcal: 420 }]} onSwapItem={vi.fn()} onRemoveItem={vi.fn()} />,
    );
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
}
const rowButtons = () => [...document.querySelectorAll<HTMLElement>('ul[aria-label="Recipes found"] button')].map((b) => b.textContent);

describe('Swap panel with Offer a choice (Addendum 4 v3)', () => {
  it('shows the Offer a choice box and hint but not the recipe book box; off = Swap, on = Add with the new line', async () => {
    const onAdd = vi.fn(() => null);
    await mount(onAdd);
    expect(q('offer-choice')).not.toBeNull();
    expect(q('book-toggle')).toBeNull();
    expect(document.body.textContent).toContain('The client picks one of up to 3 options for this meal.');
    expect(document.body.textContent).toContain('Pick what replaces Oats.');
    expect(rowButtons().some((t) => t?.includes('Swap'))).toBe(true);
    await act(async () => { q('offer-choice')!.click(); });
    expect(document.body.textContent).toContain('Pick an option to offer next to Oats.');
    expect(rowButtons().some((t) => t?.includes('Add'))).toBe(true);
    expect(rowButtons().some((t) => t?.includes('Swap'))).toBe(false);
  });

  it('a pick with the box off replaces; with it on is offered as a choice', async () => {
    const onAdd = vi.fn(() => null);
    await mount(onAdd);
    const pickRow = () => document.querySelector<HTMLElement>('ul[aria-label="Recipes found"] button')!;
    await act(async () => { pickRow().click(); });
    expect(onAdd).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'Masala oats' }), false);
    await act(async () => { q('offer-choice')!.click(); });
    await act(async () => { pickRow().click(); });
    expect(onAdd).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'Masala oats' }), true);
  });
});
