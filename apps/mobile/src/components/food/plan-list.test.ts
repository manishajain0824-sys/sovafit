import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1 }, Pressable: 'Pressable', Text: 'Text', View: 'View' }));
vi.mock('@/theme/theme', () => ({ contentMaxWidth: 600, nextRowFill: 'x', palette: {}, pressedOpacity: 0.75, radius: {}, tileFill: 'x' }));
vi.mock('@/theme/use-theme', () => ({ useTheme: () => ({ scheme: 'light' }) }));
vi.mock('@/components/ui/bottom-sheet', () => ({ BottomSheet: 'BottomSheet' }));
vi.mock('@/components/ui/divider', () => ({ Divider: 'Divider' }));
vi.mock('@/components/ui/skeleton', () => ({ Skeleton: 'Skeleton' }));
vi.mock('./plan-parts', () => ({ CheckIcon: 'CheckIcon', MealTile: 'MealTile', PlanChoiceCard: 'PlanChoiceCard', PlanHero: 'PlanHero', PlanSlotCard: 'PlanSlotCard' }));
vi.mock('./tab-icons', () => ({ ThinChevron: 'ThinChevron' }));
vi.mock('./food-type', () => ({ font: () => ({}), foodText: { muted: {} } }));
vi.mock('@/lib/meal-plan-logic', () => ({ recipeMediaOf: () => ({ photoUrl: null }) }));

const { rowText } = await import('./plan-list');

const item = (name: string, kcal: number, protein: number, altGroup: number | null = null) => ({ name, kcal, protein, altGroup });
const slot = (over: Record<string, unknown>) => ({ slot: 'Lunch', open: true, pick: false, choice: null, state: 'planned', shown: [], meals: [], ...over }) as never;

describe('rowText', () => {
  it('adds the items of an open slot and names them with "and"', () => {
    const r = rowText(slot({ shown: [item('Rice', 300, 10), item('Chicken', 200, 30)] }));
    expect(r.title).toBe('Rice and Chicken');
    expect(r.line).toContain('500');
  });
  it('shows one option of an "or" group, not the sum', () => {
    const r = rowText(slot({ shown: [item('Oats', 300, 10, 1), item('Eggs', 200, 20, 1)] }));
    expect(r.title).toBe('Oats or Eggs');
    expect(r.line).toContain('300');
  });
  it('shows what was eaten on a closed slot, or the plan when eaten as planned', () => {
    expect(rowText(slot({ open: false, state: 'logged', meals: [{ name: 'Pizza' }], shown: [item('Rice', 1, 1)] })).title).toBe('Pizza');
    expect(rowText(slot({ open: false, state: 'as_planned', meals: [{ name: 'Pizza' }], shown: [item('Rice', 1, 1)] })).title).toBe('Rice');
  });
  it('a closed "something else" row names what was eaten: the meal name, else its foods', () => {
    const planned = [item('Oats with berries', 380, 16)];
    const row = (meals: unknown[], state = 'other') => rowText(slot({ open: false, state, meals, shown: planned })).title;
    expect(row([{ name: 'Pizza', itemNames: ['Dough'] }])).toBe('Pizza');
    expect(row([{ name: null, itemNames: ['Pear nectar'] }])).toBe('Pear nectar');
    expect(row([{ name: ' ', itemNames: ['Cheerios Cereal', 'L792 Eggs'] }])).toBe('Cheerios Cereal and L792 Eggs');
    // Nothing to name it by: the planned meal, as before.
    expect(row([{ name: null, itemNames: [] }])).toBe('Oats with berries');
    expect(row([{ name: null }])).toBe('Oats with berries');
  });
  it('an "or" meal eaten as planned shows the choice that was logged', () => {
    const a = { ...item('Oats', 300, 10, 1), id: 'a' };
    const b = { ...item('Eggs', 200, 20, 1), id: 'b' };
    const r = rowText(slot({ open: false, state: 'as_planned', shown: [a, b], items: [a, b], meals: [{ name: 'Eggs', planItemId: 'b' }] }));
    expect(r.title).toBe('Eggs');
    // Not linked to any choice: the first one, as before.
    expect(rowText(slot({ open: false, state: 'as_planned', shown: [a, b], items: [a, b], meals: [{ name: 'x', planItemId: null }] })).title).toBe('Oats');
  });
});
