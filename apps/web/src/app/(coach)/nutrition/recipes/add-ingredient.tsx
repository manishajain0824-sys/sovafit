'use client';

import { Fragment, useEffect, useRef, useState } from 'react';
import { RECIPE_LIMITS, RECIPE_SEARCH_MAX_OFFSET, RECIPE_SEARCH_PAGE, ingredientGrams, ingredientKcal, foodNameParts, lineForHit, newUsdaHits, recipeHitFromUsda, type ErrorCode, type FoodHit, type RecipeFoodGroup, type RecipeFoodHit, type RecipeFormIngredient } from '@caltracker/shared';
import { AdaptiveDialog, Button, ErrorText, SearchBox, SearchEmpty, notAContact, type AdaptiveDialogHandle } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { openUsdaIngredient, searchRecipeFoods, searchUsdaFoods } from './actions';
import { AmountUnit, CrossIcon, PlusIcon, TOO_MANY_INGREDIENTS, gramsText, kcalText, type FoodName } from './ingredients';
import styles from './ingredients.module.css';

const GROUPS: { key: RecipeFoodGroup; title: string }[] = [
  { key: 'used', title: 'You used before' },
  { key: 'everyday', title: 'Everyday foods' },
  { key: 'more', title: 'More foods' },
];

/** One row of the list: a food we hold, or a live USDA result that is saved only when tapped. */
type Row = { key: string; shortName: string; detail: string | null; kcal: number; hit: RecipeFoodHit | null; fdcId: string | null };

const foodRow = (hit: RecipeFoodHit): Row => ({ key: hit.food.versionId, shortName: hit.shortName, detail: hit.detail, kcal: hit.food.snapshot.per100g.kcal, hit, fdcId: null });

/** The "Add ingredient" page (a phone) or window (iPad, computer): search, tap a food, say how much, Add. */
export function AddIngredient({
  lines,
  nameOf,
  onAdd,
  onClose,
}: {
  lines: RecipeFormIngredient[];
  nameOf: (line: RecipeFormIngredient) => FoodName;
  onAdd: (line: RecipeFormIngredient, name: FoodName) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  // The answer remembers its search, so an older one never shows under newer text for long, and "none found" is true.
  const [found, setFound] = useState<{ q: string; hits: RecipeFoodHit[]; offset: number }>({ q: '', hits: [], offset: 0 });
  const [open, setOpen] = useState<{ id: string; line: RecipeFormIngredient } | null>(null);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  // Live USDA results for the search they answer, and the ones already saved by tapping them.
  const [usda, setUsda] = useState<{ q: string; hits: FoodHit[] }>({ q: '', hits: [] });
  const [saved, setSaved] = useState<Record<string, RecipeFoodHit>>({});
  const [opening, setOpening] = useState<string | null>(null);
  const seq = useRef(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const openRef = useRef<HTMLDivElement>(null);
  const dialog = useRef<AdaptiveDialogHandle>(null);
  const full = lines.length >= RECIPE_LIMITS.ingredientsMax;

  useEffect(() => {
    const text = q.trim();
    const mine = ++seq.current;
    if (text.length < 2) return () => {};
    const t = setTimeout(() => {
      void searchRecipeFoods(text).then((r) => {
        if (mine !== seq.current) return;
        setLoadingMore(false);
        setError(r.ok ? null : r.code);
        if (r.ok) setFound({ q: text, hits: r.hits, offset: 0 });
      });
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const openId = open?.id ?? null;
  // The tapped food's amount is ready to type over.
  useEffect(() => {
    openRef.current?.querySelector<HTMLInputElement>('[data-amount]')?.focus();
  }, [openId]);

  const active = q.trim().length >= 2;
  const hits = active ? found.hits : [];
  const answered = active && found.q === q.trim();
  const moreShown = hits.filter((h) => h.group === 'more').length;
  const moreTotal = hits.find((h) => h.group === 'more')?.moreTotal ?? 0;
  const nextOffset = found.offset + RECIPE_SEARCH_PAGE;

  // USDA joins "More foods" once our own rows are all on screen, or after the first "Show more".
  const localDone = moreShown >= moreTotal || nextOffset > RECIPE_SEARCH_MAX_OFFSET;
  const wantUsda = answered && (localDone || found.offset > 0);
  useEffect(() => {
    if (!wantUsda || usda.q === found.q) return;
    const text = found.q;
    let stale = false;
    void searchUsdaFoods(text).then((r) => {
      if (!stale) setUsda({ q: text, hits: r.hits });
    });
    return () => {
      stale = true;
    };
  }, [wantUsda, found.q, usda.q]);
  const usdaRows: Row[] = (wantUsda && usda.q === found.q ? newUsdaHits(usda.hits, hits) : []).map((u) => {
    const key = `usda:${u.fdcId}`;
    const hit = saved[u.fdcId];
    return hit ? { ...foodRow(hit), key } : { key, ...foodNameParts({ name: u.name, brand: u.brand, source: 'usda' }), kcal: u.kcal, hit: null, fdcId: u.fdcId };
  });
  // An empty answer is only "none found" once USDA has answered too.
  const usdaPending = wantUsda && usda.q !== found.q;

  async function tap(r: Row) {
    if (r.hit) {
      setOpen({ id: r.key, line: lineForHit(r.hit) });
      return;
    }
    const fdcId = r.fdcId!;
    const mine = seq.current;
    setOpening(r.key);
    setError(null);
    const res = await openUsdaIngredient(fdcId);
    // Free the rows even when the search text has moved on since the tap.
    setOpening((o) => (o === r.key ? null : o));
    if (mine !== seq.current) return;
    if (!res.ok) {
      setError(res.code);
      return;
    }
    const hit = recipeHitFromUsda(res.food);
    setSaved((s) => ({ ...s, [fdcId]: hit }));
    setOpen({ id: r.key, line: lineForHit(hit) });
  }

  async function showMore() {
    const mine = seq.current;
    setLoadingMore(true);
    const r = await searchRecipeFoods(found.q, nextOffset);
    if (mine !== seq.current) return;
    setLoadingMore(false);
    setError(r.ok ? null : r.code);
    if (r.ok) {
      setFound((f) => {
        const have = new Set(f.hits.map((h) => h.food.versionId));
        return { q: f.q, hits: [...f.hits, ...r.hits.filter((h) => !have.has(h.food.versionId))], offset: nextOffset };
      });
    }
  }

  const amountOk = open !== null && open.line.quantity > 0 && open.line.quantity <= RECIPE_LIMITS.quantityMax && ingredientGrams(open.line) > 0;

  function add(hit: RecipeFoodHit) {
    if (!open || !amountOk || full) return;
    onAdd(open.line, { shortName: hit.shortName, detail: hit.detail });
    setOpen(null);
    setQ('');
    setFound({ q: '', hits: [], offset: 0 });
    searchRef.current?.focus();
  }

  const row = (r: Row) => (
    <li key={r.key}>
      <button type="button" className={styles.result} disabled={full || opening !== null} onClick={() => void tap(r)} data-testid="ingredient-result">
        <span className={styles.name}>
          <b>{r.shortName}</b>
          {r.detail ? <span>{r.detail}</span> : null}
        </span>
        <span className={styles.per}>
          <b>{kcalText(r.kcal)} kcal</b>
          <span>per 100 g</span>
        </span>
        <span className={styles.plus}>
          <PlusIcon size={15} />
        </span>
      </button>
    </li>
  );
  const card = (rows: Row[], title: string, best: boolean) =>
    rows.length > 0 ? <ul className={cx(styles.results, best && styles.best)} aria-label={title}>{rows.map(row)}</ul> : null;

  return (
    <AdaptiveDialog
      ref={dialog}
      historyId="add-ingredient"
      title="Add ingredient"
      titleSafe
      fullScreenOnPhone
      backOnPhone
      className={styles.picker!}
      onClose={onClose}
      footer={
        <>
          <p className={styles.added} data-testid="ingredients-added" aria-live="polite">
            <b>{lines.length > 0 ? `${lines.length} added so far` : 'Nothing added yet'}</b>
            {lines.map((l) => nameOf(l).shortName).join(', ')}
          </p>
          <Button className={styles.done} onClick={() => dialog.current?.requestClose()} phSafe>
            Done
          </Button>
        </>
      }
    >
      <SearchBox
        className={styles.search}
        inputRef={searchRef}
        label="Search foods to add"
        value={q}
        onChange={(v) => {
          setQ(v);
          setOpen(null);
          setOpening(null);
          setError(null);
        }}
        data-testid="ingredient-search"
        {...notAContact('ingredient-search')}
      />
      {error ? <ErrorText code={error} /> : null}
      {full ? <p className={styles.note}>{TOO_MANY_INGREDIENTS}</p> : null}
      {!active ? <p className={styles.note}>Search foods to add. Your own foods come first.</p> : null}
      {answered && hits.length === 0 && usdaRows.length === 0 && !usdaPending && !error ? <SearchEmpty things="foods" query={q} onClear={() => setQ('')} /> : null}
      {GROUPS.map(({ key, title }) => {
        const rows = [...hits.filter((h) => h.group === key).map(foodRow), ...(key === 'more' ? usdaRows : [])];
        if (rows.length === 0) return null;
        const at = rows.findIndex((r) => r.key === openId);
        const hit = at < 0 ? null : rows[at]!.hit;
        const best = key === 'used';
        return (
          <Fragment key={key}>
            <h3 className={styles.groupTitle}>
              {title}
              {key === 'more' ? <span>{moreTotal + usdaRows.length} found</span> : null}
            </h3>
            {hit && open ? (
              <>
                {card(rows.slice(0, at), title, best)}
                <div ref={openRef} className={styles.open} role="group" aria-label={hit.shortName} data-testid="ingredient-open">
                  <div className={styles.openHead}>
                    <span className={styles.name}>
                      <b>{hit.shortName}</b>
                      {hit.detail ? <span>{hit.detail}</span> : null}
                    </span>
                    <button type="button" className={styles.remove} aria-label={`Close ${hit.shortName}`} onClick={() => setOpen(null)}>
                      <CrossIcon />
                    </button>
                  </div>
                  <div
                    className={styles.openLine}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
                        e.preventDefault();
                        add(hit);
                      }
                    }}
                  >
                    <AmountUnit big name={hit.shortName} line={open.line} onChange={(p) => setOpen((o) => (o ? { id: o.id, line: { ...o.line, ...p } } : o))} />
                    <span className={styles.equals} data-testid="ingredient-equals" aria-live="polite">
                      <b>{gramsText(ingredientGrams(open.line))}</b>
                      <span>{kcalText(ingredientKcal(open.line))} kcal</span>
                    </span>
                    <Button className={styles.addButton} onClick={() => add(hit)} disabled={!amountOk || full} phSafe>
                      Add
                    </Button>
                  </div>
                </div>
                {card(rows.slice(at + 1), title, best)}
              </>
            ) : (
              card(rows, title, best)
            )}
            {key === 'more' && moreShown < moreTotal && nextOffset <= RECIPE_SEARCH_MAX_OFFSET ? (
              <button type="button" className={styles.more} disabled={loadingMore} onClick={() => void showMore()}>
                Show more
              </button>
            ) : null}
          </Fragment>
        );
      })}
    </AdaptiveDialog>
  );
}
