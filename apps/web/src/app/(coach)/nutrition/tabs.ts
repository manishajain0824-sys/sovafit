/** The Nutrition page's tabs (N2 PR6). Meals is the existing /meals page; Recipes and Meal plans live under /nutrition. */
export type NutritionTab = 'meals' | 'recipes' | 'plans';

export const NUTRITION_TABS: ReadonlyArray<{ id: NutritionTab; label: string; href: string }> = [
  { id: 'meals', label: 'Meals', href: '/meals' },
  { id: 'recipes', label: 'Recipes', href: '/nutrition/recipes' },
  { id: 'plans', label: 'Meal plans', href: '/nutrition/plans' },
];

/** Which tab a path belongs to (recipe pages included); null outside Nutrition. */
export function nutritionTabFor(pathname: string): NutritionTab | null {
  const hit = NUTRITION_TABS.find((t) => pathname === t.href || pathname.startsWith(`${t.href}/`));
  return hit?.id ?? null;
}
