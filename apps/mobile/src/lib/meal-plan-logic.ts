// N4 PR4: the client's view of the coach's meal plan, as pure functions (unit tested). The database rows become shared
// PlanItems; the shared planDay / plannedVsEaten / pick-fit functions do the rest. A plan never changes targets; "Not
// logged", never 0 kcal; no red for differences. Swap and Pick only STORE the client's choice for a day and slot (any day
// of the plan) and log nothing; "Log this" logs the choice or the planned meal, today or past only.
import {
  countedItems,
  dayLeft,
  fitCheck,
  type DayLeft,
  type DayLeftGoal,
  type MacroTargets,
  filterRecipes,
  mealTypeOf,
  normalizeRecipeCategories,
  planDay,
  plannedVsEaten,
  stepAmount,
  sumMacros,
  swapCompareChip,
  type DayComparison,
  type Fit,
  type IsoDate,
  type MealPlanSlot,
  type RecipeCategory,
  type RecipeFilters,
  type PlanDay,
  type PlanItem,
  type PlanMacros,
  type PlanOverride,
  type PlanSlotState,
} from '@caltracker/shared';

export type ItemKind = 'food' | 'recipe' | 'coach_meal' | 'quick' | 'pick';
const KINDS: readonly string[] = ['food', 'recipe', 'coach_meal', 'quick', 'pick'];
const SLOTS: readonly string[] = ['Breakfast', 'Lunch', 'Dinner', 'Snack'];

/** A plan item with what the phone needs besides the shared fields. */
export type MobilePlanItem = PlanItem & { kind: ItemKind; servingLabel: string | null; quantity: number | null; /** Set for recipe items only: where the picture and minutes come from. */ recipeVersionId: string | null; /** What the shopping list needs (screen 6): grams planned, the recipe version and the coach meal behind the item. */ shop?: PlanItemShop };
export type PlanItemShop = { grams: number | null; recipeVersionId: string | null; coachMealId: string | null };

export const ITEM_COLUMNS = 'id, week, day, slot, position, alt_group, kind, recipe_version_id, coach_meal_id, grams, serving_label, quantity, name, kcal, protein_g, carbs_g, fat_g';

type Num = number | string | null;
export type ItemRow = { id: string; week: number; day: number; slot: string; position: number; alt_group: number | null; kind: string; recipe_version_id?: string | null; coach_meal_id?: string | null; grams?: Num; serving_label: string | null; quantity: Num; name: string; kcal: Num; protein_g: Num; carbs_g: Num; fat_g: Num };
export type OverrideRow = { day: string; slot: string; cleared: boolean; items: unknown };
export type ChoiceRow = { day: string; slot: string; kind: string; plan_item_id: string; item: unknown; picks: unknown };

const num = (v: unknown): number => (typeof v === 'number' || typeof v === 'string') && Number.isFinite(Number(v)) ? Number(v) : 0;
const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function itemFromRow(r: ItemRow): MobilePlanItem | null {
  if (!SLOTS.includes(r.slot) || !KINDS.includes(r.kind)) return null;
  return {
    id: r.id,
    week: r.week,
    day: r.day,
    slot: r.slot as MealPlanSlot,
    position: r.position,
    altGroup: r.alt_group,
    name: r.name,
    kind: r.kind as ItemKind,
    servingLabel: r.serving_label,
    quantity: r.quantity === null ? null : num(r.quantity),
    recipeVersionId: r.kind === 'recipe' ? (r.recipe_version_id ?? null) : null,
    shop: { grams: r.grams == null ? null : num(r.grams), recipeVersionId: r.recipe_version_id ?? null, coachMealId: r.coach_meal_id ?? null },
    kcal: num(r.kcal),
    protein: num(r.protein_g),
    carbs: num(r.carbs_g),
    fat: num(r.fat_g),
  };
}

/** One item stored as jsonb (a coach day change, or the snapshot of a swap): protein / carbs / fat, not *_g. Null when broken. */
function snapshotItem(i: unknown, slot: MealPlanSlot, n: number): MobilePlanItem | null {
  if (!isRec(i) || typeof i.id !== 'string' || typeof i.name !== 'string') return null;
  const kind = typeof i.kind === 'string' && KINDS.includes(i.kind) ? (i.kind as ItemKind) : 'quick';
  return {
    id: i.id,
    week: 1,
    day: 1,
    slot,
    position: typeof i.position === 'number' ? i.position : n,
    altGroup: typeof i.alt_group === 'number' ? i.alt_group : null,
    name: i.name,
    kind,
    servingLabel: typeof i.serving_label === 'string' ? i.serving_label : null,
    quantity: i.quantity == null ? null : num(i.quantity),
    recipeVersionId: null,
    shop: { grams: i.grams == null ? null : num(i.grams), recipeVersionId: typeof i.recipe_version_id === 'string' ? i.recipe_version_id : null, coachMealId: typeof i.coach_meal_id === 'string' ? i.coach_meal_id : null },
    kcal: num(i.kcal),
    protein: num(i.protein),
    carbs: num(i.carbs),
    fat: num(i.fat),
  };
}

/** The coach's change to one slot of one day (its items are jsonb: protein / carbs / fat, not *_g). Broken entries are left out. */
export function overrideFromRow(o: OverrideRow): PlanOverride | null {
  if (!SLOTS.includes(o.slot)) return null;
  const slot = o.slot as MealPlanSlot;
  if (o.cleared) return { day: o.day, slot, cleared: true };
  const items = (Array.isArray(o.items) ? o.items : []).flatMap((i, n) => snapshotItem(i, slot, n) ?? []);
  return { day: o.day, slot, items };
}

/** What the client chose for one day and slot: a swap (the chosen meal, a snapshot) or picks from the recipe book. */
export type PlanChoice = { day: IsoDate; slot: MealPlanSlot; kind: 'swap' | 'pick'; planItemId: string; item: MobilePlanItem | null; picks: Pick[] };

export function choiceFromRow(r: ChoiceRow): PlanChoice | null {
  if (!SLOTS.includes(r.slot) || (r.kind !== 'swap' && r.kind !== 'pick') || typeof r.plan_item_id !== 'string') return null;
  const slot = r.slot as MealPlanSlot;
  if (r.kind === 'swap') {
    const item = snapshotItem(r.item, slot, 0);
    return item ? { day: r.day, slot, kind: 'swap', planItemId: r.plan_item_id, item, picks: [] } : null;
  }
  const picks = (Array.isArray(r.picks) ? r.picks : []).flatMap((p): Pick[] => (isRec(p) && typeof p.recipe_id === 'string' ? [{ recipeId: p.recipe_id, servings: num(p.servings) }] : []));
  return picks.length > 0 ? { day: r.day, slot, kind: 'pick', planItemId: r.plan_item_id, item: null, picks } : null;
}

export type PlanAssignmentView = { id: string; name: string; versionId: string; cycleWeeks: number; startsOn: IsoDate; endsOn: IsoDate };
export type PlanData = { assignment: PlanAssignmentView; items: MobilePlanItem[]; overrides: PlanOverride[]; choices: PlanChoice[]; /** Picture link and minutes by recipe version id (empty until read). */ media?: Record<string, RecipeMedia> };

export type RecipeMedia = { photoUrl: string | null; minutes: number | null; /** The recipe behind this version, for "View recipe". */ recipeId: string | null };
const NO_MEDIA: RecipeMedia = { photoUrl: null, minutes: null, recipeId: null };

/** The picture and minutes of a plan item; nothing for items that are not recipes (no picture area is drawn then). */
export function recipeMediaOf(media: Record<string, RecipeMedia> | undefined, item: { recipeVersionId: string | null }): RecipeMedia {
  return (item.recipeVersionId && media?.[item.recipeVersionId]) || NO_MEDIA;
}

/** Rows of recipe_versions with their recipe -> photo thumbnail path and total minutes (prep + cook) by version id. */
export function recipeMediaFromRows(rows: unknown[]): Record<string, { thumbPath: string | null; minutes: number | null; recipeId: string | null }> {
  const out: Record<string, { thumbPath: string | null; minutes: number | null; recipeId: string | null }> = {};
  for (const r of rows) {
    if (!isRec(r) || typeof r.id !== 'string') continue;
    const rec: unknown = Array.isArray(r.recipes) ? (r.recipes as unknown[])[0] : r.recipes;
    if (!isRec(rec)) continue;
    const prep = typeof rec.prep_minutes === 'number' ? rec.prep_minutes : null;
    const cook = typeof rec.cook_minutes === 'number' ? rec.cook_minutes : null;
    out[r.id] = { thumbPath: typeof rec.photo_thumb_path === 'string' ? rec.photo_thumb_path : null, minutes: prep === null && cook === null ? null : (prep ?? 0) + (cook ?? 0), recipeId: typeof r.recipe_id === 'string' ? r.recipe_id : null };
  }
  return out;
}
export type EatenRow = PlanMacros & { id: string; name: string | null; eatenAt: string; mealType?: string | null; eatenOn: IsoDate; planItemId: string | null; /** The meal's foods by position, to name a meal that has no name of its own. */ itemNames?: string[] };

/** A meal's food names in the order they were added (by position). */
export function foodNamesByPosition(items: readonly { name: string; position: number }[]): string[] {
  return [...items].sort((a, b) => a.position - b.position).map((i) => i.name);
}

/** The shared PlanDay for a date (the cycle's items with the coach's day changes), items typed for the phone. */
export function dayOf(data: PlanData, date: IsoDate): PlanDay {
  const a = data.assignment;
  return planDay({ id: a.versionId, cycleWeeks: a.cycleWeeks, items: data.items }, { id: a.id, startsOn: a.startsOn, endsOn: a.endsOn }, data.overrides, date);
}

/** Every item id the plan can log: the version's items, the coach's day-change items and the client's swap choices. */
export function planItemIds(data: PlanData): Set<string> {
  const ids = new Set(data.items.map((i) => i.id));
  for (const o of data.overrides) for (const i of o.items ?? []) ids.add(i.id);
  for (const c of data.choices) if (c.item) ids.add(c.item.id);
  return ids;
}

// ---- the Food tab / Today view of one day -----------------------------------------------------------------------------

export const FUTURE_REASON = 'You can log this meal on the day.';
/** Null when a meal can be logged on `day`; else a short reason. Today and past days are fine; future days are not (Swap and Pick are). */
export function logBlockReason(day: IsoDate, today: IsoDate): string | null {
  return day > today ? FUTURE_REASON : null;
}

export type SlotView = {
  slot: MealPlanSlot;
  /** The coach's planned items (what the day is compared with). */
  items: MobilePlanItem[];
  /** The client's choice for this day and slot, if any. */
  choice: PlanChoice | null;
  /** What the card shows: the chosen meal of a swap, else the planned items. */
  shown: MobilePlanItem[];
  /** The slot shows a swapped-in meal (with an Undo). */
  swapped: boolean;
  /** The plan item id "Log this" sends (swap: the chosen meal; pick with picks: the pick item); null when there is nothing to log as one (several items, or a pick without picks). */
  logItemId: string | null;
  state: PlanSlotState;
  planned: PlanMacros | null;
  /** Meals logged in this slot (by their time). */
  meals: EatenRow[];
  /** Something is planned and nothing is logged yet: the planned card with its buttons shows. */
  open: boolean;
  /** The slot is "Client picks from recipe book". */
  pick: boolean;
  /** More than one choice or item: each item gets its own Log this. */
  several: boolean;
  logReason: string | null;
};
export type DayView = {
  day: IsoDate;
  plan: PlanDay;
  slots: SlotView[];
  comparison: DayComparison;
  planned: PlanMacros | null;
  eaten: PlanMacros | null;
  /** Eaten kcal as a share of planned kcal, 0-100 (0 when nothing is logged). */
  barPct: number;
  /** "Next: Lunch, Chicken rice bowl" (today only), or null. */
  next: string | null;
};

/**
 * The meals in one slot, the one the plan row stands for first: a meal logged from this slot's planned item, then one
 * logged from any plan item, then the earliest eaten, then by id (so two meals at the same minute never swap places).
 */
export function orderSlotMeals(meals: readonly EatenRow[], slotItemIds: ReadonlySet<string>, allPlanIds: ReadonlySet<string>): EatenRow[] {
  const rank = (m: EatenRow) => (m.planItemId && slotItemIds.has(m.planItemId) ? 0 : m.planItemId && allPlanIds.has(m.planItemId) ? 1 : 2);
  return [...meals].sort((a, b) => rank(a) - rank(b) || Date.parse(a.eatenAt) - Date.parse(b.eatenAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export function dayView(data: PlanData, day: IsoDate, today: IsoDate, meals: readonly EatenRow[], timeZone?: string): DayView {
  const plan = dayOf(data, day);
  const allPlanIds = planItemIds(data);
  const comparison = plannedVsEaten(plan, meals, allPlanIds, timeZone);
  const reason = logBlockReason(day, today);
  const slots = plan.slots.map((s, i): SlotView => {
    const items = s.items as MobilePlanItem[];
    const slotItemIds = new Set(items.map((it) => it.id));
    const inSlot = orderSlotMeals(meals.filter((m) => mealTypeOf(m, timeZone) === s.slot), slotItemIds, allPlanIds);
    const cmp = comparison.slots[i];
    const choice = data.choices.find((c) => c.day === day && c.slot === s.slot) ?? null;
    const swapItem = choice?.kind === 'swap' ? choice.item : null;
    const pick = items.some((it) => it.kind === 'pick');
    const shown = swapItem ? [swapItem] : items;
    return {
      slot: s.slot,
      items,
      choice,
      shown,
      swapped: swapItem !== null,
      logItemId: swapItem ? swapItem.id : pick ? (choice?.kind === 'pick' ? choice.planItemId : null) : shown.length === 1 ? shown[0].id : null,
      state: cmp.state,
      planned: cmp.planned,
      meals: inSlot,
      open: items.length > 0 && inSlot.length === 0,
      pick,
      several: shown.length > 1,
      logReason: reason,
    };
  });
  const planned = comparison.planned;
  const eaten = comparison.eaten;
  const barPct = planned && planned.kcal > 0 && eaten ? Math.min(100, Math.round((eaten.kcal / planned.kcal) * 100)) : 0;
  const nextSlot = day === today ? slots.find((s) => s.open) : undefined;
  const first = nextSlot?.shown[0];
  const next = nextSlot && first ? (first.kind === 'pick' ? `Next: ${nextSlot.slot}, ${nextSlot.choice ? 'your picks' : 'pick from your recipe book'}` : `Next: ${nextSlot.slot}, ${first.name}`) : null;
  return { day, plan, slots, comparison, planned, eaten, barPct, next };
}

/** The line at the top of the day card: what comes next, or that today's meals are all logged, or a free day. */
export function dayCardLine(v: DayView, today: IsoDate): string {
  if (v.plan.free) return 'Free day';
  if (v.next) return v.next;
  return v.day === today ? 'Everything planned today is logged' : 'Meal plan';
}

/** The "Next: …" day card shows on a plan day only when there is no Next up hero (one Next card, v12 screen 1), and never in Week view. */
export function showDayCard(showWeek: boolean, hero: SlotView | null): boolean {
  return !showWeek && hero === null;
}

/**
 * The meal the Food tab leads with ("Next up"): the first open meal of the day that is one plain item. Meals with
 * several items, "or" choices or a recipe-book pick keep their own card (they need more than one button).
 */
export function heroSlot(v: DayView): SlotView | null {
  if (v.plan.free) return null;
  return v.slots.find((s) => s.open && !s.pick && !s.several && s.shown.length === 1) ?? null;
}

/** The chip on a logged slot's card: As planned, Swapped within plan, Something else. Null when not logged or free. */
export function slotChipLabel(state: PlanSlotState): string | null {
  switch (state) {
    case 'as_planned':
      return 'As planned';
    case 'swapped':
      return 'Swapped within plan';
    case 'other':
      return 'Something else';
    default:
      return null;
  }
}

/** One planned item's line: "457 kcal · 1 serving"; a recipe-book slot has no budget, even on a plan sent with one. */
export function itemLine(i: MobilePlanItem): string {
  if (i.kind === 'pick') return 'Any recipe, any servings';
  const serving = i.servingLabel && i.quantity ? `${trimNum(i.quantity)} ${i.servingLabel.replace(/^1\s+/, '')}` : null;
  return [`${Math.round(i.kcal)} kcal`, serving].filter(Boolean).join(' · ');
}
const trimNum = (n: number) => String(Math.round(n * 100) / 100);

// ---- Swap from your plan ----------------------------------------------------------------------------------------------

export type SwapOption = { id: string; name: string; kcal: number; protein: number; slot: MealPlanSlot; meta: string; /** "About the same" or "+60 kcal" against the planned meal; null for "or" slots and recipe-book picks. */ compare: string | null; recipeVersionId: string | null };
export type SwapOptions = { planned: MobilePlanItem[]; sameSlot: SwapOption[]; other: SwapOption[] };
const MAX_OTHER = 12;

/**
 * What a client can swap a planned meal for: any meal of the plan (not a recipe-book slot, not one already planned in
 * this slot), the same slot's meals first, then the other slots' ("Dinner on Wed"). The same meal planned on several
 * days shows once.
 */
export function swapOptions(data: PlanData, day: PlanDay, slot: MealPlanSlot): SwapOptions {
  const planned = day.slots.find((s) => s.slot === slot)?.items ?? [];
  const key = (i: { name: string; kcal: number }) => `${i.name.toLowerCase()}|${Math.round(i.kcal)}`;
  const seen = new Set(planned.map(key));
  // The sum of what is planned in this slot; nothing to compare with for "or" alternatives or a recipe-book pick.
  const comparable = planned.length > 0 && planned.every((i) => i.altGroup == null && (i as MobilePlanItem).kind !== 'pick');
  const plannedKcal = comparable ? Math.round(planned.reduce((n, i) => n + i.kcal, 0)) : 0;
  const sameSlot: SwapOption[] = [];
  const other: SwapOption[] = [];
  const dayChanges = data.overrides.filter((o) => o.day === day.date).flatMap((o) => (o.items ?? []) as MobilePlanItem[]);
  const all = [...data.items, ...dayChanges].filter((i) => i.kind !== 'pick').sort((a, b) => a.week - b.week || a.day - b.day || a.position - b.position);
  for (const i of all) {
    const k = key(i);
    if (seen.has(k)) continue;
    seen.add(k);
    const base = { id: i.id, name: i.name, kcal: Math.round(i.kcal), protein: Math.round(i.protein), slot: i.slot, compare: swapCompareChip(plannedKcal, Math.round(i.kcal)), recipeVersionId: i.recipeVersionId };
    const meta = `${base.kcal} kcal · ${base.protein} g protein`;
    if (i.slot === slot) sameSlot.push({ ...base, meta });
    else if (other.length < MAX_OTHER) other.push({ ...base, meta });
  }
  return { planned: planned as MobilePlanItem[], sameSlot, other };
}

/** A meal of the plan that can be logged on a free day (as an ordinary meal, not "as planned"). */
export type PlanMealChoice = { id: string; name: string; kcal: number; protein: number; carbs: number; fat: number; slot: MealPlanSlot; meta: string };

/**
 * "From my plan" on a free day: every plan meal once (same name and kcal on several days shows once), recipe-book picks
 * left out (they have no fixed food), in plan order. Logged as an ordinary meal: log_planned_item refuses a day with nothing planned.
 */
export function planMealChoices(data: PlanData): PlanMealChoice[] {
  const seen = new Set<string>();
  const out: PlanMealChoice[] = [];
  const all = [...data.items].filter((i) => i.kind !== 'pick').sort((a, b) => a.week - b.week || a.day - b.day || a.position - b.position);
  for (const i of all) {
    const k = `${i.name.toLowerCase()}|${Math.round(i.kcal)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    // Raw values go to the save; only the label is rounded.
    out.push({ id: i.id, name: i.name, kcal: i.kcal, protein: i.protein, carbs: i.carbs, fat: i.fat, slot: i.slot, meta: `${Math.round(i.kcal)} kcal · ${i.slot}` });
  }
  return out;
}

// ---- recipe book picks ------------------------------------------------------------------------------------------------

export type BookRecipe = PlanMacros & {
  recipeId: string;
  versionId: string;
  name: string;
  shared: boolean;
  categories: RecipeCategory[];
  description?: string | null;
  prepMinutes: number | null;
  cookMinutes: number | null;
};
export type BookRow = {
  recipe_id: string;
  version_id: string;
  name: string;
  kcal: Num;
  protein_g: Num;
  carbs_g: Num;
  fat_g: Num;
  shared: boolean | null;
  categories?: string[] | null;
  description?: string | null;
  prep_minutes?: number | null;
  cook_minutes?: number | null;
};
export function bookFromRow(r: BookRow): BookRecipe {
  return { recipeId: r.recipe_id, versionId: r.version_id, name: r.name, shared: r.shared === true, categories: normalizeRecipeCategories(r.categories), description: r.description ?? null, prepMinutes: r.prep_minutes ?? null, cookMinutes: r.cook_minutes ?? null, kcal: num(r.kcal), protein: num(r.protein_g), carbs: num(r.carbs_g), fat: num(r.fat_g) };
}

export function searchBook(book: readonly BookRecipe[], query: string): BookRecipe[] {
  const q = query.trim().toLowerCase();
  return q ? book.filter((r) => r.name.toLowerCase().includes(q)) : [...book];
}

/** The book through the Filters sheet (quick picks, categories, per-serving numbers); Pick your meals hides the Meal group, the tab sets it. */
export function filterBook(book: readonly BookRecipe[], filters: RecipeFilters): BookRecipe[] {
  const rows = book.map((r) => ({
    r,
    categories: r.categories,
    perServing: { kcal: r.kcal, protein: r.protein, carbs: r.carbs, fat: r.fat },
    prepMinutes: r.prepMinutes,
    cookMinutes: r.cookMinutes,
  }));
  return filterRecipes(rows, filters).map((x) => x.r);
}

/** min is the smallest amount a pick may hold (a saved or typed 0.25 stays); the − and + buttons move by the shared half step. */
export const PICK_LIMITS = { min: 0.25, max: 20, perMeal: 5 } as const;
export type Pick = { recipeId: string; servings: number };
/** The picks per pick item (plan item id). */
export type PickState = Record<string, Pick[]>;

const clampServings = (n: number) => Math.min(PICK_LIMITS.max, Math.max(PICK_LIMITS.min, Math.round(n * 100) / 100));

/** Pick a recipe (1 serving) or take it off; unchanged at 5 picks. */
export function togglePick(state: PickState, itemId: string, recipeId: string): PickState {
  const list = state[itemId] ?? [];
  if (list.some((p) => p.recipeId === recipeId)) {
    const rest = list.filter((p) => p.recipeId !== recipeId);
    const next = { ...state };
    if (rest.length > 0) next[itemId] = rest;
    else delete next[itemId];
    return next;
  }
  if (list.length >= PICK_LIMITS.perMeal) return state;
  return { ...state, [itemId]: [...list, { recipeId, servings: 1 }] };
}

export function setServings(state: PickState, itemId: string, recipeId: string, servings: number): PickState {
  const list = state[itemId];
  if (!list || !Number.isFinite(servings)) return state;
  return { ...state, [itemId]: list.map((p) => (p.recipeId === recipeId ? { ...p, servings: clampServings(servings) } : p)) };
}

/** One tap of − or +: the shared half step (1.75 goes to 2 or 1.5; stops at a half; − never raises a smaller pick), up to 20. */
export const stepServings = (current: number, dir: 1 | -1): number => clampServings(stepAmount(current, dir));

export function scaled(r: PlanMacros, servings: number): PlanMacros {
  return sumMacros([{ kcal: r.kcal * servings, protein: r.protein * servings, carbs: r.carbs * servings, fat: r.fat * servings }]);
}

export type MacroKey = keyof PlanMacros;
export const MACRO_KEYS: readonly MacroKey[] = ['kcal', 'protein', 'carbs', 'fat'];
export const MACRO_LABEL: Record<MacroKey, string> = { kcal: 'kcal', protein: 'Protein', carbs: 'Carbs', fat: 'Fat' };
export const macroText = (key: MacroKey, v: number): string => (key === 'kcal' ? `${Math.round(v).toLocaleString('en-US')}` : `${Math.round(v)} g`);

/** The pick slots of a day: the "pick" item of each slot. */
export function pickItems(day: PlanDay): MobilePlanItem[] {
  return day.slots.flatMap((s) => (s.items as MobilePlanItem[]).filter((i) => i.kind === 'pick').slice(0, 1));
}

export type MealReview = {
  item: MobilePlanItem;
  slot: MealPlanSlot;
  picks: { recipe: BookRecipe; servings: number; macros: PlanMacros }[];
  total: PlanMacros | null;
};
/** goal and fit are null without a day goal: only the client's own numbers are shown. */
export type DayRow = { key: MacroKey; goal: number | null; mine: number; fit: Fit | null; goalPct: number; minePct: number };
export type Review = { meals: MealReview[]; rows: DayRow[]; any: boolean; left: DayLeft | null };

/** The client's day targets in the shape the limit maths reads. */
export function dayGoal(t: MacroTargets | null): DayLeftGoal | null {
  return t ? { kcal: t.calories, protein: t.protein, carbs: t.carbs, fat: t.fat } : null;
}

function pickedMeals(day: PlanDay, book: readonly BookRecipe[], state: PickState): MealReview[] {
  return pickItems(day).map((item): MealReview => {
    const picks = (state[item.id] ?? []).flatMap((p) => {
      const recipe = book.find((r) => r.recipeId === p.recipeId);
      return recipe ? [{ recipe, servings: p.servings, macros: scaled(recipe, p.servings) }] : [];
    });
    return { item, slot: item.slot, picks, total: picks.length > 0 ? sumMacros(picks.map((p) => p.macros)) : null };
  });
}

/** The planned meals of a day, recipe-book slots left out (a budget on an older plan counts for nothing). */
const fixedItems = (day: PlanDay) => day.slots.map((s) => ({ slot: s.slot, items: countedItems(s.items.filter((i) => (i as MobilePlanItem).kind !== 'pick')) }));

const andList = (parts: string[]): string => (parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : (parts[0] ?? ''));

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

/** The day's name on the "left today" card (drawing v4): "Today", or the weekday when picking for another day. */
export function pickDayLabel(day: IsoDate, today: IsoDate): string {
  return day === today ? 'Today' : (WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()] ?? day);
}

/** The same day inside an alert sentence. */
export const dayWhen = (label: string): string => (label === 'Today' ? 'today' : `on ${label}`);

/**
 * The "left today" card of Pick your meals: day goal minus planned meals minus picks, with the line above the number
 * ("Today · goal 1,718 · breakfast and lunch 826", or "· with your picks"). Null without a day goal.
 */
export function pickLeft(day: PlanDay, book: readonly BookRecipe[], state: PickState, goal: DayLeftGoal | null, dayLabel: string): { line: string; left: DayLeft } | null {
  const fixed = fixedItems(day).filter((s) => s.items.length > 0);
  const planned = sumMacros(fixed.flatMap((s) => s.items));
  const picks = pickedMeals(day, book, state).flatMap((m) => m.picks.map((p) => p.macros));
  const left = dayLeft(goal, planned, sumMacros(picks));
  if (!left || goal?.kcal == null) return null;
  const rest = picks.length > 0 ? 'with your picks' : fixed.length > 0 ? `${andList(fixed.map((s) => s.slot.toLowerCase()))} ${macroText('kcal', planned.kcal)}` : null;
  return { line: [dayLabel, `goal ${macroText('kcal', goal.kcal)}`, rest].filter(Boolean).join(' · '), left };
}

/** "Review your picks": the day (planned meals + your picks) against the day goal, then what was picked for each meal. */
export function reviewPicks(day: PlanDay, book: readonly BookRecipe[], state: PickState, goal: DayLeftGoal | null): Review {
  const meals = pickedMeals(day, book, state);
  const allPicks = meals.flatMap((m) => m.picks.map((p) => p.macros));
  const planned = sumMacros(fixedItems(day).flatMap((s) => s.items));
  const mine = sumMacros([...fixedItems(day).flatMap((s) => s.items), ...allPicks]);
  // The same maths as Pick your meals: what it calls over is over here too, never a tick.
  const left = dayLeft(goal, planned, sumMacros(allPicks));
  const rows = MACRO_KEYS.map((key): DayRow => {
    const g = goal?.[key] ?? null;
    const target = g !== null && g > 0 ? g : null;
    const top = Math.max(target ?? 0, mine[key], 1);
    return { key, goal: target, mine: mine[key], fit: target === null ? null : left?.over.some((i) => i.key === key) ? { kind: 'over', pct: Math.max(1, Math.ceil(((mine[key] - target) / target) * 100 - 1e-9)) } : fitCheck(mine[key], target), goalPct: Math.round(((target ?? 0) / top) * 100), minePct: Math.round((mine[key] / top) * 100) };
  });
  return { meals, rows, any: allPicks.length > 0, left };
}

export type PickCall = { itemId: string; slot: MealPlanSlot; picks: { recipe_id: string; servings: number }[] };
/** One call per pick slot with at least one pick (the others stay as they are). */
export function pickCalls(day: PlanDay, state: PickState): PickCall[] {
  return pickItems(day).flatMap((i) => {
    const list = state[i.id] ?? [];
    return list.length > 0 ? [{ itemId: i.id, slot: i.slot, picks: list.map((p) => ({ recipe_id: p.recipeId, servings: p.servings })) }] : [];
  });
}

/** A stored pick as a line: "Salmon, potatoes · 2 servings" (the recipe's name when the book has it). */
export function pickLines(choice: PlanChoice, book: readonly BookRecipe[]): { name: string; servings: number; text: string }[] {
  return choice.picks.map((p) => {
    const name = book.find((r) => r.recipeId === p.recipeId)?.name ?? 'Recipe';
    return { name, servings: p.servings, text: `${name} · ${trimNum(p.servings)} ${p.servings === 1 ? 'serving' : 'servings'}` };
  });
}

// ---- errors -----------------------------------------------------------------------------------------------------------

/** A short message for a failed plan call: offline, rate limit, not in the plan, or anything else. */
export function planErrorText(code: string | null, offline: boolean): string {
  if (offline) return 'No signal. Try again when you are back online.';
  if (code === 'PT429') return 'Too many changes. Try again in a minute.';
  if (code === '42501') return 'That meal is no longer in your plan. Pull down to refresh.';
  if (code === '22023') return 'That is not possible for this day. Pull down to refresh.';
  return "Couldn't save. Please try again.";
}

export type AddMealKind = 'search' | 'scan' | 'manual' | 'recipes';

/** Where each "Add a meal" icon on the Food tab goes. Type calories and macros opens the Add sheet already on that step. */
export function addMealRoute(kind: AddMealKind, day: string): { pathname: '/food/search' | '/food/scan' | '/food/add' | '/recipes'; params: Record<string, string> } {
  if (kind === 'search') return { pathname: '/food/search', params: { day } };
  if (kind === 'scan') return { pathname: '/food/scan', params: { day } };
  if (kind === 'recipes') return { pathname: '/recipes', params: { day } };
  return { pathname: '/food/add', params: { day, start: kind } };
}
