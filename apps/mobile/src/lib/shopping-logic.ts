// Shopping list (screen 6): turns the meal plan's week into the shared ShoppingMeal days, and the merged plan lines plus
// the client's saved rows (ticks and own items) into what the screen shows. Summing and amounts live in packages/shared.
import { addDays, countedItems, formatShoppingAmount, shoppingFromText, type IsoDate, type ShoppingLine, type ShoppingMeal } from '@caltracker/shared';
import { dayOf, type MobilePlanItem, type PlanData } from './meal-plan-logic';

/** A shopping_list_items row as read. */
export type ShoppingItemRow = { id: string; list_id: string; source: 'own' | 'plan'; name: string; amount: string | null; plan_key: string | null; checked: boolean; created_at: string };
/** A shopping_lists row as read. */
export type ShoppingListRow = { id: string; kind: 'plan' | 'own'; name: string | null; week_start: string | null; created_at: string };
/** A recipe-book entry: enough to find the version a pick points at. */
export type BookRef = { recipeId: string; versionId: string; name: string };

/** Grams from a weight serving ("g", "100 g") times its quantity; null for any other serving ("medium", "cup"). */
function servingGrams(i: MobilePlanItem): number | null {
  const m = /^(\d+(?:\.\d+)?)?\s*(g|ml)$/i.exec((i.servingLabel ?? '').trim());
  if (!m || i.quantity == null || i.quantity <= 0) return null;
  return i.quantity * (m[1] ? Number(m[1]) : 1);
}

/**
 * A plan or swapped-in item as a shopping meal. Swapped-in meals keep no grams (n4: the client's choice stores the
 * serving and quantity only), so then a recipe counts `quantity` servings and a food its grams when its serving is a weight.
 */
function itemMeal(i: MobilePlanItem): ShoppingMeal {
  const s = i.shop;
  const grams = s?.grams ?? null;
  if (i.kind === 'food') return { kind: 'food', name: i.name, grams: grams ?? servingGrams(i) };
  if (i.kind === 'recipe') {
    const versionId = s?.recipeVersionId ?? i.recipeVersionId;
    return grams != null ? { kind: 'recipe', name: i.name, versionId, grams } : { kind: 'recipe', name: i.name, versionId, grams: null, servings: i.quantity != null && i.quantity > 0 ? i.quantity : 1 };
  }
  if (i.kind === 'coach_meal') return { kind: 'coach_meal', name: i.name, coachMealId: s?.coachMealId ?? null };
  return { kind: 'skip' };
}

/**
 * The counted meals of each day (Monday first) of the week from `monday`: the coach's day change wins (via `dayOf`),
 * then the client's swap or recipe-book pick, then the plan item. Only the first option of an "or" group counts.
 */
export function weekShoppingMeals(data: PlanData, monday: IsoDate, book: readonly BookRef[]): ShoppingMeal[][] {
  return Array.from({ length: 7 }, (_, n) => {
    const date = addDays(monday, n);
    const day = dayOf(data, date);
    if (!day.inPlan) return [];
    return day.slots.flatMap((s): ShoppingMeal[] => {
      const choice = data.choices.find((c) => c.day === date && c.slot === s.slot) ?? null;
      if (choice?.kind === 'swap' && choice.item) return [itemMeal(choice.item)];
      return countedItems(s.items).flatMap((i): ShoppingMeal[] => {
        const it = i as MobilePlanItem;
        if (it.kind !== 'pick') return [itemMeal(it)];
        if (choice?.kind !== 'pick') return [{ kind: 'skip' }];
        return choice.picks.map((p): ShoppingMeal => {
          const b = book.find((r) => r.recipeId === p.recipeId);
          return b ? { kind: 'recipe', name: b.name, versionId: b.versionId, servings: p.servings } : { kind: 'skip' };
        });
      });
    });
  });
}

/** What the week needs read: recipe versions (with their recipes' ingredients) and coach meals. */
export function shoppingSources(days: readonly (readonly ShoppingMeal[])[]): { versionIds: string[]; coachMealIds: string[] } {
  const versionIds = new Set<string>();
  const coachMealIds = new Set<string>();
  for (const m of days.flat()) {
    if (m.kind === 'recipe' && m.versionId) versionIds.add(m.versionId);
    if (m.kind === 'coach_meal' && m.coachMealId) coachMealIds.add(m.coachMealId);
  }
  return { versionIds: [...versionIds], coachMealIds: [...coachMealIds] };
}

/** One row on the screen. `itemId`: the saved row (own item, or a plan line's tick), null for a plan line never ticked. */
export type ShoppingRow = { key: string; name: string; sub: string; amount: string; checked: boolean; own: boolean; itemId: string | null; planKey: string | null };

/** Ticks wait for the save before: a second tap would update a placeholder row, and its undo could drop the saved tick. */
export function canToggleRow(row: Pick<ShoppingRow, 'itemId'>, saving: boolean): boolean {
  return !saving && !row.itemId?.startsWith('temp:');
}
export type ShoppingRows = { toBuy: ShoppingRow[]; have: ShoppingRow[]; total: number };

/** Own items first (oldest first), then plan lines by name; ticked rows move to Already have. */
export function shoppingRows(lines: readonly ShoppingLine[], items: readonly ShoppingItemRow[]): ShoppingRows {
  const ticks = new Map(items.filter((i) => i.source === 'plan' && i.plan_key).map((i) => [i.plan_key!, i]));
  const own = items
    .filter((i) => i.source === 'own')
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map((i): ShoppingRow => ({ key: `own:${i.id}`, name: i.name, sub: 'Added by you', amount: i.amount ?? '', checked: i.checked, own: true, itemId: i.id, planKey: null }));
  const plan = lines.map((l): ShoppingRow => {
    const t = ticks.get(l.key);
    return { key: `plan:${l.key}`, name: l.name, sub: shoppingFromText(l), amount: formatShoppingAmount(l.qty, l.unit), checked: t?.checked ?? false, own: false, itemId: t?.id ?? null, planKey: l.key };
  });
  const all = [...own, ...plan];
  return { toBuy: all.filter((r) => !r.checked), have: all.filter((r) => r.checked), total: all.length };
}
