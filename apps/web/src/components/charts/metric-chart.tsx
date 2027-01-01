'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { MetricChartView } from '@caltracker/shared';
import { calloutBox, nearestIndex, niceTicks, textWidth } from './chart-geometry';
import styles from './metric-chart.module.css';

/** Sizes from the approved drawings (30 Dec 2026): the metric page's chart, and the Overview card's small one. */
const SIZES = {
  page: { left: 60, right: 14, top: 74, bottom: 34, inset: 14, bubble: 176, bubbleH: 56, rx: 14, value: 20, valueY: 26, whenY: 45, when: 13, dot: 5, active: 9 },
  card: { left: 34, right: 10, top: 70, bottom: 28, inset: 12, bubble: 150, bubbleH: 52, rx: 13, value: 18, valueY: 24, whenY: 42, when: 12.5, dot: 4.5, active: 8 },
};
const TICK_PX = 13;

/**
 * A body metric over time, from `metricChartView` (shared): a brand line on a soft fill, grid lines, and a bubble over
 * the chosen dot. The latest dot is chosen on open; a tap or the mouse picks the nearest dot, the arrow keys move dot
 * by dot (Home and End jump to the ends). Long gaps are grey dotted with no fill. The caller supplies the card around it.
 */
export function MetricChart({
  view,
  title,
  suffix,
  toShown,
  axisText,
  summary,
  compact = false,
  minStep = 1,
}: {
  view: MetricChartView;
  /** Names the chart for screen readers: "Weight, 3 months". */
  title: string;
  /** Written after the small heading ("lb" gives "Each reading · lb"). */
  suffix?: string;
  /** A stored value in the viewer's units. */
  toShown: (stored: number) => number;
  axisText: (shown: number) => string;
  /** One sentence for screen readers: where the line starts and ends. */
  summary?: string;
  compact?: boolean;
  minStep?: number;
}) {
  const id = useId().replace(/:/g, '');
  // Drawn at the box's real width (1 SVG unit = 1 px), so the labels keep their size on a phone.
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(compact ? 300 : 640);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setW((w) => (el.clientWidth > 0 && Math.abs(el.clientWidth - w) > 1 ? el.clientWidth : w));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const { dots } = view;
  const last = dots.length - 1;
  // null: the latest dot (it stays the latest when a new reading is logged).
  const [active, setActive] = useState<number | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  // Pointer moves change the bubble quietly; only keyboard moves are announced (a hover would read every dot).
  const [byPointer, setByPointer] = useState(false);
  const current = Math.min(active ?? last, last);
  const shown = dots[current];
  if (!shown) return null;

  const size = compact ? SIZES.card : SIZES.page;
  const H = compact ? 222 : W < 480 ? 280 : 320;
  const ys = dots.map((d) => toShown(d.value));
  const five = niceTicks(Math.min(...ys), Math.max(...ys), minStep);
  const ticks = compact ? [five[0]!, five[2]!, five[4]!] : five;
  const lo = five[0]!;
  const hi = five[4]!;
  const left = Math.max(size.left, Math.min(Math.max(...ticks.map((t) => textWidth(axisText(t), TICK_PX))) + 10, W * 0.4));
  const plotW = W - left - size.right - size.inset * 2;
  const px = (place: number) => left + size.inset + place * plotW;
  const py = (v: number) => size.top + ((hi - v) / (hi - lo)) * (H - size.top - size.bottom);
  const floor = H - size.bottom;
  const at = dots.map((d, i) => ({ x: px(d.at), y: py(ys[i]!) }));
  const point = (p: { x: number; y: number }) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  // The line breaks into runs at each long gap.
  const runs: (typeof at)[] = [];
  at.forEach((p, i) => {
    if (i === 0 || view.gaps.includes(i - 1)) runs.push([p]);
    else runs.at(-1)!.push(p);
  });
  // A narrow chart writes fewer month names.
  const every = view.months ? Math.max(1, Math.ceil(view.ticks.length / (W < 480 ? 4.5 : 7))) : 1;
  const dateTicks = view.ticks.filter((_, i) => i % every === 0);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next =
      e.key === 'ArrowRight' || e.key === 'ArrowDown' ? Math.min(current + 1, last)
      : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? Math.max(current - 1, 0)
      : e.key === 'Home' ? 0
      : e.key === 'End' ? last
      : null;
    if (next === null) return;
    e.preventDefault();
    setByPointer(false);
    setActive(next);
  };
  // The nearest dot to the pointer, so a finger need not hit it exactly.
  const pickAt = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) * W) / (r.width || W);
    setByPointer(true);
    setActive(Math.max(0, nearestIndex(at.map((p) => p.x), x)));
  };
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setScrubbing(true);
    pickAt(e);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (scrubbing || e.pointerType === 'mouse') pickAt(e);
  };
  const stop = () => setScrubbing(false);

  const here = at[current]!;
  const bubbleW = Math.min(Math.max(size.bubble, textWidth(shown.valueText, size.value) + 24, textWidth(shown.when, size.when) + 16), W);
  // The bubble stays inside the chart at both ends.
  const bubble = calloutBox(here.x, bubbleW, size.bubbleH, { left: 0, right: W, top: 0 });
  return (
    <>
      <div className={styles.head}>
        <p className={compact ? styles.smallHeading : 'lbl'} data-testid="chart-heading">
          {view.heading}
          {suffix ? ` · ${suffix}` : null}
        </p>
        {view.gaps.length ? (
          <span className={styles.key} aria-hidden="true" data-testid="chart-gap-key">
            <svg width="30" height="8" viewBox="0 0 30 8">
              <line x1="1" x2="29" y1="4" y2="4" className={styles.gap} />
            </svg>
            No readings
          </span>
        ) : null}
      </div>
      <div ref={box} className={styles.box}>
        <div
          className={styles.chart}
          role="application"
          tabIndex={0}
          aria-label={`${title} chart, ${dots.length} ${dots.length === 1 ? 'point' : 'points'}. Use the left and right arrow keys to move between them.`}
          aria-describedby={`${id}-readout`}
          onKeyDown={onKeyDown}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={stop}
          onPointerCancel={stop}
          data-testid="line-chart"
          // A grey box in session recordings: the line is the client's own numbers.
          data-ph-block=""
        >
          <svg viewBox={`0 0 ${W} ${H}`} className={styles.svg} aria-hidden="true" focusable="false">
            <defs>
              <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" className={styles.fillTop} />
                <stop offset="1" className={styles.fillEnd} />
              </linearGradient>
            </defs>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={left} x2={W - size.right} y1={py(t)} y2={py(t)} className={styles.grid} />
                <text x={left - 7} y={py(t) + 4.5} textAnchor="end" className={styles.tick}>
                  {axisText(t)}
                </text>
              </g>
            ))}
            {dateTicks.map((t) => (
              <text
                key={t.date}
                x={px(t.at)}
                y={H - 6}
                textAnchor={view.months ? 'middle' : t.at === 0 ? 'start' : t.at === 1 ? 'end' : 'middle'}
                className={styles.tick}
              >
                {t.label}
              </text>
            ))}
            {runs.map((run) =>
              run.length > 1 ? (
                <path key={run[0]!.x} d={`M${run.map(point).join(' L')} L${run.at(-1)!.x.toFixed(1)} ${floor} L${run[0]!.x.toFixed(1)} ${floor} Z`} fill={`url(#${id}-fill)`} />
              ) : null,
            )}
            <line x1={here.x} x2={here.x} y1={size.bubbleH} y2={floor} className={styles.guide} />
            {view.gaps.map((i) => (
              <line key={i} x1={at[i]!.x} y1={at[i]!.y} x2={at[i + 1]!.x} y2={at[i + 1]!.y} className={styles.gap} data-testid="chart-gap" />
            ))}
            {runs.map((run) =>
              run.length > 1 ? <path key={run[0]!.x} d={`M${run.map(point).join(' L')}`} className={styles.line} data-testid="chart-line" /> : null,
            )}
            {at.map((p, i) => (i === current ? null : <circle key={dots[i]!.key} cx={p.x} cy={p.y} r={size.dot} className={styles.dot} data-testid="chart-point" />))}
            <circle cx={here.x} cy={here.y} r={size.active} className={styles.dotActive} data-testid="chart-point-active" />
            <g data-testid="chart-tip">
              <rect x={bubble.x} y={bubble.y} width={bubble.width} height={bubble.height} rx={size.rx} className={styles.bubble} />
              <text x={bubble.x + bubble.width / 2} y={size.valueY} textAnchor="middle" className={styles.bubbleValue} style={{ fontSize: size.value }}>
                {shown.valueText}
              </text>
              <text x={bubble.x + bubble.width / 2} y={size.whenY} textAnchor="middle" className={styles.bubbleWhen} style={{ fontSize: size.when }}>
                {shown.when}
              </text>
            </g>
          </svg>
        </div>
      </div>
      <p id={`${id}-readout`} className={styles.srOnly} aria-live={byPointer ? 'off' : 'polite'} data-testid="chart-readout">
        {shown.label}
      </p>
      {summary ? <p className={styles.srOnly}>{summary}</p> : null}
    </>
  );
}
