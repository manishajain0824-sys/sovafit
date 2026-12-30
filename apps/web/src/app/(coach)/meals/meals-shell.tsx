import type { ReactNode } from 'react';
import { PageHeader } from '@/components/ui';
import { NotificationBell } from '@/app/(coach)/notifications/bell';
import styles from './meals.module.css';
import { NutritionTabs } from '../nutrition/nutrition-tabs';

type SearchParams = Record<string, string | string[] | undefined>;
/** The recipe list's search text from the address (?q=), trimmed to a sane length. */
export function queryFrom(sp: SearchParams): string {
  const v = Array.isArray(sp.q) ? sp.q[0] : sp.q;
  return (v ?? '').slice(0, 100);
}

/**
 * The frame of a quick recipe's pages (a coach Meal, its form, a new one). The list they come from is the one recipe
 * list under Nutrition. On a narrow page (phone, iPad portrait) the panel fills the screen with its own "‹ Recipes"; the
 * Nutrition title and tabs show when there is room. The panel has the page's h1.
 */
export function MealsShell({ children }: { children: ReactNode }) {
  return (
    <div className={styles.page}>
      <div className={styles.inner}>
        <div className={styles.header}>
          <PageHeader title="Nutrition" titleAs="p" action={<NotificationBell placement="phone" />} />
          <NutritionTabs current="recipes" />
        </div>
        {children}
      </div>
    </div>
  );
}
