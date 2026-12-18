/** The phone tab bar's tabs. Library opens the Workouts / Exercises / Programs / Calculators sheet; More opens every other page. */
export type TabId = 'home' | 'clients' | 'library' | 'messages' | 'more';

const TAB_PATHS: Record<'home' | 'clients' | 'messages', string> = {
  home: '/home',
  clients: '/clients',
  messages: '/messages',
};

/** The pages behind Library (the sidebar item and the phone tab), detail pages included. */
const LIBRARY_PATHS = ['/workouts', '/exercises', '/programs', '/calculators', '/planner'];

/** The pages reached through More (its sheet), so More is the current tab on them. Assessments (with Corrective and
 * Forms inside it, AS1) is the sheet's first tile. */
const MORE_PATHS = ['/assessments', '/nutrition', '/meals', '/activity', '/community', '/plans', '/profile', '/help'];

const within = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

export const isLibraryPath = (pathname: string) => LIBRARY_PATHS.some((href) => within(pathname, href));

/** Pages that belong to Home (reached from it): Home stays the current menu item and tab on them. */
const HOME_PATHS = ['/schedule'];
export const isHomePath = (pathname: string) => within(pathname, '/home') || HOME_PATHS.some((href) => within(pathname, href));

/** Nutrition's tabs: Meals lives at /meals, Recipes and Meal plans under /nutrition. The sidebar item is current on all of them. */
const NUTRITION_PATHS = ['/nutrition', '/meals'];
export const isNutritionPath = (pathname: string) => NUTRITION_PATHS.some((href) => within(pathname, href));

/** Which tab to highlight for a page: its own tab, Library or More for the pages behind them, or none. */
export function currentTab(pathname: string): TabId | null {
  for (const [id, href] of Object.entries(TAB_PATHS) as [TabId, string][]) {
    if (within(pathname, href)) return id;
  }
  if (isLibraryPath(pathname)) return 'library';
  if (isHomePath(pathname)) return 'home';
  return MORE_PATHS.some((href) => within(pathname, href)) ? 'more' : null;
}
