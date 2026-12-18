import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { requireCoach } from '@/lib/auth';
import { getRecipe } from '@/lib/recipes';
import { RecipeEditor } from '../../recipe-editor';

export const metadata: Metadata = { title: 'Edit recipe · Nutrition' };

export default async function RecipePage({ params }: { params: Promise<{ id: string }> }) {
  const { workspaceId } = await requireCoach();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const recipe = await getRecipe(workspaceId, id);
  if (!recipe) notFound();
  return <RecipeEditor key={recipe.updatedAt} workspaceId={workspaceId} recipeId={recipe.id} isNew={false} initial={recipe} clients={recipe.clients} sharedAt={recipe.sharedAt} />;
}
