// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/no-unsafe-return -- test doubles: mocked server actions return untyped promises */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AddPanel, type AddPanelLeft } from './add-panel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('./plans.module.css', () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
const recipe = { kind: 'recipe' as const, refId: 'r1', servingLabel: '1 serving', quantity: 1, name: 'Breakfast Sandwich', kcal: 280, protein: 18.2, carbs: 27, fat: 10.6 };
const searchPlan = vi.fn();
vi.mock('./actions', () => ({ searchPlanSources: (...a: unknown[]) => searchPlan(...a) }));
vi.mock('../recipes/actions', () => ({ searchIngredients: vi.fn(), openUsdaIngredient: vi.fn() }));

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
const text = (id: string) => (q(id)?.textContent ?? '').replace(/\s+/g, ' ').trim();
async function type(el: HTMLElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const click = (el: HTMLElement) => act(async () => { el.click(); });
/** Opens "Let the client choose" if it is closed. */
const openChoose = async () => { if (q('let-choose')!.getAttribute('aria-expanded') !== 'true') await click(q('let-choose')!); };
const empty = (slot: 'Breakfast' | 'Lunch' | 'Dinner' | 'Snack') => ({ slot, total: null });
const monday = (slot: 'Breakfast' | 'Lunch', meals: AddPanelLeft['meals'], grams = true): AddPanelLeft => ({
  day: 'Monday',
  goal: { kcal: 1297, protein: grams ? 100 : null, carbs: grams ? 130 : null, fat: grams ? 40 : null },
  slot,
  meals,
});
async function mount(left: AddPanelLeft | null, slot: 'Breakfast' | 'Lunch' = 'Breakfast', over: { swapping?: string | null; canChoose?: boolean } = {}) {
  await act(async () => {
    root.render(<AddPanel title={`Add to Monday ${slot.toLowerCase()}`} slot={slot} canChoose={over.canChoose ?? false} swapping={over.swapping ?? null} onAdd={() => null} onCancelSwap={vi.fn()} onClose={vi.fn()} current={[]} onSwapItem={vi.fn()} onRemoveItem={vi.fn()} left={left} />);
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
}

describe('Add-a-meal drawer: what is left, on top (drawing v7 screens 1-2)', () => {
  it('screen 1: goal, kcal left, meals empty with about each, grams left', async () => {
    await mount(monday('Breakfast', [empty('Breakfast'), empty('Lunch'), empty('Dinner'), empty('Snack')]));
    const box = q('left-box')!;
    expect(box).not.toBeNull();
    // The box is the first thing in the drawer, above the tabs.
    expect(box.compareDocumentPosition(document.querySelector('[aria-label="Add to Breakfast"]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(text('left-line')).toBe('Monday · goal 1,297');
    expect(text('left-kcal')).toBe('1,297 kcal left');
    expect(text('left-empty')).toBe('4 meals empty · about 325 each');
    expect(text('left-grams')).toBe('100 g protein left 130 g carbs left 40 g fat left');
  });

  it('screen 2: counts down as calories and grams are typed', async () => {
    await mount(monday('Lunch', [{ slot: 'Breakfast', total: { kcal: 350, protein: 25, carbs: 35, fat: 12 } }, empty('Lunch'), empty('Dinner'), empty('Snack')]), 'Lunch');
    expect(text('left-line')).toBe('Monday · goal 1,297 · breakfast 350');
    expect(text('left-kcal')).toBe('947 kcal left');
    await click([...document.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) => t.textContent === 'Quick line')!);
    await type(q('line-kcal')!, '350');
    await type(q('line-protein')!, '30');
    await type(q('line-carbs')!, '35');
    await type(q('line-fat')!, '10');
    expect(text('left-kcal')).toBe('597 kcal left');
    expect(text('left-empty')).toBe('After this lunch · 2 meals empty · about 300 each');
    expect(text('left-grams')).toBe('45 g protein left 60 g carbs left 18 g fat left');
  });

  it('a quick line being typed counts down too', async () => {
    await mount(monday('Breakfast', [empty('Breakfast'), empty('Lunch')]));
    await click([...document.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) => t.textContent === 'Quick line')!);
    await type(q('line-kcal')!, '297');
    expect(text('left-kcal')).toBe('1,000 kcal left');
    expect(text('left-empty')).toBe('After this breakfast · 1 meal empty · about 1,000 each');
  });

  const quickLine = () => click([...document.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) => t.textContent === 'Quick line')!);

  it('swapping a meal: the typed line replaces it, so it is not counted on top', async () => {
    await mount(monday('Breakfast', [{ slot: 'Breakfast', total: { kcal: 350, protein: 25, carbs: 35, fat: 12 } }, empty('Lunch')]), 'Breakfast', { swapping: 'Oats' });
    await quickLine();
    await type(q('line-kcal')!, '297');
    expect(text('left-kcal')).toBe('947 kcal left');
  });

  it('offering a choice: the option is not eaten as well, so it is not counted', async () => {
    await mount(monday('Breakfast', [{ slot: 'Breakfast', total: { kcal: 350, protein: 25, carbs: 35, fat: 12 } }, empty('Lunch')]), 'Breakfast', { canChoose: true });
    await openChoose();
    await click(q('offer-choice')!);
    await quickLine();
    await type(q('line-kcal')!, '297');
    expect(text('left-kcal')).toBe('947 kcal left');
  });

  it('client picks: one Add, no boxes and no budget; the pick carries 0 and counts nothing down', async () => {
    const onAdd = vi.fn(() => null);
    await act(async () => {
      root.render(<AddPanel title="Add lunch" slot="Lunch" canChoose swapping={null} onAdd={onAdd} onCancelSwap={vi.fn()} onClose={vi.fn()} current={[]} onSwapItem={vi.fn()} onRemoveItem={vi.fn()} left={monday('Lunch', [empty('Lunch'), empty('Dinner')])} />);
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    await openChoose();
    await click(q('offer-choice')!);
    expect(q('book-toggle')).toBeNull();
    expect(q('book-kcal')).toBeNull();
    expect(q('book-use')).toBeNull();
    expect(text('book-row')).toContain('Client picks from recipe bookAny recipe, any calories');
    expect(text('book-add')).toBe('Add');
    await click(q('book-add')!);
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ kind: 'pick', kcal: 0, protein: 0, carbs: 0, fat: 0 }), false, expect.anything());
    expect(text('left-empty')).toBe('2 meals empty · about 650 each');
  });

  it('no gram goals: calories only', async () => {
    await mount(monday('Breakfast', [empty('Breakfast')], false));
    expect(text('left-kcal')).toBe('1,297 kcal left');
    expect(q('left-grams')).toBeNull();
  });

  it('no goal at all: no box', async () => {
    await mount(null);
    expect(q('left-box')).toBeNull();
  });

  it('recipe rows show protein, carbs and fat', async () => {
    await mount(null);
    const meta = [...document.querySelectorAll<HTMLElement>('ul[aria-label="Recipes found"] [data-testid="plan-result"]')].map((b) => b.textContent);
    expect(meta[0]).toContain('280 kcal · P 18 · C 27 · F 11');
  });
});
