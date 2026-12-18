import { redirect } from 'next/navigation';
import { requireCoach } from '@/lib/auth';

/** Nutrition opens on its first tab: Meals (today's /meals page). */
export default async function NutritionPage() {
  await requireCoach();
  redirect('/meals');
}
