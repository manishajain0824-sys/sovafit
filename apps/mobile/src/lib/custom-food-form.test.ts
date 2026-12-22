import { describe, expect, it } from 'vitest';
import { customFoodPayload, emptyCustomFoodForm } from '@caltracker/shared';
import { afterSaveTarget, errorsAfterChange, errorsFromSave, fieldSummary, formNotes, routesWithoutFormUnderTop } from './custom-food-form';

describe('Create a food screen wiring', () => {
  it('Save puts field messages under the fields and the rest beside Save', () => {
    const r = customFoodPayload({ ...emptyCustomFoodForm(), name: 'Bar', protein: '1', carbs: '1', fat: '1' }, 'ws');
    expect(errorsFromSave(r)).toEqual({ problems: [], fields: { kcal: 'Needed (0 is fine).' } });
    const whole = customFoodPayload({ ...emptyCustomFoodForm(), name: 'Bar', kcal: '400', protein: '50', carbs: '50', fat: '50' }, 'ws');
    expect(errorsFromSave(whole)).toEqual({ problems: ['Protein, carbs and fat together cannot weigh more than the amount they are for.'], fields: {} });
    expect(errorsFromSave({ food: {} })).toEqual({ problems: [], fields: {} });
  });

  it('typing in a field clears only its own message', () => {
    expect(errorsAfterChange({ kcal: 'Needed (0 is fine).', fat: 'Needed (0 is fine).' }, 'kcal')).toEqual({ fat: 'Needed (0 is fine).' });
    const same = { fat: 'x' };
    expect(errorsAfterChange(same, 'kcal')).toBe(same);
  });

  it('changing the amount or g / ml clears every message (the "per 100 g" limits were for the old amount)', () => {
    const errs = { kcal: 'That is more than 1000 kcal per 100 g. Check it and the amount above.', name: 'Give the food a name.' };
    expect(errorsAfterChange(errs, 'per')).toEqual({});
    expect(errorsAfterChange(errs, 'perUnit')).toEqual({});
  });

  it('sums up field messages beside Save and then hides the calorie note', () => {
    expect(fieldSummary(0)).toBeNull();
    expect(fieldSummary(1)).toBe('1 field needs attention above.');
    expect(fieldSummary(5)).toBe('5 fields need attention above.');
    const note = 'Calories look off';
    expect(formNotes({ fields: { kcal: 'x', fat: 'y' }, problems: [], calories: note, checked: true })).toEqual({ summary: '2 fields need attention above.', calorieNote: null });
    expect(formNotes({ fields: {}, problems: ['z'], calories: note, checked: true })).toEqual({ summary: null, calorieNote: null });
    expect(formNotes({ fields: {}, problems: [], calories: note, checked: false })).toEqual({ summary: null, calorieNote: null });
    expect(formNotes({ fields: {}, problems: [], calories: note, checked: true })).toEqual({ summary: null, calorieNote: note });
  });
});

describe('after Save food', () => {
  it('a new food opens its detail page, keeping the day', () => {
    expect(afterSaveTarget(false, true, '2026-12-22')).toEqual({ to: 'detail', params: { day: '2026-12-22' } });
    expect(afterSaveTarget(false, true, undefined)).toEqual({ to: 'detail', params: {} });
  });
  it('an edit, or a food that could not be reloaded, goes back as before', () => {
    expect(afterSaveTarget(true, true, '2026-12-22')).toEqual({ to: 'back' });
    expect(afterSaveTarget(false, false, '2026-12-22')).toEqual({ to: 'back' });
  });
});

describe('routesWithoutFormUnderTop', () => {
  const r = (name: string) => ({ name });
  it('takes the form out from under the detail page', () => {
    expect(routesWithoutFormUnderTop([r('(tabs)'), r('food/add'), r('food/custom'), r('food/detail')], 'food/custom', 'food/detail')).toEqual([r('(tabs)'), r('food/add'), r('food/detail')]);
  });
  it('does nothing when the detail page is not on top of the form', () => {
    expect(routesWithoutFormUnderTop([r('food/add'), r('food/custom')], 'food/custom', 'food/detail')).toBeNull();
    expect(routesWithoutFormUnderTop([r('food/detail')], 'food/custom', 'food/detail')).toBeNull();
  });
});
