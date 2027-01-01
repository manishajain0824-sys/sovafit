// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/require-await -- act() wants an async callback */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AddPanel } from './add-panel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('./plans.module.css', () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
const recipe = { kind: 'recipe' as const, refId: 'r1', servingLabel: '1 serving', quantity: 1, name: 'Tacos', kcal: 546, protein: 50, carbs: 49, fat: 18 };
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
const click = (id: string) => act(async () => { q(id)!.click(); });
const add = () => document.querySelector<HTMLElement>('ul[aria-label="Recipes found"] button')!;
const tab = (name: string) => act(async () => { [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) => t.textContent === name)!.click(); });
type Over = { current?: Array<{ key: string; name: string; kcal: number }>; busyDays?: number[]; onAdd?: () => string | null; onCopy?: (d: readonly number[]) => string | null };
async function mount(over: Over = {}) {
  await act(async () => {
    root.render(
      <AddPanel title={null} dayTitle="Monday breakfast" day={1} slot="Lunch" canChoose={false} swapping={null} onAdd={over.onAdd ?? (() => null)} onCopy={over.onCopy ?? (() => null)} busyDays={over.busyDays ?? []} current={over.current ?? []} onCancelSwap={vi.fn()} onClose={vi.fn()} onSwapItem={vi.fn()} onRemoveItem={vi.fn()} />,
    );
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
}
const filled = { current: [{ key: 'i1', name: 'Breakfast Sandwich', kcal: 280 }] };

describe('Add a meal to several days (drawing-v4)', () => {
  it('starts on the tapped day; the button counts the days and one tap sends them all', async () => {
    const onAdd = vi.fn(() => null);
    await mount({ onAdd });
    expect(document.body.textContent).toContain('Add lunch');
    expect(q('day-chip-1')!.getAttribute('aria-pressed')).toBe('true');
    expect(add().textContent).toContain('Add');
    expect(add().textContent).not.toContain('Add to');
    await click('day-chip-2');
    await click('day-chip-3');
    expect(add().textContent).toContain('Add to 3');
    await act(async () => { add().click(); });
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ name: 'Tacos' }), false, [1, 2, 3]);
  });

  it('"Every day" is the only shortcut, and the last day cannot be taken off', async () => {
    await mount();
    await click('day-chip-1');
    expect(q('day-chip-1')!.getAttribute('aria-pressed')).toBe('true');
    await click('every-day');
    expect(add().textContent).toContain('Add to 7');
    expect(document.body.textContent).not.toContain('Mon to Fri');
  });

  it('a filled meal: Swap, Remove, Days; the copy button appears only after a day is picked', async () => {
    const onCopy = vi.fn(() => null);
    await mount({ ...filled, busyDays: [1, 6], onCopy });
    expect(document.body.textContent).toContain('Monday breakfast');
    expect(q('swap-item-in-panel')).not.toBeNull();
    expect(q('remove-item-in-panel')).not.toBeNull();
    expect((q('day-chip-1') as HTMLButtonElement).disabled).toBe(true);
    expect(q('day-chip-6')!.getAttribute('aria-label')).toBe('Sat, already has this meal');
    expect(q('copy-days')).toBeNull();
    await click('day-chip-2');
    expect(q('copy-days')!.textContent).toBe('Copy to 1 day');
    expect(q('copy-next-to')).toBeNull();
    await click('day-chip-6');
    expect(q('copy-days')!.textContent).toBe('Copy to 2 days');
    expect(q('copy-next-to')!.textContent).toBe('Added next to what is there.');
    await click('copy-days');
    expect(onCopy).toHaveBeenCalledWith([2, 6]);
    expect(q('copy-days')).toBeNull();
  });

  it('"Let the client choose" is one line at the bottom of Recipes; a tag shows on the other tabs while a choice is offered', async () => {
    await mount();
    expect(q('offer-choice')).toBeNull();
    expect(q('book-toggle')).toBeNull();
    await click('let-choose');
    await click('offer-choice');
    expect(q('choice-tag')).toBeNull();
    await tab('Foods');
    expect(q('let-choose')).toBeNull();
    expect(q('choice-tag')!.textContent).toBe('Offering a choice');
    expect(document.body.textContent).not.toContain('Recipes in this plan are shared');
  });
});
