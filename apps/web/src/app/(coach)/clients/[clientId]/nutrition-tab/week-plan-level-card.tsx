'use client';

import { useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import {
  HIGHER_DAY_WARN_SHARE,
  ZIGZAG_MAX_HIGH_DAYS,
  gramsKcal,
  groupNumber,
  levelDays,
  levelExtraForLowest,
  levelLimits,
  levelStep,
  levelTarget,
  zigzagSplit,
  type LevelGroup,
  type MacroGrams,
  type NutritionGoal,
} from '@caltracker/shared';
import { cx } from '@/components/ui/cx';
import { nextRadioIndex } from '@/lib/week-plan-editor';
import { Icon } from './week-plan-parts';
import styles from './week-plan-level.module.css';

// Weekly plan (Zigzag), one card: which group of days, the week as bars, the day chips and the level (drawing v4). The
// week total never changes; going under the recommended lowest is shown, never blocked.

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
const GROUPS: { key: LevelGroup; label: string; words: string }[] = [
  { key: 'high', label: 'Higher days', words: 'higher days' },
  { key: 'low', label: 'Lower days', words: 'lower days' },
];
/** Chart height in px, and the room above the tallest bar for the labels. */
const PLOT = 260;
const TOP = 44;

export type ChipState = { pressed: boolean; disabled: boolean; label: string };

export function LevelCard({
  base,
  firstName,
  floor,
  extra,
  ratio,
  highDays,
  higherCount,
  limitDays,
  group,
  onGroup,
  onExtra,
  onDay,
  chips,
  chipsLabel,
  tag,
  modes,
  error = null,
  editing,
  onEditing,
  grams,
}: {
  base: NutritionGoal;
  firstName: string;
  floor: number;
  extra: MacroGrams;
  ratio: MacroGrams;
  /** The higher weekdays (1 = Mon) of the week the bars show. */
  highDays: readonly number[];
  /** How many higher days the level is worked out for, and the most a week of this mode can have. */
  higherCount: number;
  limitDays: number;
  group: LevelGroup;
  onGroup: (g: LevelGroup) => void;
  onExtra: (next: MacroGrams) => void;
  /** Toggle weekday index 0..6; null when the days follow the schedule. */
  onDay: ((index: number) => void) | null;
  chips: (index: number) => ChipState;
  chipsLabel: string;
  tag: string | null;
  /** The "which days are higher" controls, and the week picker. */
  modes: ReactNode;
  /** Problem with the level itself. Below the chart: nothing above it may change height during a drag. */
  error?: ReactNode;
  editing: boolean;
  onEditing: (open: boolean) => void;
  /** The three gram boxes. */
  grams: ReactNode;
}) {
  // The drag in progress: where the finger and the level started. Never the chart's place on the screen, which can move.
  const drag = useRef<{ pointerId: number; clientY: number; value: number; extra: MacroGrams; kcalPerPx: number } | null>(null);
  const days = levelDays(base, higherCount, extra);
  const ends = levelLimits(base, ratio, higherCount, limitDays);
  const split = highDays.length ? zigzagSplit(base, highDays, extra) : null;
  const week = DAYS.map((_, i) => split?.[(i + 1) as 1].calories ?? base.calories);
  const who = firstName ? `${firstName}’s` : 'the';

  // One scale for the bars and the level: the top is the most a higher day can be, the foot sits under the lowest.
  const max = Math.max(ends.max, days.high, base.calories + 1);
  const lowest = Math.min(ends.lowest, days.low);
  const foot = Math.max(0, lowest - (max - lowest) * 0.14);
  const y = (kcal: number) => TOP + ((max - kcal) * (PLOT - TOP)) / (max - foot || 1);
  const goalY = y(base.calories);
  const value = group === 'high' ? days.high : days.low;
  const valueY = y(value);
  const diff = value - base.calories;
  const under = days.low < floor;
  // The higher-day number above which the lower days fall under the recommended lowest.
  const n = Math.max(1, higherCount);
  const highLine = base.calories + ((base.calories - floor) * (7 - n)) / n;
  const worst = levelDays(base, limitDays, extra).low;
  const stripes = [
    highLine < ends.max ? { from: y(ends.max), to: y(highLine) } : null,
    floor > ends.lowest ? { from: y(floor), to: y(ends.lowest) } : null,
  ].filter((z) => z !== null);

  const step = (dir: 1 | -1) => levelStep(base, ratio, higherCount, group, extra, dir, limitDays);
  const same = (a: MacroGrams) => a.protein === extra.protein && a.carbs === extra.carbs && a.fat === extra.fat;
  const set = (next: MacroGrams) => {
    if (!same(next)) onExtra(next);
  };
  const to = (kcal: number) => set(levelTarget(base, ratio, higherCount, group, kcal, limitDays));

  function onDragStart(e: PointerEvent<HTMLElement>) {
    e.preventDefault();
    if (drag.current) return;
    e.currentTarget.focus();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { pointerId: e.pointerId, clientY: e.clientY, value, extra, kcalPerPx: (max - foot) / (PLOT - TOP) };
  }

  function onDragMove(e: PointerEvent<HTMLElement>) {
    const from = drag.current;
    if (!from || from.pointerId !== e.pointerId) return;
    const moved = e.clientY - from.clientY;
    // Back where it started (or never moved): exactly the grams it had.
    if (moved === 0) return set(from.extra);
    const kcal = from.value - moved * from.kcalPerPx;
    const [low, high] = group === 'high' ? [base.calories, ends.max] : [ends.lowest, base.calories];
    to(Math.min(high, Math.max(low, kcal)));
  }

  function onDragEnd(e: PointerEvent<HTMLElement>) {
    if (drag.current?.pointerId === e.pointerId) drag.current = null;
  }

  function onKey(e: KeyboardEvent) {
    const up = e.key === 'ArrowUp' || e.key === 'ArrowRight';
    const down = e.key === 'ArrowDown' || e.key === 'ArrowLeft';
    if (up || down) set(step(up ? 1 : -1));
    else if (e.key === 'PageUp' || e.key === 'PageDown') to(value + (e.key === 'PageUp' ? 100 : -100));
    else if (e.key === 'Home') to(group === 'high' ? base.calories : ends.lowest);
    else if (e.key === 'End') to(group === 'high' ? ends.max : base.calories);
    else return;
    e.preventDefault();
  }

  const words = GROUPS.find((g) => g.key === group)!.words;
  const valueText = `${groupNumber(value)} kcal on ${words}, ${diff === 0 ? 'at the goal' : `${groupNumber(Math.abs(diff))} ${diff > 0 ? 'above' : 'below'} goal`}`;
  const macrosOf = (g: LevelGroup) => {
    const all = split ?? zigzagSplit(base, [6, 7].slice(0, Math.max(1, higherCount)), extra);
    const list = Object.values(all);
    const pick = list.reduce((a, b) => (g === 'high' ? (b.calories > a.calories ? b : a) : b.calories < a.calories ? b : a));
    return `P ${groupNumber(Math.round(pick.protein))} · C ${groupNumber(Math.round(pick.carbs))} · F ${groupNumber(Math.round(pick.fat))} g`;
  };

  return (
    <div className={styles.card} data-level-card>
      <div className={styles.inner}>
        <div className={styles.head}>
          <h3 className={styles.title}>Higher days</h3>
          {tag ? <span className={styles.tag}>{tag}</span> : null}
        </div>
        {modes}

        <p className={styles.question} id="level-group">
          Which days do you want to change?
        </p>
        <div className={styles.picks} role="radiogroup" aria-labelledby="level-group">
          {GROUPS.map((g, i) => {
            const on = group === g.key;
            return (
              <button
                key={g.key}
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={on ? 0 : -1}
                className={cx(styles.pick, on && styles.pickOn)}
                data-group={g.key}
                onClick={() => onGroup(g.key)}
                onKeyDown={(e) => {
                  const next = nextRadioIndex(e.key, i, GROUPS.length);
                  if (next === null) return;
                  e.preventDefault();
                  onGroup(GROUPS[next]!.key);
                  const parent = e.currentTarget.parentElement;
                  requestAnimationFrame(() => parent?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus());
                }}
              >
                <span className={styles.pickHead}>
                  <i className={styles.dot} aria-hidden="true">
                    {on ? <Icon name="check" /> : null}
                  </i>
                  <b>{g.label}</b>
                  <span className={styles.pickKcal}>
                    {groupNumber(g.key === 'high' ? days.high : days.low)} <small>kcal</small>
                  </span>
                </span>
                <span className={styles.pickMacros}>{macrosOf(g.key)}</span>
                {g.key === 'low' && under ? (
                  <span className={styles.underTag} data-under-row>
                    <Icon name="alert" />
                    {groupNumber(floor - days.low)} under {groupNumber(floor)}
                  </span>
                ) : (
                  <span className={cx(styles.underTag, styles.underTagEmpty)} data-under-row aria-hidden="true">
                    &nbsp;
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className={styles.chart}>
          <div className={styles.plot} data-level-bars aria-hidden="true">
            {week.map((kcal, i) => {
              const high = highDays.includes(i + 1);
              const tappable = onDay !== null && !chips(i).disabled;
              return (
                <div key={DAYS[i]} className={cx(styles.column, tappable && styles.tappable)} onClick={tappable ? () => onDay(i) : undefined}>
                  <div
                    className={cx(styles.bar, (high ? 'high' : 'low') === group && styles.barOn, !high && kcal < floor && styles.barUnder)}
                    style={{ height: PLOT - y(kcal) }}
                    data-bar={high ? 'high' : 'low'}
                  />
                  <span className={cx(styles.barNumber, (high ? 'high' : 'low') === group && styles.barNumberOn, !high && kcal < floor && styles.barNumberUnder)} style={{ top: y(kcal) + 9 }}>
                    {groupNumber(kcal)}
                  </span>
                </div>
              );
            })}
          </div>
          <div className={styles.goalLine} style={{ top: goalY }} aria-hidden="true" />
          <div className={cx(styles.valueLine, group === 'low' && under && styles.valueLineUnder)} style={{ top: valueY }} aria-hidden="true" />
          <span className={styles.goalPill} style={{ top: goalY }}>
            Daily goal {groupNumber(base.calories)}
          </span>

          <div className={styles.ruler}>
            <span className={styles.end} style={{ top: 0 }}>
              {groupNumber(ends.max)} max
            </span>
            <span className={styles.end} style={{ top: y(ends.lowest) + 6 }}>
              {groupNumber(ends.lowest)}
            </span>
            <span className={styles.track} style={{ top: y(ends.max), height: y(ends.lowest) - y(ends.max) }} />
            <span
              className={styles.reach}
              style={group === 'high' ? { top: y(ends.max), height: goalY - y(ends.max) } : { top: goalY, height: y(ends.lowest) - goalY }}
            />
            <span className={styles.fill} style={{ top: Math.min(goalY, valueY), height: Math.abs(goalY - valueY) }} />
            {stripes.map((z) => (
              <span key={z.from} className={styles.stripes} data-striped style={{ top: z.from, height: z.to - z.from }} />
            ))}
            {floor > ends.lowest && floor <= max ? <span className={styles.floorTick} style={{ top: y(floor) }} /> : null}
            <div
              className={cx(styles.knob, under && group === 'low' && styles.knobUnder)}
              style={{ top: valueY }}
              role="slider"
              tabIndex={0}
              aria-label={`Kcal on ${words}`}
              aria-orientation="vertical"
              aria-valuemin={group === 'high' ? base.calories : lowest}
              aria-valuemax={group === 'high' ? max : base.calories}
              aria-valuenow={value}
              aria-valuetext={valueText}
              onKeyDown={onKey}
              onPointerDown={onDragStart}
              onPointerMove={onDragMove}
              onPointerUp={onDragEnd}
              onPointerCancel={onDragEnd}
              onLostPointerCapture={onDragEnd}
            >
              <Icon name="chevronUp" className={styles.knobChevron} />
              <b>
                {diff > 0 ? '+' : diff < 0 ? '−' : ''}
                {groupNumber(Math.abs(diff))}
              </b>
              <Icon name="chevronDown" className={styles.knobChevron} />
            </div>
          </div>
        </div>

        <div className={styles.chips} role="group" aria-label={chipsLabel}>
          {DAYS.map((name, i) => {
            const high = highDays.includes(i + 1);
            const chip = chips(i);
            return (
              <button
                key={name}
                type="button"
                role="checkbox"
                aria-checked={chip.pressed}
                aria-label={chip.label}
                disabled={chip.disabled || onDay === null}
                className={cx(styles.chip, high && styles.chipHigh)}
                onClick={() => onDay?.(i)}
              >
                <Icon name={high ? 'up' : 'down'} />
                {name}
              </button>
            );
          })}
        </div>

        {error}

        {stripes.length > 0 ? (
          <p className={styles.key}>
            <span className={styles.swatch} aria-hidden="true" />
            Striped: under {who} recommended lowest, {groupNumber(floor)} kcal
          </p>
        ) : null}

        {under ? (
          <div className={styles.warning} role="status" data-under-minimum>
            <Icon name="alert" />
            <p>
              Lower days are <b>{groupNumber(floor - days.low)} kcal under</b> {who} recommended lowest of {groupNumber(floor)}. You can still save it.{' '}
              {base.calories >= floor ? (
                <button type="button" className={styles.backLink} onClick={() => set(levelExtraForLowest(base, ratio, higherCount, floor, limitDays))}>
                  Back to {groupNumber(floor)}
                </button>
              ) : null}
            </p>
          </div>
        ) : limitDays === ZIGZAG_MAX_HIGH_DAYS && worst < floor ? (
          <div className={styles.warning} role="status" data-under-minimum>
            <Icon name="alert" />
            <p>
              In a week with {limitDays} higher days, lower days would be {groupNumber(worst)} kcal, under {who} recommended lowest of {groupNumber(floor)}. You can still save it.
            </p>
          </div>
        ) : null}
        {gramsKcal(extra) > base.calories * HIGHER_DAY_WARN_SHARE ? (
          <p className={styles.large}>That is a large higher day: it adds more than half of the daily goal.</p>
        ) : null}

        {editing ? <div className={styles.grams}>{grams}</div> : null}

        <div className={styles.foot}>
          <button type="button" className={styles.editGrams} aria-expanded={editing} onClick={() => onEditing(!editing)}>
            Edit grams
            <Icon name={editing ? 'chevronUp' : 'chevronDown'} />
          </button>
          <div className={styles.steps}>
            {([-1, 1] as const).map((dir) => (
              <button key={dir} type="button" className={styles.step} disabled={same(step(dir))} onClick={() => set(step(dir))}>
                {dir === 1 ? '+' : '−'}10 kcal
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
