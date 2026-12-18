'use client';

import { useEffect, useRef, useState } from 'react';
import { nutrientsForServings, servingChoices, type ErrorCode, type FoodHit, type LoggableFood, type MealPlanSlot } from '@caltracker/shared';
import { AdaptiveDialog, Button, ErrorText, Segment, notAContact, type AdaptiveDialogHandle } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { newQuickItem, type NewItem } from '@/lib/meal-plan-builder';
import { openUsdaIngredient, searchIngredients } from '../recipes/actions';
import { searchPlanSources } from './actions';
import styles from './plans.module.css';

type Tab = 'recipes' | 'foods' | 'meals' | 'quick' | 'book';
const TABS: ReadonlyArray<{ value: Tab; label: string }> = [
  { value: 'recipes', label: 'Recipes' },
  { value: 'foods', label: 'Foods' },
  { value: 'meals', label: 'Coach meals' },
  { value: 'quick', label: 'Quick line' },
  { value: 'book', label: 'Recipe book' },
];
const kcalText = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const numOr0 = (s: string) => (Number.isFinite(Number(s.replace(',', '.'))) && s.trim() !== '' ? Number(s.replace(',', '.')) : 0);

/**
 * "Add to Tuesday lunch" (mockup 3): recipes, foods, coach meals, a quick line, or a recipe-book slot (the client picks
 * from the recipe book within a meal budget). The panel stays open so several can be added; "Offer a choice" makes the
 * next one an "or" option next to the meal's first item (up to 3).
 */
export function AddPanel({
  title,
  slot,
  canChoose,
  swapping,
  onAdd,
  onClose,
}: {
  title: string;
  slot: MealPlanSlot;
  /** The meal already has an item, so the next one can be offered as a choice. */
  canChoose: boolean;
  /** Replacing one item: choice and several adds do not apply; the panel closes after one. */
  swapping: boolean;
  /** Returns the refusal (plain words) or null when added. */
  onAdd: (item: NewItem, asChoice: boolean) => string | null;
  onClose: () => void;
}) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  const [tab, setTab] = useState<Tab>('recipes');
  const [q, setQ] = useState('');
  const [asChoice, setAsChoice] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [recipes, setRecipes] = useState<NewItem[]>([]);
  const [meals, setMeals] = useState<NewItem[]>([]);
  const [foods, setFoods] = useState<LoggableFood[]>([]);
  const [usda, setUsda] = useState<FoodHit[]>([]);
  const [food, setFood] = useState<{ food: LoggableFood; label: string; qty: string } | null>(null);
  const [servings, setServings] = useState('1');
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState<ReadonlySet<string>>(new Set());
  const [line, setLine] = useState({ name: '', kcal: '', protein: '', carbs: '', fat: '' });
  const seq = useRef(0);

  useEffect(() => {
    const mine = ++seq.current;
    const text = q.trim();
    if (tab === 'quick' || tab === 'book') return () => {};
    const t = setTimeout(() => {
      setBusy(true);
      const done = () => mine === seq.current && setBusy(false);
      if (tab === 'foods') {
        if (text.length < 2) return done();
        void searchIngredients(text).then((r) => {
          if (mine !== seq.current) return;
          setBusy(false);
          if (r.ok) {
            setFoods(r.foods);
            setUsda(r.usda);
            setError(null);
          } else setError(r.code);
        });
      } else {
        void searchPlanSources(text).then((r) => {
          if (mine !== seq.current) return;
          setBusy(false);
          if (r.ok) {
            setRecipes(r.recipes);
            setMeals(r.coachMeals);
            setError(null);
          } else setError(r.code);
        });
      }
    }, 200);
    return () => clearTimeout(t);
  }, [q, tab]);

  function add(item: NewItem, id: string) {
    const refusal = onAdd(item, asChoice && canChoose && !swapping);
    setProblem(refusal);
    if (refusal) return;
    if (swapping) return void ref.current?.close();
    setAdded((a) => new Set(a).add(id));
  }

  const recipeQty = Math.min(20, Math.max(0.25, numOr0(servings) || 1));
  const scaleRecipe = (r: NewItem): NewItem => ({ ...r, quantity: recipeQty, kcal: Math.round(r.kcal * recipeQty), protein: Math.round(r.protein * recipeQty * 10) / 10, carbs: Math.round(r.carbs * recipeQty * 10) / 10, fat: Math.round(r.fat * recipeQty * 10) / 10 });

  function pickFood(f: LoggableFood) {
    setFood({ food: f, label: servingChoices(f.snapshot.servings)[0]?.label ?? '100 g', qty: '1' });
  }
  async function pickUsda(h: FoodHit) {
    setBusy(true);
    const r = await openUsdaIngredient(h.fdcId);
    setBusy(false);
    if (r.ok) pickFood(r.food);
    else setError('ingredient_search_failed');
  }
  function foodItem(): NewItem | null {
    if (!food) return null;
    const option = servingChoices(food.food.snapshot.servings).find((o) => o.label === food.label);
    const qty = numOr0(food.qty);
    if (!option || !(qty > 0)) return null;
    const n = nutrientsForServings(food.food.snapshot, option, qty);
    return { kind: 'food', refId: food.food.versionId, servingLabel: option.label, quantity: qty, name: food.food.snapshot.name, kcal: n.kcal, protein: n.protein, carbs: n.carbs, fat: n.fat };
  }

  const lineMacros = { kcal: numOr0(line.kcal), protein: numOr0(line.protein), carbs: numOr0(line.carbs), fat: numOr0(line.fat) };
  const lineOk = tab === 'book' ? lineMacros.kcal > 0 : line.name.trim() !== '' && line.kcal.trim() !== '';

  return (
    <AdaptiveDialog
      ref={ref}
      historyId="meal-plan-add"
      title={title}
      titleSafe
      subtitle={swapping ? 'Pick what replaces it.' : undefined}
      onClose={onClose}
      size="medium"
      fullScreenOnPhone
      footer={
        <Button onClick={() => void ref.current?.close()} data-testid="add-done" phSafe>
          Done
        </Button>
      }
    >
      <Segment options={TABS} value={tab} onChange={(t) => { setTab(t); setQ(''); setProblem(null); setFood(null); }} aria-label={`Add to ${slot}`} />
      {canChoose && !swapping && tab !== 'book' ? (
        <label className={styles.check}>
          <input type="checkbox" checked={asChoice} onChange={(e) => setAsChoice(e.target.checked)} data-testid="offer-choice" />
          <span>
            <strong>Offer a choice</strong>
            <span className={styles.hint} style={{ display: 'block' }}>The client picks one of up to 3 options for this meal.</span>
          </span>
        </label>
      ) : null}
      {problem ? <ErrorText code="meal_plan_invalid" safe>{problem}</ErrorText> : null}

      {tab === 'recipes' || tab === 'meals' || tab === 'foods' ? (
        <div className={styles.field}>
          <input className={styles.input} type="search" role="searchbox" aria-label={tab === 'recipes' ? 'Search recipes' : tab === 'meals' ? 'Search coach meals' : 'Search foods'} placeholder={tab === 'recipes' ? 'Search recipes' : tab === 'meals' ? 'Search coach meals' : 'Search foods'} value={q} onChange={(e) => setQ(e.target.value)} data-testid="plan-search" {...notAContact('plan-search')} autoCorrect="off" spellCheck={false} />
          {tab === 'recipes' ? (
            <label className={styles.field}>
              <span className={styles.hint}>Servings</span>
              <input className={cx(styles.input, styles.num)} inputMode="decimal" value={servings} onChange={(e) => setServings(e.target.value)} aria-label="Servings" />
            </label>
          ) : null}
          {error ? <ErrorText code={error} /> : null}
          {tab === 'recipes' || tab === 'meals' ? (
            <ul className={styles.results} aria-label={tab === 'recipes' ? 'Recipes found' : 'Coach meals found'} aria-busy={busy}>
              {(tab === 'recipes' ? recipes : meals).map((r) => {
                const item = tab === 'recipes' ? scaleRecipe(r) : r;
                const id = `${r.kind}-${r.refId}`;
                return (
                  <li key={id}>
                    <button type="button" className={styles.result} onClick={() => add(item, id)} data-testid="plan-result">
                      <span>{r.name}</span>
                      <span className={cx(styles.hint, styles.num)}>
                        {kcalText(item.kcal)} kcal {added.has(id) ? <span className={styles.added}>Added</span> : null}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : food ? (
            <div className={styles.note} data-testid="food-amount">
              <span className={styles.label}>{food.food.snapshot.name}</span>
              <div className={styles.row2}>
                <input className={cx(styles.input, styles.num)} inputMode="decimal" aria-label="Amount" value={food.qty} onChange={(e) => setFood({ ...food, qty: e.target.value })} />
                <select className={styles.select} aria-label="Serving" value={food.label} onChange={(e) => setFood({ ...food, label: e.target.value })}>
                  {servingChoices(food.food.snapshot.servings).map((o) => <option key={o.label} value={o.label}>{o.label}</option>)}
                </select>
              </div>
              <div className={styles.footerRow}>
                <Button variant="secondary" size="compact" onClick={() => setFood(null)} phSafe>Back</Button>
                <Button size="compact" disabled={foodItem() === null} onClick={() => { const it = foodItem(); if (it) { add(it, `food-${food.food.versionId}`); setFood(null); } }} data-testid="food-add" phSafe>Add</Button>
              </div>
            </div>
          ) : (
            <ul className={styles.results} aria-label="Foods found" aria-busy={busy}>
              {foods.map((f) => (
                <li key={f.versionId}>
                  <button type="button" className={styles.result} onClick={() => pickFood(f)} data-testid="plan-result">
                    <span>{f.snapshot.name}{f.snapshot.brand ? `, ${f.snapshot.brand}` : ''}</span>
                    <span className={cx(styles.hint, styles.num)}>{kcalText(f.snapshot.per100g.kcal)} kcal per 100 g {added.has(`food-${f.versionId}`) ? <span className={styles.added}>Added</span> : null}</span>
                  </button>
                </li>
              ))}
              {usda.map((h) => (
                <li key={h.fdcId}>
                  <button type="button" className={styles.result} onClick={() => void pickUsda(h)} data-testid="plan-result">
                    <span>{h.name}{h.brand ? `, ${h.brand}` : ''}</span>
                    <span className={cx(styles.hint, styles.num)}>{kcalText(h.kcal)} kcal per 100 g</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <div className={styles.field}>
          {tab === 'book' ? <p className={styles.hint}>The client picks from their recipe book for this meal. Set the budget their picks should land within (10%).</p> : null}
          <label className={styles.field}>
            <span className={styles.hint}>Name</span>
            <input className={styles.input} value={line.name} maxLength={40} placeholder={tab === 'book' ? 'Pick from recipe book' : 'Name'} onChange={(e) => setLine({ ...line, name: e.target.value })} aria-label="Name" data-testid="line-name" />
          </label>
          <div className={styles.row4}>
            {(['kcal', 'protein', 'carbs', 'fat'] as const).map((k) => (
              <label key={k} className={styles.field}>
                <span className={styles.hint}>{k === 'kcal' ? 'kcal' : k === 'protein' ? 'Protein g' : k === 'carbs' ? 'Carbs g' : 'Fat g'}</span>
                <input className={cx(styles.input, styles.num)} inputMode="decimal" value={line[k]} onChange={(e) => setLine({ ...line, [k]: e.target.value })} aria-label={k === 'kcal' ? (tab === 'book' ? 'Budget kcal' : 'kcal') : `${k} g`} data-testid={`line-${k}`} />
              </label>
            ))}
          </div>
          <div className={styles.footerRow}>
            <Button
              size="compact"
              disabled={!lineOk}
              disabledReason={tab === 'book' ? 'Set a calorie budget' : 'Add a name and calories'}
              data-testid="line-add"
              onClick={() => {
                add(tab === 'book' ? newQuickItem.pick(line.name, lineMacros) : newQuickItem.quick(line.name, lineMacros), `line-${Date.now()}`);
                setLine({ name: '', kcal: '', protein: '', carbs: '', fat: '' });
              }}
              phSafe
            >
              Add
            </Button>
          </div>
        </div>
      )}
    </AdaptiveDialog>
  );
}
