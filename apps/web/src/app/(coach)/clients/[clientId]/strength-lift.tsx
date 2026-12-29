'use client';

import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import {
  STRENGTH_RANGES,
  STRENGTH_RANGE_LABELS,
  addDays,
  diffDays,
  evenAxis,
  fromKg,
  placePointNumbers,
  pointNumbersFit,
  pointsInRange,
  strengthLabels,
  strengthNotesFit,
  type HeaviestChartPoint,
  type HeaviestSession,
  type LoadStyle,
  type StrengthRange,
  type StrengthStats,
  type Units,
} from '@caltracker/shared';
import { nearestIndex, textWidth } from '@/components/charts/chart-geometry';
import { SeriesHead } from '@/components/charts/series-head';
import { useBoxWidth } from '@/components/charts/use-box-width';
import { useLocalToday } from '@/lib/local-today';
import chart from '@/components/charts/client-chart.module.css';
import styles from './metrics/metrics.module.css';

const WINDOW_DAYS: Record<StrengthRange, number | null> = { '1m': 30, '3m': 91, all: null };
/** Sizes from the approved drawing. */
const H = 262;
const LEFT = 50;
const TOP = 48;
const BOTTOM = 216;
const INSET = 30;
const BAND = 56;

/**
 * One lift's chart: the heaviest weight per session (solid, a number on each dot) and the estimated 1-rep max (dashed,
 * where there is one), over 1 month, 3 months or all time like the client's app; days sit where they fall in the chosen
 * window. The latest session is picked on open (a tap, the mouse or the arrow keys pick another): it is shaded, a
 * dotted line runs from its dot to the side numbers, and its set and estimate are written above. Beside the names, in
 * grey: the change since the first session and the set behind the best estimate (all sessions), each shown only while the
 * number on the right is the one it describes; hidden, it keeps its room, so picking never changes the height.
 */
export function StrengthLift({ name, points, sessions, summary, stats, style, units }: { name: string; points: readonly HeaviestChartPoint[]; sessions: readonly HeaviestSession[]; summary: string; stats: StrengthStats; style: LoadStyle; units: Units }) {
  const today = useLocalToday();
  const labels = strengthLabels(style);
  const [range, setRange] = useState<StrengthRange>('3m');
  const [picked, setPicked] = useState<string | null>(null);
  // Only keyboard moves are announced (a hover would read every session).
  const [byKey, setByKey] = useState(false);
  const [box, W] = useBoxWidth<HTMLDivElement>();
  const inRange = pointsInRange(points, range, today);
  const found = inRange.findIndex((p) => `${p.date} ${p.label}` === picked);
  const current = found < 0 ? inRange.length - 1 : found;
  const here = inRange[current];
  const hasE1rm = inRange.some((p) => p.e1rmKg !== null);

  const days = WINDOW_DAYS[range];
  const from = days !== null ? addDays(today, -days) : (inRange[0]?.date ?? today);
  const span = diffDays(from, today);
  const xs = inRange.map((p) => LEFT + INSET + (span > 0 ? diffDays(from, p.date) / span : 0.5) * (W - LEFT - INSET * 2));
  const weights = inRange.map((p) => fromKg(p.heaviestKg, units));
  const estimates = inRange.map((p) => (p.e1rmKg === null ? null : fromKg(p.e1rmKg, units)));
  const ticks = evenAxis([...weights, ...estimates.filter((v): v is number => v !== null)]);
  const lo = ticks[0]!;
  const hi = ticks[ticks.length - 1]!;
  const y = (v: number) => BOTTOM - ((v - lo) / (hi - lo)) * (BOTTOM - TOP);
  // Too many sessions for every label: only the picked one keeps its number and day.
  const allNumbers = pointNumbersFit(xs, Math.max(0, ...inRange.map((p) => textWidth(p.heaviest, 14))) + 6);
  const allDays = pointNumbersFit(xs, Math.max(0, ...inRange.map((p) => textWidth(p.day, 13))) + 6);
  // A gap where a session has no estimate.
  const dashed = estimates
    .map((v, i) => (v === null ? '' : `${i === 0 || estimates[i - 1] === null ? 'M' : 'L'}${xs[i]} ${y(v)}`))
    .filter(Boolean)
    .join(' ');

  const pick = (i: number) => setPicked(`${inRange[i]!.date} ${inRange[i]!.label}`);
  const pickAt = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setByKey(false);
    pick(Math.max(nearestIndex(xs, ((e.clientX - r.left) * W) / (r.width || W)), 0));
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const last = inRange.length - 1;
    const next =
      e.key === 'ArrowRight' || e.key === 'ArrowDown' ? Math.min(current + 1, last)
      : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? Math.max(current - 1, 0)
      : e.key === 'Home' ? 0
      : e.key === 'End' ? last
      : null;
    if (next === null) return;
    e.preventDefault();
    setByKey(true);
    pick(next);
  };

  // The estimate's number sits under its line; above it when the weight's own number is in the way.
  const estimateAt = (i: number) => {
    const line = y(estimates[i]!);
    const dot = y(weights[i]!);
    return dot - line >= 36 ? line + 18 : Math.min(line, dot - 18) - 10;
  };

  // A dot's number moves (or goes) rather than sit on a line or touch a neighbour; the picked one always shows.
  const dots = xs.map((x, i) => ({ x, y: y(weights[i]!) }));
  const estimateDots = estimates.map((v, i) => (v === null ? null : { x: xs[i]!, y: y(v) }));
  const estimateY = here?.e1rm ? estimateAt(current) : null;
  const spots = here
    ? placePointNumbers({
        dots,
        widths: inRange.map((p) => textWidth(p.heaviest, 14)),
        picked: current,
        lines: [
          dots,
          ...estimateDots.slice(1).map((b, i) => (b && estimateDots[i] ? [estimateDots[i], b] : [])),
          [{ x: LEFT, y: dots[current]!.y }, { x: dots[current]!.x, y: dots[current]!.y }],
        ],
        taken:
          estimateY === null
            ? []
            : [{ x0: xs[current]! - textWidth(here.e1rm!, 13) / 2, y0: estimateY - 10, x1: xs[current]! + textWidth(here.e1rm!, 13) / 2, y1: estimateY + 1 }],
        left: LEFT,
        right: W,
      })
    : [];

  const change = stats.change?.text ?? stats.heaviestDetail;
  const source = stats.e1rmDetail.charAt(0).toLowerCase() + stats.e1rmDetail.slice(1);
  const fits = here ? strengthNotesFit(here, sessions, units, style) : { change: true, source: true };
  /** `lead` alone stays; " · more" is hidden, not removed, when it does not describe the number beside it. */
  const note = (lead: string, more: string | null, shown: boolean) =>
    !more ? lead : shown ? `${lead} · ${more}` : (
      <>
        {lead}
        <span style={{ visibility: 'hidden' }}> · {more}</span>
      </>
    );

  return (
    <>
      <ul className={styles.ranges} aria-label="Range">
        {STRENGTH_RANGES.map((r) => (
          <li key={r} style={{ display: 'contents' }}>
            <button type="button" className={styles.range} aria-pressed={range === r} onClick={() => { setRange(r); setPicked(null); }}>
              {STRENGTH_RANGE_LABELS[r]}
            </button>
          </li>
        ))}
      </ul>
      <div ref={box}>
        <SeriesHead tone="weight" name={labels.tile} note={note(units, change, fits.change)} value={here ? `${here.day}: ${here.set}` : '—'} testId="strength-heaviest" />
        {/* With no dashed line in this range, the row still gives the best estimate, or why there is none. */}
        <SeriesHead
          tone="second"
          name="Estimated 1-rep max"
          note={hasE1rm ? note('dashed line', stats.e1rm ? source : null, fits.source) : source}
          value={hasE1rm ? (here?.e1rm ? `${here.e1rm} ${units}` : '—') : (stats.e1rm ?? '—')}
          testId="strength-e1rm"
        />
        {here ? (
          <>
            <div
              className={chart.plot}
              role="application"
              tabIndex={0}
              aria-label={`${name}, ${labels.tile.toLowerCase()} per session${hasE1rm ? ' and estimated 1-rep max' : ''}. ${inRange.length} ${inRange.length === 1 ? 'point' : 'points'}. Use the left and right arrow keys to move between them.`}
              onKeyDown={onKeyDown}
              onPointerDown={pickAt}
              onPointerMove={pickAt}
              data-testid="line-chart"
              // A finger on the chart picks a point; it never pulls a sheet it sits in.
              data-no-sheet-pull=""
              // A grey box in session recordings: the line is the client's own numbers.
              data-ph-block=""
            >
              <svg viewBox={`0 0 ${W} ${H}`} className={chart.svg} aria-hidden="true" focusable="false">
                <rect x={xs[current]! - BAND / 2} y={14} width={BAND} height={234} rx={10} className={chart.band} />
                {ticks.map((t) => (
                  <g key={t}>
                    <line x1={LEFT} x2={W} y1={y(t)} y2={y(t)} className={chart.grid} />
                    <text x={LEFT - 10} y={y(t) + 4} textAnchor="end">{t}</text>
                  </g>
                ))}
                <line x1={LEFT} x2={xs[current]} y1={y(weights[current]!)} y2={y(weights[current]!)} className={chart.toSide} />
                {hasE1rm ? <path d={dashed} className={chart.dashed} data-testid="chart-line-secondary" /> : null}
                <polyline points={xs.map((x, i) => `${x},${y(weights[i]!)}`).join(' ')} className={chart.line} />
                {inRange.map((p, i) => (
                  <g key={`${p.date}-${i}`}>
                    <circle cx={xs[i]} cy={y(weights[i]!)} r={i === current ? 7 : 5} className={chart.dot} data-testid="chart-point" />
                    {(allNumbers || i === current) && spots[i] ? (
                      <text x={spots[i].x} y={spots[i].y} textAnchor="middle" className={chart.number}>{p.heaviest}</text>
                    ) : null}
                    {allDays || i === current ? (
                      <text x={xs[i]} y={242} textAnchor="middle" className={i === current ? chart.on : undefined}>{p.day}</text>
                    ) : null}
                  </g>
                ))}
                {here.e1rm ? <text x={xs[current]} y={estimateY!} textAnchor="middle">{here.e1rm}</text> : null}
              </svg>
            </div>
            <p className={chart.srOnly} aria-live={byKey ? 'polite' : 'off'} data-testid="chart-readout">{here.label}</p>
            <p className={chart.srOnly}>{summary}</p>
          </>
        ) : (
          <p className={styles.empty}>No {name} sessions in this range.</p>
        )}
      </div>
    </>
  );
}
