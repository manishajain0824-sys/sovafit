import Link from 'next/link';
import { cx } from '@/components/ui/cx';
import styles from './nutrition.module.css';
import { NUTRITION_TABS, type NutritionTab } from './tabs';

/**
 * Recipes | Meal plans: links, so every tab is a page of its own (Back works, the address says where you are).
 * One bar of equal segments, the same on every Nutrition page.
 */
export function NutritionTabs({ current }: { current: NutritionTab }) {
  return (
    <nav aria-label="Nutrition" className={styles.segTabs}>
      {NUTRITION_TABS.map((t) => (
        <Link key={t.id} href={t.href} className={cx(styles.segTab, t.id === current && styles.segCurrent)} aria-current={t.id === current ? 'page' : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
