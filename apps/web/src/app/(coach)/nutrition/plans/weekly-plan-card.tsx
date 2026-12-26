'use client';

import Link from 'next/link';
import { Fragment, useState, type ReactNode } from 'react';
import { PLAN_DAY_WORDS, groupNumber, type BelowMinimumWords, type DiffersBox, type PlanDayRow } from '@caltracker/shared';
import { ErrorText, PainterCard } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { dayName } from '@/lib/meal-plan-builder';
import { type WeekInputs } from '@/lib/meal-plan-week';
import styles from './plans.module.css';

const GRAMS_MSG = '0 to 300 g';
const NUTRITION_TAB = 'Change it on the Nutrition tab';

export const WARN = (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={styles.msgIcon}>
    <path d="M12 3.5 22 20.5H2L12 3.5zM12 10v5M12 17.6v.1" />
  </svg>
);
const UP = (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={styles.arrow}>
    <path d="M12 19V5M6 11l6-6 6 6" />
  </svg>
);
const DOWN = (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={styles.arrow}>
    <path d="M12 5v14M6 13l6 6 6-6" />
  </svg>
);

/** A sentence that reads differently on a phone ("Edit calories above") shows both, the container width picks one. */
/** Look only: figures like "1,124 kcal" and "1 higher day" are drawn bold. */
function Bold({ text }: { text: string }) {
  return <>{text.split(/(\d[\d,]* kcal|\d+ higher days?)/).map((t, i) => (i % 2 === 1 ? <b key={i}>{t}</b> : t))}</>;
}

function Pair({ a, b, bold = false }: { a: string; b: string | undefined; bold?: boolean }) {
  const t = (x: string) => (bold ? <Bold text={x} /> : x);
  if (b === undefined || a === b) return <>{t(a)}</>;
  return (
    <>
      <span className={styles.tipIpad}>{t(a)}</span>
      <span className={styles.tipPhone}>{t(b)}</span>
    </>
  );
}

const MACROS = [
  { key: 'protein', label: 'Protein (g)', short: 'P' },
  { key: 'carbs', label: 'Carbs (g)', short: 'C' },
  { key: 'fat', label: 'Fat (g)', short: 'F' },
] as const;

type MacroKey = (typeof MACROS)[number]['key'];
const NAMED = /\bbelow 0 g of ([a-z ,and]+)/i;
/**
 * Look 6 (M6): which Extra errors sit inside the opened Extra box and which field each one marks red.
 * Over 300 g = that field; "below 0 g of X" = each X named; "below 0 kcal" = the field with the most kcal (fat 9 a gram, the others 4);
 * nothing set, or a day error (higher days), = no field. Day errors stay outside the box.
 */
export function extraErrorPlan(errors: readonly string[], extra: Record<MacroKey, string>): { inside: number[]; fields: Set<MacroKey>; marks: Map<MacroKey, number[]> } {
  const inside: number[] = [];
  const marks = new Map<MacroKey, number[]>();
  const mark = (k: MacroKey, i: number) => marks.set(k, [...(marks.get(k) ?? []), i]);
  const grams = (k: MacroKey) => Number(extra[k]) || 0;
  errors.forEach((e, i) => {
    if (/higher days?\b/i.test(e)) return;
    inside.push(i);
    if (e === GRAMS_MSG) { for (const m of MACROS) if (grams(m.key) > 300) mark(m.key, i); return; }
    const named = NAMED.exec(e);
    if (named) { for (const m of MACROS) if (new RegExp(`\\b${m.key}\\b`, 'i').test(named[1]!)) mark(m.key, i); return; }
    if (/below 0 kcal/i.test(e)) {
      const top = MACROS.map((m) => ({ key: m.key, kcal: grams(m.key) * (m.key === 'fat' ? 9 : 4) })).reduce((b, c) => (c.kcal > b.kcal ? c : b));
      if (top.kcal > 0) mark(top.key, i);
    }
  });
  return { inside, fields: new Set(marks.keys()), marks };
}

export type WeeklyPlanCardProps = {
  /** No client in For: the card holds Daily calories. */
  template: boolean;
  dailyText: string;
  onDaily: (v: string) => void;
  inputs: WeekInputs;
  onPattern: (p: 'linear' | 'zigzag') => void;
  /** Zigzag is off with this sentence (goal or Daily calories under the minimum); null when it works. */
  zigzagOff: string | null;
  /** Two clients or a client with no goal: the controls are read only. */
  readOnly: boolean;
  /** Fixed line shown for the read-only states. */
  readOnlyNote: string | null;
  weekLine: string | null;
  /** Her plan is Training / rest: the third segment is on (read only). */
  trainingRest: boolean;
  /** 17a: a client with no goal: the pattern control is greyed with Zigzag drawn selected. */
  noGoal?: boolean;
  /** Where "Change it on the Nutrition tab" goes (that client's Nutrition tab); a page link, so unsaved changes ask first. */
  nutritionHref?: string | null;
  /** Her own higher days follow her scheduled workouts or are picked by hand (N1): Zigzag shown selected, read only. */
  followsHers?: boolean;
  /** The Differs box (one client, this plan is not hers) and the state after "Make this ... weekly plan". */
  differs: DiffersBox | null;
  madeHers: boolean;
  onGoBack: () => void;
  /** 17b: "Raise the goal" under the Zigzag-is-off sentence; opens the Edit calories drawer. Only with one client shown. */
  onRaiseGoal?: (() => void) | undefined;
  /** Her weekly plan could not be loaded: the error line and Try again show here, and nothing is compared with it. */
  hersFailed?: boolean;
  onRetryHers?: (() => void) | undefined;
  onMakeHers: () => void;
  extraKcal: number;
  onExtra: (key: 'protein' | 'carbs' | 'fat', value: string) => void;
  errors: readonly string[];
  warnings: readonly string[];
  belowMinimum: BelowMinimumWords | null;
  /** The same messages in their phone words (frames 12b and 18b); same order. */
  errorsPhone?: readonly string[];
  warningsPhone?: readonly string[];
  belowMinimumPhone?: BelowMinimumWords | null;
  /** A template with an empty Daily calories: no day targets yet, so the controls are dimmed to 50% and wait (frame 17a). */
  idle?: boolean;
  /** Week pills (plans of 2 weeks or more, addendum b). */
  cycle: number;
  week: number;
  onWeek: (w: number) => void;
  children: ReactNode;
};

/** The Weekly plan card (Version 24): title, Daily calories (template), Linear | Zigzag, the week line, the Extra row, messages, week pills, then the grid. */
export function WeeklyPlanCard(p: WeeklyPlanCardProps) {
  const [extraOpen, setExtraOpen] = useState(false);
  const gramsBad = p.errors.includes(GRAMS_MSG);
  const plan = extraErrorPlan(p.errors, p.inputs.extra);
  const [info, setInfo] = useState(false);
  // The Daily calories box shows exactly what was typed until it is left (grouping on every key moved the cursor); focusing never changes the text, so Tab then typing replaces the whole number.
  const [typed, setTyped] = useState<string | null>(null);
  // N1: her higher days come from her workouts or hand picks. Zigzag is shown selected, read only, with no Extra row and no info.
  const zig = p.inputs.pattern === 'zigzag' && p.zigzagOff === null && !p.followsHers;
  const segOn = p.idle ? null : p.trainingRest ? 'training_rest' : zig || p.followsHers || p.noGoal ? 'zigzag' : 'linear';
  return (
    <PainterCard className={cx(styles.gridCard, styles.weekly, p.errors.length > 0 && styles.weeklyErr, p.belowMinimum && styles.belowMin)}>
      <div className={styles.chead}>
        <h2 className={styles.ctitle}><svg viewBox="0 0 24 24" aria-hidden="true" className={styles.titleIcon}><path d="M4 7a2 2 0 012-2h12a2 2 0 012 2v12a2 2 0 01-2 2H6a2 2 0 01-2-2zM4 10h16M8 3v4M16 3v4" /></svg>Weekly plan</h2>
        {p.template ? (
          <label className={styles.daily}>
            <span className={styles.label}>Daily calories</span>
            <span className={styles.dailyBox}>
              <input className={cx(styles.dailyInput, styles.num)} inputMode="numeric" value={typed ?? (/^\d+$/.test(p.dailyText.replace(/,/g, '')) ? groupNumber(Number(p.dailyText.replace(/,/g, ''))) : p.dailyText)} onBlur={() => setTyped(null)} onChange={(e) => { const d = e.target.value.replace(/[^\d,]/g, ''); setTyped(d); p.onDaily(d); }} aria-label="Daily calories" data-testid="plan-daily" autoComplete="off" />
              <span className={styles.tail}>kcal</span>
            </span>
          </label>
        ) : null}
        <div className={cx(styles.pillSeg, (p.readOnly || p.idle || p.noGoal) && !p.trainingRest && styles.segDim, (p.readOnly || p.noGoal) && !p.trainingRest && styles.segMuted, p.trainingRest && styles.segNormal)} role="group" aria-label="Weekly plan pattern">
          {(p.trainingRest ? (['linear', 'zigzag', 'training_rest'] as const) : (['linear', 'zigzag'] as const)).map((k) => {
            const off = k === 'zigzag' && p.zigzagOff !== null;
            return (
              <button key={k} type="button" className={cx(styles.pillSegBtn, styles.glowPat)} aria-pressed={segOn === k} aria-disabled={off || p.readOnly || p.idle || undefined} aria-describedby={off ? 'zigzag-off' : undefined} onClick={() => { if (!off && !p.readOnly && !p.idle && k !== "training_rest") p.onPattern(k); }} data-testid={`pattern-${k}`}>
                {k === 'linear' ? 'Linear' : k === 'zigzag' ? 'Zigzag' : 'Training / rest'}
              </button>
            );
          })}
        </div>
      </div>

      {p.zigzagOff ? (
        <div className={styles.zOff}>
          <p id="zigzag-off" className={cx(styles.msg, styles.msgNote, styles.zOffMsg)}>{WARN}<span>{p.onRaiseGoal ? p.zigzagOff.replace(/ Raise the goal$/, '') : p.zigzagOff}</span></p>
          {p.onRaiseGoal ? <button type="button" className={cx(styles.link, styles.zOffLink)} onClick={p.onRaiseGoal} data-testid="raise-goal">Raise the goal</button> : null}
        </div>
      ) : null}
      {p.hersFailed ? (
        <div className={styles.notesRow} data-testid="hers-failed">
          <ErrorText code="request_invalid" />
          {p.onRetryHers ? <button type="button" className={styles.link} onClick={p.onRetryHers} data-testid="hers-retry">Try again</button> : null}
        </div>
      ) : null}
      {p.weekLine && !p.belowMinimum && !p.zigzagOff ? (
        <div className={styles.wline}>
          <span data-testid="week-line">{p.weekLine}</span>
          {zig && !p.readOnly ? (
            <button type="button" className={styles.infoBtn} aria-label="About higher days" aria-expanded={info} onClick={() => setInfo((v) => !v)}>i</button>
          ) : null}
        </div>
      ) : null}
      {info && zig ? (
        <p className={cx(styles.msg, styles.msgNote, styles.infoTip)}>
          <span className={styles.tipIpad}>{PLAN_DAY_WORDS.infoIpad}</span>
          <span className={styles.tipPhone}>{PLAN_DAY_WORDS.infoPhone}</span>
        </p>
      ) : null}
      {!zig && !p.readOnly && p.zigzagOff === null && !p.template ? null : null}
      {!zig && p.zigzagOff === null && !p.readOnly && p.weekLine ? <p className={cx(styles.msg, styles.msgNote)}>{PLAN_DAY_WORDS.linearNote}</p> : null}

      {zig ? (
        <div className={cx(styles.extra, extraOpen && styles.extraOpen)}>
          <div className={styles.erow}>
            <span className={styles.elab}><svg viewBox="0 0 24 24" aria-hidden="true" className={styles.eIcon}><path d="M13 3L5 14h6l-1 7 8-11h-6z" /></svg>Extra on higher days</span>
            <span className={cx(styles.eval, styles.num)}>{gramsBad ? '–' : `+${groupNumber(p.extraKcal)} kcal`}</span>
            {extraOpen ? null : (
              <span className={cx(styles.emac, styles.num)}>{MACROS.map((m, i) => <Fragment key={m.key}>{i > 0 ? <i className={styles.dot} aria-hidden="true">{' · '}</i> : null}{`${p.inputs.extra[m.key] || '0'} ${m.short}`}</Fragment>)}</span>
            )}
            {p.readOnly || p.idle ? null : (
              <button type="button" className={styles.link} aria-expanded={extraOpen} onClick={() => setExtraOpen((v) => !v)} data-testid="extra-toggle">
                {extraOpen ? 'Done' : <>Edit<svg viewBox="0 0 24 24" aria-hidden="true" className={styles.linkChev}><path d="m6 9 6 6 6-6" /></svg></>}
              </button>
            )}
          </div>
          {extraOpen ? (
            <div className={styles.macros} data-testid="extra-box">
              {MACROS.map((m) => (
                <label key={m.key} className={styles.field}>
                  <span className={styles.label}>{m.label}</span>
                  <input className={cx(styles.input, styles.num, plan.fields.has(m.key) && styles.inputBad)} aria-invalid={plan.fields.has(m.key) ? true : undefined} aria-describedby={plan.marks.get(m.key)?.map((n) => `extra-err-${n}`).join(' ')} inputMode="numeric" value={p.inputs.extra[m.key]} onChange={(e) => p.onExtra(m.key, e.target.value)} data-testid={`extra-${m.key}`} autoComplete="off" />
                </label>
              ))}
              {plan.inside.map((i) => { const e = p.errors[i]!; return (
                <p key={e} id={`extra-err-${i}`} className={cx(styles.msg, styles.msgError, e === GRAMS_MSG && styles.gramsMsg)} aria-live="polite">{WARN}<span>{e === GRAMS_MSG ? GRAMS_MSG : <Pair a={e} b={p.errorsPhone?.[i]} />}</span></p>
              ); })}
              {plan.inside.some((i) => p.errors[i] === GRAMS_MSG) ? null : <p className={styles.hint}>0 to 300 g each</p>}
            </div>
          ) : null}
        </div>
      ) : null}

      {p.readOnlyNote ? (
        <p className={cx(styles.msg, styles.msgNote, styles.roNote, p.trainingRest && styles.roNoteTrain)}>
          <span>{(() => {
            const RO = 'Read only';
            const note = p.readOnlyNote;
            const lead = note.startsWith(RO) ? <b className={styles.roLead}>{RO}</b> : null;
            const body = lead ? note.slice(RO.length) : note;
            return p.nutritionHref && body.endsWith(NUTRITION_TAB) ? (
              <>
                {lead}{body.slice(0, -NUTRITION_TAB.length)}
                <Link href={p.nutritionHref} className={styles.noteLink} data-testid="nutrition-tab-link">{NUTRITION_TAB} <svg viewBox="0 0 24 24" aria-hidden="true" className={styles.linkChev}><path d="m9 6 6 6-6 6" /></svg></Link>
              </>
            ) : <>{lead}{body}</>;
          })()}</span>
        </p>
      ) : null}

      {p.errors.map((e, i) => (extraOpen && zig && plan.inside.includes(i) ? null : (
        <p key={e} className={cx(styles.msg, styles.msgError, !plan.inside.includes(i) && styles.movedIpad)} aria-live="polite">{WARN}<span><Pair a={e} b={p.errorsPhone?.[i]} /></span></p>
      )))}
      {(p.belowMinimum ? [] : p.warnings).map((w, i) => (
        <p key={w} className={cx(styles.msg, styles.msgWarn, styles.movedIpad)}>{WARN}<span><Pair a={w} b={p.warningsPhone?.[i]} /></span></p>
      ))}
      {p.belowMinimum ? (
        <div className={styles.minBox} aria-live="polite" data-testid="below-minimum">
          <p className={styles.minHead}>{WARN}<span><Pair a={p.belowMinimum.headline} b={p.belowMinimumPhone?.headline} /></span></p>
          <p className={styles.minBody}><Pair bold a={p.belowMinimum.reason} b={p.belowMinimumPhone?.reason} /></p>
          <ul className={styles.minList}>{p.belowMinimum.fixes.map((f, i) => <li key={f}><Pair bold a={f} b={p.belowMinimumPhone?.fixes[i]} /></li>)}</ul>
        </div>
      ) : null}

      {p.differs ? (
        <div className={styles.differs} data-testid="differs-box">
          <h3 className={styles.differsTitle}>{p.differs.title}</h3>
          <p className={styles.differsBody}>{p.differs.body}</p>
          <div className={styles.differsActs}>
            <button type="button" className={styles.pillSegBtn} onClick={p.onGoBack} data-testid="go-back-hers">{p.differs.goBack}</button>
            <button type="button" className={styles.pillSegBtn} aria-pressed={p.madeHers} onClick={p.onMakeHers} data-testid="make-hers">{p.differs.makeHers}</button>
          </div>
          {p.madeHers ? null : <p className={styles.hint}>{p.differs.note}</p>}
        </div>
      ) : null}

      {p.cycle > 1 ? (
        <div className={styles.pillSeg} role="group" aria-label="Week of the plan">
          {Array.from({ length: p.cycle }, (_, i) => i + 1).map((w) => (
            <button key={w} type="button" className={styles.pillSegBtn} aria-pressed={p.week === w} onClick={() => p.onWeek(w)} data-testid={`week-${w}`}>Week {w}</button>
          ))}
        </div>
      ) : null}

      {p.children}
    </PainterCard>
  );
}

/** One cell of the Day target row: a button on Zigzag (aria-pressed = higher day), plain text on Linear or read only. */
export function DayTargetCell({ day, row, tappable, onToggle, drawn = false, plain = false, dashed = false }: { day: number; row: PlanDayRow | null; /** Numbers not valid yet (a lower day would go below 0): the day keeps its higher or lower look, the number is a dash. */ dashed?: boolean; tappable: boolean; onToggle: () => void; /** Read-only Zigzag: drawn like the tappable cells (arrow, pill) but not a button. */ drawn?: boolean; /** Read only 17a / 17c: the number alone, no box. */ plain?: boolean }) {
  if (!row) return <div role="gridcell" className={styles.tgCell}><span className={cx(styles.tg, styles.tgFlat, styles.tgDash)}>–</span></div>;
  const text = dashed ? '–' : groupNumber(row.kcal);
  if (!tappable && drawn) return <div role="gridcell" className={styles.tgCell}><span className={cx(styles.tg, row.higher ? styles.tgUp : styles.tgLow, styles.tgStatic)}>{row.higher ? UP : DOWN}<span className={styles.num}>{text}</span></span></div>;
  if (!tappable) return <div role="gridcell" className={styles.tgCell}><span className={cx(styles.tg, styles.tgFlat, styles.num, plain && styles.tgPlain)}>{text}</span></div>;
  return (
    <div role="gridcell" className={styles.tgCell}>
      <button type="button" className={cx(styles.tg, row.higher ? styles.tgUp : styles.tgLow)} aria-pressed={row.higher} aria-label={dashed ? `${dayName(day)} target not available${row.higher ? ', higher day' : ''}` : `${dayName(day)} target ${text} kcal${row.higher ? ', higher day' : ''}`} onClick={onToggle} data-testid={`target-${day}`}>
        {row.higher ? UP : DOWN}
        <span className={styles.num}>{text}</span>
      </button>
    </div>
  );
}
