'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import {
  RECIPE_CATEGORY_GROUPS,
  RECIPE_CATEGORY_LABELS,
  chosenLabel,
  libraryCountLabel,
  libraryKey,
  libraryNumbersLine,
  recipeSharedLabel,
  shareRecipesLabel,
  smartFilter,
  toggleChosen,
  type RecipeCategory,
} from '@caltracker/shared';
import { Button, FilterChip, PhoneActionBar, PillAction, SearchBox, SearchEmpty, useSearchQuery } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import type { LibraryClient, LibraryRow } from '@/lib/recipe-library';
import { mealHref } from '../../meals/meal-labels';
import styles from '../nutrition.module.css';
import { ShareDialog } from './share-dialog';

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

/**
 * The one recipe list: recipes and quick recipes (coach Meals) together, each with its numbers, who has it and Share.
 * "Choose several" ticks items to share at once. Search is the shared smart search, the text kept in the address (?q=).
 */
export function RecipeList({ items, clients }: { items: LibraryRow[]; clients: LibraryClient[] }) {
  const { query, setQuery, debounced } = useSearchQuery({ initial: '', urlParam: 'q' });
  const [category, setCategory] = useState<RecipeCategory | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [sharing, setSharing] = useState<{ mode: 'one' | 'several'; keys: string[] } | null>(null);
  const shown = useMemo(
    () => smartFilter(items, debounced, (r) => r.name).filter((r) => category === null || r.categories.includes(category)),
    [items, debounced, category],
  );
  // Ticks survive a search or filter; an item that has since gone is dropped.
  const chosenItems = items.filter((i) => chosen.has(libraryKey(i)));

  const leaveChoosing = () => {
    setChoosing(false);
    setChosen(new Set());
  };

  if (items.length === 0) {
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
            <div className={cx(styles.chips, styles.tapChips)}>
              {g.categories.map((c) => (
                <FilterChip tap key={c} selected={category === c} onClick={() => setCategory(category === c ? null : c)} data-testid={`recipe-filter-${c}`}>
                  {RECIPE_CATEGORY_LABELS[c]}
                </FilterChip>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className={styles.countRow}>
        <span className={cx(styles.hint, styles.num)} aria-live="polite" data-testid="recipe-count">
          {choosing ? chosenLabel(chosenItems.length) : libraryCountLabel(shown.length)}
        </span>
        <button type="button" className={styles.textButton} onClick={() => (choosing ? leaveChoosing() : setChoosing(true))}>
          {choosing ? 'Cancel' : 'Choose several'}
        </button>
      </div>
      {shown.length === 0 ? (
        <SearchEmpty things="recipes" query={debounced.trim()} onClear={() => { setQuery(''); setCategory(null); }} className={styles.empty} />
      ) : (
        <ul className={styles.cards} aria-label="Recipes">
          {shown.map((item) => {
            const key = libraryKey(item);
            const numbers = libraryNumbersLine(item.kcal, item.protein);
            const testId = item.kind === 'recipe' ? 'recipe-row' : 'coach-meal-row';
            const body = (
              <>
                <RecipeTile name={item.name} src={item.thumbUrl} />
                <span className={styles.cardText}>
                  <span className={styles.cardName}>{item.name}</span>
                  {numbers ? <span className={styles.cardLine}>{numbers}</span> : null}
                  <span className={styles.cardLine}>{recipeSharedLabel(item.sharedWith.length, item.audience)}</span>
                </span>
              </>
            );
            return (
              <li key={key} className={cx('card-row', styles.card)}>
                {choosing ? (
                  <label className={styles.cardMain} data-testid={testId}>
                    <input type="checkbox" className={styles.cardCheck} checked={chosen.has(key)} onChange={() => setChosen((c) => toggleChosen(c, key))} />
                    {body}
                  </label>
                ) : (
                  <>
                    <Link href={item.kind === 'recipe' ? `/nutrition/recipes/${item.id}` : mealHref(item.id, debounced)} className={styles.cardMain} data-testid={testId}>
                      {body}
                    </Link>
                    <PillAction tap className={styles.shareOutline} aria-label={`Share ${item.name}`} onClick={() => setSharing({ mode: 'one', keys: [key] })}>
                      Share
                    </PillAction>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {choosing ? (
        <PhoneActionBar className={styles.shareBar}>
          <Button
            className={styles.shareChosen}
            disabled={chosenItems.length === 0}
            disabledReason="Pick at least 1 recipe"
            onClick={() => setSharing({ mode: 'several', keys: chosenItems.map(libraryKey) })}
            data-testid="share-chosen"
            phSafe
          >
            {shareRecipesLabel(chosenItems.length)}
          </Button>
        </PhoneActionBar>
      ) : null}
      {sharing ? (
        <ShareDialog
          mode={sharing.mode}
          items={items.filter((i) => sharing.keys.includes(libraryKey(i)))}
          clients={clients}
          onShared={sharing.mode === 'several' ? leaveChoosing : undefined}
          onClose={() => setSharing(null)}
        />
      ) : null}
    </div>
  );
}
