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
 * list under Nutrition. The Nutrition title and tabs sit above the panel at every width, as on New recipe; the panel has
 * its own "‹ Recipes" and the page's h1. The header bell stays on wide pages only (narrow ones use the rail's).
 */
export function MealsShell({ children }: { children: ReactNode }) {
  return (
    <div className={styles.page}>
      <div className={styles.inner}>
        <div className={styles.header}>
          <PageHeader title="Nutrition" titleAs="p" action={<span className={styles.wideBell}><NotificationBell placement="phone" /></span>} />
          <NutritionTabs current="recipes" />
        </div>
        {children}
      </div>
    </div>
  );
}
