'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import {
  checkAll,
  draftAverage,
  draftDayItems,
  draftDayTotals,
  draftMonthName,
  draftWeek,
  itemMacros,
  leaveOuts,
  MEAL_PLAN_LIMITS,
  mealPlanEnd,
  mealRange,
  mealSwapChoice,
  searchDishes,
  weeksUntil,
  type IsoDate,
  type MealItem,
  type MealPlace,
  type MealSource,
  type SwapChoice,
} from '@caltracker/shared';
import { giveMealToBuilder } from '@/lib/sova/builder-handoff';
import { savedOuts, type MealReads, type SovaMealDraft } from '@/lib/sova/meal';
import { DEFAULT_WEEKS, isSavedPlan, kcalWords, leaveWords, type MealCard } from '@/lib/sova/meal-cards';
import { mealPlanLink } from '@/lib/sova/routes';
import { whoWords } from '@/lib/sova/workout-cards';
import { useDraftOwner } from '@/lib/use-page-draft';
import { ChipButton, ChipRow } from './chat-bits';
import { ChevronIcon, WarnIcon } from './icons';
import meal from './meal.module.css';
import base from './sova.module.css';
import { LAST_WEEK } from './workout-draft-card';
import styles from './workout.module.css';

// The meal plan draft, the swap and the start (drawing meal-v2, screens 2 to 4). Everything here happens in this page:
// nothing is saved, and no tap asks the model.

export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const everyWords = (weeks: number): string => (weeks === 1 ? 'every week' : `every ${weeks} weeks`);
const weeksWords = (n: number) => `${n} ${n === 1 ? 'week' : 'weeks'}`;
const portions = (n: number) => `${n} ${n === 1 ? 'serving' : 'servings'}`;
const from = (s: MealSource, quantity: number) =>
  s.kind === 'recipe' ? `your recipe, ${portions(quantity)}` : `food database, ${quantity === 1 ? s.serving : `${quantity} × ${s.serving}`}`;
const capital = (s: string) => s[0]!.toUpperCase() + s.slice(1);

export function MealPlanName({ draft }: { draft: SovaMealDraft }) {
  return (
    <div className={base.row}>
      <span className={base.grow}>
        <b>{draft.plan.name}</b>
        <small>
          Repeats {everyWords(draft.plan.cycleWeeks)} · averages {kcalWords(draftAverage(draft.plan).kcal)} kcal a day
        </small>
      </span>
    </div>
  );
}

export function MealDraftCard({
  card,
  live,
  inert,
  stale,
  onMeal,
  onChange,
  onAssign,
  onLeave,
}: {
  card: Extract<MealCard, { kind: 'draft' }>;
  live: boolean;
  /** Not tappable for now, but not replaced either (a question is running, or "Discard this draft?" is below). */
  inert: boolean;
  stale: string;
  onMeal: (item: MealItem) => void;
  onChange: () => void;
  onAssign: () => void;
  onLeave: () => void;
}) {
  const { draft } = card;
  const { plan } = draft;
  const [week, setWeek] = useState(card.at?.week ?? 1);
  const [day, setDay] = useState(card.at?.day ?? 1);
  const owner = useDraftOwner();
  const saved = isSavedPlan(draft);
  const buttons = (
    <div className={`${base.btns} ${styles.btns}`}>
      <button type="button" className={`${base.btn} ${base.sec}`} onClick={onChange}>
        Change
      </button>
      <button type="button" className={`${base.btn} ${base.pri}`} onClick={onAssign}>
        Assign
      </button>
    </div>
  );
  if (!live) {
    return (
      <fieldset className={`${base.hero} ${styles.hero} ${styles.off}`} disabled aria-label="Draft meal plan">
        <p className={base.lab}>Draft meal plan</p>
        <p className={base.fine}>{stale}</p>
        {buttons}
      </fieldset>
    );
  }
  const total = draftDayTotals(plan, week, day);
  const leaves = leaveWords(draft);
  return (
    <fieldset className={`${base.hero} ${styles.hero}`} disabled={inert} aria-label="Draft meal plan">
      <p className={base.lab}>Draft meal plan · {saved ? 'in your meal plans' : 'not saved'}</p>
      <MealPlanName draft={draft} />
      {leaves ? <p className={meal.tint}>{leaves}</p> : null}
      {draft.tainted ? (
        <p className={base.warn}>
          <WarnIcon />
          Suggested after reading client messages: check it
        </p>
      ) : null}
      {plan.cycleWeeks > 1 ? (
        <div className={meal.weeks} role="tablist" aria-label="Week">
          {Array.from({ length: plan.cycleWeeks }, (_, i) => i + 1).map((w) => (
            <button key={w} type="button" role="tab" aria-selected={w === week} onClick={() => setWeek(w)}>
              Week {w}
            </button>
          ))}
        </div>
      ) : null}
      {plan.note ? (
        <div className={`${base.msg} ${styles.note}`}>
          Note for {draft.clients.length ? whoWords(draft.clients) : 'the client'}: {plan.note}
        </div>
      ) : null}
      <div className={styles.days} role="tablist" aria-label="Day">
        {DAYS.map((name, i) => (
          <button key={name} type="button" role="tab" className={meal.tab} aria-selected={day === i + 1} aria-label={name} onClick={() => setDay(i + 1)}>
            {name.slice(0, 3)}
          </button>
        ))}
      </div>
      <div>
        {draftDayItems(plan, week, day).map((i) => {
          const kcal = itemMacros(i).kcal;
          return (
            <button key={i.slot} type="button" className={meal.meal} aria-label={`${i.slot}, ${i.source.name}, ${kcalWords(kcal)} kcal, change it`} onClick={() => onMeal(i)}>
              <span>
                <small>
                  {i.slot} · {from(i.source, i.quantity)}
                </small>
                <b>{i.source.name}</b>
              </span>
              <i>{kcalWords(kcal)} kcal</i>
            </button>
          );
        })}
      </div>
      <div className={meal.tot} role="status">
        <span>{kcalWords(total.kcal)} kcal</span>
        <span>
          P {Math.round(total.protein)} g · C {Math.round(total.carbs)} g · F {Math.round(total.fat)} g
        </span>
      </div>
      <p className={base.fine}>Sovafit works out the numbers, not the AI.</p>
      {buttons}
      {inert ? null : saved ? (
        <Link href={mealPlanLink(draft.id) ?? '/nutrition/plans'} className={base.link} onClick={onLeave}>
          Open the plan
          <ChevronIcon size={14} />
        </Link>
      ) : owner ? (
        <Link
          href="/nutrition/plans/new"
          className={base.link}
          onClick={(e) => {
            giveMealToBuilder(owner, plan);
            onLeave();
            // Already on that page: the builder takes a draft only when it opens.
            if (window.location.pathname === '/nutrition/plans/new') {
              e.preventDefault();
              // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a fresh load of the page we are on
              window.location.assign('/nutrition/plans/new');
            }
          }}
        >
          Open in the meal plan builder
          <ChevronIcon size={14} />
        </Link>
      ) : null}
    </fieldset>
  );
}

/** A search over the coach's recipes and the food database. It asks neither the model nor the question counter. */
export function DishSearch({ draft, reads, without = [], clearOnly = false, sub, onPick }: { draft: SovaMealDraft; reads: MealReads; without?: readonly string[]; clearOnly?: boolean; sub: (s: MealSource) => string; onPick: (s: MealSource) => void }) {
  const [text, setText] = useState('');
  const [found, setFound] = useState<{ q: string; list: MealSource[] | null } | null>(null);
  const q = text.trim();
  useEffect(() => {
    if (q.length < 2) return;
    let on = true;
    const t = setTimeout(() => {
      Promise.all([reads.recipes(), reads.foods([q])])
        .then(([recipes, foods]) => on && setFound({ q, list: [...searchDishes(q, recipes, 6), ...foods.map((f) => f.source)] }))
        .catch(() => on && setFound({ q, list: null }));
    }, 250);
    return () => {
      on = false;
      clearTimeout(t);
    };
  }, [q, reads]);
  const outs = [...leaveOuts([...draft.plan.leaveOut, ...without]), ...savedOuts(draft.info)];
  const list = (found?.list ?? []).map((s) => ({ s, check: checkAll(s, outs) })).filter((x) => !clearOnly || x.check.state === 'clear');
  const why = (c: (typeof list)[number]['check']) => (c.state === 'has' ? ` · has ${c.found}` : c.state === 'unknown' ? ` · can’t check for ${c.label}` : '');
  return (
    <>
      <input className={meal.field} type="search" autoFocus aria-label="Search foods and recipes" placeholder="Search foods and recipes" value={text} maxLength={60} onChange={(e) => setText(e.target.value)} />
      <div role="status">
        {q.length < 2 ? null : found?.q !== q ? (
          <p className={base.fine}>Searching…</p>
        ) : found.list === null ? (
          <p className={base.fine}>Couldn’t search. Type it again to retry.</p>
        ) : list.length === 0 ? (
          <p className={base.fine}>Nothing fits “{q}”.</p>
        ) : null}
      </div>
      {q.length >= 2 && list.length > 0 ? (
        <div className={`${styles.plain} ${styles.list}`}>
          {list.map(({ s, check }) => (
            <DishRow key={`${s.kind}${s.id}`} name={s.name} sub={sub(s) + why(check)} onClick={() => onPick(s)} />
          ))}
        </div>
      ) : null}
    </>
  );
}
function DishRow({ name, sub, onClick }: { name: string; sub: string; onClick: () => void }) {
  return (
    <button type="button" className={`${base.row} ${styles.rowButton}`} onClick={onClick}>
      <span className={base.grow}>
        <b>{name}</b>
        <small>{sub}</small>
      </span>
      <span className={base.chev}>
        <ChevronIcon />
      </span>
    </button>
  );
}

export function MealSwapCard({
  card,
  live,
  inert,
  stale,
  reads,
  onPick,
  onKeep,
}: {
  card: Extract<MealCard, { kind: 'swap' }>;
  live: boolean;
  inert: boolean;
  stale: string;
  reads: MealReads;
  onPick: (place: MealPlace, choice: SwapChoice) => void;
  onKeep: (name: string) => void;
}) {
  const { draft, place, choices } = card;
  const [searching, setSearching] = useState(false);
  const now = draft.plan.items.find((i) => i.week === place.week && i.day === place.day && i.slot === place.slot);
  const words = (c: SwapChoice) =>
    `${c.source.kind === 'recipe' ? `Your recipe${c.quantity === 1 ? '' : `, ${portions(c.quantity)}`}` : capital(from(c.source, c.quantity))} · ${kcalWords(c.kcal)} kcal · day ${kcalWords(c.dayKcal)}`;
  return (
    <fieldset className={`${base.hero} ${styles.hero} ${live ? '' : styles.off}`} disabled={!live || inert} aria-label={`Pick a ${place.slot.toLowerCase()}`}>
      <p className={base.lab}>
        Pick a {place.slot.toLowerCase()} · {DAYS[place.day - 1]}
      </p>
      {live ? (
        <>
          {/* The results take their place, so they are in view above a phone's keyboard. */}
          {(searching ? [] : choices).map((c) => (
            <DishRow key={c.source.id} name={c.source.name} sub={words(c)} onClick={() => onPick(place, c)} />
          ))}
          {searching ? <DishSearch draft={draft} reads={reads} without={card.without} sub={(s) => words(mealSwapChoice(draft.plan, place, s))} onPick={(s) => onPick(place, mealSwapChoice(draft.plan, place, s))} /> : null}
          <ChipRow>
            {searching ? null : <ChipButton label="Search foods and recipes" onClick={() => setSearching(true)} />}
            {now ? <ChipButton label={`Keep ${now.source.name}`} onClick={() => onKeep(now.source.name)} /> : null}
          </ChipRow>
        </>
      ) : (
        <p className={base.fine}>{stale}</p>
      )}
    </fieldset>
  );
}

const LENGTHS = [2, 4, 8];
export function MealStartCard({
  draft,
  live,
  inert,
  stale,
  today,
  onBack,
  onNext,
}: {
  draft: SovaMealDraft;
  live: boolean;
  inert: boolean;
  stale: string;
  today: IsoDate;
  onBack: () => void;
  onNext: (start: IsoDate, weeks: number) => void;
}) {
  const kept = draft.start && draft.start >= today ? draft.start : null;
  const [start, setStart] = useState<IsoDate | null>(kept);
  const [weeks, setWeeks] = useState(draft.weeks ?? DEFAULT_WEEKS);
  const [byEnd, setByEnd] = useState(!LENGTHS.includes(draft.weeks ?? DEFAULT_WEEKS));
  const [turned, setTurned] = useState(() => {
    for (let w = 0; kept && w <= LAST_WEEK; w++) if (draftWeek(today, w).some((d) => d.date === kept)) return w;
    return 0;
  });
  const [said, setSaid] = useState('');
  const box = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    if (byEnd && live) box.current?.scrollIntoView?.({ block: 'end' });
  }, [byEnd, live]);
  const days = draftWeek(today, turned);
  const turn = (by: number) => {
    setTurned((w) => Math.min(LAST_WEEK, Math.max(0, w + by)));
    setSaid('');
  };
  const end = start ? mealPlanEnd(start, weeks) : null;
  return (
    <fieldset ref={box} className={`${base.hero} ${styles.hero} ${live ? '' : styles.off}`} disabled={!live || inert} aria-label="Start and length">
      {/* The week's Thursday names its month. */}
      <p className={base.lab}>Start and length · {draftMonthName(days[3]!.date)}</p>
      <div className={styles.days}>
        {days.map((d) => (
          <button
            key={d.date}
            type="button"
            className={`${styles.day} ${d.past ? styles.past : ''} ${start === d.date ? styles.sel : ''}`}
            aria-disabled={d.past ? true : undefined}
            aria-pressed={start === d.date}
            aria-label={`${d.weekday.slice(0, 3)} ${d.day}${d.past ? ', this day has passed' : ''}`}
            title={d.past ? 'This day has passed' : undefined}
            onClick={() => {
              setSaid(d.past ? 'This day has passed' : '');
              if (!d.past) setStart(d.date);
            }}
          >
            {d.weekday.slice(0, 3)}
            <b>{d.day}</b>
          </button>
        ))}
      </div>
      <ChipRow>
        <button type="button" className={`${base.pill} ${styles.chip}`} disabled={turned === 0} onClick={() => turn(-1)}>
          ‹ Earlier
        </button>
        <button type="button" className={`${base.pill} ${styles.chip}`} disabled={turned === LAST_WEEK} onClick={() => turn(1)}>
          Later ›
        </button>
      </ChipRow>
      <p className={base.lab}>Runs for</p>
      <ChipRow>
        {LENGTHS.map((n) => (
          <ChipButton
            key={n}
            label={weeksWords(n)}
            on={!byEnd && weeks === n}
            onClick={() => {
              setWeeks(n);
              setByEnd(false);
            }}
          />
        ))}
        <ChipButton label="Pick an end date" on={byEnd} onClick={() => setByEnd(true)} />
      </ChipRow>
      {byEnd ? (
        start && end ? (
          <input
            className={meal.field}
            type="date"
            aria-label="End date"
            min={start}
            max={mealPlanEnd(start, MEAL_PLAN_LIMITS.maxAssignmentWeeks)}
            defaultValue={end}
            key={start}
            onChange={(e) => e.target.value >= start && setWeeks(weeksUntil(start, e.target.value))}
          />
        ) : (
          <p className={base.fine}>Pick the start first.</p>
        )
      ) : null}
      <p className={base.fine} role="status">
        {!live ? stale : said || (start && end ? `${weeksWords(weeks)}: ${mealRange(start, end)}${byEnd ? '. Plans run for whole weeks.' : ''}` : 'Pick the day it starts.')}
      </p>
      <div className={`${base.btns} ${styles.btns}`}>
        <button type="button" className={`${base.btn} ${base.sec}`} onClick={onBack}>
          Back
        </button>
        <button type="button" className={`${base.btn} ${base.pri}`} disabled={!start} onClick={() => start && onNext(start, weeks)}>
          Next
        </button>
      </div>
    </fieldset>
  );
}
