import { cx } from '@/components/ui/cx';
import { mealInitial } from './meal-labels';
import styles from './meals.module.css';

/** The photo, or the meal's first letter on a calm grey tile (the old random colours meant nothing). */
export function MealTile({ name, src, className }: { id?: string; name: string; src: string | null; className?: string | undefined }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link; next/image can't cache it
    <img loading="lazy" decoding="async" src={src} alt={`${name} photo`} className={cx(styles.thumb, className)} />
  ) : (
    <span className={cx(styles.thumb, styles.thumbInitial, className)} aria-hidden="true">
      {mealInitial(name)}
    </span>
  );
}
