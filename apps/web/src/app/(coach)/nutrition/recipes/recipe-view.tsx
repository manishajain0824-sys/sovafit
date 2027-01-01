'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  RECIPE_CATEGORY_LABELS,
  calorieSplit,
  ingredientGrams,
  recipeNutritionTable,
  recipeSteps,
  recipeSharedLabel,
  recipeTotals,
  type ErrorCode,
  type RecipeNutritionView,
} from '@caltracker/shared';
import { MoreMenu } from '@/components/more-menu';
import { AdaptiveDialog, Button, ButtonLink, Chip, ErrorText, PageHeader, PainterCard, Segment, SectionLabel } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import type { RecipeDetail } from '@/lib/recipes';
import { NutritionTabs } from '../nutrition-tabs';
import styles from '../nutrition.module.css';
import { deleteRecipe, unshareEveryone, unshareRecipe } from './actions';
import { RemoveDialog } from './recipe-editor';
import { ShareDialog } from './share-dialog';

type Tab = 'ingredients' | 'instructions' | 'nutrition';
const TABS: ReadonlyArray<{ id: Tab; label: string }> = [
  { id: 'ingredients', label: 'Ingredients' },
  { id: 'instructions', label: 'Instructions' },
  { id: 'nutrition', label: 'Nutrition' },
];

const icon = (d: string, size: number, stroke: number) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d={d} />
  </svg>
);
const BACK_ICON = icon('M15 5l-7 7 7 7', 20, 2.2);
const PENCIL_ICON = icon('M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4', 17, 2);
const SHARE_ICON = icon('M12 15V4M8 8l4-4 4 4M5 13v6h14v-6', 17, 2.1);

const UNSHARE_ICON = icon('M9 11.7a3.2 3.2 0 100-6.4 3.2 3.2 0 000 6.4zM3.5 19c.6-3 2.8-4.6 5.5-4.6s4.9 1.6 5.5 4.6M16 8.5l5 5M21 8.5l-5 5', 20, 2);
const REMOVE_ICON = icon('M5 7h14M10 7V4.5h4V7M7 7l.8 12.5h8.4L17 7M10.5 11v5M13.5 11v5', 20, 2);

const group = (n: number) => n.toLocaleString('en-GB');
const quantityText = (n: number) => String(Math.round(n * 100) / 100);

/**
 * The coach's recipe page (Log meal and recipe page mockups, B): photo, name, times, per-serving numbers and the
 * Ingredients / Instructions / Nutrition tabs. The top is the one segmented tab bar, then back, Edit, Share and ⋯
 * in one 44 px row (approved 29 and 31 Dec); whether it is shared is a tag under the name.
 * Everything on the Nutrition tab is worked out from the ingredients, never typed.
 */
export function RecipeView({ recipe, openShare = false }: { recipe: RecipeDetail; openShare?: boolean }) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('ingredients');
  const [view, setView] = useState<RecipeNutritionView>('serving');
  const [sharing, setSharing] = useState(openShare);
  const [unsharing, setUnsharing] = useState(false);
  const [removing, setRemoving] = useState(false);

  const lines = useMemo(() => recipe.ingredients.map((i) => ({ snapshot: i.snapshot, grams: ingredientGrams(i) })), [recipe.ingredients]);
  const totals = useMemo(() => recipeTotals(lines, recipe.yieldServings, recipe.cookedWeightG), [lines, recipe.yieldServings, recipe.cookedWeightG]);
  const table = useMemo(() => recipeNutritionTable(lines, recipe.yieldServings, view), [lines, recipe.yieldServings, view]);
  const split = useMemo(() => calorieSplit(table.totals), [table]);
  const steps = useMemo(() => recipeSteps(recipe.howTo), [recipe.howTo]);
  const per = totals.perServing;
  const sharedWith = recipe.clients.filter((c) => c.hasIt);
  const forAll = recipe.audience === 'all';
  const shared = forAll || sharedWith.length > 0;
  const unshareCount = forAll ? recipe.clients.length : sharedWith.length;
  const editHref = `/nutrition/recipes/${recipe.id}/edit`;

  async function confirmRemove() {
    const out = await deleteRecipe(recipe.id);
    if (!out.ok) return out.code;
    router.replace('/nutrition/recipes');
    router.refresh();
    return null;
  }

  // Only what is not already a button: Edit and Share are in the row.
  const menu = [
    ...(shared
      ? [{ label: 'Unshare…', hint: `Shared with ${unshareCount} ${unshareCount === 1 ? 'client' : 'clients'} now`, icon: UNSHARE_ICON, onSelect: () => setUnsharing(true) }]
      : []),
    { label: 'Remove recipe…', icon: REMOVE_ICON, onSelect: () => setRemoving(true), danger: true },
  ];

  return (
    <div className={styles.page}>
      <div className={cx(styles.inner, styles.view)}>
        <PageHeader title="Nutrition" titleAs="p" />
        <NutritionTabs current="recipes" />
        <div className={styles.viewBar}>
          <Link href="/nutrition/recipes" className={cx(styles.roundButton, styles.viewBack)} aria-label="Recipes" data-testid="recipe-back">
            {BACK_ICON}
          </Link>
          <ButtonLink href={editHref} size="compact" className={styles.topButton} data-testid="recipe-edit" phSafe>
            {PENCIL_ICON}
            Edit
          </ButtonLink>
          <Button variant="secondary" size="compact" className={cx(styles.topButton, styles.topOutline)} onClick={() => setSharing(true)} aria-label="Share with clients" data-testid="recipe-share" phSafe>
            {SHARE_ICON}
            Share
          </Button>
          <MoreMenu label="More for this recipe" items={menu} sheetOnPhone sheetRows className={styles.viewMore} />
        </div>

        <div className={styles.viewHero}>
          {recipe.photo?.url ? (
            // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link; next/image can't cache it
            <img src={recipe.photo.url} alt={`${recipe.name} photo`} className={styles.viewPhoto} />
          ) : (
            <span className={cx(styles.viewPhoto, styles.viewPhotoEmpty)} aria-hidden="true">
              <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
                <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
                <circle cx="12" cy="13" r="3.5" />
              </svg>
            </span>
          )}
          <div className={styles.viewBody}>
            <h1 className={styles.viewTitle} data-testid="recipe-title">{recipe.name}</h1>
            <span className={cx(styles.who, !shared && styles.whoNone, styles.viewWho)} data-testid="recipe-shared-label">
              {shared ? <i aria-hidden="true" /> : null}
              {recipeSharedLabel(sharedWith.length, recipe.audience)}
            </span>
            {recipe.categories.length > 0 ? (
              <div className={styles.chips}>
                {recipe.categories.map((c) => <Chip key={c}>{RECIPE_CATEGORY_LABELS[c]}</Chip>)}
              </div>
            ) : null}
            {recipe.description ? <RecipeDescription text={recipe.description} /> : null}
            <dl className={styles.viewFacts} aria-label="Times and servings">
              <div className={styles.viewFact}><dt>Prep</dt><dd>{recipe.prepMinutes === null ? '–' : `${recipe.prepMinutes} min`}</dd></div>
              <div className={styles.viewFact}><dt>Cook</dt><dd>{recipe.cookMinutes === null ? '–' : `${recipe.cookMinutes} min`}</dd></div>
              <div className={styles.viewFact}><dt>Servings</dt><dd>{quantityText(recipe.yieldServings)}</dd></div>
            </dl>
            <PainterCard variant="hero" className={styles.block} aria-label="Per serving" data-testid="recipe-per-serving">
              <SectionLabel>Per serving</SectionLabel>
              <dl className={styles.viewMacros}>
                <div className={styles.viewMacro}><dt>Calories</dt><dd data-testid="recipe-kcal">{group(per.kcal)}<small>kcal</small></dd></div>
                <div className={styles.viewMacro}><dt>Protein</dt><dd>{Math.round(per.protein)}<small>g</small></dd></div>
                <div className={styles.viewMacro}><dt>Carbs</dt><dd>{Math.round(per.carbs)}<small>g</small></dd></div>
                <div className={styles.viewMacro}><dt>Fat</dt><dd>{Math.round(per.fat)}<small>g</small></dd></div>
              </dl>
            </PainterCard>
          </div>
        </div>

        <div role="tablist" aria-label="Recipe sections" className={styles.viewTabs}>
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`recipe-tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls="recipe-panel"
              className={cx(styles.tab, tab === t.id && styles.tabCurrent)}
              onClick={() => setTab(t.id)}
              data-testid={`recipe-tab-${t.id}`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div id="recipe-panel" role="tabpanel" aria-labelledby={`recipe-tab-${tab}`} className={styles.viewPanel}>
          {tab === 'ingredients' ? (
            <>
              <p className={styles.viewLinesHead} data-testid="recipe-view-for">
                For {quantityText(recipe.yieldServings)} {recipe.yieldServings === 1 ? 'serving' : 'servings'}
              </p>
              <ul className={styles.viewLines} aria-label="Ingredients" data-testid="recipe-view-ingredients">
                {recipe.ingredients.map((ing, i) => {
                  const g = ingredientGrams(ing);
                  const inGrams = ing.servingLabel === 'g';
                  return (
                    <li key={`${ing.foodVersionId}-${i}`} className={styles.viewLine} data-testid="recipe-view-ingredient">
                      <span>
                        <b>{ing.snapshot.name}</b>
                        {inGrams ? null : <span className={styles.viewLineSub}>{quantityText(ing.quantity)} × {ing.servingLabel}</span>}
                      </span>
                      <span className={styles.viewLineAmt} data-testid="recipe-view-amount">{quantityText(g)} g</span>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : null}

          {tab === 'instructions' ? (
            steps.length === 0 ? (
              <p className={styles.empty} data-testid="recipe-no-steps">No instructions yet. Add them with Edit.</p>
            ) : (
              <ol className={styles.viewSteps} aria-label="Instructions" data-testid="recipe-view-steps">
                {steps.map((s, i) => (
                  <li key={i} className={styles.viewStep}>
                    <span className={styles.viewStepNum} aria-hidden="true">{i + 1}</span>
                    <p className={styles.viewStepText}>{s}</p>
                  </li>
                ))}
              </ol>
            )
          ) : null}

          {tab === 'nutrition' ? (
            <>
              <div className={styles.splitHead}>
                <Segment
                  aria-label="Show numbers"
                  value={view}
                  onChange={setView}
                  options={[
                    { value: 'serving', label: 'Per serving' },
                    { value: 'recipe', label: `Whole recipe · ${quantityText(recipe.yieldServings)} servings` },
                  ]}
                />
                <span className={styles.hint}>Worked out from the ingredients</span>
              </div>
              <PainterCard variant="l1" className={styles.block} aria-label="Where the calories come from" data-testid="recipe-split">
                <div className={styles.splitHead}>
                  <b>Where the calories come from</b>
                  <span className={cx(styles.num, styles.hint)}>{group(table.totals.kcal)} kcal</span>
                </div>
                <div className={styles.splitBar} role="img" aria-label={`Protein ${split.protein.percent}%, carbs ${split.carbs.percent}%, fat ${split.fat.percent}%`}>
                  {split.protein.percent > 0 ? <i className={styles.splitProtein} style={{ flexGrow: split.protein.percent }} /> : null}
                  {split.carbs.percent > 0 ? <i className={styles.splitCarbs} style={{ flexGrow: split.carbs.percent }} /> : null}
                  {split.fat.percent > 0 ? <i className={styles.splitFat} style={{ flexGrow: split.fat.percent }} /> : null}
                </div>
                <div className={styles.splitLegend}>
                  <span><i className={styles.splitProtein} />Protein <b>{split.protein.percent}%</b> · {split.protein.grams} g</span>
                  <span><i className={styles.splitCarbs} />Carbs <b>{split.carbs.percent}%</b> · {split.carbs.grams} g</span>
                  <span><i className={styles.splitFat} />Fat <b>{split.fat.percent}%</b> · {split.fat.grams} g</span>
                </div>
              </PainterCard>
              <PainterCard variant="l1" className={cx(styles.block, styles.nutScroll)}>
                <table className={styles.nutTable} data-testid="recipe-nutrition-table">
                  <caption className={styles.srOnly}>{view === 'serving' ? 'Per serving' : 'Whole recipe'}</caption>
                  <thead>
                    <tr><th scope="col">Ingredient</th><th scope="col">kcal</th><th scope="col">Protein</th><th scope="col">Carbs</th><th scope="col">Fat</th></tr>
                  </thead>
                  <tbody>
                    {table.rows.map((r) => (
                      <tr key={r.index} data-testid="recipe-nutrition-row">
                        <td><b>{r.name}</b><em>{quantityText(r.grams)} g</em></td>
                        <td>{group(r.kcal)}</td>
                        <td>{r.protein}</td>
                        <td>{r.carbs}</td>
                        <td>{r.fat}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr data-testid="recipe-nutrition-total">
                      <td>{view === 'serving' ? 'Total per serving' : 'Total, whole recipe'}</td>
                      <td>{group(table.totals.kcal)}</td>
                      <td>{table.totals.protein} g</td>
                      <td>{table.totals.carbs} g</td>
                      <td>{table.totals.fat} g</td>
                    </tr>
                  </tfoot>
                </table>
              </PainterCard>
            </>
          ) : null}
        </div>

        {sharing ? (
          <ShareDialog
            mode="one"
            items={[{ kind: 'recipe', id: recipe.id, name: recipe.name, kcal: recipe.ingredients.length > 0 ? per.kcal : null, audience: recipe.audience, sharedWith: sharedWith.map((c) => c.id) }]}
            clients={recipe.clients}
            sharedAt={recipe.sharedAt}
            onClose={() => {
              setSharing(false);
              router.replace(`/nutrition/recipes/${recipe.id}`);
              router.refresh();
            }}
          />
        ) : null}
        {unsharing ? (
          <UnshareDialog
            name={recipe.name}
            count={unshareCount}
            onConfirm={async () => {
              const out = forAll ? await unshareEveryone('recipe', recipe.id) : await unshareRecipe(recipe.id, sharedWith.map((c) => c.id));
              if (!out.ok) return out.code;
              router.refresh();
              return null;
            }}
            onClose={() => setUnsharing(false)}
          />
        ) : null}
        {removing ? <RemoveDialog name={recipe.name} onConfirm={confirmRemove} onClose={() => setRemoving(false)} /> : null}
      </div>
    </div>
  );
}

/** The optional description under the name: two lines, then "See more" when it is longer (mockup B). */
function RecipeDescription({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || expanded) return;
    const check = () => setOverflows(el.scrollHeight > el.clientHeight + 1);
    check();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, expanded]);
  return (
    <div className={styles.viewDesc}>
      <p id={id} ref={ref} className={cx(styles.viewDescText, !expanded && styles.viewDescClamp)} data-testid="recipe-description">
        {text}
      </p>
      {overflows || expanded ? (
        <button type="button" className={styles.viewDescMore} aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded((e) => !e)} data-testid="recipe-description-more">
          {expanded ? 'See less' : 'See more'}
        </button>
      ) : null}
    </div>
  );
}

function UnshareDialog({ name, count, onConfirm, onClose }: { name: string; count: number; onConfirm: () => Promise<ErrorCode | null>; onClose: () => void }) {
  const [pending, setPending] = useState(false);
  const [code, setCode] = useState<ErrorCode | null>(null);
  return (
    <AdaptiveDialog
      historyId="unshare-recipe"
      title="Unshare this recipe?"
      titleSafe
      role="alertdialog"
      describedBy="unshare-recipe-text"
      busy={pending}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending} phSafe>Cancel</Button>
          <Button
            variant="danger"
            pending={pending}
            phSafe
            data-testid="unshare-confirm"
            onClick={() => {
              setPending(true);
              void onConfirm().then((c) => {
                setPending(false);
                if (c) setCode(c);
                else onClose();
              });
            }}
          >
            Unshare
          </Button>
        </>
      }
    >
      <p id="unshare-recipe-text" className={styles.hint}>
        {name.trim() || 'This recipe'} stops showing for {count === 1 ? '1 client' : `${count} clients`}. Meals they already logged keep their numbers.
      </p>
      {code ? <ErrorText code={code} /> : null}
    </AdaptiveDialog>
  );
}
