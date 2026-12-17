import type { Metadata } from 'next';
import { requireCoach } from '@/lib/auth';
import { listRecipes } from '@/lib/recipes';
import { CreateLink, PageHeader } from '@/components/ui';
import { NotificationBell } from '@/app/(coach)/notifications/bell';
import { NutritionTabs } from '../nutrition-tabs';
import styles from '../nutrition.module.css';
import { RecipeList } from './recipe-list';

export const metadata: Metadata = { title: 'Recipes · Nutrition' };

export default async function RecipesPage() {
  const { workspaceId } = await requireCoach();
  const recipes = await listRecipes(workspaceId);
  return (
    <div className={styles.page}>
      <div className={styles.inner}>
        <PageHeader
          title="Nutrition"
          subtitle="Build a recipe once. Share it with the clients you pick."
          action={<><NotificationBell placement="phone" /><CreateLink href="/nutrition/recipes/new" thing="recipe" /></>}
        />
        <NutritionTabs current="recipes" />
        <RecipeList recipes={recipes} />
      </div>
    </div>
  );
}
