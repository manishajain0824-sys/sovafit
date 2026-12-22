import type { CustomFoodField, CustomFoodPayloadResult } from '@caltracker/shared';

/** Create a food screen wiring (pure, so it is tested without a renderer). */
export type FieldErrors = Partial<Record<CustomFoodField, string>>;

/** What Save shows: whole-food problems beside Save, field messages under their fields. */
export function errorsFromSave(r: CustomFoodPayloadResult): { problems: string[]; fields: FieldErrors } {
  return 'errors' in r ? { problems: r.errors, fields: r.fields } : { problems: [], fields: {} };
}

/**
 * Field messages after typing in `key`: its own message goes. A new amount or g / ml clears them all, because the
 * "more than N per 100 g" limits were worked out for the old amount (Save checks again).
 */
export function errorsAfterChange(errors: FieldErrors, key: CustomFoodField): FieldErrors {
  if (key === 'per' || key === 'perUnit') return Object.keys(errors).length === 0 ? errors : {};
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

/** Where Save food goes: a newly created food opens its food detail page (replacing this form, so Back returns to the
 *  add-food sheet); an edit, or a food that could not be reloaded, just goes back. */
export function afterSaveTarget(isEdit: boolean, created: boolean, day: string | undefined): { to: 'back' } | { to: 'detail'; params: { day?: string } } {
  if (isEdit || !created) return { to: 'back' };
  return { to: 'detail', params: day ? { day } : {} };
}

/**
 * The stack after Save food has pushed the detail page on top of the form: the same stack with the form (the route just
 * under the top one) taken out, so Back from the detail still lands on the add-food sheet, as a replace would. Null when the
 * top two routes are not the detail over this form (nothing to remove).
 */
export function routesWithoutFormUnderTop<R extends { name: string }>(routes: readonly R[], formName: string, topName: string): R[] | null {
  const top = routes[routes.length - 1];
  const under = routes[routes.length - 2];
  if (!top || !under || top.name !== topName || under.name !== formName) return null;
  return [...routes.slice(0, -2), top];
}
