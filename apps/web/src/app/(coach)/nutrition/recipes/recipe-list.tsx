'use client';

import { useMemo, useState } from 'react';
import { RECIPE_CATEGORY_GROUPS, RECIPE_CATEGORY_LABELS, recipeMetaLine, recipeSharedLabel, recipeTimesLine, smartFilter, type RecipeCategory } from '@caltracker/shared';
import { Chip, FilterChip, ListRow, RowList, SearchBox, SearchEmpty, useSearchQuery } from '@/components/ui';
import { ChevronIcon } from '@/components/ui/chevron-icon';
import { cx } from '@/components/ui/cx';
import type { ListedRecipe } from '@/lib/recipes';
import styles from '../nutrition.module.css';

function RecipeTile({ name, src }: { name: string; src: string | null }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link; next/image can't cache it
    <img src={src} alt={`${name} photo`} className={styles.thumb} />
  ) : (
    <span className={cx(styles.thumb, styles.thumbInitial)} aria-hidden="true">
      {name.trim().charAt(0).toUpperCase() || '?'}
    </span>
  );
}

/** The coach's recipes with a search box (shared smart search, the text kept in the address as ?q=). */
export function RecipeList({ recipes }: { recipes: ListedRecipe[] }) {
  const { query, setQuery, debounced } = useSearchQuery({ initial: '', urlParam: 'q' });
  const [category, setCategory] = useState<RecipeCategory | null>(null);
  const shown = useMemo(
    () => smartFilter(recipes, debounced, (r) => r.name).filter((r) => category === null || r.categories.includes(category)),
    [recipes, debounced, category],
  );

  if (recipes.length === 0) {
    return (
      <p className={styles.empty} data-testid="recipes-empty">
        No recipes yet. Build one and share it with the clients you pick.
      </p>
    );
  }
  return (
    <div className={styles.listColumn}>
      <SearchBox label="Search recipes" value={query} onChange={setQuery} />
      <div className={styles.field} role="group" aria-label="Filter by category">
        {RECIPE_CATEGORY_GROUPS.map((g) => (
          <div key={g.key} className={styles.field} role="group" aria-label={g.label}>
            <span className={styles.hint}>{g.label}</span>
            <div className={styles.chips}>
              {g.categories.map((c) => (
                <FilterChip key={c} selected={category === c} onClick={() => setCategory(category === c ? null : c)} data-testid={`recipe-filter-${c}`}>
                  {RECIPE_CATEGORY_LABELS[c]}
                </FilterChip>
              ))}
            </div>
          </div>
        ))}
      </div>
      {shown.length === 0 ? (
        <SearchEmpty things="recipes" query={debounced.trim()} onClear={() => { setQuery(''); setCategory(null); }} className={styles.empty} />
      ) : (
        <RowList aria-label="Recipes">
          {shown.map((r) => (
            <ListRow
              key={r.id}
              href={`/nutrition/recipes/${r.id}`}
              leading={<RecipeTile name={r.name} src={r.thumbUrl} />}
              title={r.name}
              meta={[r.perServing ? recipeMetaLine(r.perServing) : null, recipeTimesLine(r.prepMinutes, r.cookMinutes), recipeSharedLabel(r.shared)].filter(Boolean).join(' · ')}
              end={<>{r.categories.map((c) => <Chip key={c}>{RECIPE_CATEGORY_LABELS[c]}</Chip>)}<ChevronIcon direction="right" size={20} /></>}
              linkProps={{ 'data-testid': 'recipe-row' }}
            />
          ))}
        </RowList>
      )}
    </div>
  );
}
