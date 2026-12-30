// What the cards on the Today tab say, worked out from data other screens already load. Pure (no network, no React),
// so it is unit tested. PR, unit, sticker and body rules come from @caltracker/shared; this file only arranges them.
import {
  STICKERS,
  collectionSize,
  cardText,
  dailyTotals,
  diffDays,
  formatMacro,
  isoWeekday,
  type IsoDate,
  type MacroTargets,
  type MealMacros,
  type SetRange,
  setRangeText,
  type Units,
  type WeekCounts,
} from '@caltracker/shared';
import type { AlbumAward } from './album-logic';
import type { FeedPost } from './community-api';
import type { AfterUpload } from './progress-hub-logic';
import { feedStickerCard } from './sticker-card-logic';
import { formatDayLabel } from './workouts';
import type { ProgramDay } from './workouts-plan';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const;

/** Where the Today tab's sticker card goes: the Zoo book screen. One helper for every Zoo link (see zoo-href.ts). */
export { zooHref } from './zoo-href';

/** "Saturday, 7 November", from the phone's own date (no locale data needed). */
export function headerDate(today: IsoDate): string {
  const [, m, d] = today.split('-').map(Number);
  return `${WEEKDAYS[isoWeekday(today) - 1]}, ${d} ${MONTHS[(m ?? 1) - 1]}`;
}

/** "Hi Pat", or "Hi there" while the name isn't known. */
export function greeting(firstName: string | null): string {
  const name = firstName?.trim().split(/\s+/)[0];
  return name ? `Hi ${name}` : 'Hi there';
}

// ---- Community ---------------------------------------------------------------------------------------------

/** Who posted and what, for the Today Community line. */
export type PostPreview = { author: string; snippet: string };

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** The newest post, as the Today Community line reads it. */
export function postPreview(post: FeedPost, ctx: { me: string; coaches: ReadonlySet<string>; units: Units }): PostPreview {
  const mine = post.authorId === ctx.me;
  // A card's headline is a sentence about the poster ("You lifted 1,540 lb — …"); older workout cards have the
  // workout's name instead, so their label goes first.
  const card = post.card ? cardText(post.card, ctx.units, mine ? 'You' : post.authorName) : null;
  const body = post.body.trim().replace(/\s+/g, ' ');
  // The feed draws a sticker (or a workout with a sticker) as the sticker card, worded "Vaishali has set | 10 personal
  // bests"; the Today line reads the same, not the workout sentence ("lifted 9,900 lb") the older card uses. Weight (ladder) stickers keep the workout sentence, which says the same.
  const ladder = post.card && 'stickerKey' in post.card && post.card.stickerKey ? STICKERS.find((s) => s.key === (post.card as { stickerKey: string }).stickerKey)?.kind === 'ladder' : false;
  const feed = post.card && !ladder ? feedStickerCard(post.card, ctx.units, mine ? 'You' : post.authorName) : null;
  const cardLine = feed ? `${feed.head} ${feed.pill}` : card ? (card.badge && post.card?.kind === 'workout' ? `${card.badge} · ${card.title}` : card.title) : null;
  const snippet = body || (cardLine ?? (post.images.length > 0 ? 'Shared a photo' : ''));
  const author = mine ? 'You' : ctx.coaches.has(post.authorId) ? `${post.authorName} · Coach` : post.authorName;
  return { author, snippet };
}



// ---- Stickers ----------------------------------------------------------------------------------------------

const stickerByKey = new Map(STICKERS.map((s) => [s.key, s]));

export type ZooSummary = {
  newest: { key: string; name: string; shiny: boolean; earnedAt: string } | null;
  owned: number;
  total: number;
  /** "Zoo 12 of 60" */
  label: string;
  /** 0 to 1, for the progress bar. */
  fraction: number;
};

/** The sticker first earned most recently, and how much of the whole zoo book is collected. */
export function zooSummary(awards: readonly AlbumAward[], newStickers = false, set2 = false): ZooSummary {
  const known = awards.filter((a) => stickerByKey.has(a.key));
  let newest: AlbumAward | null = null;
  for (const a of known) if (!newest || Date.parse(a.firstEarnedAt) > Date.parse(newest.firstEarnedAt)) newest = a;
  const owned = new Set(known.map((a) => a.key)).size;
  // 60 until the server grants the dinosaurs and Legends (useNewStickers), then 104; set 2 adds 30 (useStickerSet2).
  const total = collectionSize(newStickers, set2);
  return {
    newest: newest ? { key: newest.key, name: stickerByKey.get(newest.key)?.name ?? newest.key, shiny: newest.shiny, earnedAt: newest.firstEarnedAt } : null,
    owned,
    total,
    label: `Zoo ${owned} of ${total}`,
    fraction: total === 0 ? 0 : Math.min(1, owned / total),
  };
}

// ---- The redesigned Today (approved boards: workout day, rest day, new client) ------------------------------

const firstWord = (name: string | null | undefined) => name?.trim().split(/\s+/)[0] || null;

/** "Welcome, Pat" for a new client, or "Welcome" while the name isn't known. */
export function welcome(firstName: string | null): string {
  const name = firstWord(firstName);
  return name ? `Welcome, ${name}` : 'Welcome';
}

/**
 * "17 of 19 sets · 2 new bests" on the done row (the bests only once known, and only when there are some). With
 * `withTime` (an extra workout, not on the plan) the time follows the sets, "3 of 3 sets · 40 min", as on the Workouts
 * card, so two extras with the same name on one day can be told apart (Fable review of #99).
 */
export function doneLine(sets: string | null, newBests: number | null, duration: string, withTime = false): string {
  const bests = newBests && newBests > 0 ? `${newBests} new ${newBests === 1 ? 'best' : 'bests'}` : null;
  return [sets ?? duration, withTime && sets ? duration : null, bests].filter(Boolean).join(' · ');
}

/** "Week 2 · Day 1" for a program workout; null for a one-off. */
export function programChip(day: ProgramDay | null): string | null {
  return day ? `Week ${day.week} · Day ${day.day}` : null;
}

/** "Wednesday" for the next workout within the coming week, else its date ("Tue 17 Nov"). */
export function nextUpDay(date: IsoDate, today: IsoDate): string {
  const ahead = diffDays(today, date);
  return ahead >= 1 && ahead <= 6 ? WEEKDAYS[isoWeekday(date) - 1] ?? formatDayLabel(date) : formatDayLabel(date);
}

/** How far ahead the done card looks for the next coach-planned workout ("Up next"). */
export const UP_NEXT_DAYS = 7;

/**
 * True when every one of today's workouts is done: the done card then has room for "Up next". Never with no
 * workouts (that is the rest day, which says "Next: …" itself) or while one is still going.
 */
export function allWorkoutsDone(workoutIds: readonly string[], statuses: Readonly<Record<string, { kind: string } | undefined>>): boolean {
  return workoutIds.length > 0 && workoutIds.every((id) => statuses[id]?.kind === 'done');
}

/**
 * When the done card reads and shows "Up next": every one of today's workouts done, online (it can't be read offline),
 * and no workout going on this phone (an empty or unplanned one started after the planned one is mid-task).
 */
export function upNextDue(s: {
  workoutIds: readonly string[];
  statuses: Readonly<Record<string, { kind: string } | undefined>>;
  offline: boolean;
  workoutInProgress: boolean;
}): boolean {
  return !s.offline && !s.workoutInProgress && allWorkoutsDone(s.workoutIds, s.statuses);
}

export type UpNext = {
  id: string;
  name: string;
  /** "Up next · Saturday" (shown in small capitals). */
  label: string;
  /** For VoiceOver: "Up next: Lower, Saturday. Preview". */
  accessibilityLabel: string;
};

/**
 * The "Up next" line under today's done workout: the next coach-planned workout within the coming week (nextUpDay
 * words the day, as on the rest day). Null when nothing is planned in the next 7 days.
 */
export function upNextLine(next: { id: string; name: string; scheduledOn: IsoDate } | null, today: IsoDate): UpNext | null {
  if (!next) return null;
  const ahead = diffDays(today, next.scheduledOn);
  if (ahead < 1 || ahead > UP_NEXT_DAYS) return null;
  const day = nextUpDay(next.scheduledOn, today);
  return { id: next.id, name: next.name, label: `Up next · ${day}`, accessibilityLabel: `Up next: ${next.name}, ${day}. Preview` };
}

export type FoodBar = {
  /** "1,240 / 2,100" (calories) or "96 / 170 g"; without a target just the total ("1,240 kcal"). */
  value: string;
  /** 0 to 1 against the target; null (no bar) without one. */
  fraction: number | null;
  /** For VoiceOver: "Calories 1,240 of 2,100 kcal". */
  label: string;
};

function foodBar(key: 'calories' | 'protein', total: number, target: number | null): FoodBar {
  const name = key === 'calories' ? 'Calories' : 'Protein';
  const plain = formatMacro(key, total);
  if (target === null || target <= 0) return { value: plain, fraction: null, label: `${name} ${plain}` };
  const bare = plain.replace(/ (kcal|g)$/, '');
  const goal = formatMacro(key, target);
  const goalBare = goal.replace(/ (kcal|g)$/, '');
  return {
    value: key === 'calories' ? `${bare} / ${goalBare}` : `${bare} / ${goal}`,
    fraction: Math.max(0, Math.min(1, total / target)),
    label: `${name} ${bare} of ${goal}`,
  };
}

export type FoodPart = { strong: string; rest: string };

/**
 * Today's food line (approved Main board): "1,550 kcal left · 92 g protein to go" against the coach's targets, or the
 * plain numbers with no targets ("1,240 kcal · 86 g protein today"), never empty bars. Totals from shared dailyTotals.
 */
export function foodLine(meals: ReadonlyArray<{ macros: MealMacros }>, targets: MacroTargets | null): { parts: FoodPart[]; label: string } {
  const totals = dailyTotals(meals.map((m) => m.macros));
  const kcalTarget = targets?.calories ?? null;
  const proteinTarget = targets?.protein ?? null;
  const parts: FoodPart[] = [];
  if (kcalTarget !== null && kcalTarget > 0) {
    const diff = Math.round(kcalTarget - totals.calories);
    parts.push(
      diff === 0
        ? { strong: 'Calories', rest: ' on target' }
        : { strong: formatMacro('calories', Math.abs(diff)), rest: diff > 0 ? ' left' : ' above target' },
    );
  } else {
    parts.push({ strong: formatMacro('calories', totals.calories), rest: '' });
  }
  if (proteinTarget !== null && proteinTarget > 0) {
    const left = Math.round((proteinTarget - totals.protein) * 10) / 10;
    parts.push(left > 0 ? { strong: formatMacro('protein', left), rest: ' protein to go' } : { strong: formatMacro('protein', totals.protein), rest: ' protein · target hit' });
  } else {
    parts.push({ strong: formatMacro('protein', totals.protein), rest: ' protein' });
  }
  const noTargets = !(kcalTarget && kcalTarget > 0) && !(proteinTarget && proteinTarget > 0);
  if (noTargets) parts[parts.length - 1].rest += ' today';
  return { parts, label: parts.map((p) => p.strong + p.rest).join(', ') };
}

/** Today's food card: calories and protein against the coach's targets (totals from shared dailyTotals). */
export function foodCard(
  meals: ReadonlyArray<{ name: string | null; macros: MealMacros }>,
  targets: MacroTargets | null,
): { calories: FoodBar; protein: FoodBar; meals: string } {
  const totals = dailyTotals(meals.map((m) => m.macros));
  const names: string[] = [];
  const seen = new Set<string>();
  for (const m of meals) {
    const name = m.name?.trim() || 'Meal';
    if (seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    names.push(name);
  }
  return {
    calories: foodBar('calories', totals.calories, targets?.calories ?? null),
    protein: foodBar('protein', totals.protein, targets?.protein ?? null),
    meals: meals.length === 0 ? 'No meals logged yet' : `${plural(meals.length, 'meal')} logged · ${names.join(', ')}`,
  };
}

/** The Community line's headline from the newest post: "Sam set 2 new PRs", "Sam: Morning lift done". */
export function communityHeadline(row: Pick<PostPreview, 'author' | 'snippet'>): string {
  const who = row.author === 'You' ? 'You' : (firstWord(row.author.replace(/ · Coach$/, '')) ?? row.author);
  const snippet = row.snippet.trim();
  if (!snippet) return `${who} posted`;
  if (snippet === 'Shared a photo') return `${who} shared a photo`;
  if (snippet === who || snippet.startsWith(`${who} `)) return snippet;
  return `${who}: ${snippet}`;
}

/** "3 new" (unread community notifications), or null with none. */
export function newCountLabel(unread: number): string | null {
  return unread > 0 ? `${unread > 99 ? '99+' : unread} new` : null;
}


// ---- Today's cards (TD boards, build 13) ---------------------------------------------------------------------

/**
 * What the top of Today shows, one card per entry: each of today's workouts in its state (a: start, in progress,
 * done, or the coach logging it for the client), else a rest day: (b) with the next planned workout, (c) with none.
 */
export type TodayCard =
  | { kind: 'start'; id: string }
  | { kind: 'in-progress'; id: string }
  | { kind: 'done'; id: string }
  | { kind: 'coach'; id: string }
  /** `compact`: under today's extra workouts, only the rest day's "Next: …" or "+ Add a workout" (no "Rest day"). */
  | { kind: 'rest-next'; compact?: true }
  | { kind: 'rest-none'; compact?: true }
  /** An extra workout logged today (not on the plan): done, or still going. */
  | { kind: 'extra-done'; id: string }
  | { kind: 'extra-in-progress'; id: string };

export function todayCards(s: {
  workoutIds: readonly string[];
  statuses: Readonly<Record<string, { kind: string } | null | undefined>>;
  /** The workout the coach is logging for the client right now, if any (it wins over this phone's own status). */
  coachWorkoutId: string | null;
  /** A planned workout is coming after today. */
  hasNext: boolean;
  /**
   * Today's extra workouts (extra-logs.ts), oldest first: a card each after the planned ones. The rest day shows only
   * when nothing at all was logged today; with extra workouts its "Next: …" or "+ Add a workout" stays under them
   * (compact), so another one can still be started from Today.
   */
  extras?: readonly { id: string; status: 'in_progress' | 'completed' }[];
}): TodayCard[] {
  const extras = (s.extras ?? []).map(
    (x): TodayCard => (x.status === 'completed' ? { kind: 'extra-done', id: x.id } : { kind: 'extra-in-progress', id: x.id }),
  );
  if (s.workoutIds.length === 0) {
    if (extras.length === 0) return [s.hasNext ? { kind: 'rest-next' } : { kind: 'rest-none' }];
    return [...extras, s.hasNext ? { kind: 'rest-next', compact: true } : { kind: 'rest-none', compact: true }];
  }
  const planned = s.workoutIds.map((id): TodayCard => {
    if (s.coachWorkoutId === id) return { kind: 'coach', id };
    const status = s.statuses[id]?.kind;
    if (status === 'done') return { kind: 'done', id };
    if (status === 'in_progress') return { kind: 'in-progress', id };
    return { kind: 'start', id };
  });
  return [...planned, ...extras];
}

/**
 * "Upper Body · Wednesday" after the rest day's "Next:" (nextUpDay words the day). A no-break space after the dot keeps
 * it with the day, so a line that wraps on a small phone breaks before the dot, never leaving it hanging at the end.
 */
export function restNextText(name: string, date: IsoDate, today: IsoDate): string {
  return `${name} ·\u00A0${nextUpDay(date, today)}`;
}

/** The workout card's facts: "5 exercises" and, once the plan is read, "18 sets" (no time estimate, build 13). */
export function workoutFacts(exercises: number, sets: SetRange | null): string[] {
  return [plural(exercises, 'exercise'), sets && sets.max > 0 ? setRangeText(sets) : null].filter((x): x is string => x !== null);
}

export type StreakTile = {
  /** "1 week", "0 weeks". */
  big: string;
  /** "1 of 3 this week", "2 this week", "Keep it up", "Finish 1 this week". */
  caption: string;
  /** One mark per planned workout this week (at most 7), `filled` of them done; null with nothing planned. */
  marks: { total: number; filled: number } | null;
  /** For VoiceOver. */
  label: string;
};

/** The Streak tile from the shared week summary (the one Progress shows, so the two agree). */
export function streakTile(w: Pick<WeekCounts, 'done' | 'planned' | 'extra' | 'streak'>): StreakTile {
  const big = plural(w.streak, 'week');
  let caption: string;
  let marks: StreakTile['marks'] = null;
  if (w.planned > 0) {
    caption = `${w.done} of ${w.planned} this week`;
    const total = Math.min(7, w.planned);
    marks = { total, filled: Math.min(total, w.done) };
  } else if (w.done + w.extra > 0) {
    caption = `${w.done + w.extra} this week`;
  } else {
    caption = w.streak > 0 ? 'Keep it up' : 'Finish 1 this week';
  }
  return { big, caption, marks, label: `Streak: ${big}. ${caption}` };
}

/**
 * What the Streak and Newest sticker tiles show: "Updating…" while the latest workout is uploading or being awarded;
 * their own "Shows when you're online." when the phone is offline with a finished workout still on it (the saved
 * numbers do not count it: the tiles said "0 of 1 this week" and "Log your first workout" under the done card);
 * else the numbers. `afterUpload` (use-progress-facts.ts): once that workout has uploaded, the numbers on the phone are
 * still from before it until a load that started after the upload has succeeded: "Updating…" while it is out, the
 * tiles' own words when it couldn't reach the server.
 */
export function tilesShow(facts: { updating: boolean; behind: boolean }, afterUpload: AfterUpload = 'none'): 'updating' | 'online-only' | 'numbers' {
  if (facts.updating) return 'updating';
  if (facts.behind) return 'online-only';
  return afterUpload === 'loading' ? 'updating' : afterUpload === 'failed' ? 'online-only' : 'numbers';
}

/** The Newest sticker tile: the sticker's name, or how to earn the first one. */
export function stickerTile(newest: { name: string; shiny: boolean } | null): { name: string | null; caption: string | null; label: string } {
  if (!newest) {
    const caption = 'Log your first workout to get a sticker';
    return { name: null, caption, label: `Newest sticker: none yet. ${caption}` };
  }
  return { name: newest.name, caption: newest.shiny ? 'Shiny' : null, label: `Newest sticker: ${newest.name}${newest.shiny ? ', shiny' : ''}` };
}
