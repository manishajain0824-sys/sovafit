import type { CustomFoodField, CustomFoodForm, CustomFoodPayloadResult } from '@caltracker/shared';

/** Create a food screen wiring (pure, so it is tested without a renderer). */
export type FieldErrors = Partial<Record<CustomFoodField, string>>;

/** What Save shows: whole-food problems beside Save, field messages under their fields. */
export function errorsFromSave(r: CustomFoodPayloadResult): { problems: string[]; fields: FieldErrors } {
  return 'errors' in r ? { problems: r.errors, fields: r.fields } : { problems: [], fields: {} };
}

/** What the numbers are for: changing one of these changes every limit and message. */
const WHAT_FOR: readonly CustomFoodField[] = ['per', 'perUnit', 'mode', 'piece', 'ownWord', 'weight'];

/**
 * Field messages after typing in `key`: its own message goes. A new amount, unit or piece clears them all, because the
 * "more than N per 100 g" limits were worked out for the old amount (Save checks again).
 */
export function errorsAfterChange(errors: FieldErrors, key: CustomFoodField): FieldErrors {
  if (WHAT_FOR.includes(key)) return Object.keys(errors).length === 0 ? errors : {};
  if (!errors[key]) return errors;
  const next = { ...errors };
  delete next[key];
  return next;
}

/** "2 fields need attention above." beside Save, so a message under a field scrolled out of view is not missed. */
export const fieldSummary = (n: number): string | null => (n === 0 ? null : n === 1 ? '1 field needs attention above.' : `${n} fields need attention above.`);

/** The notes beside Save: the field summary, else the calorie note once a number was left or Save was pressed. */
export function formNotes(s: { fields: FieldErrors; problems: readonly string[]; calories: string | null; checked: boolean }): { summary: string | null; calorieNote: string | null } {
  const summary = fieldSummary(Object.values(s.fields).filter(Boolean).length);
  return { summary, calorieNote: s.checked && s.calories && s.problems.length === 0 && !summary ? s.calories : null };
}

/** Has anything been typed since the form opened (or loaded for an edit)? Only then does Close ask "Discard changes?". */
export function customFormDirty(start: CustomFoodForm, now: CustomFoodForm): boolean {
  return (Object.keys(now) as (keyof CustomFoodForm)[]).some((k) => (now[k] ?? '') !== (start[k] ?? ''));
}

/** Where Save food goes: a newly created food opens its food detail page (replacing this form, so Back returns to the
 *  add-food sheet); an edit, or a food that could not be reloaded, just goes back. */
export function afterSaveTarget(isEdit: boolean, created: boolean, day: string | undefined, pick?: string): { to: 'back' } | { to: 'detail'; params: FoodFlowParams } {
  if (isEdit || !created) return { to: 'back' };
  return { to: 'detail', params: foodFlowParams({ day, pick }) };
}

export type FoodFlowParams = { day?: string; pick?: 'recipe' };

/**
 * What every screen of the add-food flow hands on to the next: the day being logged, and that a food is being picked for a
 * recipe (so its page says "Add to recipe", also after Create a food or a scan).
 */
export function foodFlowParams({ day, pick }: { day?: string; pick?: string }): FoodFlowParams {
  return { ...(day ? { day } : {}), ...(pick === 'recipe' ? { pick } : {}) };
}
