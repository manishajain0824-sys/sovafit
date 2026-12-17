import type { Metadata } from 'next';
import { requireCoach } from '@/lib/auth';
import { RecipeEditor } from '../recipe-editor';

export const metadata: Metadata = { title: 'New recipe · Nutrition' };

export default async function NewRecipePage() {
  const { workspaceId } = await requireCoach();
  // The id is made here, so a retried save (or a double tap) is the same recipe, and the photo's file names can use it.
  return <RecipeEditor workspaceId={workspaceId} recipeId={crypto.randomUUID()} isNew initial={null} clients={[]} sharedAt={{}} />;
}
