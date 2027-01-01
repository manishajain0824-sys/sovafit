import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The one Create form's wiring (picture v9), read from the screens: no renderer for whole pages here.
const read = (f: string) => readFileSync(join(__dirname, '..', f), 'utf8');
const create = read('app/(app)/food/create.tsx');
const add = read('app/(app)/food/add.tsx');

describe('the one Create form screen', () => {
  it('is titled "New meal" and pins the line and both pills in the footer, above the keyboard', () => {
    expect(create).toContain('New meal');
    const footer = create.slice(create.indexOf('footer={'), create.indexOf('header={'));
    expect(footer).toContain('create-save-line');
    expect(footer).toContain('testID="create-log-once"');
    expect(footer).toContain('testID="create-log-save"');
    expect(footer.indexOf('create-log-once')).toBeLessThan(footer.indexOf('create-log-save'));
    expect(create).toContain('<Screen\n      inSheet');
  });

  it('"Log and save" opens the sheet only after the name and four numbers are there', () => {
    const fn = create.slice(create.indexOf('function logAndSave()'), create.indexOf('async function saveFood()'));
    expect(fn.indexOf('saveFoodCheck(')).toBeLessThan(fn.indexOf('setSheetOpen(true)'));
    expect(fn).toMatch(/if \(!check\.ok\) \{[\s\S]*return;/);
  });

  it('saves the food before logging the meal, so a failed save logs nothing', () => {
    const fn = create.slice(create.indexOf('async function saveFood()'), create.indexOf('function askPhoto()'));
    expect(fn.indexOf('mealFoodPayload(')).toBeLessThan(fn.indexOf('await saveCustomFood('));
    expect(fn.indexOf('await saveCustomFood(')).toBeLessThan(fn.indexOf('logMeal('));
    expect(fn).toContain('setCreatedNote(name.trim())');
  });

  it('"Log once" stays as lenient as New meal: a photo or one number', () => {
    expect(create).toContain('mealProblems({ macros: parsed.macros, hasPhoto, name, note })');
  });
});

describe('Add food opens it straight away', () => {
  it('from Create and from Assigned\'s pill, with no Create menu or Manual step left', () => {
    expect(add).toContain('testID="add-meal-create" ph="log_create_menu" onPress={openCreate}');
    expect(add).toContain('testID="add-assigned-manual" ph="log_assigned_manual" onPress={openCreate}');
    expect(add).not.toContain('CreateMenu');
    expect(add).not.toContain('add-manual');
  });
});
