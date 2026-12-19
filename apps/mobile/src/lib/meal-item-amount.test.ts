import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { editAmountChoices, editAmountForServing, editAmountStart, editAmountSave, sameServing } from './meal-item-amount';

const item = { quantity: 1.5, servingLabel: '1 cup', grams: 360, kcal: 300 };
const read = (rel: string) => readFileSync(join(__dirname, rel), 'utf8');

describe('Meal screen: tap a food to change its amount (MJ, 19 Dec)', () => {
  it("offers the food's own servings, keeping the one it was logged with", () => {
    const choices = editAmountChoices(item, [
      { label: '1 cup', grams: 240 },
      { label: 'g', grams: 1 },
    ]);
    expect(choices.map((c) => c.label)).toEqual(['1 cup', 'g']);
  });

  it('adds the logged serving when the food no longer lists it, and works without the food (recipes)', () => {
    expect(editAmountChoices(item, [{ label: 'g', grams: 1 }])[0]).toEqual({ label: '1 cup', grams: 240 });
    expect(editAmountChoices(item, null)).toEqual([{ label: '1 cup', grams: 240 }]);
  });

  it('opens prefilled with the current amount and serving', () => {
    expect(editAmountStart(item)).toEqual({ servingLabel: '1 cup', quantityText: '1.5' });
  });

  it('picking another serving resets the amount to its own start, never carrying 1.5 cups over as 1.5 g', () => {
    expect(editAmountForServing(item, 'g')).toBe('100');
    expect(editAmountForServing(item, '1 slice')).toBe('1');
    expect(editAmountForServing(item, '1 cup')).toBe('1.5');
    expect(editAmountForServing(item, ' 1 Cup ')).toBe('1.5');
  });

  it('matches serving labels whatever their case or outer spaces', () => {
    expect(sameServing('1 Cup ', '1 cup')).toBe(true);
    expect(sameServing('g', 'oz')).toBe(false);
    expect(editAmountChoices({ ...item, servingLabel: '1 Cup' }, [{ label: '1 cup', grams: 240 }])).toEqual([{ label: '1 cup', grams: 240 }]);
    expect(editAmountSave({ ...item, servingLabel: '1 Cup' }, { label: '1 cup', grams: 240 }, '1.5')).toBeNull();
  });

  it('a save that fails after the sheet was closed shows its error on the list', () => {
    const rows = read('../components/food/meal-items.tsx');
    expect(rows).toMatch(/if \(openId\.current === id\) setEditError\(errorText\(e\)\);\s*else setError\(errorText\(e\)\);/);
  });

  it('saves only a usable, changed amount', () => {
    const cup = { label: '1 cup', grams: 240 };
    const g = { label: 'g', grams: 1 };
    expect(editAmountSave(item, cup, '1.5')).toBeNull(); // nothing changed
    expect(editAmountSave(item, cup, '2')).toEqual({ quantity: 2, servingLabel: '1 cup' });
    expect(editAmountSave(item, g, '150')).toEqual({ quantity: 150, servingLabel: 'g' });
    expect(editAmountSave(item, cup, '1,75')).toEqual({ quantity: 1.75, servingLabel: '1 cup' });
    expect(editAmountSave(item, cup, '0')).toBeNull();
    expect(editAmountSave(item, cup, '')).toBeNull();
    expect(editAmountSave(item, g, '6000')).toBeNull(); // past the 5,000 g a meal food can hold
  });

  it('the row opens the editor; −, + and ✕ stay as they were', () => {
    const rows = read('../components/food/meal-items.tsx');
    expect(rows).toContain('testID={`item-edit-${i.name}`}');
    expect(rows).toContain('accessibilityHint="Change the amount"');
    expect(rows).toContain('<MealItemAmountSheet');
    for (const id of ['item-less-', 'item-more-', 'item-delete-']) expect(rows).toContain(`testID={\`${id}\${i.name}\`}`);
    const sheet = read('../components/food/meal-item-amount-sheet.tsx');
    expect(sheet).toContain('<AmountPicker');
    expect(sheet).toContain('fetchFoodVersion');
    expect(sheet).toContain('sheetFill');
    expect(sheet).toContain('setQuantityText(editAmountForServing(item, s.label))');
  });
});
