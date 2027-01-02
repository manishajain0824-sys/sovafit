import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The one Create form's wiring (picture v9), read from the screens: no renderer for whole pages here.
const read = (f: string) => readFileSync(join(__dirname, '..', f), 'utf8');
const create = read('app/(app)/food/create.tsx');
const add = read('app/(app)/food/add.tsx');
const custom = read('app/(app)/food/custom.tsx');
const search = read('app/(app)/food/search.tsx');
const foodTab = read('app/(app)/(tabs)/(food)/food.tsx');
const when = read('components/food/when-picker.tsx');
const mealPlan = read('app/(app)/(tabs)/(food)/meal-plan/index.tsx');

describe('the one Create form screen', () => {
  it('is titled "New meal" and pins the line and both pills above the keyboard, with no divider over them', () => {
    expect(create).toContain('New meal');
    const actions = create.slice(create.indexOf('const actions = ('), create.indexOf('  return ('));
    expect(actions).toContain('create-save-line');
    expect(actions).toContain('testID="create-log-once"');
    expect(actions).toContain('testID="create-log-save"');
    expect(actions.indexOf('create-log-once')).toBeLessThan(actions.indexOf('create-log-save'));
    expect(create).toContain('<Screen\n      inSheet');
    expect(create).toContain('footerLine={false}');
  });

  it('at large text scrolls the line and pills with the form, so the form is not squeezed to a strip', () => {
    expect(create).toContain('footer={large ? undefined : actions}');
    expect(create).toContain('{large ? actions : null}');
  });

  it('"Log and save" checks the name and four numbers before "a photo or a number", then opens the sheet', () => {
    const fn = create.slice(create.indexOf('function logAndSave()'), create.indexOf('async function saveFood()'));
    expect(fn.indexOf('saveFoodCheck(')).toBeLessThan(fn.indexOf('setSheetOpen(true)'));
    expect(fn).toMatch(/if \(!check\.ok\) \{[\s\S]*return;/);
    // An empty form shows the name message, the yellow line and four marked boxes, not the Log once message.
    expect(fn.indexOf('saveFoodCheck(')).toBeLessThan(fn.indexOf('mealProblems('));
    expect(fn).not.toContain('formProblems()');
  });

  it('"Log and save" puts the keyboard down before the sheet opens (a sheet over the keyboard showed only its scrim)', () => {
    const fn = create.slice(create.indexOf('function logAndSave()'), create.indexOf('async function saveFood()'));
    expect(fn).toMatch(/afterKeyboard\(\(\) => setSheetOpen\(true\)\)/);
  });

  it('saves the food before logging the meal, so a failed save logs nothing', () => {
    const fn = create.slice(create.indexOf('async function saveFood()'), create.indexOf('function askPhoto()'));
    expect(fn.indexOf('mealFoodPayload(')).toBeLessThan(fn.indexOf('await saveCustomFood('));
    expect(fn.indexOf('await saveCustomFood(')).toBeLessThan(fn.indexOf('logMeal('));
    expect(fn).toContain('setCreatedNote(name.trim())');
  });

  it('"Log and save" keeps the food where Custom food keeps it (Saved > Foods > Created) and logs the meal in the day', () => {
    // The same call as the Custom food screen, whose foods show in Saved > Foods > Created, and the same note on Add food.
    expect(create).toContain('await saveCustomFood(r.food)');
    expect(custom).toContain('await saveCustomFood(r.food)');
    expect(custom).toContain('setCreatedNote(form.name.trim())');
    // The meal goes in through the day's food store, on the day and time picked, as Log once does.
    const fn = create.slice(create.indexOf('function logMeal('), create.indexOf('function logOnce()'));
    expect(fn).toContain('food.save(');
    expect(fn).toContain('savedTime({ isNew: true, touched: timeTouched, day: when.day, minutes: when.minutes, openedOn: today })');
    expect(fn).toContain('macros: parsed.macros');
  });

  it('at large text: the four numbers in one column, "+ Photo" with room, the meal-time arrow next to the words', () => {
    expect(create).toContain('<View style={large ? styles.gridColumn : styles.grid}>');
    expect(create).toMatch(/gridColumn: \{ flexDirection: 'column'/);
    expect(create).toContain('large && styles.photoSlotLarge');
    // The words shrink and wrap inside the row, so the arrow stays beside them, inside the card.
    expect(when).toMatch(/testID=\{`\$\{testID\}-label`\}/);
    expect(when).toContain('style={[font(700, 16), styles.shrink]}');
    expect(when).toMatch(/line: \{[^}]*maxWidth: '100%'/);
  });

  it('shows the natural sugar note from the shared rule, as soon as both sugar boxes read as numbers', () => {
    expect(create).toContain('natural={labelNaturalSugar(typedLabel(labelText))}');
  });

  it('"Log once" stays as lenient as New meal: a photo or one number', () => {
    const fn = create.slice(create.indexOf('function formProblems()'), create.indexOf('function clearSaveMarks()'));
    expect(fn).toContain('mealProblems({ macros: parsed.macros, hasPhoto, name, note })');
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

describe('every other door opens the one form', () => {
  // The routes themselves are checked in create-form.test.ts and meal-plan-logic.test.ts (both go to /food/create).
  it('the Food tab\'s Type icon', () => {
    expect(foodTab).toContain("onType={() => router.push(addMealRoute('manual', day))}");
  });

  it('the meal plan\'s Type button (Add food no longer has a Manual step to start on)', () => {
    expect(mealPlan).toContain("onType={() => router.push(addMealRoute('manual', day))}");
    expect(mealPlan).not.toContain("start: 'manual'");
  });

  it('search\'s "+ Create a food" (a recipe\'s ingredient picker keeps the food form)', () => {
    expect(search).toContain("onPress={() => (picking ? router.push({ pathname: '/food/custom', params: openParams }) : router.push(createFormRoute(day)))}");
  });
});
