// Food notes (nutrition screen 4, plan docs/superpowers/plans/2026-12-20-food-notes.md): the client's diet, foods they
// can't eat or would leave out, proteins and meals they enjoy, and the weeknight cooking time. The allowed keys and the
// own-item limits are mirrored in the client_food_notes CHECKs and private.food_note_own_ok
// (supabase/migrations/20261221400000_client_food_notes.sql): adding a key needs a migration that extends both lists.
// The coach reads these and decides; nothing here ever changes a plan.

export const FOOD_NOTE_DIET = ['vegetarian', 'vegan', 'jain', 'halal'] as const;
export const FOOD_NOTE_CANNOT_EAT = ['peanuts', 'tree_nuts', 'fish', 'shellfish', 'soy', 'eggs', 'dairy', 'gluten', 'sesame', 'pork', 'beef', 'lamb', 'chicken'] as const;
export const FOOD_NOTE_LEAVE_OUT = ['mushrooms', 'onion_garlic', 'spicy', 'olives'] as const;
export const FOOD_NOTE_PROTEINS = ['chicken', 'eggs', 'fish', 'beef', 'tofu', 'beans_lentils', 'yogurt_cheese', 'nuts_seeds'] as const;
export const FOOD_NOTE_MEALS = ['rice_dishes', 'noodles_pasta', 'wraps_sandwiches', 'salads', 'soups_stews', 'stir_fries', 'grills_roasts', 'smoothies'] as const;
/** 45 means "45 min +". */
export const WEEKNIGHT_MINUTES = [15, 30, 45] as const;
/** The client's own items per row: at most 5, each 1-40 characters (food_note_own_ok). */
export const FOOD_NOTE_OWN_MAX = 5;
export const FOOD_NOTE_OWN_LENGTH = 40;

export type FoodNoteDiet = (typeof FOOD_NOTE_DIET)[number];
export type FoodNoteCannotEat = (typeof FOOD_NOTE_CANNOT_EAT)[number];
export type FoodNoteLeaveOut = (typeof FOOD_NOTE_LEAVE_OUT)[number];
export type FoodNoteProtein = (typeof FOOD_NOTE_PROTEINS)[number];
export type FoodNoteMeal = (typeof FOOD_NOTE_MEALS)[number];
export type WeeknightMinutes = (typeof WEEKNIGHT_MINUTES)[number];

export type FoodNotes = {
  diet: FoodNoteDiet[];
  dietOwn: string[];
  cannotEat: FoodNoteCannotEat[];
  cannotEatOwn: string[];
  leaveOut: FoodNoteLeaveOut[];
  leaveOutOwn: string[];
  likeProteins: FoodNoteProtein[];
  likeMeals: FoodNoteMeal[];
  weeknightMinutes: WeeknightMinutes | null;
};

/** The rows of fixed chips, and the three that also take the client's own words. */
export type FoodNoteChipRow = 'diet' | 'cannotEat' | 'leaveOut' | 'likeProteins' | 'likeMeals';
export type FoodNoteOwnRow = 'diet' | 'cannotEat' | 'leaveOut';
type KeyOf<R extends FoodNoteChipRow> = FoodNotes[R][number];

export const FOOD_NOTE_KEYS: { [R in FoodNoteChipRow]: readonly KeyOf<R>[] } = {
  diet: FOOD_NOTE_DIET,
  cannotEat: FOOD_NOTE_CANNOT_EAT,
  leaveOut: FOOD_NOTE_LEAVE_OUT,
  likeProteins: FOOD_NOTE_PROTEINS,
  likeMeals: FOOD_NOTE_MEALS,
};

export const FOOD_NOTE_LABELS: { [R in FoodNoteChipRow]: Record<KeyOf<R>, string> } = {
  diet: { vegetarian: 'Vegetarian', vegan: 'Vegan', jain: 'Jain', halal: 'Halal' },
  cannotEat: {
    peanuts: 'Peanuts',
    tree_nuts: 'Tree nuts',
    fish: 'Fish',
    shellfish: 'Shellfish',
    soy: 'Soy',
    eggs: 'Eggs',
    dairy: 'Dairy',
    gluten: 'Gluten',
    sesame: 'Sesame',
    pork: 'Pork',
    beef: 'Beef',
    lamb: 'Lamb',
    chicken: 'Chicken',
  },
  leaveOut: { mushrooms: 'Mushrooms', onion_garlic: 'Onion and garlic', spicy: 'Spicy food', olives: 'Olives' },
  likeProteins: {
    chicken: 'Chicken',
    eggs: 'Eggs',
    fish: 'Fish',
    beef: 'Beef',
    tofu: 'Tofu',
    beans_lentils: 'Beans and lentils',
    yogurt_cheese: 'Yogurt and cheese',
    nuts_seeds: 'Nuts and seeds',
  },
  likeMeals: {
    rice_dishes: 'Rice dishes',
    noodles_pasta: 'Noodles and pasta',
    wraps_sandwiches: 'Wraps and sandwiches',
    salads: 'Salads',
    soups_stews: 'Soups and stews',
    stir_fries: 'Stir-fries',
    grills_roasts: 'Grills and roasts',
    smoothies: 'Smoothies',
  },
};

export const WEEKNIGHT_MINUTES_LABELS: Record<WeeknightMinutes, string> = { 15: '15 min', 30: '30 min', 45: '45 min +' };

export const EMPTY_FOOD_NOTES: FoodNotes = {
  diet: [],
  dietOwn: [],
  cannotEat: [],
  cannotEatOwn: [],
  leaveOut: [],
  leaveOutOwn: [],
  likeProteins: [],
  likeMeals: [],
  weeknightMinutes: null,
};

const OWN_FIELD: Record<FoodNoteOwnRow, 'dietOwn' | 'cannotEatOwn' | 'leaveOutOwn'> = { diet: 'dietOwn', cannotEat: 'cannotEatOwn', leaveOut: 'leaveOutOwn' };

/** Diets rule out these proteins (halal rules out none of the enjoy chips). */
const DIET_RULES_OUT: Record<FoodNoteDiet, readonly FoodNoteProtein[]> = {
  vegetarian: ['chicken', 'fish', 'beef'],
  vegan: ['chicken', 'eggs', 'fish', 'beef', 'yogurt_cheese'],
  jain: ['chicken', 'eggs', 'fish', 'beef'],
  halal: [],
};
/** A can't-eat chip rules out these proteins (pork, lamb, shellfish and gluten have no matching enjoy chip). */
const CANNOT_EAT_RULES_OUT: Partial<Record<FoodNoteCannotEat, readonly FoodNoteProtein[]>> = {
  fish: ['fish'],
  eggs: ['eggs'],
  soy: ['tofu'],
  dairy: ['yogurt_cheese'],
  peanuts: ['nuts_seeds'],
  tree_nuts: ['nuts_seeds'],
  sesame: ['nuts_seeds'],
  chicken: ['chicken'],
  beef: ['beef'],
};

const isKey = <R extends FoodNoteChipRow>(row: R, k: unknown): k is KeyOf<R> => (FOOD_NOTE_KEYS[row] as readonly unknown[]).includes(k);
const inOrder = <R extends FoodNoteChipRow>(row: R, keys: readonly unknown[]): KeyOf<R>[] => FOOD_NOTE_KEYS[row].filter((k) => keys.includes(k));

// Control characters are refused by the database; they are never typed on purpose, so they are dropped.
// eslint-disable-next-line no-control-regex -- matching control characters is the point
const CONTROL = /[\u0000-\u001F\u007F-\u009F]/g;
const cleanOwn = (s: string): string => s.replace(CONTROL, '').trim();

/** The chip a typed item names in its row ("peanuts" -> peanuts), or null. */
function chipNamed<R extends FoodNoteOwnRow>(row: R, typed: string): KeyOf<R> | null {
  const t = typed.toLowerCase();
  const labels = FOOD_NOTE_LABELS[row] as Record<string, string>;
  const hit = FOOD_NOTE_KEYS[row].find((k) => labels[k]!.toLowerCase() === t || k.replace(/_/g, ' ') === t);
  return (hit) ?? null;
}

/** A saved row (any shape) as FoodNotes; unknown keys and an unknown time are dropped. */
export function foodNotesFromRow(
  row: {
    diet?: readonly string[] | null;
    diet_own?: readonly string[] | null;
    cannot_eat?: readonly string[] | null;
    cannot_eat_own?: readonly string[] | null;
    leave_out?: readonly string[] | null;
    leave_out_own?: readonly string[] | null;
    like_proteins?: readonly string[] | null;
    like_meals?: readonly string[] | null;
    weeknight_minutes?: number | null;
  } | null,
): FoodNotes {
  if (!row) return EMPTY_FOOD_NOTES;
  const m = row.weeknight_minutes;
  return {
    diet: inOrder('diet', row.diet ?? []),
    dietOwn: [...(row.diet_own ?? [])],
    cannotEat: inOrder('cannotEat', row.cannot_eat ?? []),
    cannotEatOwn: [...(row.cannot_eat_own ?? [])],
    leaveOut: inOrder('leaveOut', row.leave_out ?? []),
    leaveOutOwn: [...(row.leave_out_own ?? [])],
    likeProteins: inOrder('likeProteins', row.like_proteins ?? []),
    likeMeals: inOrder('likeMeals', row.like_meals ?? []),
    weeknightMinutes: (WEEKNIGHT_MINUTES as readonly number[]).includes(m ?? -1) ? (m as WeeknightMinutes) : null,
  };
}

/**
 * Exactly what the database accepts: keys known, unique and in screen order; own items cleaned, trimmed, cut to 40
 * characters, the first spelling of a repeat kept (case-insensitive), at most 5; a typed item that names a chip in its
 * row becomes that chip ("meat" stays typed: there is no Meat chip).
 */
export function normaliseFoodNotes(n: FoodNotes): FoodNotes {
  const out: FoodNotes = {
    ...n,
    diet: inOrder('diet', n.diet),
    cannotEat: inOrder('cannotEat', n.cannotEat),
    leaveOut: inOrder('leaveOut', n.leaveOut),
    likeProteins: inOrder('likeProteins', n.likeProteins),
    likeMeals: inOrder('likeMeals', n.likeMeals),
  };
  for (const row of ['diet', 'cannotEat', 'leaveOut'] as const) {
    const own: string[] = [];
    const chips: unknown[] = [...out[row]];
    for (const raw of n[OWN_FIELD[row]]) {
      const item = [...cleanOwn(raw)].slice(0, FOOD_NOTE_OWN_LENGTH).join('').trim();
      if (!item) continue;
      const chip = chipNamed(row, item);
      if (chip) chips.push(chip);
      else if (!own.some((o) => o.toLowerCase() === item.toLowerCase())) own.push(item);
    }
    (out as Record<string, unknown>)[row] = inOrder(row, chips);
    out[OWN_FIELD[row]] = own.slice(0, FOOD_NOTE_OWN_MAX);
  }
  return out;
}

export type FoodNoteConflict = { protein: FoodNoteProtein; row: 'diet' | 'cannotEat'; key: FoodNoteDiet | FoodNoteCannotEat };

/** Enjoy chips that clash with a picked diet or can't-eat chip, in protein order; the first reason wins (diet first). */
export function foodNoteConflicts(n: FoodNotes): FoodNoteConflict[] {
  const reasons: FoodNoteConflict[] = [];
  for (const d of n.diet) for (const p of DIET_RULES_OUT[d]) reasons.push({ protein: p, row: 'diet', key: d });
  for (const c of n.cannotEat) for (const p of CANNOT_EAT_RULES_OUT[c] ?? []) reasons.push({ protein: p, row: 'cannotEat', key: c });
  return FOOD_NOTE_PROTEINS.flatMap((p) => reasons.find((r) => r.protein === p) ?? []);
}

/** The turned-off enjoy chips with their one-line reason ("Not with Vegan", "Not with Soy"). */
export function blockedEnjoyChips(n: FoodNotes): Map<FoodNoteProtein, string> {
  return new Map(
    foodNoteConflicts(n).map((c) => [
      c.protein,
      `Not with ${c.row === 'diet' ? FOOD_NOTE_LABELS.diet[c.key as FoodNoteDiet] : FOOD_NOTE_LABELS.cannotEat[c.key as FoodNoteCannotEat]}`,
    ]),
  );
}

/** Drops picked enjoy chips that now clash. */
function withoutClashes(n: FoodNotes): FoodNotes {
  const blocked = new Set(foodNoteConflicts(n).map((c) => c.protein));
  return blocked.size === 0 ? n : { ...n, likeProteins: n.likeProteins.filter((p) => !blocked.has(p)) };
}

/**
 * Taps a chip (or picks the time). Picking a diet or can't-eat chip turns off the enjoy chips it rules out; a
 * turned-off enjoy chip can't be picked (the same notes come back).
 */
export function toggleFoodNoteChip(n: FoodNotes, row: 'weeknightMinutes', key: WeeknightMinutes): FoodNotes;
export function toggleFoodNoteChip<R extends FoodNoteChipRow>(n: FoodNotes, row: R, key: KeyOf<R>): FoodNotes;
export function toggleFoodNoteChip(n: FoodNotes, row: FoodNoteChipRow | 'weeknightMinutes', key: string | number): FoodNotes {
  if (row === 'weeknightMinutes') return { ...n, weeknightMinutes: key as WeeknightMinutes };
  if (!isKey(row, key)) return n;
  const picked = (n[row] as readonly string[]).includes(key);
  if (!picked && row === 'likeProteins' && foodNoteConflicts(n).some((c) => c.protein === key)) return n;
  const next = picked ? (n[row] as readonly string[]).filter((k) => k !== key) : [...n[row], key];
  return withoutClashes({ ...n, [row]: inOrder(row, next) });
}

export type FoodNoteOwnError = 'blank' | 'too_long' | 'duplicate' | 'full';

/** Adds a typed item to a row ("+ Other" / "+ Add your own"). A chip's name picks that chip instead. */
export function addFoodNoteOwn(n: FoodNotes, row: FoodNoteOwnRow, typed: string): { notes: FoodNotes; error: FoodNoteOwnError | null } {
  const item = cleanOwn(typed);
  if (!item) return { notes: n, error: 'blank' };
  if ([...item].length > FOOD_NOTE_OWN_LENGTH) return { notes: n, error: 'too_long' };
  const chip = chipNamed(row, item);
  if (chip) {
    const already = (n[row] as readonly string[]).includes(chip);
    return { notes: already ? n : toggleFoodNoteChip(n, row, chip), error: null };
  }
  const own = n[OWN_FIELD[row]];
  if (own.some((o) => o.toLowerCase() === item.toLowerCase())) return { notes: n, error: 'duplicate' };
  if (own.length >= FOOD_NOTE_OWN_MAX) return { notes: n, error: 'full' };
  return { notes: { ...n, [OWN_FIELD[row]]: [...own, item] }, error: null };
}

/** Removes a typed item (tapping an own chip). */
export function removeFoodNoteOwn(n: FoodNotes, row: FoodNoteOwnRow, item: string): FoodNotes {
  return { ...n, [OWN_FIELD[row]]: n[OWN_FIELD[row]].filter((o) => o !== item) };
}

/** Nothing picked, typed or timed (saving this deletes the row). */
export function isFoodNotesEmpty(n: FoodNotes): boolean {
  return n.weeknightMinutes === null && (['diet', 'dietOwn', 'cannotEat', 'cannotEatOwn', 'leaveOut', 'leaveOutOwn', 'likeProteins', 'likeMeals'] as const).every((k) => n[k].length === 0);
}

const sameSet = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x) => b.includes(x));

/** Whether the edited notes differ from the saved ones (order does not count). */
export function foodNotesDirty(saved: FoodNotes, edited: FoodNotes): boolean {
  if (saved.weeknightMinutes !== edited.weeknightMinutes) return true;
  return (['diet', 'dietOwn', 'cannotEat', 'cannotEatOwn', 'leaveOut', 'leaveOutOwn', 'likeProteins', 'likeMeals'] as const).some((k) => !sameSet(saved[k], edited[k]));
}

/** The save_my_food_notes arguments (normalised first). No time is null: not answered. */
export function foodNotesRpcArgs(workspaceId: string, n: FoodNotes) {
  const v = normaliseFoodNotes(n);
  return {
    p_workspace_id: workspaceId,
    p_diet: v.diet,
    p_diet_own: v.dietOwn,
    p_cannot_eat: v.cannotEat,
    p_cannot_eat_own: v.cannotEatOwn,
    p_leave_out: v.leaveOut,
    p_leave_out_own: v.leaveOutOwn,
    p_like_proteins: v.likeProteins,
    p_like_meals: v.likeMeals,
    p_weeknight_minutes: v.weeknightMinutes,
  };
}
