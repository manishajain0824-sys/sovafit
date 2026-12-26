'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { TIP_BAND, calloutBox, leftPadFor, splitPointLabel, textWidth } from './chart-geometry';
import styles from './line-chart.module.css';

export type ChartPoint = {
  /** Position along the bottom, any increasing number (days, say). Equal values are fine. */
  x: number;
  y: number;
  /** What a screen reader and the readout say for this point, e.g. "3 Nov: 116.7 kg (100 kg × 5)". */
  label: string;
};

type Props = {
  points: readonly ChartPoint[];
  /** The chart's name, read out when it takes focus. */
  title: string;
  /** A text alternative that says what the chart shows. Shown under the chart. */
  summary: string;
  /** Labels for the lowest and highest value and for the first and last point, drawn on the axes. */
  yLabel: (y: number) => string;
  xLabel: (x: number) => string;
  /**
   * An optional second line, drawn dashed in strong blue (--ct-info), one value per point (null: no value there).
   * With it a legend names both lines (`name` for the main one, `secondary.name` for this one).
   */
  secondary?: { name: string; values: readonly (number | null)[] } | undefined;
  name?: string | undefined;
  /** Keep the summary for screen readers only (when the page already says it in words). */
  summaryHidden?: boolean;
  /** The x range to draw (the chosen time window); widened if a point falls outside. Default: fit the points. */
  xDomain?: readonly [number, number] | undefined;
  /** Change it to jump back to the latest point (another exercise or time range). */
  resetKey?: string | undefined;
};

// The top TIP_BAND px hold the chosen point's value bubble, clear of the line and its dots.
const H = 260 + TIP_BAND;
const BASE_PAD = { top: 16 + TIP_BAND, right: 20, bottom: 36 };
/** The tick labels' size: the caption token is 12 px, 13 on a phone; the larger keeps the y-axis labels clear of the edge. */
const TICK_PX = 13;
const TIP_VALUE_PX = 15; // --ct-size-body
const TIP_DATE_PX = 13; // --ct-size-caption on a phone

/**
 * The coach site's one time-series chart, drawn as SVG with the design tokens. Point at it (mouse) or drag along it
 * (touch or a pressed mouse) to scrub through the values with a guide line; it is also one tab stop: arrow keys move
 * between points (Home and End jump to the ends). The chosen point is read out below the chart.
 */
export function LineChart({ points, title, summary, yLabel, xLabel, secondary, name, summaryHidden = false, xDomain, resetKey }: Props) {
  const id = useId();
  // Drawn at the box's real width (1 SVG unit = 1 px), so the axis labels keep their size on a phone.
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setW((w) => (el.clientWidth > 0 && Math.abs(el.clientWidth - w) > 1 ? el.clientWidth : w));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [active, setActive] = useState(points.length - 1);
  const [shownKey, setShownKey] = useState(resetKey);
  // The value bubble over the chosen point: shown once the coach taps, points at or arrows to a point.
  const [tip, setTip] = useState(false);
  if (shownKey !== resetKey) {
    setShownKey(resetKey);
    setActive(points.length - 1);
    setTip(false);
  }
  const [scrubbing, setScrubbing] = useState(false);
  // Pointer moves change the readout quietly; only keyboard moves are announced (a hover would read every point).
  const [byPointer, setByPointer] = useState(false);
  const last = points.length - 1;
  const current = Math.min(active, last);
  // The measured box is there even with no points, so the width is known when points arrive (a range switch).
  if (points.length === 0)
    return (
      <div className={styles.wrap} ref={box}>
        <p className={summaryHidden ? styles.srOnly : styles.summary}>{summary}</p>
      </div>
    );

  const xs = points.map((p) => p.x);
  const extra = (secondary?.values ?? []).filter((v): v is number => v !== null);
  const ys = [...points.map((p) => p.y), ...extra];
  const [xMin, xMax] = xDomain ? [Math.min(xDomain[0], ...xs), Math.max(xDomain[1], ...xs)] : [Math.min(...xs), Math.max(...xs)];
  // Pad the value range so a flat line sits mid-chart and the line never touches the edges.
  const rawMin = Math.min(...ys);
  const rawMax = Math.max(...ys);
  const spread = rawMax - rawMin || Math.max(rawMax * 0.1, 1);
  // Room on the left for the longest value label ("49.9 mL/kg/min" was cut off at a fixed 64).
  const PAD = { ...BASE_PAD, left: leftPadFor([yLabel(rawMax), yLabel(rawMin)], TICK_PX, W) };
  const yMin = rawMin - spread * 0.15;
  const yMax = rawMax + spread * 0.15;
  const px = (x: number) => (xMax === xMin ? (PAD.left + W - PAD.right) / 2 : PAD.left + ((x - xMin) / (xMax - xMin)) * (W - PAD.left - PAD.right));
  const py = (y: number) => PAD.top + (1 - (y - yMin) / (yMax - yMin)) * (H - PAD.top - PAD.bottom);
  const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${px(p.x).toFixed(1)},${py(p.y).toFixed(1)}`).join(' ');
  // The second line skips points without a value (it restarts after a gap).
  let gap = true;
  const path2 = secondary
    ? points
        .map((p, i) => {
          const v = secondary.values[i];
          if (v === null || v === undefined) {
            gap = true;
            return '';
          }
          const seg = `${gap ? 'M' : 'L'}${px(p.x).toFixed(1)},${py(v).toFixed(1)}`;
          gap = false;
          return seg;
        })
        .filter(Boolean)
        .join(' ')
    : '';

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
    setTip(true);
    setActive(next);
  };

  // Scrubbing: the nearest point to the pointer, in SVG units (the SVG is drawn at the box's width).
  const pickAt = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) * W) / (r.width || W);
    let best = 0;
    points.forEach((p, i) => {
      if (Math.abs(px(p.x) - x) < Math.abs(px(points[best]!.x) - x)) best = i;
    });
    setByPointer(true);
    setTip(true);
    setActive(best);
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
  // A mouse moving off the chart takes its bubble with it; a tap's bubble stays until the next tap.
  const onPointerLeave = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && !scrubbing) setTip(false);
  };

  const shown = points[current]!;
  const tipText = splitPointLabel(shown.label);
  const tipW = Math.max(textWidth(tipText.value, TIP_VALUE_PX), textWidth(tipText.date, TIP_DATE_PX)) + 20;
  const tipBox = calloutBox(px(shown.x), Math.min(tipW, W - PAD.left - PAD.right), tipText.date ? 44 : 28, {
    left: PAD.left,
    right: W - PAD.right,
    top: 4,
  });
  return (
    <div className={styles.wrap} ref={box}>
      <div
        className={styles.chart}
        role="application"
        tabIndex={0}
        aria-label={`${title}. ${points.length} ${points.length === 1 ? 'point' : 'points'}. Use the left and right arrow keys to move between them.`}
        aria-describedby={`${id}-readout`}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={stop}
        onPointerCancel={stop}
        onPointerLeave={onPointerLeave}
        data-testid="line-chart"
        // A finger on the chart scrubs it; it never pulls a sheet it sits in.
        data-no-sheet-pull=""
        // A grey box in session recordings: the line is the client's own numbers.
        data-ph-block=""
      >
        <svg viewBox={`0 0 ${W} ${H}`} className={styles.svg} aria-hidden="true" focusable="false">
          <line x1={PAD.left} x2={W - PAD.right} y1={H - PAD.bottom} y2={H - PAD.bottom} className={styles.axis} />
          <line x1={PAD.left} x2={PAD.left} y1={PAD.top} y2={H - PAD.bottom} className={styles.axis} />
          <text x={PAD.left - 8} y={py(rawMax)} className={styles.tick} textAnchor="end" dominantBaseline="middle">{yLabel(rawMax)}</text>
          {rawMax !== rawMin ? (
            <text x={PAD.left - 8} y={py(rawMin)} className={styles.tick} textAnchor="end" dominantBaseline="middle">{yLabel(rawMin)}</text>
          ) : null}
          <text x={px(xMin)} y={H - 12} className={styles.tick} textAnchor={xMax === xMin ? 'middle' : 'start'}>{xLabel(xMin)}</text>
          {xMax !== xMin ? <text x={px(xMax)} y={H - 12} className={styles.tick} textAnchor="end">{xLabel(xMax)}</text> : null}
          {/* The guide joins the bubble to its point (and marks the point while scrubbing). */}
          {scrubbing || tip ? (
            <line x1={px(shown.x)} x2={px(shown.x)} y1={tip ? tipBox.y + tipBox.height : PAD.top} y2={H - PAD.bottom} className={styles.guide} />
          ) : null}
          {path2 ? <path d={path2} className={styles.line2} data-testid="chart-line-secondary" /> : null}
          <path d={path} className={styles.line} />
          {points.map((p, i) => (
            <circle
              key={i}
              cx={px(p.x)}
              cy={py(p.y)}
              r={i === current ? 7 : 4.5}
              className={i === current ? styles.pointActive : styles.point}
              data-testid="chart-point"
            />
          ))}
          {tip ? (
            <g data-testid="chart-tip">
              <rect x={tipBox.x} y={tipBox.y} width={tipBox.width} height={tipBox.height} rx={8} className={styles.tip} />
              <text x={tipBox.x + tipBox.width / 2} y={tipBox.y + 19} textAnchor="middle" className={styles.tipValue}>{tipText.value}</text>
              {tipText.date ? (
                <text x={tipBox.x + tipBox.width / 2} y={tipBox.y + 35} textAnchor="middle" className={styles.tipDate}>{tipText.date}</text>
              ) : null}
            </g>
          ) : null}
        </svg>
      </div>
      {secondary ? (
        <ul className={styles.legend} aria-hidden="true">
          <li><span className={styles.swatch} />{name ?? title}</li>
          <li><span className={styles.swatch2} />{secondary.name}</li>
        </ul>
      ) : null}
      <p id={`${id}-readout`} className={summaryHidden ? styles.readoutQuiet : styles.readout} aria-live={byPointer ? 'off' : 'polite'} data-testid="chart-readout">{shown.label}</p>
      <p className={summaryHidden ? styles.srOnly : styles.summary}>{summary}</p>
    </div>
  );
}
