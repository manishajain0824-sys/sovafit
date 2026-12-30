import Link from 'next/link';
import { cx } from '@/components/ui/cx';
import styles from './nutrition.module.css';
import { NUTRITION_TABS, type NutritionTab } from './tabs';

/**
 * Recipes | Meal plans: links, so every tab is a page of its own (Back works, the address says where you are).
 * `segmented` draws them as one bar of equal segments (the recipe page).
 */
export function NutritionTabs({ current, segmented = false }: { current: NutritionTab; segmented?: boolean }) {
  return (
    <nav aria-label="Nutrition" className={segmented ? styles.segTabs : styles.tabs}>
      {NUTRITION_TABS.map((t) => (
        <Link key={t.id} href={t.href} className={segmented ? cx(styles.segTab, t.id === current && styles.segCurrent) : cx(styles.tab, t.id === current && styles.tabCurrent)} aria-current={t.id === current ? 'page' : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
