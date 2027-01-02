// Pages iOS shows as pop-ups over the app (`presentation` in the layouts; pop-up-pages.test.ts keeps the list the same).
// An ordinary page opened now would land under them, so "Delete account" on "One quick thing" closes them first.
export const POP_UP_PAGES = [
  'community/new',
  'food/add',
  'food/meal',
  'food/search',
  'food/detail',
  'food/logged-meal',
  'food/custom',
  'food/create',
  'food/scan',
  'food/label',
  'food/goals',
  'meal-plan/swap',
  'meal-plan/from-plan',
  'year-recap',
];
const popUps = new Set(POP_UP_PAGES);

/** The part of the navigation state this needs. */
export type NavState = { type?: string; index?: number; routes: ReadonlyArray<{ name: string; state?: NavState }> };

/**
 * How many pages to close, stack by stack from the outside in, so no pop-up is open and every ordinary page under them
 * stays as it is (with its open sheet). A stack's first page is never a pop-up over anything, and can't be closed.
 */
export function popUpsToClose(state: NavState | undefined): number[] {
  if (!state) return [];
  let at = state.index ?? state.routes.length - 1;
  const counts: number[] = [];
  if (state.type === 'stack') {
    const first = state.routes.findIndex((r, i) => i > 0 && popUps.has(r.name));
    if (first > 0) {
      counts.push(state.routes.length - first);
      at = first - 1;
    }
  }
  return [...counts, ...popUpsToClose(state.routes[at]?.state)];
}
