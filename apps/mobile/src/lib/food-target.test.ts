import { afterEach, describe, expect, it } from 'vitest';
import type { IsoDate } from '@caltracker/shared';
import { getFoodTarget, setFoodTarget, targetForWhen } from './food-target';

const day = '2026-12-10' as IsoDate;

afterEach(() => setFoodTarget(null));

describe('food target', () => {
  it('reads the meal back from the picked time, not the clock', () => {
    expect(targetForWhen({ day, minutes: 8 * 60 })).toEqual({ meal: 'Breakfast', day });
    expect(targetForWhen({ day, minutes: 12 * 60 + 30 })).toEqual({ meal: 'Lunch', day });
    expect(targetForWhen({ day, minutes: 19 * 60 })).toEqual({ meal: 'Dinner', day });
    expect(targetForWhen({ day, minutes: 15 * 60 + 30 })).toEqual({ meal: 'Snack', day });
  });
  it('is set and cleared', () => {
    expect(getFoodTarget()).toBeNull();
    setFoodTarget({ meal: 'Dinner', day });
    expect(getFoodTarget()).toEqual({ meal: 'Dinner', day });
    setFoodTarget(null);
    expect(getFoodTarget()).toBeNull();
  });
});
