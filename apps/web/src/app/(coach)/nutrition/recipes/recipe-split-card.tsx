import type { RecipeNutritionView, calorieSplit } from '@caltracker/shared';
import { PainterCard } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import styles from '../nutrition.module.css';

// "Where the calories come from" on the coach's recipe page. Numbers come from packages/shared; this only draws them.

export function RecipeSplitCard({ view, servings, kcal, split }: { view: RecipeNutritionView; servings: number; kcal: number; split: Pick<ReturnType<typeof calorieSplit>, 'protein' | 'carbs' | 'fat'> }) {
  const macros = [
    { name: 'Protein', colour: styles.splitProtein, ...split.protein },
    { name: 'Carbs', colour: styles.splitCarbs, ...split.carbs },
    { name: 'Fat', colour: styles.splitFat, ...split.fat },
  ];
  const how = 'worked out from the ingredients';
  return (
    <PainterCard variant="l1" accent className={cx(styles.block, styles.split)} aria-label="Where the calories come from" data-testid="recipe-split">
      <div>
        <div className={styles.splitTitle}>
          <b>Where the calories come from</b>
          <span className={cx(styles.num, styles.splitKcal)}>
            {kcal.toLocaleString('en-GB')} <small>kcal</small>
          </span>
        </div>
        <p className={styles.splitHow}>
          {view === 'serving' ? 'Worked out from the ingredients' : `${Math.round(servings * 100) / 100} ${servings === 1 ? 'serving' : 'servings'}, ${how}`}
        </p>
      </div>
      <div className={styles.splitBar} role="img" aria-label={`Protein ${split.protein.percent}%, carbs ${split.carbs.percent}%, fat ${split.fat.percent}%`}>
        {macros.map((m) => (m.percent > 0 ? <i key={m.name} className={m.colour} style={{ flexGrow: m.percent }} /> : null))}
      </div>
      <dl className={styles.splitColumns}>
        {macros.map((m) => (
          <div key={m.name}>
            <dt className={styles.splitName}>
              <i className={m.colour} aria-hidden="true" />
              {m.name}
            </dt>
            <dd className={cx(styles.num, styles.splitPercent)}>
              {m.percent}
              <small>%</small>
            </dd>
            <dd className={cx(styles.num, styles.splitGrams)}>{m.grams} g</dd>
          </div>
        ))}
      </dl>
    </PainterCard>
  );
}
