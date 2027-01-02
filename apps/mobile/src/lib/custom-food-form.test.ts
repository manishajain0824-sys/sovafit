import { describe, expect, it } from 'vitest';
import { customFoodPayload, emptyCustomFoodForm } from '@caltracker/shared';
import fs from 'node:fs';
import path from 'node:path';
import { afterSaveTarget, customFormDirty, errorsAfterChange, errorsFromSave, fieldSummary, foodFlowParams, formNotes } from './custom-food-form';

describe('Create a food screen wiring', () => {
  it('Save puts field messages under the fields and the rest beside Save', () => {
    const r = customFoodPayload({ ...emptyCustomFoodForm(), name: 'Bar', protein: '1', carbs: '1', fat: '1' }, 'ws');
    expect(errorsFromSave(r)).toEqual({ problems: [], fields: { kcal: 'Needed (0 is fine).' } });
    const whole = customFoodPayload({ ...emptyCustomFoodForm(), name: 'Bar', kcal: '400', protein: '50', carbs: '50', fat: '50' }, 'ws');
    const here = 'Together with the other two, this is more than the amount above (100 g). If these numbers are for one serving, set "Values per" to its weight.';
    expect(errorsFromSave(whole)).toEqual({ problems: ['Protein, carbs and fat together cannot weigh more than the amount they are for.'], fields: { protein: here, carbs: here, fat: here } });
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
    for (const k of ['perUnit', 'mode', 'piece', 'ownWord', 'weight'] as const) expect(errorsAfterChange(errs, k), k).toEqual({});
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

describe('customFormDirty (Create a food asks before Close only after typing)', () => {
  it('is false for an untouched form and true after any field changes', () => {
    const a = emptyCustomFoodForm();
    expect(customFormDirty(a, { ...a })).toBe(false);
    expect(customFormDirty(a, { ...a, name: 'Kiwi' })).toBe(true);
  });
  it('an edit that was loaded and not changed is clean; changing a number makes it dirty', () => {
    const loaded = { ...emptyCustomFoodForm(), name: 'Oats', kcal: '380' };
    expect(customFormDirty(loaded, { ...loaded })).toBe(false);
    expect(customFormDirty(loaded, { ...loaded, kcal: '390' })).toBe(true);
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

describe('picking a recipe ingredient stays a pick through Create a food and Scan', () => {
  it('keeps the day and the recipe pick, and nothing else', () => {
    expect(foodFlowParams({ day: '2026-12-31', pick: 'recipe' })).toEqual({ day: '2026-12-31', pick: 'recipe' });
    expect(foodFlowParams({ pick: 'recipe' })).toEqual({ pick: 'recipe' });
    expect(foodFlowParams({ pick: 'other' })).toEqual({});
  });
  it('a food created while picking opens as an ingredient', () => {
    expect(afterSaveTarget(false, true, undefined, 'recipe')).toEqual({ to: 'detail', params: { pick: 'recipe' } });
  });
  it('Scan > "Search by name" goes back to the picking search, so no second one is stacked', () => {
    // "Add to recipe" closes two sheets (the food and one search); a second search would leave one open.
    const scan = fs.readFileSync(path.join(__dirname, '../app/(app)/food/scan.tsx'), 'utf8');
    expect(scan).toContain("onPress={() => (flow.pick ? router.back() : router.replace({ pathname: '/food/search', params: flow }))}");
  });
  it('every step of the flow carries it', () => {
    const read = (p: string) => fs.readFileSync(path.join(__dirname, '../app/(app)/food', p), 'utf8');
    const search = read('search.tsx');
    expect(search).toContain("router.push({ pathname: '/food/custom', params: openParams })");
    expect(search).toContain("router.push({ pathname: '/food/scan', params: openParams })");
    expect(read('custom.tsx')).toContain('afterSaveTarget(!!editId, !!created, params.day, params.pick)');
    for (const file of ['scan.tsx', 'label.tsx']) {
      const src = read(file);
      expect(src).toContain('const flow = foodFlowParams(params);');
      expect(src).not.toMatch(/params\.day \?/);
    }
  });
});
