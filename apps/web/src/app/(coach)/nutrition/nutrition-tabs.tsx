import Link from 'next/link';
import { cx } from '@/components/ui/cx';
import styles from './nutrition.module.css';
import { NUTRITION_TABS, type NutritionTab } from './tabs';

/** Meals | Recipes | Meal plans: links, so every tab is a page of its own (Back works, the address says where you are). */
export function NutritionTabs({ current }: { current: NutritionTab }) {
  return (
    <nav aria-label="Nutrition" className={styles.tabs}>
      {NUTRITION_TABS.map((t) => (
        <Link key={t.id} href={t.href} className={cx(styles.tab, t.id === current && styles.tabCurrent)} aria-current={t.id === current ? 'page' : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
