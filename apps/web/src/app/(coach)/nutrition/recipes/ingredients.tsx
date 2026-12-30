'use client';

import { useState } from 'react';
import { RECIPE_LIMITS, ingredientGrams, ingredientKcal, ingredientsKcal, servingChoices, unitText, type RecipeFormIngredient } from '@caltracker/shared';
import { cx } from '@/components/ui/cx';
import styles from './ingredients.module.css';

export type FoodName = { shortName: string; detail: string | null };

export const kcalText = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
export const gramsText = (n: number) => `${Math.round(n * 10) / 10} g`;
export const TOO_MANY_INGREDIENTS = `A recipe can have up to ${RECIPE_LIMITS.ingredientsMax} ingredients.`;

export const CrossIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
    <path d="M7 7l10 10M17 7L7 17" />
  </svg>
);
export const PlusIcon = ({ size = 18 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
    <path d="M12 5v14M5 12h14" />
  </svg>
);

/** The one joined "amount | unit" box. The typed text is kept while the box has focus, so "0.5" can be typed. */
export function AmountUnit({ name, line, onChange, big = false }: { name: string; line: RecipeFormIngredient; onChange: (p: Partial<RecipeFormIngredient>) => void; big?: boolean }) {
  const [typed, setTyped] = useState<string | null>(null);
  const value = typed ?? String(line.quantity);
  const choices = servingChoices(line.snapshot.servings);
  // Two servings that would read the same ("1 medium" of two sizes) keep their full labels.
  const shown = choices.map((c) => unitText(c.label, line.quantity));
  const textOf = (i: number) => (shown.indexOf(shown[i]!) === shown.lastIndexOf(shown[i]!) ? shown[i]! : choices[i]!.label);
  const picked = choices.findIndex((c) => c.label === line.servingLabel);
  return (
    <span className={cx(styles.joined, big && styles.joinedBig)}>
      <input
        className={styles.amount}
        style={{ width: `calc(${Math.max(value.length, 2)}ch + 22px)` }}
        inputMode="decimal"
        maxLength={8}
        aria-label={`Amount of ${name}`}
        value={value}
        data-amount=""
        onFocus={(e) => e.target.select()}
        onBlur={() => setTyped(null)}
        onChange={(e) => {
          const t = e.target.value;
          if (!/^\d*([.,]\d*)?$/.test(t)) return;
          setTyped(t);
          onChange({ quantity: Number(t.replace(',', '.')) || 0 });
        }}
      />
      <span className={styles.unit}>
        <span className={styles.unitShown} aria-hidden="true">{picked < 0 ? line.servingLabel : textOf(picked)}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M7 10l5 5 5-5" />
        </svg>
        <select className={styles.unitSelect} aria-label={`Serving of ${name}`} value={line.servingLabel} onChange={(e) => onChange({ servingLabel: e.target.value })}>
          {choices.map((c, i) => (
            <option key={c.label} value={c.label}>{textOf(i)}</option>
          ))}
        </select>
      </span>
    </span>
  );
}

/** The recipe's ingredients: one short row each, with "+ Add ingredient" right under the last one. */
export function IngredientList({
  lines,
  nameOf,
  onChange,
  onRemove,
  onAdd,
}: {
  lines: RecipeFormIngredient[];
  nameOf: (line: RecipeFormIngredient) => FoodName;
  onChange: (index: number, p: Partial<RecipeFormIngredient>) => void;
  onRemove: (index: number) => void;
  onAdd: () => void;
}) {
  const full = lines.length >= RECIPE_LIMITS.ingredientsMax;
  return (
    <section className={styles.card} aria-labelledby="ingredients-title">
      <div className={styles.cardHead}>
        <h2 id="ingredients-title" className={styles.cardTitle}>Ingredients{lines.length > 0 ? ` · ${lines.length}` : ''}</h2>
        {lines.length > 0 ? <span className={styles.cardTotal}>{kcalText(ingredientsKcal(lines))} kcal in all</span> : null}
      </div>
      {lines.length > 0 ? (
        <ul className={styles.list} aria-label="Ingredients in this recipe">
          {lines.map((line, i) => {
            const { shortName, detail } = nameOf(line);
            const kcal = `${kcalText(ingredientKcal(line))} kcal`;
            return (
              <li key={`${line.foodVersionId}-${i}`} className={styles.row} data-testid="recipe-ingredient">
                <span className={styles.name}>
                  <b>{shortName}</b>
                  {detail ? <span>{detail}</span> : null}
                </span>
                <span className={styles.side}>
                  <AmountUnit name={shortName} line={line} onChange={(p) => onChange(i, p)} />
                  <span className={styles.sideNum} data-testid="ingredient-numbers">
                    {line.servingLabel === 'g' ? null : `${gramsText(ingredientGrams(line))} · `}
                    <b>{kcal}</b>
                  </span>
                </span>
                <button type="button" className={styles.remove} aria-label={`Remove ${shortName}`} onClick={() => onRemove(i)}>
                  <CrossIcon />
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      <button type="button" className={styles.add} onClick={onAdd} disabled={full} data-testid="add-ingredient">
        <PlusIcon />
        Add ingredient
      </button>
      {full ? <p className={styles.note}>{TOO_MANY_INGREDIENTS}</p> : null}
    </section>
  );
}
