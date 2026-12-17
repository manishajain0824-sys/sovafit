'use client';

import { useMemo } from 'react';
import { recipeMetaLine, recipeSharedLabel, smartFilter } from '@caltracker/shared';
import { ListRow, RowList, SearchBox, SearchEmpty, useSearchQuery } from '@/components/ui';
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
  const shown = useMemo(() => smartFilter(recipes, debounced, (r) => r.name), [recipes, debounced]);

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
      {shown.length === 0 ? (
        <SearchEmpty things="recipes" query={debounced.trim()} onClear={() => setQuery('')} className={styles.empty} />
      ) : (
        <RowList aria-label="Recipes">
          {shown.map((r) => (
            <ListRow
              key={r.id}
              href={`/nutrition/recipes/${r.id}`}
              leading={<RecipeTile name={r.name} src={r.thumbUrl} />}
              title={r.name}
              meta={[r.perServing ? recipeMetaLine(r.perServing) : null, recipeSharedLabel(r.shared)].filter(Boolean).join(' · ')}
              end={<ChevronIcon direction="right" size={20} />}
              linkProps={{ 'data-testid': 'recipe-row' }}
            />
          ))}
        </RowList>
      )}
    </div>
  );
}
