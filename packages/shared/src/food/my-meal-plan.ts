import type { IsoDate } from '../dates/dates';

// My meal plan (nutrition mockup v19, screen 2): the wording of the plan line, the day heading, the strip notes and the
// picture cards. Pure, so the phone and any later web view read the same words.

export const MY_PLAN_TEXT = {
  hint: 'Tap a meal to open the recipe, log it or swap it.',
  freeDay: 'Nothing planned. Pick a meal you know, or log anything.',
  change: 'Your coach set this plan. Want a change?',
  undoNote: 'You can undo this until you log it.',
} as const;

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const parts = (d: IsoDate) => {
  const [y = 1970, m = 1, day = 1] = d.split('-').map(Number);
  return { weekday: DAYS[new Date(Date.UTC(y, m - 1, day)).getUTCDay()] ?? '', day, month: MONTHS[m - 1] ?? '' };
};
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

/** "Week 2 of 4 · made for you by Coach Maya" ("by your coach" with no name). */
export function planMadeForLine(week: number, cycleWeeks: number, coachName: string | null): string {
  const name = coachName?.trim();
  return `Week ${week} of ${cycleWeeks} · made for you by ${name ? `Coach ${name}` : 'your coach'}`;
}

/** "Tuesday 22 Dec": the heading above the day's cards. */
export function longDayLabel(d: IsoDate): string {
  const p = parts(d);
  return `${p.weekday} ${p.day} ${p.month}`;
}

/** "Dinner · Tue 22 Dec": the small label on the tap-a-meal sheet (shown in capitals). */
export function sheetDayLabel(slot: string, d: IsoDate): string {
  const p = parts(d);
  return `${slot} · ${p.weekday.slice(0, 3)} ${p.day} ${p.month}`;
}

/** Why "Log this" waits on a day that has not come: "You can log this on Wednesday." (Fable v16, every screen). */
export function futureLogReason(d: IsoDate): string {
  return `You can log this on ${parts(d).weekday}.`;
}

/** "Planned 1,720 kcal · 131 g protein". */
export function plannedDayLine(planned: { kcal: number; protein: number }): string {
  return `Planned ${fmt(planned.kcal)} kcal · ${fmt(planned.protein)} g protein`;
}

/** "Your plan runs 14 Dec to 10 Jan.": a day outside the plan. */
export function planRunsLine(startsOn: IsoDate, endsOn: IsoDate): string {
  const a = parts(startsOn);
  const b = parts(endsOn);
  return `Your plan runs ${a.day} ${a.month} to ${b.day} ${b.month}.`;
}

/** The small word under a day of the strip: "Today", else "Free" on a free day of the plan. */
export function stripDayNote(d: IsoDate, today: IsoDate, free: boolean): 'Today' | 'Free' | null {
  if (d === today) return 'Today';
  return free ? 'Free' : null;
}

export type CardItem = { name: string; kcal: number; protein: number; altGroup?: number | null; pick?: boolean };
export type MealCardText = { title: string; line: string; chip: string | null };

/** "620 kcal · 42 g protein" for one option of a choice (protein only when known). */
export function itemFacts(i: { kcal: number; protein: number }): string {
  return [`${Math.round(i.kcal)} kcal`, i.protein ? `${Math.round(i.protein)} g protein` : null].filter(Boolean).join(' · ');
}

const joinAnd = (names: string[]) => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/**
 * The words on one meal card: one meal (name, kcal · protein); several items (every name, summed, "2 items"); "or"
 * choices (names with "or", a kcal range, "Choose one"); a recipe-book slot ("Pick from your recipe book", about its budget).
 */
export function mealCardText(items: readonly CardItem[]): MealCardText {
  if (items.length === 0) return { title: '', line: '', chip: null };
  const pick = items.find((i) => i.pick);
  if (pick) return { title: 'Pick from your recipe book', line: `About ${fmt(pick.kcal)} kcal · ${fmt(pick.protein)} g protein`, chip: null };
  const [only] = items;
  if (items.length === 1 && only) return { title: only.name, line: `${fmt(only.kcal)} kcal · ${fmt(only.protein)} g protein`, chip: null };
  if (items.some((i) => i.altGroup != null)) {
    const kcals = items.map((i) => Math.round(i.kcal));
    const lo = Math.min(...kcals);
    const hi = Math.max(...kcals);
    return { title: items.map((i) => i.name).join(' or '), line: lo === hi ? `${fmt(lo)} kcal` : `${fmt(lo)} to ${fmt(hi)} kcal`, chip: 'Choose one' };
  }
  const kcal = items.reduce((s, i) => s + i.kcal, 0);
  const protein = items.reduce((s, i) => s + i.protein, 0);
  return { title: joinAnd(items.map((i) => i.name)), line: `${fmt(kcal)} kcal · ${fmt(protein)} g protein`, chip: `${items.length} items` };
}
