// When the Food tab goes back to today (MJ, 24 Dec; it has no Today button): after a tap on the Today icon in the tab bar, and
// after 30 minutes or more away from the app. A picked day stays otherwise, also over a visit to another tab. Never while a
// sheet or an add-food screen is open: then it waits until Food is opened from another tab, so the day somebody just logged
// for stays in view when that screen closes. Any other screen over Food (My meal plan, Goals): Back shows today. Kept in
// memory: a fresh start of the app opens on today anyway.

const AWAY_MS = 30 * 60_000;
/** Under /food, but nothing is being logged there. */
const READING = ['goals', 'notes'];
/** The screens of the meal plan that log or choose food. */
const PLAN_LOGGING = ['swap', 'from-plan', 'pick', 'review'];
/** Food is logged from a recipe and from a coach's meal too, for the day they were opened on. */
const LOGGED_FROM = ['recipes', 'coach-meals'];

/** An add-food screen (or a sheet with a screen of its own). */
function logsFood(segments: readonly string[]): boolean {
  const last = segments.at(-1) ?? '';
  if (segments.includes('meal-plan')) return PLAN_LOGGING.includes(last);
  if (segments.some((s) => LOGGED_FROM.includes(s))) return true;
  return !segments.includes('(tabs)') && segments.at(-2) === 'food' && !READING.includes(last);
}

export function createFoodDayReset() {
  let due = false;
  /** Another tab was showing since Food was last in view. */
  let left = false;
  /** An add-food screen is open, also under another screen (a recipe opened from Add food). */
  let logging = false;
  /** My meal plan's Log this / Swap sheet is open. */
  let planSheet = false;
  /** Food itself is the screen in view. */
  let onFood = false;
  let awaySince: number | null = null;
  return {
    todayTapped() {
      due = true;
    },
    /** A day was chosen in Food (or a link opened it on one): that choice is newer. */
    dayPicked() {
      due = false;
    },
    /** The route's segments, on every change. Screens over the tabs (add food, recipes) are not another tab. */
    route(segments: readonly string[]) {
      if (segments.includes('(tabs)') && !segments.includes('(food)')) left = true;
      onFood = segments.includes('(tabs)') && segments.at(-1) === 'food';
      if (logsFood(segments)) logging = true;
      else if (segments.includes('(tabs)')) logging = false;
    },
    /** My meal plan's sheet opened or closed. */
    planSheetOpen(open: boolean) {
      planSheet = open;
    },
    /** The Food screen came into view; true = show today. */
    opened(): boolean {
      const reset = due && left;
      left = false;
      if (reset) due = false;
      return reset;
    },
    /** The app went away or came back; true = Food is in view with nothing open on it, show today now. */
    appState(state: string, now: number, food: { visible: boolean; sheetOpen: boolean } = { visible: false, sheetOpen: false }): boolean {
      if (state === 'background') awaySince ??= now;
      if (state !== 'active' || awaySince === null) return false;
      // A second Food screen under this one (Food opened from Progress) leaves the answer to the one in view.
      if (onFood && !food.visible) return false;
      // A clock that was moved back says nothing about the time away: today is the safe answer.
      const long = now < awaySince || now - awaySince >= AWAY_MS;
      awaySince = null;
      if (!long) return false;
      due = !(food.visible && !food.sheetOpen);
      // On a screen where nothing is being logged, Back is enough; else Food has to be opened from another tab.
      if (!food.visible && !logging && !planSheet) left = true;
      return !due;
    },
  };
}

export const foodDayReset = createFoodDayReset();
