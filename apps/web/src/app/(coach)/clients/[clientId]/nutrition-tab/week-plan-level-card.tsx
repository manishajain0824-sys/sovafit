'use client';

import { useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import {
  HIGHER_DAY_WARN_SHARE,
  SAFE_GAIN_PCT_PER_WEEK,
  ZIGZAG_MAX_HIGH_DAYS,
  dailyStep,
  gramsKcal,
  groupNumber,
  levelDays,
  levelExtraForLowest,
  levelLimits,
  levelStep,
  levelTarget,
  zigzagSplit,
  type DailyLimits,
  type LevelGroup,
  type MacroGrams,
  type NutritionGoal,
  type RecommendedRange,
} from '@caltracker/shared';
import { cx } from '@/components/ui/cx';
import { nextRadioIndex } from '@/lib/week-plan-editor';
import { Icon } from './week-plan-parts';
import styles from './week-plan-level.module.css';

// Weekly plan (Zigzag and Linear), one card: what to change, the week as bars, the day chips and the level. Daily calories
// moves the whole week; higher / lower days keep the week total. Outside the recommended range is shown, never blocked.

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
/** One letter where large text leaves no room for three (week-plan-level.module.css). */
const DayName = ({ name }: { name: string }) => (
  <span>
    {name[0]}
    <span data-day-rest>{name.slice(1)}</span>
  </span>
);
export type LevelChoice = 'daily' | LevelGroup;
const CHOICES: { key: LevelChoice; label: string; line: string }[] = [
  { key: 'daily', label: 'Daily calories', line: 'Every day moves up or down together.' },
  { key: 'high', label: 'Higher days', line: 'Changes the higher days. Lower days adjust, so the week total stays the same.' },
  { key: 'low', label: 'Lower days', line: 'Changes the lower days. Higher days adjust, so the week total stays the same.' },
];
const macrosText = (g: MacroGrams) => `P ${groupNumber(Math.round(g.protein))} · C ${groupNumber(Math.round(g.carbs))} · F ${groupNumber(Math.round(g.fat))} g`;
/** Chart height in px, and the room above the tallest bar for the labels. */
const PLOT = 260;
const TOP = 44;

export type ChipState = { pressed: boolean; disabled: boolean; label: string };

export function LevelCard({
  linear = false,
  base,
  saved,
  dailyEnds,
  onDaily,
  firstName,
  range,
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
  /** Linear: every day the same, so only the daily calories can be changed and no day is higher or lower. */
  linear?: boolean;
  /** The daily calories being edited, and the ones the client has now. */
  base: NutritionGoal;
  saved: NutritionGoal;
  dailyEnds: DailyLimits;
  onDaily: (kcal: number) => void;
  firstName: string;
  range: RecommendedRange;
  extra: MacroGrams;
  ratio: MacroGrams;
  /** The higher weekdays (1 = Mon) of the week the bars show. */
  highDays: readonly number[];
  /** How many higher days the level is worked out for, and the most a week of this mode can have. */
  higherCount: number;
  limitDays: number;
  group: LevelChoice;
  onGroup: (g: LevelChoice) => void;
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
  /** The boxes for the picked choice. */
  grams: ReactNode;
}) {
  // The drag in progress: where the finger and the level started. Never the chart's place on the screen, which can move.
  const drag = useRef<{ pointerId: number; clientY: number; value: number; extra: MacroGrams; kcalPerPx: number } | null>(null);
  const days = levelDays(base, higherCount, extra);
  const ends = levelLimits(base, ratio, higherCount, limitDays);
  const split = highDays.length ? zigzagSplit(base, highDays, extra) : null;
  const week = DAYS.map((_, i) => split?.[(i + 1) as 1].calories ?? base.calories);
  const who = firstName ? `${firstName}’s` : 'the';
  const floor = range.lowest;
  const daily = group === 'daily';
  const choices = linear ? CHOICES.slice(0, 1) : CHOICES;
  const n = Math.max(1, higherCount);

  // One scale for the bars and the level. Higher / lower days: the top is the most a higher day can be, the foot sits under
  // the lowest. Daily calories: the top is the most the daily calories can be, with room above for the higher days.
  const extraKcal = linear ? 0 : gramsKcal(extra);
  const max = daily ? dailyEnds.max : Math.max(ends.max, days.high, base.calories + 1);
  const lowest = daily ? Math.max(0, dailyEnds.min - (n * extraKcal) / (7 - n)) : Math.min(ends.lowest, days.low);
  const foot = Math.max(0, lowest - (max - lowest) * 0.14);
  const above = daily ? extraKcal / (max - foot || 1) : 0;
  const top = Math.max(TOP, (PLOT * above) / (1 + above));
  const y = (kcal: number) => top + ((max - kcal) * (PLOT - top)) / (max - foot || 1);
  /** The line the level is measured from: the saved daily calories, or the daily calories for higher / lower days. */
  const from = daily ? saved.calories : base.calories;
  const fromY = y(from);
  const value = daily ? base.calories : group === 'high' ? days.high : days.low;
  const valueY = y(value);
  const diff = value - from;
  const end = daily ? { max: dailyEnds.max, min: dailyEnds.min } : { max: ends.max, min: ends.lowest };
  const under = days.low < floor;
  const dailyUnder = base.calories < floor;
  const dailyOver = range.highest !== null && base.calories > range.highest;
  const warn = daily ? dailyUnder || dailyOver : group === 'low' && under;
  // The higher-day number above which the lower days fall under the recommended lowest.
  const highLine = base.calories + ((base.calories - floor) * (7 - n)) / n;
  const worst = levelDays(base, limitDays, extra).low;
  const overLine = daily ? range.highest : Math.max(base.calories, highLine);
  const underLine = daily ? floor : Math.min(base.calories, floor);
  const stripes = [
    overLine !== null && overLine < end.max ? { from: y(end.max), to: y(Math.max(overLine, end.min)) } : null,
    underLine > end.min ? { from: y(Math.min(underLine, end.max)), to: y(end.min) } : null,
  ].filter((z) => z !== null);

  const step = (dir: 1 | -1) => levelStep(base, ratio, higherCount, group === 'low' ? 'low' : 'high', extra, dir, limitDays);
  const same = (a: MacroGrams) => a.protein === extra.protein && a.carbs === extra.carbs && a.fat === extra.fat;
  const set = (next: MacroGrams) => {
    if (!same(next)) onExtra(next);
  };
  const setDaily = (kcal: number) => {
    if (kcal !== base.calories) onDaily(kcal);
  };
  const to = (kcal: number) => {
    if (group === 'daily') setDaily(Math.round(Math.min(end.max, Math.max(end.min, kcal))));
    else set(levelTarget(base, ratio, higherCount, group, kcal, limitDays));
  };
  const tap = (dir: 1 | -1) => (daily ? setDaily(dailyStep(base.calories, dir, dailyEnds)) : set(step(dir)));
  const tapDone = (dir: 1 | -1) => (daily ? dailyStep(base.calories, dir, dailyEnds) === base.calories : same(step(dir)));

  function onDragStart(e: PointerEvent<HTMLElement>) {
    e.preventDefault();
    if (drag.current) return;
    e.currentTarget.focus();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { pointerId: e.pointerId, clientY: e.clientY, value, extra, kcalPerPx: (max - foot) / (PLOT - top) };
  }

  function onDragMove(e: PointerEvent<HTMLElement>) {
    const start = drag.current;
    if (!start || start.pointerId !== e.pointerId) return;
    const moved = e.clientY - start.clientY;
    const kcal = start.value - moved * start.kcalPerPx;
    if (daily) return to(kcal);
    // Back where it started (or never moved): exactly the grams it had.
    if (moved === 0) return set(start.extra);
    const [low, high] = group === 'high' ? [base.calories, ends.max] : [ends.lowest, base.calories];
    to(Math.min(high, Math.max(low, kcal)));
  }

  function onDragEnd(e: PointerEvent<HTMLElement>) {
    if (drag.current?.pointerId === e.pointerId) drag.current = null;
  }

  function onKey(e: KeyboardEvent) {
    const up = e.key === 'ArrowUp' || e.key === 'ArrowRight';
    const down = e.key === 'ArrowDown' || e.key === 'ArrowLeft';
    if (up || down) tap(up ? 1 : -1);
    else if (e.key === 'PageUp' || e.key === 'PageDown') to(value + (e.key === 'PageUp' ? 100 : -100));
    else if (e.key === 'Home') to(group === 'high' ? base.calories : end.min);
    else if (e.key === 'End') to(group === 'low' ? base.calories : end.max);
    else return;
    e.preventDefault();
  }

  const picked = choices.find((c) => c.key === group) ?? CHOICES[0]!;
  const words = picked.label.toLowerCase();
  const against = daily ? 'the saved number' : 'the daily calories';
  const valueText = `${groupNumber(value)} kcal ${daily ? '' : 'on '}${words}, ${diff === 0 ? `same as ${against}` : `${groupNumber(Math.abs(diff))} ${diff > 0 ? 'above' : 'below'} ${against}`}`;
  const macrosOf = (g: LevelChoice) => {
    if (g === 'daily') return macrosText(base);
    const all = split ?? zigzagSplit(base, [6, 7].slice(0, Math.max(1, higherCount)), extra);
    const list = Object.values(all);
    const pick = list.reduce((a, b) => (g === 'high' ? (b.calories > a.calories ? b : a) : b.calories < a.calories ? b : a));
    return macrosText(pick);
  };
  const tagOf = (g: LevelChoice): string | null => {
    if (g === 'daily') return dailyUnder ? `${groupNumber(floor - base.calories)} under lowest` : dailyOver ? `${groupNumber(base.calories - range.highest!)} over highest` : null;
    return g === 'low' && under ? `${groupNumber(floor - days.low)} under lowest` : null;
  };
  // The widest tags this choice can get, always laid out: the row never wraps or unwraps, so the chart below never moves.
  const room = (kcal: number) => groupNumber(Math.max(100, Math.round(kcal))).replace(/\d/g, '0');
  const tagRooms = (g: LevelChoice) => [`${room(floor - lowest)} under lowest`, ...(g === 'daily' && range.highest !== null ? [`${room(dailyEnds.max - range.highest)} over highest`] : [])];
  const tagRow = (g: LevelChoice) => {
    const text = tagOf(g);
    return (
      <span className={styles.tagRow} data-under-row>
        {tagRooms(g).map((words) => (
          <span key={words} className={cx(styles.underTag, styles.underTagRoom)} data-room={words} aria-hidden="true" />
        ))}
        {text ? (
          <span className={styles.underTag}>
            <Icon name="alert" />
            <span>{text}</span>
          </span>
        ) : null}
      </span>
    );
  };
  const alertLink = (kcal: number, onClick: () => void) => (
    <button type="button" className={styles.backLink} onClick={onClick}>
      Set to {groupNumber(kcal)}
    </button>
  );
  const lowestWords = `${who} recommended lowest (${groupNumber(floor)}, from the calculator)`;
  const lowerDaysToo = !linear && under ? `Lower days are ${groupNumber(floor - days.low)} under. ` : '';

  return (
    <div className={styles.card} data-level-card data-linear={linear || undefined}>
      <div className={styles.inner}>
        <div className={styles.head}>
          <h3 className={styles.title}>Calories by day</h3>
        </div>
        {linear ? null : (
          <div className={styles.which}>
            Higher days
            {tag ? <span className={styles.tag}>{tag}</span> : null}
          </div>
        )}
        {modes}

        <p className={styles.question} id="level-group">
          What do you want to change?
        </p>
        <div className={styles.picks} role="radiogroup" aria-labelledby="level-group">
          {choices.map((g, i) => {
            const on = group === g.key;
            return (
              <button
                key={g.key}
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={on ? 0 : -1}
                className={cx(styles.pick, g.key === 'daily' && styles.pickDaily, on && styles.pickOn)}
                data-group={g.key}
                onClick={() => onGroup(g.key)}
                onKeyDown={(e) => {
                  const next = nextRadioIndex(e.key, i, choices.length);
                  if (next === null) return;
                  e.preventDefault();
                  onGroup(choices[next]!.key);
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
                    <span className={styles.kcalNumber} data-room={room(Math.max(max, days.high))}>
                      <span>{groupNumber(g.key === 'daily' ? base.calories : g.key === 'high' ? days.high : days.low)}</span>
                    </span>{' '}
                    <small>kcal</small>
                  </span>
                </span>
                {g.key === 'daily' ? (
                  <span className={styles.pickLine}>
                    <span className={styles.pickMacros} data-room="P 000 · C 000 · F 000 g">
                      <span>{macrosOf(g.key)}</span>
                    </span>
                    {tagRow(g.key)}
                  </span>
                ) : (
                  <>
                    <span className={styles.pickMacros} data-room="P 000 · C 000 · F 000 g">
                      <span>{macrosOf(g.key)}</span>
                    </span>
                    {tagRow(g.key)}
                  </>
                )}
              </button>
            );
          })}
        </div>
        <p className={styles.pickNote}>{picked.line}</p>

        <div className={styles.chart}>
          <div className={cx(styles.plot, daily && styles.plotFront)} data-level-bars aria-hidden="true">
            {week.map((kcal, i) => {
              const high = highDays.includes(i + 1);
              const on = daily || (high ? 'high' : 'low') === group;
              const low = daily ? kcal < floor : !high && kcal < floor;
              const tappable = onDay !== null && !chips(i).disabled;
              return (
                <div key={DAYS[i]} className={cx(styles.column, tappable && styles.tappable)} onClick={tappable ? () => onDay(i) : undefined}>
                  <div
                    className={cx(styles.bar, on && styles.barOn, low && styles.barUnder)}
                    style={{ height: PLOT - y(kcal) }}
                    data-bar={high ? 'high' : 'low'}
                  />
                  <span className={cx(styles.barNumber, on && styles.barNumberOn, low && styles.barNumberUnder)} style={{ top: y(kcal) + 9 }}>
                    {groupNumber(kcal)}
                  </span>
                </div>
              );
            })}
          </div>
          {daily ? null : <div className={styles.goalLine} style={{ top: y(base.calories) }} aria-hidden="true" />}
          <div className={cx(styles.valueLine, warn && styles.valueLineUnder)} style={{ top: valueY }} aria-hidden="true" />
          <span className={styles.goalPill} style={{ top: y(base.calories) }}>
            <span data-pill-words>Daily calories </span>
            {groupNumber(base.calories)}
          </span>

          <div className={styles.ruler}>
            <span className={styles.end} style={{ top: top - TOP }}>
              {groupNumber(end.max)} max
            </span>
            <span className={styles.end} style={{ top: y(end.min) + 6 }}>
              {groupNumber(end.min)}
            </span>
            <span className={styles.track} style={{ top: y(end.max), height: y(end.min) - y(end.max) }} />
            <span
              className={styles.reach}
              style={daily ? { top: y(end.max), height: y(end.min) - y(end.max) } : group === 'high' ? { top: y(end.max), height: fromY - y(end.max) } : { top: fromY, height: y(end.min) - fromY }}
            />
            <span className={styles.fill} style={{ top: Math.min(fromY, valueY), height: Math.abs(fromY - valueY) }} />
            {stripes.map((z) => (
              <span key={z.from} className={styles.stripes} data-striped style={{ top: z.from, height: z.to - z.from }} />
            ))}
            {!daily && floor > ends.lowest && floor <= max ? <span className={styles.floorTick} style={{ top: y(floor) }} /> : null}
            <div
              className={cx(styles.knob, warn && styles.knobUnder)}
              style={{ top: valueY }}
              role="slider"
              tabIndex={0}
              aria-label={daily ? 'Daily calories' : `Kcal on ${words}`}
              aria-orientation="vertical"
              aria-valuemin={daily ? end.min : group === 'high' ? base.calories : lowest}
              aria-valuemax={group === 'low' ? base.calories : max}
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

        {linear ? (
          <div className={styles.chips} aria-hidden="true">
            {DAYS.map((name) => (
              <span key={name} className={styles.dayName}>
                <DayName name={name} />
              </span>
            ))}
          </div>
        ) : (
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
                  <DayName name={name} />
                </button>
              );
            })}
          </div>
        )}
        {!linear && onDay ? (
          <p className={styles.tapNote}>
            <Icon name="up" className={styles.tapUp} />
            higher day · <Icon name="down" />
            lower day. Tap a day to switch it.
          </p>
        ) : null}

        {error}

        {stripes.length > 0 ? (
          <p className={styles.key}>
            <span className={styles.swatch} aria-hidden="true" />
            Striped = outside {who} recommended range
          </p>
        ) : null}

        {dailyUnder ? (
          <div className={styles.warning} role="status" data-under-minimum>
            <Icon name="alert" />
            <p>
              <b>
                Daily calories are {groupNumber(floor - base.calories)} kcal under {lowestWords}.
              </b>{' '}
              {lowerDaysToo}You can still save it. {alertLink(floor, () => onDaily(floor))}
            </p>
          </div>
        ) : dailyOver ? (
          <div className={styles.warning} role="status" data-over-highest>
            <Icon name="alert" />
            <p>
              <b>
                Daily calories are {groupNumber(base.calories - range.highest!)} kcal over {who} recommended highest ({groupNumber(range.highest!)}).
              </b>{' '}
              Above it, {firstName || 'the client'} would gain more than {SAFE_GAIN_PCT_PER_WEEK}% of body weight a week. {lowerDaysToo}You can still save it.{' '}
              {alertLink(range.highest!, () => onDaily(range.highest!))}
            </p>
          </div>
        ) : linear ? null : under ? (
          <div className={styles.warning} role="status" data-under-minimum>
            <Icon name="alert" />
            <p>
              <b>
                Lower days are {groupNumber(floor - days.low)} kcal under {lowestWords}.
              </b>{' '}
              You can still save it. {alertLink(floor, () => set(levelExtraForLowest(base, ratio, higherCount, floor, limitDays)))}
            </p>
          </div>
        ) : limitDays === ZIGZAG_MAX_HIGH_DAYS && worst < floor ? (
          <div className={styles.warning} role="status" data-under-minimum>
            <Icon name="alert" />
            <p>
              In a week with {limitDays} higher days, lower days would be {groupNumber(worst)} kcal, under {lowestWords}. You can still save it.
            </p>
          </div>
        ) : null}
        {extraKcal > base.calories * HIGHER_DAY_WARN_SHARE ? (
          <p className={styles.large}>That is a large higher day: it adds more than half of the daily calories.</p>
        ) : null}

        {editing ? <div className={styles.grams}>{grams}</div> : null}

        <div className={styles.foot}>
          <button type="button" className={styles.editGrams} aria-expanded={editing} onClick={() => onEditing(!editing)}>
            Type exact numbers
            <Icon name={editing ? 'chevronUp' : 'chevronDown'} />
          </button>
          <div className={styles.steps}>
            {([-1, 1] as const).map((dir) => (
              <button key={dir} type="button" className={styles.step} disabled={tapDone(dir)} onClick={() => tap(dir)}>
                {dir === 1 ? '+' : '−'}10 kcal
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
