'use client';

import { useRef, useState } from 'react';
import {
  NO_RECIPE_FILTERS,
  RECIPE_CATEGORY_GROUPS,
  RECIPE_CATEGORY_LABELS,
  categoryFilterPills,
  clearFilterPill,
  pickedLabel,
  showRecipesLabel,
  toggleFilterCategory,
  type RecipeCategory,
  type RecipeFilters,
} from '@caltracker/shared';
import { AdaptiveDialog, Button, type AdaptiveDialogHandle } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { FILTER_ICONS } from './recipe-filter-icons';
import styles from './recipe-filters.module.css';

const picksOf = (f: RecipeFilters): readonly RecipeCategory[] => [...f.meals, ...f.diets, ...f.proteins, ...f.dishes];

/** The one button beside the search: opens the sheet, and shows how many filters are on. */
export function RecipeFilterButton({ count, onClick }: { count: number; onClick: () => void }) {
  return (
    <button
      type="button"
      className={cx(styles.button, count > 0 && styles.buttonOn)}
      aria-label={count > 0 ? `Filters, ${count} on` : 'Filters'}
      aria-haspopup="dialog"
      data-testid="recipes-filter-open"
      onClick={onClick}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 7h8m5 0h3M4 17h3m5 0h8" />
        <circle cx="14.5" cy="7" r="2.3" />
        <circle cx="9.5" cy="17" r="2.3" />
      </svg>
      Filters
      {count > 0 ? (
        <span className={styles.badge} data-testid="recipes-filter-count">
          {count}
        </span>
      ) : null}
    </button>
  );
}

/** The filters that are on, each removable, and Clear filters. Nothing when none is on. */
export function ActiveRecipeFilters({ filters, onChange }: { filters: RecipeFilters; onChange: (f: RecipeFilters) => void }) {
  const pills = categoryFilterPills(filters);
  if (pills.length === 0) return null;
  return (
    <div className={styles.active}>
      {pills.map((p) => (
        <button
          key={p.key}
          type="button"
          className={styles.pill}
          aria-label={`${p.label}, remove`}
          data-testid={`recipes-filter-active-${p.key.replace(':', '-')}`}
          onClick={() => onChange(clearFilterPill(filters, p.key))}
        >
          <span>{p.label} ×</span>
        </button>
      ))}
      <button type="button" className={styles.clear} data-testid="recipes-filter-clear" onClick={() => onChange(NO_RECIPE_FILTERS)}>
        Clear filters
      </button>
    </div>
  );
}

/** "Filter recipes": the category groups as round icon tiles. Picks apply with "Show N recipes"; closing drops them. */
export function RecipeFilterSheet({
  filters,
  matches,
  onShow,
  onClose,
}: {
  filters: RecipeFilters;
  /** How many recipes "Show" would list for these picks. */
  matches: (f: RecipeFilters) => number;
  onShow: (f: RecipeFilters) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(filters);
  const dialog = useRef<AdaptiveDialogHandle>(null);
  const picks = picksOf(draft);
  return (
    <AdaptiveDialog
      ref={dialog}
      historyId="recipe-filters"
      title="Filter recipes"
      titleSafe
      noKeyboardOnTouch
      className={cx(styles.sheet)}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" className={styles.clearAll} onClick={() => setDraft(NO_RECIPE_FILTERS)} data-testid="recipes-filter-sheet-clear" phSafe>
            Clear all
          </Button>
          <Button
            className={styles.show}
            onClick={() => {
              onShow(draft);
              void dialog.current?.close();
            }}
            data-testid="recipes-filter-sheet-show"
            phSafe
          >
            {showRecipesLabel(matches(draft))}
          </Button>
        </>
      }
    >
      <div role="group" aria-label="Filter by category">
        {RECIPE_CATEGORY_GROUPS.map((g) => {
          const picked = g.categories.filter((c) => picks.includes(c)).length;
          return (
            <div key={g.key} className={styles.group} role="group" aria-label={g.label}>
              <div className={styles.head}>
                <span className={styles.bar} aria-hidden="true" />
                <h3 className={styles.groupTitle}>{g.label}</h3>
                {picked > 0 ? <span className={styles.picked}>{pickedLabel(picked)}</span> : null}
              </div>
              <div className={styles.tiles}>
                {g.categories.map((c) => {
                  const on = picks.includes(c);
                  const icon = FILTER_ICONS[c];
                  return (
                    <button
                      key={c}
                      type="button"
                      className={cx(styles.tile, on && styles.tileOn)}
                      aria-pressed={on}
                      data-testid={`recipe-filter-${c}`}
                      onClick={() => setDraft(toggleFilterCategory(draft, c))}
                    >
                      <span className={styles.circle}>
                        <svg width="26" height="26" viewBox={icon.viewBox} aria-hidden="true">
                          {icon.node}
                        </svg>
                        {on ? (
                          <span className={styles.tick}>
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="M5 12.5l4.5 4.5L19 7.5" />
                            </svg>
                          </span>
                        ) : null}
                      </span>
                      {RECIPE_CATEGORY_LABELS[c]}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      <div className={styles.fade} aria-hidden="true" />
    </AdaptiveDialog>
  );
}
