import type { Metadata } from 'next';
import { requireCoach } from '@/lib/auth';
import { PageHeader } from '@/components/ui';
import { NotificationBell } from '@/app/(coach)/notifications/bell';
import { NutritionTabs } from '../nutrition-tabs';
import styles from '../nutrition.module.css';

export const metadata: Metadata = { title: 'Meal plans · Nutrition' };

/** Meal plans arrive with N4; until then this tab only says so. */
export default async function MealPlansPage() {
  await requireCoach();
  return (
    <div className={styles.page}>
      <div className={styles.inner}>
        <PageHeader title="Nutrition" action={<NotificationBell placement="phone" />} />
        <NutritionTabs current="plans" />
        <p className={styles.empty} data-testid="meal-plans-empty">
          Meal plans are coming soon. You will build a plan once and assign it to your clients.
        </p>
      </div>
    </div>
  );
}
