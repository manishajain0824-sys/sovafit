import type { Metadata } from 'next';
import { requireCoach } from '@/lib/auth';
import { listMealPlans } from '@/lib/meal-plans';
import { CreateLink, ListRow, PageHeader, RowList } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { NotificationBell } from '@/app/(coach)/notifications/bell';
import { NutritionTabs } from '../../nutrition-tabs';
import styles from '../../nutrition.module.css';

export const metadata: Metadata = { title: 'Meal plans · Nutrition' };

export default async function MealPlansPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { workspaceId } = await requireCoach();
  const sp = await searchParams;
  const assign = typeof sp.assign === 'string' && /^[0-9a-f-]{36}$/i.test(sp.assign) ? sp.assign : null;
  const plans = await listMealPlans(workspaceId);
  return (
    <div className={cx(styles.page, styles.plansPage)}>
      <div className={styles.inner}>
        <PageHeader
          title="Nutrition"
          action={<><NotificationBell placement="phone" /><CreateLink href="/nutrition/plans/new" thing="meal plan" /></>}
        />
        <NutritionTabs current="plans" />
        {/* Under the bar, not under the title: the bar stays at the same height on both tabs. */}
        <p className={styles.hint}>Build a plan once. Assign it to the clients you pick.</p>
        {assign ? <p className={styles.empty}>Pick the plan to assign.</p> : null}
        {plans.length === 0 ? (
          <p className={styles.empty} data-testid="meal-plans-empty">No meal plans yet. Build one and assign it to your clients.</p>
        ) : (
          <RowList aria-label="Meal plans">
            {plans.map((p) => (
              <ListRow
                key={p.id}
                href={`/nutrition/plans/${p.id}${assign ? `?assign=${assign}` : ''}`}
                title={p.name}
                meta={`${p.cycleWeeks === 1 ? '1 week' : `${p.cycleWeeks} weeks`} · ${p.clients === 0 ? 'Not assigned' : p.clients === 1 ? '1 client' : `${p.clients} clients`}`}
              />
            ))}
          </RowList>
        )}
      </div>
    </div>
  );
}
