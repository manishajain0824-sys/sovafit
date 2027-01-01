import type { MacroKey } from '@caltracker/shared';

/**
 * The one Create form ("New meal", approved 1 Jan 2027) replaces the Create menu (Custom food, New meal, Type calories).
 * Every button that opened one of those opens it: Create on Add food, Assigned's pill, the Food tab's Type icon and
 * search's "+ Create a food". Picking a recipe ingredient still opens Create a food: nothing is logged there.
 */
export function createFormRoute(params: Record<string, string>): { pathname: '/food/create'; params: Record<string, string> } {
  return { pathname: '/food/create', params };
}

export function searchCreateRoute(pickingRecipe: boolean, day: { day?: string }): { pathname: '/food/create' | '/food/custom'; params: Record<string, string> } {
  if (pickingRecipe) return { pathname: '/food/custom', params: { ...day } }; // as today (PR #1063 carries the pick through)
  return createFormRoute({ ...day });
}

/** A number box's edge: the warning edge on a box "Log and save" found empty, until something is typed in it. */
export function numberBoxEdge(key: MacroKey, missing: readonly MacroKey[], text: string): 'warning' | 'normal' {
  return missing.includes(key) && text.trim() === '' ? 'warning' : 'normal';
}
