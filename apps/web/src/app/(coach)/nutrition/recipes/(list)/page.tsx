import type { Metadata } from 'next';
import { requireCoach } from '@/lib/auth';
import { listLibrary } from '@/lib/recipe-library';
import { ButtonLink, PageHeader } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { NotificationBell } from '@/app/(coach)/notifications/bell';
import { NutritionTabs } from '../../nutrition-tabs';
import styles from '../../nutrition.module.css';
import { RecipeList } from '../recipe-list';

export const metadata: Metadata = { title: 'Recipes · Nutrition' };

export default async function RecipesPage() {
  const { workspaceId } = await requireCoach();
  const { items, clients } = await listLibrary(workspaceId);
  return (
    <div className={cx(styles.page, styles.listPage)}>
      <div className={styles.inner}>
        <PageHeader title="Nutrition" action={<><NotificationBell placement="phone" /><ButtonLink href="/nutrition/recipes/new" variant="create" aria-label="New recipe">+ New</ButtonLink></>} />
        <NutritionTabs current="recipes" />
        <RecipeList items={items} clients={clients} />
      </div>
    </div>
  );
}
