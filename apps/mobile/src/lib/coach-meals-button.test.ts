import { describe, expect, it } from 'vitest';
import { coachMealsButton } from './coach-meals-button';

describe('coachMealsButton', () => {
  it('names the coach and counts the live recipes', () => {
    expect(coachMealsButton(12, 'Luca')).toEqual({ label: 'Recipes from Luca', badge: '12', accessibilityLabel: 'Recipes from Luca, 12 recipes' });
  });
  it('says "1 meal" for one', () => {
    expect(coachMealsButton(1, 'Luca')?.accessibilityLabel).toBe('Recipes from Luca, 1 recipe');
  });
  it('falls back without a name', () => {
    expect(coachMealsButton(3, null)).toEqual({ label: 'Recipes from your coach', badge: '3', accessibilityLabel: 'Recipes from your coach, 3 recipes' });
  });
  it('is hidden when the coach shared no meals', () => {
    expect(coachMealsButton(0, 'Luca')).toBeNull();
  });
  it('caps a big count in the badge', () => {
    expect(coachMealsButton(150, 'Luca')?.badge).toBe('99+');
  });
});
