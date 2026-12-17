import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { requireCoach } from '@/lib/auth';
import { getRecipe } from '@/lib/recipes';
import { RecipeView } from '../recipe-view';

export const metadata: Metadata = { title: 'Recipe · Nutrition' };

export default async function RecipePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { workspaceId } = await requireCoach();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const recipe = await getRecipe(workspaceId, id);
  if (!recipe) notFound();
  return <RecipeView key={recipe.updatedAt} recipe={recipe} openShare={sp.share === '1'} />;
}
