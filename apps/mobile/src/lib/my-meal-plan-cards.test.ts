import { describe, expect, it } from 'vitest';
import type { DayView, MobilePlanItem, SlotView } from './meal-plan-logic';
import { mealCards } from './my-meal-plan-cards';

const item = (id: string, name: string, kcal: number, protein: number, extra: Partial<MobilePlanItem> = {}): MobilePlanItem =>
  ({ id, name, kcal, protein, carbs: 0, fat: 0, week: 1, day: 2, slot: 'Dinner', position: 0, altGroup: null, kind: 'recipe', servingLabel: null, quantity: null, recipeVersionId: `v-${id}`, ...extra });

const slot = (s: Partial<SlotView> & Pick<SlotView, 'slot' | 'items'>): SlotView =>
  ({ choice: null, shown: s.items, swapped: false, logItemId: s.items[0]?.id ?? null, state: 'not_logged', planned: null, meals: [], open: true, pick: false, several: s.items.length > 1, logReason: null, ...s });

const view = (slots: SlotView[]) => ({ slots }) as unknown as DayView;
const media = { 'v-salmon': { photoUrl: 'https://x/salmon.jpg', minutes: 35, recipeId: 'r-salmon' } };

describe('mealCards (My meal plan, screen 2)', () => {
  it('skips slots with nothing planned and keeps the day order', () => {
    const cards = mealCards(view([slot({ slot: 'Breakfast', items: [] }), slot({ slot: 'Dinner', items: [item('salmon', 'Salmon tray bake', 610, 44)] })]), media);
    expect(cards.map((c) => c.slot)).toEqual(['Dinner']);
  });

  it('an open meal: picture, minutes, recipe, a Swap button and no chip', () => {
    const [c] = mealCards(view([slot({ slot: 'Dinner', items: [item('salmon', 'Salmon tray bake', 610, 44)] })]), media);
    expect(c).toMatchObject({ title: 'Salmon tray bake', line: '610 kcal · 44 g protein', chip: null, photoUrl: 'https://x/salmon.jpg', minutes: 35, recipeId: 'r-salmon', swap: true, logged: false, undo: false, plannedNote: null });
  });

  it('a logged meal: "Logged" chip, no Swap, no Undo', () => {
    const logged = slot({ slot: 'Breakfast', items: [item('oats', 'Overnight oats', 410, 28)], open: false, state: 'as_planned', meals: [{ id: 'm1' } as SlotView['meals'][number]] });
    const [c] = mealCards(view([logged]), {});
    expect(c).toMatchObject({ chip: 'Logged', chipKind: 'logged', swap: false, logged: true, photoUrl: null });
  });

  it('a swapped meal: the new meal, "Swapped", what was planned and Undo until logged', () => {
    const turkey = item('turkey', 'Turkey chili', 590, 46);
    const s = slot({ slot: 'Dinner', items: [item('salmon', 'Salmon tray bake', 610, 44)], shown: [turkey], swapped: true, logItemId: 'turkey' });
    const [c] = mealCards(view([s]), media);
    expect(c).toMatchObject({ title: 'Turkey chili', chip: 'Swapped', chipKind: 'swapped', plannedNote: 'Planned: Salmon tray bake', undo: true, swap: true });
    const [after] = mealCards(view([{ ...s, open: false, meals: [{ id: 'm' } as SlotView['meals'][number]] }]), media);
    expect(after).toMatchObject({ chip: 'Logged', undo: false, swap: false });
  });

  it('several items and "or" choices get their chip; a recipe-book slot has Pick meals, not Swap', () => {
    const and = slot({ slot: 'Lunch', items: [item('a', 'Chicken rice bowl', 520, 42), item('b', 'Apple', 95, 1)] });
    const pick = slot({ slot: 'Snack', items: [item('p', 'x', 200, 15, { kind: 'pick' })], pick: true, logItemId: null });
    const [a, p] = mealCards(view([and, pick]), {});
    expect(a).toMatchObject({ chip: '2 items', chipKind: 'info', title: 'Chicken rice bowl and Apple' });
    expect(p).toMatchObject({ title: 'Pick from your recipe book', swap: false, pick: true, pickLabel: 'Pick meals' });
  });
});
