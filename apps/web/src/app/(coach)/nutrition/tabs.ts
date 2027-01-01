/** The Nutrition page's tabs. Quick recipes (coach Meals) keep their pages under /meals and belong to Recipes. */
export type NutritionTab = 'recipes' | 'plans';

export const NUTRITION_TABS: ReadonlyArray<{ id: NutritionTab; label: string; href: string }> = [
  { id: 'recipes', label: 'Recipes', href: '/nutrition/recipes' },
  { id: 'plans', label: 'Meal plans', href: '/nutrition/plans' },
];

/** Which tab a path belongs to (recipe pages included); null outside Nutrition. */
export function nutritionTabFor(pathname: string): NutritionTab | null {
  const under = (base: string) => pathname === base || pathname.startsWith(`${base}/`);
  if (under('/meals')) return 'recipes';
  const hit = NUTRITION_TABS.find((t) => under(t.href));
  return hit?.id ?? null;
}
