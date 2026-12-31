import Link from 'next/link';
import { cx } from '@/components/ui/cx';
import styles from './nutrition.module.css';
import { NUTRITION_TABS, type NutritionTab } from './tabs';

const ICONS: Record<NutritionTab, string> = {
  recipes: 'M5 4.5h10.5a3 3 0 013 3V20H8a3 3 0 01-3-3zM5 17a3 3 0 013-3h10.5',
  plans: 'M4.5 6.5h15v13h-15zM4.5 10.5h15M8.5 4v4M15.5 4v4',
};

/**
 * Recipes | Meal plans: links, so every tab is a page of its own (Back works, the address says where you are).
 * One bar of equal segments, the same on every Nutrition page.
 */
export function NutritionTabs({ current }: { current: NutritionTab }) {
  return (
    <nav aria-label="Nutrition" className={styles.segTabs}>
      {NUTRITION_TABS.map((t) => (
        <Link key={t.id} href={t.href} className={cx(styles.segTab, t.id === current && styles.segCurrent)} aria-current={t.id === current ? 'page' : undefined}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
            <path d={ICONS[t.id]} />
          </svg>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
