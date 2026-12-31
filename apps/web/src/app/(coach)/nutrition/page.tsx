import { redirect } from 'next/navigation';
import { requireCoach } from '@/lib/auth';

/** Nutrition opens on its first tab: Recipes. */
export default async function NutritionPage() {
  await requireCoach();
  redirect('/nutrition/recipes');
}
