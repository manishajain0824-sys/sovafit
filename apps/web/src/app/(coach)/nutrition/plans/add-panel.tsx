'use client';

import { useEffect, useRef, useState } from 'react';
import { mealLeft, nutrientsForServings, servingChoices, type ErrorCode, type FoodHit, type LoggableFood, type MealLeftInput, type MealPlanSlot } from '@caltracker/shared';
import { AdaptiveDialog, Button, ErrorText, Segment, notAContact } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { UndoToast } from '@/components/forms/undo-toast';
import { dayName, newQuickItem, numOr0, type NewItem } from '@/lib/meal-plan-builder';
import { openUsdaIngredient, searchIngredients } from '../recipes/actions';
import { searchPlanSources } from './actions';
import { groupNumber } from '@caltracker/shared';
import styles from './plans.module.css';

type Tab = 'recipes' | 'foods' | 'meals' | 'quick';
const TABS: ReadonlyArray<{ value: Tab; label: string }> = [
  { value: 'recipes', label: 'Recipes' },
  { value: 'foods', label: 'Foods' },
  { value: 'meals', label: 'Coach meals' },
  { value: 'quick', label: 'Quick line' },
];
const MACROS = ['kcal', 'protein', 'carbs', 'fat'] as const;
const macroLabel = (k: (typeof MACROS)[number]) => (k === 'kcal' ? 'kcal' : k === 'protein' ? 'Protein g' : k === 'carbs' ? 'Carbs g' : 'Fat g');
const EMPTY = { name: '', kcal: '', protein: '', carbs: '', fat: '' };
const kcalText = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const minus = (n: number) => (n < 0 ? `\u2212${groupNumber(-n)}` : groupNumber(n));
const GRAMS = ['protein', 'carbs', 'fat'] as const;
const WEEK = [1, 2, 3, 4, 5, 6, 7] as const;

/** The message after an add or a copy, with Undo (all days at once). */
export type AddedNotice = { id: number; text: string; undo: () => void; done: () => void };

/** The Days row: a chip per day and "Every day". `own` is the meal's own day (tinted, can't be picked); a dot marks a day that already has this meal. */
function DayRow({ days, onDays, own, dots }: { days: ReadonlySet<number>; onDays: (d: ReadonlySet<number>) => void; own?: number; dots?: ReadonlySet<number> }) {
  const toggle = (d: number) => {
    const next = new Set(days);
    if (!next.delete(d)) next.add(d);
    // An add always has at least one day; a copy (own day set) may have none.
    if (next.size > 0 || own !== undefined) onDays(next);
  };
  return (
    <div className={styles.days} role="group" aria-label="Days">
      <b>Days</b>
      <button type="button" className={cx(styles.quietLink, styles.everyDay)} onClick={() => onDays(new Set(WEEK.filter((d) => d !== own)))} data-testid="every-day">Every day</button>
      <div className={styles.dayChips}>
        {WEEK.map((d) => (
          <button key={d} type="button" className={cx(styles.dayChipBtn, d === own && styles.dayOwn)} aria-pressed={d === own ? undefined : days.has(d)} disabled={d === own} aria-label={dots?.has(d) ? `${dayName(d)}, already has this meal` : undefined} onClick={() => toggle(d)} data-testid={`day-chip-${d}`}>
            {dayName(d)}
            {dots?.has(d) ? <span className={styles.dayDot} aria-hidden="true" /> : null}
          </button>
        ))}
      </div>
    </div>
  );
}

const FORK = <svg viewBox="0 0 24 24"><path d="M8 3v6a2 2 0 0 0 2 2v10M6 3v5M10 3v5M16 21V3c-1.6 1-2.5 3-2.5 5.5S14.4 12 16 12" /></svg>;

/** What the drawer's top box needs (drawing v7): the day's name and goal, and each meal of that day with its total. Null = no goal, no box. */
export type AddPanelLeft = { day: string } & Omit<MealLeftInput, 'typed'>;

/**
 * "Add lunch" / "Monday breakfast" (Addendum 4; drawing-v4 of 2026-12-30): the same solid right drawer as Edit calories on iPad, a full-screen sheet on phone,
 * opened by a tap on a cell. Recipes,
 * foods, coach meals or a quick line, one tap for every day picked in the Days row. Under "Let the client choose":
 * "Offer a choice" makes the next one an "or" option next to the meal's first item (up to 3); "Client picks from recipe
 * book" adds a slot with a budget instead. A filled meal opens with Swap, Remove and copying to other days.
 */
export function AddPanel({
  title: given,
  dayTitle = '',
  slot,
  canChoose,
  swapping,
  onAdd,
  onCancelSwap,
  onClose,
  current,
  onSwapItem,
  onRemoveItem,
  suggestions = [],
  left = null,
  day = 1,
  busyDays = [],
  onCopy,
  notice = null,
}: {
  /** A fixed title ("Swap Monday lunch"), or null: "Add lunch" for an empty cell, `dayTitle` for a filled one. */
  title?: string | null;
  dayTitle?: string;
  slot: MealPlanSlot;
  /** The meal already has an item, so the next one can be offered as a choice. */
  canChoose: boolean;
  /** The name of the item being replaced: choice and several adds do not apply, and one pick ends it. Null when adding. */
  swapping: string | null;
  /** Returns the refusal (plain words) or null when added. */
  onAdd: (item: NewItem, asChoice: boolean, days: readonly number[]) => string | null;
  /** The tapped day (1 = Monday). */
  day?: number;
  /** Days of this week that already have something in this meal. */
  busyDays?: readonly number[];
  /** "Copy to N days" for the meal in the cell. */
  onCopy?: (days: readonly number[]) => string | null;
  notice?: AddedNotice | null;
  onCancelSwap: () => void;
  /** The drawer closed (×, Esc, Back). */
  onClose: () => void;
  /** The meal now in the cell, each with Swap and Remove. */
  current: ReadonlyArray<{ key: string; name: string; kcal: number }>;
  onSwapItem: (key: string) => void;
  onRemoveItem: (key: string) => void;
  /** Up to 3 other meals the plan already uses for this slot (Addendum 5 g6): shown on the Recipes tab of a swap before anything is typed. `meta` is the line under the name. */
  suggestions?: ReadonlyArray<{ item: NewItem; meta: string }> | undefined;
  /** The day's goal and meals, for the "kcal left" box on top; null when there is no goal. */
  left?: AddPanelLeft | null;
}) {
  const [tab, setTab] = useState<Tab>('recipes');
  const [q, setQ] = useState('');
  const [asChoice, setAsChoice] = useState(false);
  const [book, setBook] = useState(false);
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
  const [line, setLine] = useState(EMPTY);
  const [budget, setBudget] = useState(EMPTY);
  // A tap on a filled cell opens on the meal itself (drawing-v4); it stays that way for as long as the drawer is open.
  const [filled] = useState(() => current.length > 0 && swapping === null);
  const [days, setDays] = useState<ReadonlySet<number>>(() => new Set([day]));
  const [copyDays, setCopyDays] = useState<ReadonlySet<number>>(new Set());
  const [choose, setChoose] = useState(false);
  // A swap replaces one item on one day; a filled cell's adds go next to the meal on its own day (its Days row copies).
  const addDays = swapping !== null || filled ? [day] : [...days];
  const title = given ?? (filled ? dayTitle : `Add ${slot.toLowerCase()}`);
  const addLabel = addDays.length > 1 ? `Add to ${addDays.length}` : 'Add';
  const seq = useRef(0);

  useEffect(() => {
    const mine = ++seq.current;
    const text = q.trim();
    if (tab === 'quick') return () => {};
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
        }).catch(() => {
          if (mine !== seq.current) return;
          setBusy(false);
          setError('ingredient_search_failed');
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
        }).catch(() => {
          if (mine !== seq.current) return;
          setBusy(false);
          setError('ingredient_search_failed');
        });
      }
    }, 200);
    return () => clearTimeout(t);
  }, [q, tab]);

  function add(item: NewItem, id: string, choice = asChoice) {
    const refusal = onAdd(item, choice && canChoose, addDays);
    setProblem(refusal);
    if (refusal) return false;
    setAdded((a) => new Set(a).add(id));
    return true;
  }

  const recipeQty = Math.min(20, Math.max(0.25, numOr0(servings) || 1));
  const scaleRecipe = (r: NewItem): NewItem => ({ ...r, quantity: recipeQty, kcal: Math.round(r.kcal * recipeQty), protein: Math.round(r.protein * recipeQty * 10) / 10, carbs: Math.round(r.carbs * recipeQty * 10) / 10, fat: Math.round(r.fat * recipeQty * 10) / 10 });

  function pickFood(f: LoggableFood) {
    setFood({ food: f, label: servingChoices(f.snapshot.servings)[0]?.label ?? '100 g', qty: '1' });
  }
  async function pickUsda(h: FoodHit) {
    setBusy(true);
    try {
      const r = await openUsdaIngredient(h.fdcId);
      if (r.ok) pickFood(r.food);
      else setError('ingredient_search_failed');
    } catch {
      setError('ingredient_search_failed');
    } finally {
      setBusy(false);
    }
  }
  function foodItem(): NewItem | null {
    if (!food) return null;
    const option = servingChoices(food.food.snapshot.servings).find((o) => o.label === food.label);
    const qty = numOr0(food.qty);
    if (!option || !(qty > 0)) return null;
    const n = nutrientsForServings(food.food.snapshot, option, qty);
    return { kind: 'food', refId: food.food.versionId, servingLabel: option.label, quantity: qty, name: food.food.snapshot.name, kcal: n.kcal, protein: n.protein, carbs: n.carbs, fat: n.fat };
  }

  const showSuggestions = swapping !== null && !asChoice && tab === 'recipes' && q.trim() === '' && suggestions.length > 0;
  const macros = (m: typeof EMPTY) => ({ kcal: numOr0(m.kcal), protein: numOr0(m.protein), carbs: numOr0(m.carbs), fat: numOr0(m.fat) });
  // Drawing v7 screen 2: what is being typed (the recipe-book budget, or a quick line) counts down before it is added.
  // A swap replaces the meal and an offered choice is eaten instead of it, so neither is counted on top.
  // A recipe-book slot always adds on top, choice or not.
  const replaces = swapping !== null || (!book && asChoice && canChoose);
  const typed = replaces ? null : book ? macros(budget) : tab === 'quick' ? macros(line) : null;
  const lf = left ? mealLeft({ goal: left.goal, slot: left.slot, meals: left.meals, typed }) : null;
  const useEach = lf?.aboutEach ?? null;
  const searchLabel = tab === 'recipes' ? 'Search recipes' : tab === 'meals' ? 'Search coach meals' : 'Search foods';
  const row = (id: string, name: string, meta: string, onPick: () => void) => (
    <li key={id}>
      <button type="button" className={styles.irow} onClick={onPick} data-testid="plan-result" aria-label={swapping !== null && !asChoice ? `Swap ${swapping} for ${name}` : undefined}>
        <span className={styles.thumb} aria-hidden="true">{FORK}</span>
        <span className={styles.rowText}>
          <b>{name}</b>
          <span className={cx(styles.meta, styles.num)}>{meta}</span>
        </span>
        <span className={cx(styles.chip, added.has(id) && styles.chipAdded)}>{added.has(id) ? 'Added' : swapping !== null && !asChoice ? 'Swap' : addLabel}</span>
      </button>
    </li>
  );

  return (
    <AdaptiveDialog historyId="meal-plan-add" dirty={[...Object.values(line), ...Object.values(budget)].some((v) => v.trim() !== '')} side fullScreenOnPhone titleSafe title={title} onClose={onClose} className={cx(styles.addDrawer)}>
    <section className={cx(styles.panelWrap, styles.panel)} aria-label={title} data-testid="add-panel">
      {left && lf ? (
        <div className={styles.leftBox} data-testid="left-box">
          <div className={styles.leftSub} data-testid="left-line">{[left.day, `goal ${groupNumber(left.goal.kcal)}`, ...lf.filled.map((f) => `${f.slot.toLowerCase()} ${groupNumber(f.kcal)}`)].join(' \u00b7 ')}</div>
          <b className={cx(styles.leftKcal, styles.num, lf.kcal < 0 && styles.leftOver)} data-testid="left-kcal" aria-live="polite">{minus(lf.kcal)}{' '}<small>kcal left</small></b>
          <div className={styles.leftBar} aria-hidden="true">
            <span className={styles.leftUsed} style={{ width: `${lf.usedShare * 100}%` }} />
            <span className={styles.leftTyped} style={{ width: `${lf.typedShare * 100}%` }} />
          </div>
          {lf.aboutEach !== null ? (
            <div className={cx(styles.leftSub, styles.leftEmpty)} data-testid="left-empty">
              {[lf.afterThis ? `After this ${left.slot.toLowerCase()}` : null, `${lf.emptyMeals} ${lf.emptyMeals === 1 ? 'meal' : 'meals'} empty`, `about ${groupNumber(lf.aboutEach)} each`].filter(Boolean).join(' \u00b7 ')}
            </div>
          ) : null}
          {GRAMS.some((k) => lf[k] !== null) ? (
            <div className={styles.leftGrams} data-testid="left-grams">
              {GRAMS.map((k) => {
                const v = lf[k];
                return v === null ? null : <div key={k}><b className={cx(styles.num, v < 0 && styles.leftOver)}>{minus(v)} g</b>{' '}<span>{k} left</span>{' '}</div>;
              })}
            </div>
          ) : null}
        </div>
      ) : null}
      {filled && swapping === null && current.length > 0 ? (
        <div className={styles.mealCard} data-testid="meal-card">
          <ul className={styles.mealItems} aria-label="Meal now in this cell">
            {current.map((c) => (
              <li key={c.key}>
                <div className={styles.mealHead}>
                  <span className={styles.thumb} aria-hidden="true">{FORK}</span>
                  <span className={styles.rowText}><b>{c.name}</b><span className={cx(styles.meta, styles.num)}>{groupNumber(Math.round(c.kcal))} kcal</span></span>
                </div>
                <div className={styles.mealActions}>
                  <button type="button" className={styles.mealBtn} onClick={() => onSwapItem(c.key)} aria-label={current.length > 1 ? `Swap ${c.name}` : undefined} data-testid="swap-item-in-panel">Swap</button>
                  <button type="button" className={styles.mealBtn} onClick={() => onRemoveItem(c.key)} aria-label={`Remove ${c.name}`} data-testid="remove-item-in-panel">Remove</button>
                </div>
              </li>
            ))}
          </ul>
          {onCopy ? (
            <>
              <DayRow days={copyDays} onDays={(d) => { setCopyDays(d); setProblem(null); }} own={day} dots={new Set(busyDays.filter((d) => d !== day))} />
              {busyDays.some((d) => d !== day && copyDays.has(d)) ? <span className={styles.meta} data-testid="copy-next-to">Added next to what is there.</span> : null}
              {copyDays.size > 0 ? (
                <Button onClick={() => { const refusal = onCopy([...copyDays]); setProblem(refusal); if (!refusal) setCopyDays(new Set()); }} data-testid="copy-days" phSafe>
                  Copy to {copyDays.size} {copyDays.size === 1 ? 'day' : 'days'}
                </Button>
              ) : null}
            </>
          ) : null}
        </div>
      ) : current.length > 0 ? (
        <ul className={styles.currentMeal} aria-label="Meal now in this cell">
          {current.map((c) => (
            <li key={c.key} className={styles.currentRow}>
              <span className={styles.rowText}><b>{c.name}</b><span className={styles.meta}>{groupNumber(Math.round(c.kcal))} kcal</span></span>
              {swapping === null ? <button type="button" className={styles.quietLink} onClick={() => onSwapItem(c.key)} data-testid="swap-item-in-panel">Swap</button> : null}
              <button type="button" className={styles.quietLink} onClick={() => onRemoveItem(c.key)} aria-label={`Remove ${c.name}`} data-testid="remove-item-in-panel">Remove</button>
            </li>
          ))}
        </ul>
      ) : null}
      {swapping !== null ? (
        <div className={styles.swapNote}>
          <span className={styles.meta}>{asChoice && canChoose ? `Pick an option to offer next to ${swapping}.` : `Pick what replaces ${swapping}.`}</span>
          <button type="button" className={styles.quietLink} onClick={onCancelSwap} data-testid="swap-cancel">Cancel</button>
        </div>
      ) : null}
      {!filled && swapping === null ? <DayRow days={days} onDays={(d) => { setDays(d); setProblem(null); }} /> : null}
      <Segment className={cx(styles.sources)} options={TABS} value={tab} onChange={(t) => { setTab(t); setQ(''); setProblem(null); setFood(null); }} aria-label={`Add to ${slot}`} />
      {problem ? <ErrorText code="meal_plan_invalid" safe>{problem}</ErrorText> : null}
      {asChoice && tab !== 'recipes' ? <span className={styles.choosingTag} data-testid="choice-tag">Offering a choice</span> : null}

      {tab !== 'quick' ? (
        <>
          <div className={styles.searchRow}>
            <label className={styles.searchField}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>
              <input type="search" role="searchbox" enterKeyHint="search" aria-label={searchLabel} placeholder={searchLabel} value={q} onChange={(e) => setQ(e.target.value)} data-testid="plan-search" ref={(el) => el?.setAttribute('autofocus', '')} {...notAContact('plan-search')} autoCorrect="off" autoCapitalize="off" spellCheck={false} />
            </label>
            {tab === 'recipes' ? (
              <label className={styles.servings}>
                <span className={styles.meta}>Servings</span>
                <input className={cx(styles.input, styles.num)} inputMode="decimal" value={servings} onChange={(e) => setServings(e.target.value)} aria-label="Servings" />
              </label>
            ) : null}
          </div>
          {error ? <ErrorText code={error} /> : null}
          {showSuggestions ? <span className={styles.meta} data-testid="swap-suggestions-title">Suggestions for {swapping}</span> : null}
          {showSuggestions ? (
            <ul className={styles.results} aria-label="Swap suggestions">
              {suggestions.map((sug) => {
                const id = `sug-${sug.item.kind}-${sug.item.refId}-${sug.item.name}-${sug.item.kcal}`;
                return (
                  <li key={id}>
                    <button type="button" className={styles.irow} onClick={() => add(sug.item, id)} data-testid="swap-suggestion" aria-label={`Swap ${swapping} for ${sug.item.name}`}>
                      <span className={styles.thumb} aria-hidden="true">{FORK}</span>
                      <span className={styles.rowText}>
                        <b>{sug.item.name}</b>
                        <span className={cx(styles.meta, styles.num)}>{sug.meta}</span>
                      </span>
                      <span className={styles.chip}>Swap</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : tab === 'recipes' || tab === 'meals' ? (
            <ul className={styles.results} aria-label={tab === 'recipes' ? 'Recipes found' : 'Coach meals found'} aria-busy={busy}>
              {(tab === 'recipes' ? recipes : meals).map((r) => {
                const item = tab === 'recipes' ? scaleRecipe(r) : r;
                const id = `${r.kind}-${r.refId}`;
                // Drawing v7: recipe rows show protein, carbs and fat (the servings are in the Servings box above).
                return row(id, r.name, tab === 'recipes' ? `${kcalText(item.kcal)} kcal · P ${Math.round(item.protein)} · C ${Math.round(item.carbs)} · F ${Math.round(item.fat)}` : `${kcalText(item.kcal)} kcal`, () => add(item, id));
              })}
            </ul>
          ) : food ? (
            <div className={styles.nest} data-testid="food-amount">
              <b>{food.food.snapshot.name}</b>
              <div className={styles.row2}>
                <input className={cx(styles.input, styles.num)} inputMode="decimal" aria-label="Amount" value={food.qty} onChange={(e) => setFood({ ...food, qty: e.target.value })} />
                <select className={styles.select} aria-label="Serving" value={food.label} onChange={(e) => setFood({ ...food, label: e.target.value })}>
                  {servingChoices(food.food.snapshot.servings).map((o) => <option key={o.label} value={o.label}>{o.label}</option>)}
                </select>
              </div>
              <div className={styles.footerRow}>
                <Button variant="secondary" size="compact" onClick={() => setFood(null)} phSafe>Back</Button>
                <Button size="compact" disabled={foodItem() === null} onClick={() => { const it = foodItem(); if (it) { add(it, `food-${food.food.versionId}`); setFood(null); } }} data-testid="food-add" phSafe>{swapping !== null && !asChoice ? 'Swap' : addLabel}</Button>
              </div>
            </div>
          ) : (
            <ul className={styles.results} aria-label="Foods found" aria-busy={busy}>
              {foods.map((f) => row(`food-${f.versionId}`, `${f.snapshot.name}${f.snapshot.brand ? `, ${f.snapshot.brand}` : ''}`, `${kcalText(f.snapshot.per100g.kcal)} kcal per 100 g`, () => pickFood(f)))}
              {usda.map((h) => row(`usda-${h.fdcId}`, `${h.name}${h.brand ? `, ${h.brand}` : ''}`, `${kcalText(h.kcal)} kcal per 100 g`, () => void pickUsda(h)))}
            </ul>
          )}
        </>
      ) : (
        <div className={styles.field}>
          <label className={styles.field}>
            <span className={styles.meta}>Name</span>
            <input className={styles.input} value={line.name} maxLength={40} placeholder="Name" onChange={(e) => setLine({ ...line, name: e.target.value })} aria-label="Name" data-testid="line-name" />
          </label>
          <div className={styles.row4}>
            {MACROS.map((k) => (
              <label key={k} className={styles.field}>
                <span className={styles.meta}>{macroLabel(k)}</span>
                <input className={cx(styles.input, styles.num)} inputMode="decimal" value={line[k]} onChange={(e) => setLine({ ...line, [k]: e.target.value })} aria-label={k === 'kcal' ? 'kcal' : `${k} g`} data-testid={`line-${k}`} />
              </label>
            ))}
          </div>
          <div className={styles.footerRow}>
            <Button size="compact" disabled={!(line.name.trim() !== '' && line.kcal.trim() !== '')} disabledReason="Add a name and calories" data-testid="line-add" onClick={() => { if (add(newQuickItem.quick(line.name, macros(line)), `line-${Date.now()}`)) setLine(EMPTY); }} phSafe>
              {swapping !== null && !asChoice ? 'Swap' : addLabel}
            </Button>
          </div>
        </div>
      )}

      {tab === 'recipes' ? (
        <>
          <div className={styles.choose}>
            <button type="button" className={styles.chooseRow} aria-expanded={choose} onClick={() => setChoose(!choose)} data-testid="let-choose">
              <b>Let the client choose</b>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d={choose ? 'M6 9l6 6 6-6' : 'M9 6l6 6-6 6'} /></svg>
            </button>
            {choose ? (
              <>
                <div className={styles.chooseItem}>
                  <label className={styles.check}>
                    <input type="checkbox" checked={asChoice} onChange={(e) => setAsChoice(e.target.checked)} data-testid="offer-choice" />
                    <b>Offer a choice</b>
                  </label>
                  <span className={styles.meta}>Up to 3 options for this meal</span>
                </div>
                {swapping === null ? (
                  <div className={styles.chooseItem}>
                    <label className={styles.check}>
                      <input type="checkbox" checked={book} onChange={(e) => setBook(e.target.checked)} data-testid="book-toggle" />
                      <b>Client picks from recipe book</b>
                    </label>
                    <span className={styles.meta}>Set a budget for this meal. The client picks any recipe you shared and sees how it compares.</span>
                    {book ? (
                      <>
                        <div className={styles.row4}>
                          {MACROS.map((k) => (
                            <label key={k} className={styles.field}>
                              <span className={styles.meta}>{macroLabel(k)}</span>
                              <input className={cx(styles.input, styles.num)} inputMode="decimal" value={budget[k]} onChange={(e) => setBudget({ ...budget, [k]: e.target.value })} aria-label={k === 'kcal' ? 'Budget kcal' : `Budget ${k} g`} data-testid={`book-${k}`} />
                            </label>
                          ))}
                        </div>
                        {useEach !== null && budget.kcal.trim() === '' ? (
                          <button type="button" className={styles.useChip} onClick={() => setBudget({ ...budget, kcal: String(useEach) })} data-testid="book-use">Use {groupNumber(useEach)}</button>
                        ) : null}
                        <div className={styles.footerRow}>
                          <Button size="compact" variant="secondary" disabled={!(macros(budget).kcal > 0)} disabledReason="Set a calorie budget" data-testid="book-add" onClick={() => { if (add(newQuickItem.pick('', macros(budget)), `book-${Date.now()}`, false)) { setBudget(EMPTY); setBook(false); } }} phSafe>
                            {addDays.length > 1 ? `Add recipe-book slot to ${addDays.length}` : 'Add recipe-book slot'}
                          </Button>
                        </div>
                      </>
                    ) : null}
                  </div>
                ) : null}
              </>
            ) : null}
          </div>
          <p className={styles.meta}>Recipes in this plan are shared with a client when you assign the plan to them.</p>
        </>
      ) : null}
      {notice ? <div className={styles.panelToast}><UndoToast key={notice.id} text={notice.text} inline onDone={notice.done} onUndo={notice.undo} /></div> : null}
    </section>
    </AdaptiveDialog>
  );
}
