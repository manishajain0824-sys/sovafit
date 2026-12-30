// @vitest-environment jsdom
import { emptyNutrients, parseRecipeFoodRows, type RecipeFoodHit } from '@caltracker/shared';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Add ingredient: live USDA results sit in "More foods", after our own rows: at once when ours are few, else after
// "Show more". A USDA food is saved only when tapped.

const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
const actions = vi.hoisted(() => ({ searchRecipeFoods: vi.fn(), searchUsdaFoods: vi.fn(), openUsdaIngredient: vi.fn() }));
vi.mock('./actions', () => actions);
vi.mock('@/components/ui', () => ({
  AdaptiveDialog: ({ children, footer }: { children: ReactNode; footer: ReactNode }) => <div>{children}{footer}</div>,
  Button: ({ children, onClick }: { children: ReactNode; onClick?: () => void }) => <button onClick={onClick}>{children}</button>,
  ErrorText: (p: { code: string }) => <p data-testid="error">{p.code}</p>,
  SearchBox: ({ value, onChange }: { value: string; onChange: (v: string) => void }) => <input data-testid="q" value={value} onChange={(e) => onChange(e.target.value)} />,
  SearchEmpty: () => <p>none found</p>,
  notAContact: () => ({}),
}));

const { AddIngredient } = await import('./add-ingredient');

const local = (moreTotal: number): RecipeFoodHit[] => parseRecipeFoodRows([{ grp: 'more', version_id: 'v1', food_id: 'f1', kind: 'ref', name: 'Yogurt, plain', short_name: 'Yogurt', detail: 'plain', kcal: 60, more_total: moreTotal }]);
const usdaHit = { fdcId: '11', name: 'Yogurt, Greek', brand: 'Acme', kcal: 90, protein: 10, carbs: 4, fat: 3 };

let host: HTMLDivElement;
let root: Root;
const onAdd = vi.fn();

beforeEach(() => {
  env.IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  vi.resetAllMocks();
  actions.searchUsdaFoods.mockResolvedValue({ ok: true, hits: [usdaHit] });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

async function search(hits: RecipeFoodHit[]) {
  actions.searchRecipeFoods.mockResolvedValue({ ok: true, hits });
  act(() => root.render(<AddIngredient lines={[]} nameOf={() => ({ shortName: '', detail: null })} onAdd={onAdd} onClose={() => {}} />));
  const input = host.querySelector<HTMLInputElement>('[data-testid="q"]')!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'yog');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(() => vi.advanceTimersByTimeAsync(300));
}
const rows = () => [...host.querySelectorAll('[data-testid="ingredient-result"]')].map((r) => r.textContent);
const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent.includes(text))!;
const click = (b: HTMLElement) => act(() => Promise.resolve(b.click()));

describe('AddIngredient: USDA results in "More foods"', () => {
  it('shows them right after our rows when ours are few, in the same row style', async () => {
    await search(local(1));
    expect(rows()).toEqual(['Yogurtplain60 kcalper 100 g', 'YogurtGreek90 kcalper 100 g']);
    expect(host.textContent).toContain('More foods2 found');
  });

  it('shows them even when we hold nothing, and says none found only when USDA has none either', async () => {
    await search([]);
    expect(rows()).toHaveLength(1);
    expect(host.textContent).not.toContain('none found');
    actions.searchUsdaFoods.mockResolvedValue({ ok: true, hits: [] });
    act(() => root.unmount());
    root = createRoot(host);
    await search([]);
    expect(host.textContent).toContain('none found');
  });

  it('waits for "Show more" when we have more of our own, and keeps them after our rows', async () => {
    await search(local(30));
    expect(actions.searchUsdaFoods).not.toHaveBeenCalled();
    actions.searchRecipeFoods.mockResolvedValue({ ok: true, hits: parseRecipeFoodRows([{ grp: 'more', version_id: 'v2', food_id: 'f2', kind: 'ref', name: 'Yogurt, vanilla', short_name: 'Yogurt', detail: 'vanilla', kcal: 80, more_total: 30 }]) });
    await click(button('Show more'));
    expect(rows().map((r) => r.replace(/\d+ kcalper 100 g/, ''))).toEqual(['Yogurtplain', 'Yogurtvanilla', 'YogurtGreek']);
  });

  it('saves a USDA food only when tapped, then adds it with its short name', async () => {
    actions.openUsdaIngredient.mockResolvedValue({ ok: true, food: { versionId: 'v9', source: 'usda', attribution: null, foodId: null, snapshot: { name: 'Yogurt, Greek', brand: 'Acme', source: 'usda', per100g: { ...emptyNutrients(), kcal: 90 }, servings: [] } } });
    await search(local(1));
    expect(actions.openUsdaIngredient).not.toHaveBeenCalled();
    await click(button('Greek'));
    expect(actions.openUsdaIngredient).toHaveBeenCalledWith('11');
    expect(host.querySelector('[data-testid="ingredient-open"]')?.textContent).toContain('90 kcal');
    await click(button('Add'));
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ foodVersionId: 'v9', quantity: 100 }), { shortName: 'Yogurt', detail: 'Greek' });
  });

  it('says so when a USDA food cannot be opened', async () => {
    actions.openUsdaIngredient.mockResolvedValue({ ok: false, code: 'ingredient_search_failed' });
    await search(local(1));
    await click(button('Greek'));
    expect(host.querySelector('[data-testid="error"]')?.textContent).toBe('ingredient_search_failed');
  });

  it('keeps the results tappable when the coach types while a USDA food is still opening', async () => {
    let finish: (r: unknown) => void = () => {};
    actions.openUsdaIngredient.mockReturnValue(new Promise((done) => (finish = done)));
    await search(local(1));
    await click(button('Greek'));
    const input = host.querySelector<HTMLInputElement>('[data-testid="q"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'yogu');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(() => vi.advanceTimersByTimeAsync(300));
    await act(() => Promise.resolve(finish({ ok: false, code: 'ingredient_search_failed' })));
    const results = [...host.querySelectorAll<HTMLButtonElement>('[data-testid="ingredient-result"]')];
    expect(results.length).toBeGreaterThan(0);
    expect(results.filter((b) => b.disabled)).toHaveLength(0);
    // The old search's failure is not shown under the new one.
    expect(host.querySelector('[data-testid="error"]')).toBeNull();
  });
});
