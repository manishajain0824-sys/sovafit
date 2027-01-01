// What the Food tab shows and writes, worked out on the phone: the server's meals with the queued saves and deletes
// applied on top, the operations a save or delete becomes, and the meal-time picker's steps. No network, no React.
// The macro maths (totals, targets, hints) lives in @caltracker/shared.
import {
  LABEL_KEYS,
  MACRO_KEYS,
  MEAL_TYPES,
  USUAL_MEAL_MINUTES,
  addDays,
  completeLabel,
  foodDayLabel,
  formatPlainWeekday,
  hasAnyMacro,
  isEmptyMeal,
  localDateOf,
  mealPhotoPaths,
  mealSearchItems,
  mealTypeForMinutes,
  mealTypeOf,
  nutrientsOf,
  storedMealType,
  sumNutrients,
  type CoachMeal,
  type HistoryMeal,
  type IsoDate,
  type LabelFields,
  type LoggableFood,
  type MacroTargets,
  type MealMacros,
  type MealSearchItem,
  type MealType,
  type NutrientSum,
  type StripDay,
} from '@caltracker/shared';
import type { FoodOp, LocalMealPhoto, MealRecord, StoredMealType, StoredPhoto } from './food-queue';

export type ShownMeal = MealRecord & { pending: 'sending' | 'failed' | null; localPhoto: LocalMealPhoto | null; opId: string | null };

/** The server's meals with the queued operations applied in order (a queued delete hides a meal at once). */
export function applyFoodOps(server: ReadonlyArray<MealRecord>, ops: ReadonlyArray<FoodOp>): ShownMeal[] {
  const byId = new Map<string, ShownMeal>(server.map((m) => [m.id, { ...m, pending: null, localPhoto: null, opId: null }]));
  for (const op of ops) {
    if (op.kind === 'tidy') continue; // only the server knows if anything is left
    if (op.kind === 'delete') {
      byId.delete(op.mealId);
      continue;
    }
    const before = byId.get(op.meal.id);
    byId.set(op.meal.id, {
      ...op.meal,
      pending: op.state === 'failed' || before?.pending === 'failed' ? 'failed' : 'sending',
      // A later edit that keeps the photo still shows the queued file until it is uploaded.
      localPhoto: op.localPhoto ?? (op.meal.photo && before?.photo?.path === op.meal.photo.path ? before.localPhoto : null),
      opId: op.opId,
    });
  }
  return [...byId.values()];
}

/** Today's plan reads the meals itself: the ones deleted here leave it at once, while the delete waits and once it is sent. */
export function withoutDeleted<T extends { id: string }>(meals: readonly T[], ops: readonly FoodOp[], sent: ReadonlySet<string>): T[] {
  const waiting = new Set(ops.flatMap((o) => (o.kind === 'delete' ? [o.mealId] : [])));
  return meals.filter((m) => !waiting.has(m.id) && !sent.has(m.id));
}

/** The lower-case stored name of the meal a clock time falls in (the one rule: mealTypeForMinutes). */
export const storedMealTypeOf = (minutes: number): StoredMealType => mealTypeForMinutes(minutes).toLowerCase() as StoredMealType;

/**
 * The meal_type of a save. A new meal, or an edit that moved the time, gets the type of its (new) clock time; an
 * edit that did not move it keeps what is stored (left out when null or unknown, so a type set elsewhere later is never cleared).
 */
function mealTypeField(before: MealRecord | null, movedToMinutes: number | null, picked: StoredMealType | null): { mealType?: StoredMealType | null } {
  if (picked !== null) return { mealType: picked };
  if (movedToMinutes !== null || before === null) return { mealType: storedMealTypeOf(movedToMinutes ?? 0) };
  return before.mealType != null ? { mealType: before.mealType } : {};
}

/** `coachMealId` left out keeps the edited meal's link (none for a new meal); null clears it. */
/** `mealType` is the meal the form showed when saving; an edit whose shown meal differs from the stored one saves the shown one, even when the time did not move. */
export type MealDraft = { day: IsoDate; minutes: number; mealType?: MealType; name: string; note: string; macros: MealMacros; coachMealId?: string | null; label?: LabelFields };
export type PhotoChoice = { kind: 'keep' } | { kind: 'none' } | { kind: 'new'; local: LocalMealPhoto; width: number; height: number };
export type OpIds = { opId: string; mealId: string; userId: string; workspaceId: string; now: string };

const pathsOf = (p: StoredPhoto | null | undefined): string[] => (p ? [p.path, p.thumbPath] : []);

/** The save a new meal (`before` null) or an edit becomes. Old photo files that the new version no longer uses are dropped after it saves. */
export function buildSaveOp(before: MealRecord | null, draft: MealDraft, photo: PhotoChoice, ids: OpIds): FoodOp & { kind: 'save' } {
  const id = before?.id ?? ids.mealId;
  const workspaceId = before?.workspaceId ?? ids.workspaceId;
  let stored: StoredPhoto | null;
  let localPhoto: LocalMealPhoto | null = null;
  if (photo.kind === 'keep') stored = before?.photo ?? null;
  else if (photo.kind === 'none') stored = null;
  else {
    // The photo's own id names its files, so a replacement never collides with the photo it replaces.
    const p = mealPhotoPaths(workspaceId, ids.userId, id, photo.local.id, photo.local.ext);
    stored = { path: p.path, thumbPath: p.thumbPath, width: Math.round(photo.width), height: Math.round(photo.height) };
    localPhoto = photo.local;
  }
  const keep = new Set(pathsOf(stored));
  const name = draft.name.trim();
  // An edit that leaves the day and the clock time as the form showed them keeps the stored instant. Rebuilding it from the
  // day and minutes would use the phone's time zone NOW: after travel it moves the meal by a day or by hours.
  const timeUnchanged = before !== null && draft.day === before.eatenOn && draft.minutes === minutesOf(before.eatenAt);
  const eatenAt = timeUnchanged ? before.eatenAt : mealInstant(draft.day, draft.minutes);
  // A meal picked on purpose that differs from the stored one (a Snack chip whose usual time is the time already shown).
  const picked = before !== null && draft.mealType !== undefined && draft.mealType !== mealTypeOf(before) ? (draft.mealType.toLowerCase() as StoredMealType) : null;
  const label = draft.label ?? before?.label;
  // An edit that saves without some of the numbers says so, also when an earlier such edit is still waiting to be sent.
  // A meal of foods never does: the database adds its numbers up.
  const labelOff = LABEL_KEYS.filter((k) => !before?.hasItems && label?.[k] === undefined && (before?.label?.[k] !== undefined || before?.labelOff?.includes(k)));
  return {
    opId: ids.opId,
    createdAt: ids.now,
    state: 'sending',
    kind: 'save',
    meal: {
      id,
      workspaceId,
      eatenAt,
      eatenOn: draft.day,
      ...mealTypeField(before, timeUnchanged ? null : draft.minutes, picked),
      name: name === '' ? null : name,
      note: draft.note.trim(),
      macros: draft.macros,
      ...(label && Object.keys(label).length > 0 ? { label } : {}),
      ...(labelOff.length > 0 ? { labelOff } : {}),
      photo: stored,
      coachMealId: draft.coachMealId !== undefined ? draft.coachMealId : (before?.coachMealId ?? null),
      // A new meal has no foods; an edit keeps what was read with the meal.
      ...(before ? (before.hasItems === undefined ? {} : { hasItems: before.hasItems }) : { hasItems: false }),
      ...(before?.foodNames ? { foodNames: before.foodNames } : {}),
      ...(before?.foodKcals ? { foodKcals: before.foodKcals } : {}),
      ...(before?.nutrients ? { nutrients: draft.label ? nutrientsOf(draft.label) : before.nutrients } : {}),
    },
    localPhoto,
    dropPaths: pathsOf(before?.photo).filter((p) => !keep.has(p)),
    ...(before ? { edit: true } : {}),
  };
}

/** The meal an edit sends: only when the client touched When (a note-only save, or one after a refresh, never carries it). */
export const shownMealType = (isEdit: boolean, touched: boolean, when: When): { mealType?: MealType } => (isEdit && touched ? { mealType: whenType(when) } : {});

/** The five label numbers of the given meals added up. A meal still being sent shows what was typed; an older copy that never read them is unknown. */
export function nutrientsOfMeals(meals: readonly Pick<MealRecord, 'label' | 'nutrients'>[]): NutrientSum {
  return sumNutrients(meals.map((m) => (m.label ? nutrientsOf(m.label) : (m.nutrients ?? nutrientsOf(null)))));
}

/** How many weeks the Food tab's strip pages back. */
export const MAX_WEEKS_BACK = 12;
/** Days of meals the phone keeps for search, "log again" and the strip's dots: every day the strip can reach. */
export const HISTORY_DAYS = MAX_WEEKS_BACK * 7 + 7;

/** The first day of the kept history (today included in the count). */
export function historySince(today: IsoDate): IsoDate {
  return addDays(today, -(HISTORY_DAYS - 1));
}

/** "Log again in one tap" (and Add a meal's +): a new meal on `today` at `now`, with the name, numbers (typed label numbers too) and coach link. No photo, no note. */
export function logAgainOp(item: MealSearchItem, ids: OpIds, today: IsoDate, now: Date): FoodOp & { kind: 'save' } {
  return {
    opId: ids.opId,
    createdAt: ids.now,
    state: 'sending',
    kind: 'save',
    meal: {
      id: ids.mealId,
      workspaceId: ids.workspaceId,
      eatenAt: now.toISOString(),
      eatenOn: today,
      mealType: storedMealTypeOf(now.getHours() * 60 + now.getMinutes()),
      name: item.unnamed || item.name.trim() === '' ? null : item.name,
      note: '',
      macros: item.macros,
      ...(item.label ? { label: item.label } : {}),
      photo: null,
      coachMealId: item.coachMealId,
      hasItems: false,
    },
    localPhoto: null,
    dropPaths: [],
  };
}

/** A meal as search and "log again" see it. */
export function historyOf(m: MealRecord): HistoryMeal {
  const label = m.label ?? (m.nutrients ? completeLabel(m.nutrients) : undefined);
  return { id: m.id, eatenOn: m.eatenOn, eatenAt: m.eatenAt, ...(m.mealType !== undefined ? { mealType: m.mealType } : {}), name: m.name, macros: m.macros, hasPhoto: m.photo !== null, coachMealId: m.coachMealId, ...(label ? { label } : {}) };
}

/** The server's history with the queued saves and deletes applied (a queued meal counts at once). */
export function historyWithOps(server: ReadonlyArray<HistoryMeal>, ops: ReadonlyArray<FoodOp>): HistoryMeal[] {
  const byId = new Map(server.map((m) => [m.id, m]));
  for (const op of ops) {
    if (op.kind === 'delete') byId.delete(op.mealId);
    else if (op.kind === 'save') {
      const before = byId.get(op.meal.id);
      // An edit does not send label numbers it did not read, so the stored ones stay: keep showing them.
      // The ones the client chose to save without are gone, so "Log again" can't copy them.
      const kept = Object.entries(op.meal.label ?? before?.label ?? {}).filter(([k]) => !op.meal.labelOff?.some((off) => off === k));
      const label: LabelFields | undefined = kept.length > 0 ? Object.fromEntries(kept) : undefined;
      // Logged when it was queued; an edit keeps the time the meal was first logged.
      const loggedAt = before ? before.loggedAt : op.createdAt;
      byId.set(op.meal.id, { ...historyOf(op.meal), ...(label ? { label } : {}), ...(loggedAt === undefined ? {} : { loggedAt }) });
    }
  }
  return [...byId.values()];
}

/** The meals of one Logged meals row that still wait to be sent (the server will give them a later logged time). */
export function queuedInRow(ops: ReadonlyArray<FoodOp>, rowKey: string, today: IsoDate): string[] {
  return ops.flatMap((op) => (op.kind === 'save' && op.state === 'sending' && mealSearchItems([historyOf(op.meal)], [], today).some((i) => i.key === rowKey) ? [op.meal.id] : []));
}

/** The days with at least one meal (the strip's dots). */
export function mealDaysOf(history: ReadonlyArray<{ eatenOn: IsoDate }>): Set<IsoDate> {
  return new Set(history.map((m) => m.eatenOn));
}

export function buildDeleteOp(meal: MealRecord, opId: string, now: string): FoodOp & { kind: 'delete' } {
  return { opId, createdAt: now, state: 'sending', kind: 'delete', mealId: meal.id, dropPaths: pathsOf(meal.photo) };
}

/** The instant of `minutes` after midnight on a day, in the phone's time zone. */
export function mealInstant(day: IsoDate, minutes: number): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d, Math.floor(minutes / 60), minutes % 60).toISOString();
}

/** Minutes after midnight, in the phone's time zone. */
export function minutesOf(instant: string): number {
  const d = new Date(instant);
  return d.getHours() * 60 + d.getMinutes();
}

/** A new meal's time: now on today, lunch's usual time (12:30) on an earlier day. */
export function defaultMinutes(day: IsoDate, today: IsoDate, now: Date = new Date()): number {
  return day === today ? now.getHours() * 60 + now.getMinutes() : USUAL_MEAL_MINUTES.Lunch;
}

const STEP = 15;
const LAST = 23 * 60 + 59;

/** One tap of − or +: to the previous or next quarter hour, within the day. */
export function stepMinutes(minutes: number, direction: 1 | -1): number {
  const next = direction === 1 ? Math.floor(minutes / STEP) * STEP + STEP : Math.ceil(minutes / STEP) * STEP - STEP;
  return Math.min(LAST, Math.max(0, next));
}

/** "7:05 pm". */
export function timeLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}

/** The day switcher stops at today. */
export function clampDay(day: IsoDate, today: IsoDate): IsoDate {
  return day > today ? today : day;
}

/** What the Food tab keeps on the phone so it opens with no signal: the targets and the recent days' meals. */
export type FoodCache = {
  targets: MacroTargets | null;
  days: Record<IsoDate, MealRecord[]>;
  /** The last 90 days of meals, for search, "log again" and the strip's dots. */
  history: HistoryMeal[];
  /** The coach's live shared meals. */
  coachMeals: CoachMeal[];
};
export const FOOD_CACHE_DAYS = 21;

export const emptyFoodCache = (): FoodCache => ({ targets: null, days: {}, history: [], coachMeals: [] });

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNumOrNull = (v: unknown) => v === null || typeof v === 'number';
const isMacros = (v: unknown): v is MealMacros => isRecord(v) && MACRO_KEYS.every((k) => isNumOrNull(v[k]));

const isStrOrNull = (v: unknown) => v === null || typeof v === 'string';

function isHistory(v: unknown): v is HistoryMeal {
  return (
    isRecord(v) && typeof v.id === 'string' && typeof v.eatenOn === 'string' && typeof v.eatenAt === 'string' &&
    isStrOrNull(v.name) && isMacros(v.macros) && typeof v.hasPhoto === 'boolean' && isStrOrNull(v.coachMealId)
  );
}

function isCoachMeal(v: unknown): v is CoachMeal {
  return (
    isRecord(v) && typeof v.id === 'string' && typeof v.name === 'string' && isMacros(v.macros) &&
    typeof v.ingredients === 'string' && typeof v.howTo === 'string' && typeof v.updatedAt === 'string' &&
    (v.photo === null || (isRecord(v.photo) && typeof v.photo.path === 'string' && typeof v.photo.thumbPath === 'string'))
  );
}

function isMeal(v: unknown): v is MealRecord {
  return (
    isRecord(v) &&
    typeof v.id === 'string' &&
    typeof v.workspaceId === 'string' &&
    typeof v.eatenAt === 'string' &&
    typeof v.eatenOn === 'string' &&
    (v.name === null || typeof v.name === 'string') &&
    typeof v.note === 'string' &&
    isMacros(v.macros) &&
    (v.photo === null || (isRecord(v.photo) && typeof v.photo.path === 'string' && typeof v.photo.thumbPath === 'string'))
  );
}

export function parseFoodCache(raw: string | null): FoodCache {
  if (raw === null) return emptyFoodCache();
  try {
    const v: unknown = JSON.parse(raw);
    if (!isRecord(v)) return emptyFoodCache();
    const days: Record<IsoDate, MealRecord[]> = {};
    if (isRecord(v.days)) {
      for (const [day, list] of Object.entries(v.days)) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(day) && Array.isArray(list)) {
          // Copies saved before coach meals have no link.
          days[day] = list.filter(isMeal).map((m) => ({ ...m, coachMealId: typeof m.coachMealId === 'string' ? m.coachMealId : null }));
        }
      }
    }
    return {
      targets: isMacros(v.targets) ? v.targets : null,
      days,
      history: Array.isArray(v.history) ? v.history.filter(isHistory) : [],
      coachMeals: Array.isArray(v.coachMeals) ? v.coachMeals.filter(isCoachMeal) : [],
    };
  } catch {
    return emptyFoodCache();
  }
}

/** The cache with one day's meals replaced, keeping the most recent FOOD_CACHE_DAYS days. */
export function withDay(cache: FoodCache, day: IsoDate, meals: MealRecord[]): FoodCache {
  const days = { ...cache.days, [day]: meals };
  const keep = Object.keys(days).sort().slice(-FOOD_CACHE_DAYS);
  return { ...cache, days: Object.fromEntries(keep.map((d) => [d, days[d]])) };
}

export function withHistory(cache: FoodCache, history: HistoryMeal[]): FoodCache {
  return { ...cache, history };
}

export function withCoachMeals(cache: FoodCache, coachMeals: CoachMeal[]): FoodCache {
  return { ...cache, coachMeals };
}

export function withTargets(cache: FoodCache, targets: MacroTargets | null): FoodCache {
  return { ...cache, targets };
}

/** Milliseconds until the phone's next midnight (at least 1 s), for moving the Food tab on to the new day. */
export function msUntilMidnight(now: Date = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
  return Math.max(1000, next.getTime() - now.getTime());
}

/**
 * The day and time a meal is saved with. The time picked is kept as given for its day. A new meal whose time was
 * never touched, started on today (time "now"), is saved at the moment of saving instead: one started before
 * midnight and saved after it belongs to the new day, at the real time.
 */
export function savedTime(
  editor: { isNew: boolean; touched: boolean; day: IsoDate; minutes: number; openedOn: IsoDate },
  now: Date = new Date(),
): { day: IsoDate; minutes: number } {
  if (editor.isNew && !editor.touched && editor.day === editor.openedOn) {
    return { day: localDateOf(now), minutes: now.getHours() * 60 + now.getMinutes() };
  }
  return { day: editor.day, minutes: editor.minutes };
}

// ---- When a meal was eaten (Add a meal's "Lunch · Today ▾" line and its picker) ----

/** A day and a clock time (minutes after midnight) on the phone's clock. */
/** `mealType` is the meal an edited meal was saved as, when its time reads as another one (logged in another time zone); absent = read from the time. */
export type When = { day: IsoDate; minutes: number; mealType?: MealType };

/** The meal a When means: the stored one, else the one its time falls in. */
export const whenType = (w: When): MealType => w.mealType ?? mealTypeForMinutes(w.minutes);

const DAY_MINUTES = 24 * 60;

export function whenNow(now: Date = new Date()): When {
  return { day: localDateOf(now), minutes: now.getHours() * 60 + now.getMinutes() };
}

export function whenInstant(when: When): Date {
  return new Date(mealInstant(when.day, when.minutes));
}

/**
 * The time a meal and day picked in "When did you eat?" are saved with (there is no time to pick). On today it is now,
 * when now is that meal's time; otherwise the meal's usual time (Breakfast 8:00, Lunch 12:30, Dinner 19:00, Snack 15:30),
 * on the phone's clock, even when that is later today (pre-logging dinner at 1 pm saves 19:00). The type itself is saved
 * with the meal (meals.meal_type); the time only has to stay sensible, and older meals without a type still read it from the time. Days after today can't be picked.
 */
export function whenFor(type: MealType, day: IsoDate, now: Date = new Date()): When {
  const at = whenNow(now);
  if (day === at.day && mealTypeForMinutes(at.minutes) === type) return at;
  return { day, minutes: USUAL_MEAL_MINUTES[type] };
}

/**
 * One tap on a meal or day chip. Tapping what is already picked changes nothing, so an edited meal keeps its stored
 * time until its meal or day is changed.
 */
export function pickWhen(current: When, pick: { type?: MealType; day?: IsoDate }, now: Date = new Date()): When {
  const type = pick.type ?? whenType(current);
  const day = pick.day ?? current.day;
  if (type === whenType(current) && day === current.day) return current;
  return whenFor(type, day, now);
}

/** "Lunch · Today" (the type comes from the time; the time itself isn't shown). */
export function whenLabel(when: When, today: IsoDate): string {
  return `${whenType(when)} · ${foodDayLabel(when.day, today)}`;
}

/** The days the picker offers, newest first: today and the six before it. */
export function pickerDays(today: IsoDate, count = 7): IsoDate[] {
  return Array.from({ length: count }, (_, i) => addDays(today, -i));
}

/** The day to treat as today: `shown` stays until the phone's clock is on another day (midnight passed, or the app was in the background). */
export const rolledToday = (shown: IsoDate, now: Date = new Date()): IsoDate => {
  const d = whenNow(now).day;
  return d === shown ? shown : d;
};

/** The meals "Copy yesterday's lunch" logs again: the day before's meals of the same type, earliest first. */
export function mealsToCopy(history: ReadonlyArray<HistoryMeal>, when: When, copied: ReadonlySet<string> = new Set()): HistoryMeal[] {
  const type = whenType(when);
  const before = addDays(when.day, -1);
  // A meal's own type: the one saved with it, else the phone-clock time it was eaten at.
  const typeOfMeal = (m: HistoryMeal) => storedMealType(m.mealType) ?? mealTypeForMinutes(minutesOf(m.eatenAt));
  const sameKind = (m: HistoryMeal) => `${(m.name ?? '').trim().toLowerCase()}|${[m.macros.calories, m.macros.protein, m.macros.carbs, m.macros.fat].map((v) => v ?? '').join('|')}`;
  // What is already on the chosen day for this meal type (saved or still queued on the phone): a copy that was logged once
  // is not offered again, a half-finished copy offers only what is missing. One match uses up one source meal.
  const have = new Map<string, number>();
  for (const m of history) {
    if (m.eatenOn !== when.day || typeOfMeal(m) !== type) continue;
    have.set(sameKind(m), (have.get(sameKind(m)) ?? 0) + 1);
  }
  return history
    .filter((m) => m.eatenOn === before && (hasAnyMacro(m.macros) || !!m.name?.trim()) && typeOfMeal(m) === type)
    .sort((a, b) => Date.parse(a.eatenAt) - Date.parse(b.eatenAt))
    // Copies made on this phone are on record (copy-marks.ts); the history match below also catches copies made elsewhere.
    .filter((m) => !copied.has(`${when.day}|${m.id}`))
    .filter((m) => {
      const k = sameKind(m);
      const n = have.get(k) ?? 0;
      if (n > 0) {
        have.set(k, n - 1);
        return false;
      }
      return true;
    });
}

/** "Copy yesterday's lunch" when logging for today, otherwise "Copy lunch from the day before". */
export function copyLabel(when: When, today: IsoDate): string {
  const type = whenType(when).toLowerCase();
  return when.day === today ? `Copy yesterday’s ${type}` : `Copy ${type} from the day before`;
}

/** A past meal as something Add a meal can log again (its name, numbers and coach link). */
export function copyItem(m: HistoryMeal): MealSearchItem {
  return {
    key: `copy:${m.id}`,
    source: 'own',
    name: m.name?.trim() ?? '',
    macros: m.macros,
    coachMealId: m.coachMealId,
    count: 1,
    lastEatenAt: m.eatenAt,
    lastEatenOn: m.eatenOn,
    ...(m.label ? { label: m.label } : {}),
  };
}

/**
 * Where Add food starts: a meal card's + passes its meal (Breakfast…Snack) and the day; an earlier day alone starts at
 * noon; null = untouched, following the clock. A future or bad day falls back to today.
 */
export function addStartWhen(params: { day?: string; meal?: string }, today: IsoDate, now: Date = new Date()): When | null {
  const day = typeof params.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(params.day) && params.day <= today ? (params.day) : today;
  const type = MEAL_TYPES.find((t) => t === params.meal);
  if (type) return whenFor(type, day, now);
  return day < today ? { day, minutes: 12 * 60 } : null;
}

/** Route params carrying a When to the meal form. */
export function whenParams(when: When): { day: IsoDate; minutes: string } {
  return { day: when.day, minutes: String(when.minutes) };
}

/** A When from the meal form's route, or null when absent or not usable (a future day, a bad time). */
export function whenFromParams(params: Record<string, string | string[] | undefined>, today: IsoDate): When | null {
  const day = typeof params.day === 'string' ? params.day : '';
  const minutes = typeof params.minutes === 'string' ? Number(params.minutes) : NaN;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > today || !Number.isInteger(minutes) || minutes < 0 || minutes >= DAY_MINUTES) return null;
  return { day, minutes };
}

/**
 * Foods logged before that match what was typed in Add a meal: every typed word starts a word of the name or brand
 * ("banana" finds "Bananas, raw"; "greek yog" finds "Yogurt, Greek"). At most 5, in the order given (most recent first).
 */
export function matchingRecentFoods(foods: readonly LoggableFood[], query: string, max = 5): LoggableFood[] {
  const words = query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (words.length === 0) return [];
  return foods
    .filter((f) => {
      const have = `${f.snapshot.name} ${f.snapshot.brand ?? ''}`.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
      return words.every((w) => have.some((h) => h.startsWith(w)));
    })
    .slice(0, max);
}

/** The Food tab's day pills: how many show, always the last days ending on the selected one. */
export const PILL_COUNT = 4;

/** The oldest day the Food tab opens (the same reach as before: twelve weeks back). */
export function oldestDay(today: IsoDate): IsoDate {
  return addDays(today, -7 * MAX_WEEKS_BACK);
}

/** The four day pills: the three days before `selected`, then `selected` itself (never a day after today; the first pill never goes before the oldest day). */
export function pillDays(selected: IsoDate, today: IsoDate, mealDays: ReadonlySet<IsoDate>): StripDay[] {
  const earliestEnd = addDays(oldestDay(today), PILL_COUNT - 1);
  const picked = clampDay(selected, today);
  const end = picked < earliestEnd ? earliestEnd : picked;
  return Array.from({ length: PILL_COUNT }, (_, i) => {
    const day = addDays(end, i - (PILL_COUNT - 1));
    return { day, dow: formatPlainWeekday(day), num: Number(day.slice(8, 10)), hasMeals: mealDays.has(day), isToday: day === today };
  });
}

/** One day earlier (by -1) or later (by 1) than `selected`, kept between the oldest day and today. */
export function stepDay(selected: IsoDate, by: 1 | -1, today: IsoDate): IsoDate {
  const next = addDays(selected, by);
  const oldest = oldestDay(today);
  return next > today ? today : next < oldest ? oldest : next;
}

/**
 * Today's Food card opens the Food tab on today, whatever day was picked there before (MJ, 19 Dec). `at` (the tap's
 * time) changes on every tap, so the tab resets to today even when it last came from this card.
 */
export function foodTodayHref(at: number) {
  return { pathname: '/food' as const, params: { at: String(at) } };
}

// ---- Bug audit 2026-12-19 (mobile 1, 2, 3, 4, 9, 10, 11) --------------------------------------------------------

/**
 * The meals that count as logged: a meal emptied of every food (no foods, no photo, every number blank or 0; shared
 * isEmptyMeal) is not "1 meal logged · Meal" (MJ, 19 Dec). An older cached copy that doesn't say whether it has foods counts.
 */
export function countedMeals<T extends { macros: MealMacros; name: string | null; note: string; hasItems?: boolean; photo?: unknown; localPhoto?: unknown }>(
  meals: readonly T[],
): T[] {
  return meals.filter(
    (m) => m.hasItems === undefined || !isEmptyMeal({ macros: m.macros, foodCount: m.hasItems ? 1 : 0, hasPhoto: Boolean(m.photo || m.localPhoto), name: m.name, note: m.note }),
  );
}

/**
 * The last food just went: a meal with no name, note or photo left (what's on screen) is deleted through the queue, as
 * Delete meal does (Manager, 19 Dec: nothing is lost). A meal with any of them stays, and counts.
 */
export function deleteWhenEmptied(m: { name: string; note: string; hasPhoto: boolean }): boolean {
  return isEmptyMeal({ macros: { calories: null, protein: null, carbs: null, fat: null }, foodCount: 0, hasPhoto: m.hasPhoto, name: m.name, note: m.note });
}

export type DayStatus = 'loading' | 'ready' | 'offline' | 'failed';
export type FoodDay = { meals: MealRecord[]; status: DayStatus };

/**
 * A sent operation applied to the loaded days at once, in the same render that drops it from the queue: a deleted meal
 * can't flash back while its day is read again (or stay back when that read fails), and a saved one can't vanish.
 */
export function applySentOp(days: Readonly<Record<IsoDate, FoodDay>>, op: FoodOp): Record<IsoDate, FoodDay> {
  if (op.kind === 'tidy') return { ...days }; // the days are read again after it
  const id = op.kind === 'delete' ? op.mealId : op.meal.id;
  const next: Record<IsoDate, FoodDay> = {};
  for (const [day, d] of Object.entries(days)) next[day] = d.meals.some((m) => m.id === id) ? { ...d, meals: d.meals.filter((m) => m.id !== id) } : d;
  if (op.kind === 'save') {
    const day = op.meal.eatenOn;
    const d = next[day] ?? { meals: [], status: 'loading' as const };
    next[day] = { ...d, meals: [...d.meals, op.meal] };
  }
  return next;
}

/** A day whose read failed: offline with the copy kept, or "failed" when the phone has none (not "No meals yet"). */
export function dayAfterFailedLoad(prev: FoodDay | undefined): FoodDay {
  return prev ? { meals: prev.meals, status: 'offline' } : { meals: [], status: 'failed' };
}

/** Per-day read tickets: only the newest read of a day may land (an older, slower one is dropped). */
export function createDayTickets() {
  const latest = new Map<IsoDate, number>();
  let n = 0;
  return {
    next(day: IsoDate): number {
      n += 1;
      latest.set(day, n);
      return n;
    },
    isCurrent: (day: IsoDate, ticket: number) => latest.get(day) === ticket,
  };
}

/** Runs writes one after another (a read-modify-write of one stored copy must not overlap another); a failure doesn't stop the next. */
export function createWriteChain() {
  let chain: Promise<unknown> = Promise.resolve();
  return <T>(write: () => Promise<T>): Promise<T> => {
    const p = chain.then(write);
    chain = p.catch(() => undefined);
    return p;
  };
}

/** The Food tab's line for a day with no meals. */
export function foodEmptyText(status: DayStatus, isToday: boolean): string {
  if (status === 'loading') return 'Loading…';
  if (status === 'failed') return "Couldn't load your meals. Check your connection and try again.";
  return isToday ? 'No meals yet today.' : 'No meals logged this day.';
}

/** A meal the phone can't find: gone only once its day was read; still loading, or couldn't be read (offer a retry). */
export function missingMealView(status: DayStatus | undefined): 'gone' | 'loading' | 'offline' {
  if (status === 'loading') return 'loading';
  if (status === 'offline' || status === 'failed') return 'offline';
  return 'gone';
}

/** The numbers a save sends: a meal made of foods keeps its foods' current total (the boxes were filled when the screen opened). */
export function savedMacros(hasItems: boolean, typed: MealMacros, before: { macros: MealMacros } | null): MealMacros {
  return hasItems && before ? before.macros : typed;
}

/**
 * The Meals card keeps every logged meal that no Today's-plan row shows. A plan row shows only the first meal of a closed
 * slot, so a second meal in that slot's window, or one logged offline in a planned slot, stays on the card.
 * A group of a planned slot is returned only when a meal is left (its kcal re-added from what is left); a group of an
 * unplanned type always stays, empty ones included, so each keeps its + button.
 */
export function mealsOutsidePlan<T extends { id: string; macros: { calories: number | null } }>(
  groups: ReadonlyArray<{ type: MealType; meals: T[]; calories: number }>,
  slots: ReadonlyArray<{ open: boolean; meals: ReadonlyArray<{ id: string }> }>,
  planned: ReadonlySet<string>,
): Array<{ type: MealType; meals: T[]; calories: number }> {
  const shown = new Set(slots.filter((s) => !s.open && s.meals[0]).map((s) => s.meals[0].id));
  return groups.flatMap((g) => {
    if (!planned.has(g.type)) return [g];
    const meals = g.meals.filter((m) => !shown.has(m.id));
    if (meals.length === 0) return [];
    const calories = meals.length === g.meals.length ? g.calories : Math.round(meals.reduce((a, m) => a + (m.macros.calories ?? 0), 0));
    return [{ type: g.type, meals, calories }];
  });
}
