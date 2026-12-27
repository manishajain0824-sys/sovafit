'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { diffDays, fromKg, groupThousands, type StrengthChartView, type Units } from '@caltracker/shared';
import { calloutBox, niceTicks, textWidth } from '@/components/charts/chart-geometry';
import styles from './exercise.module.css';

/** Sizes from the approved drawing (26 Dec 2026, drawing-v3): the bubble's band on top, dates below. */
const PAD = { right: 14, top: 74, bottom: 34 };
const INSET = 12;
const BUBBLE = { width: 150, height: 56 };
const TICK_PX = 13;
const VALUE_PX = 20;

/**
 * The exercise's chart in its own card: the best weight per session, week, month or 3 months (the rule is shared
 * code, `strengthChartView`), the estimated 1-rep max dashed where there is one, and a bubble over the chosen dot
 * with that session's weight, reps and day. The latest dot is chosen on open; a tap or the mouse picks the nearest
 * dot, the arrow keys move dot by dot (Home and End jump to the ends).
 */
export function StrengthChart({ view, units }: { view: StrengthChartView; units: Units }) {
  const id = useId().replace(/:/g, '');
  // Drawn at the box's real width (1 SVG unit = 1 px), so the labels keep their size on a phone.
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
  const { dots } = view;
  const last = dots.length - 1;
  const [active, setActive] = useState(last);
  const [scrubbing, setScrubbing] = useState(false);
  // Pointer moves change the bubble quietly; only keyboard moves are announced (a hover would read every dot).
  const [byPointer, setByPointer] = useState(false);
  const current = Math.min(active, last);
  const shown = dots[current];
  if (!shown) return null;

  const H = W < 480 ? 290 : 330;
  const ys = dots.map((d) => fromKg(d.kg, units));
  // No dashed line (one session, or no estimate): its values don't stretch the scale either.
  const e1 = dots.map((d) => (!view.hasE1rm || d.e1rmKg === null ? null : fromKg(d.e1rmKg, units)));
  const values = [...ys, ...e1.filter((v): v is number => v !== null)];
  const ticks = niceTicks(Math.min(...values), Math.max(...values), 1);
  const yLabel = (v: number) => `${groupThousands(String(v))} ${units}`;
  const left = Math.max(58, Math.min(textWidth(yLabel(ticks[4]!), TICK_PX) + 12, W * 0.4));
  const lo = ticks[0]!;
  const hi = ticks[4]!;
  const span = diffDays(view.from, view.to);
  const plotW = W - left - PAD.right - INSET * 2;
  const px = (date: string) => left + INSET + (span === 0 ? 0.5 : diffDays(view.from, date) / span) * plotW;
  const py = (v: number) => PAD.top + ((hi - v) / (hi - lo)) * (H - PAD.top - PAD.bottom);
  const floor = H - PAD.bottom;
  const at = dots.map((d, i) => ({ x: px(d.date), y: py(ys[i]!) }));
  const path = at.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  // The dashed line skips a dot without an estimate (it restarts after the gap).
  const path2 = e1
    .map((v, i) => (v === null ? '' : `${i === 0 || e1[i - 1] === null ? 'M' : 'L'}${at[i]!.x.toFixed(1)} ${py(v).toFixed(1)}`))
    .filter(Boolean)
    .join(' ');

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
    let best = 0;
    at.forEach((p, i) => {
      if (Math.abs(p.x - x) < Math.abs(at[best]!.x - x)) best = i;
    });
    setByPointer(true);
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

  const here = at[current]!;
  const bubbleW = Math.min(Math.max(BUBBLE.width, textWidth(shown.value, VALUE_PX) + 24, textWidth(shown.when, TICK_PX) + 24), W);
  // The bubble stays inside the card at both ends.
  const bubble = calloutBox(here.x, bubbleW, BUBBLE.height, { left: Math.min(left, W - bubbleW), right: W, top: 0 });
  const anchors = ['start', 'middle', 'end'] as const;
  return (
    <section className={`card-hero ${styles.chartCard}`} aria-labelledby={`${id}-heading`} data-testid="strength-chart-card">
      <h2 id={`${id}-heading`} className="lbl" data-testid="chart-heading">
        {view.heading}
      </h2>
      {view.hasE1rm ? (
        <ul className={styles.key} aria-hidden="true" data-testid="chart-key">
          <li>
            <span className={styles.keyLine} />
            Heaviest
          </li>
          <li>
            <span className={styles.keyDashed} />
            Estimated 1-rep max
          </li>
        </ul>
      ) : null}
      <div ref={box} className={styles.chartBox}>
        <div
          className={styles.chart}
          role="application"
          tabIndex={0}
          aria-label={`${view.title}. ${dots.length} ${dots.length === 1 ? 'point' : 'points'}. Use the left and right arrow keys to move between them.`}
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
                <line x1={left} x2={W - PAD.right} y1={py(t)} y2={py(t)} className={styles.grid} />
                <text x={left - 8} y={py(t) + 4.5} textAnchor="end" className={styles.tick}>
                  {yLabel(t)}
                </text>
              </g>
            ))}
            {view.ticks.map((t, i) => (
              <text key={t.date} x={px(t.date)} y={H - 8} textAnchor={view.ticks.length === 1 ? 'middle' : anchors[view.ticks.length === 2 && i === 1 ? 2 : i]} className={styles.tick}>
                {t.label}
              </text>
            ))}
            {dots.length > 1 ? <path d={`${path} L${at[last]!.x.toFixed(1)} ${floor} L${at[0]!.x.toFixed(1)} ${floor} Z`} fill={`url(#${id}-fill)`} /> : null}
            {path2 ? <path d={path2} className={styles.line2} data-testid="chart-line-secondary" /> : null}
            <line x1={here.x} x2={here.x} y1={BUBBLE.height} y2={floor} className={styles.guide} />
            {dots.length > 1 ? <path d={path} className={styles.line} data-testid="chart-line" /> : null}
            {at.map((p, i) => (i === current ? null : <circle key={dots[i]!.key} cx={p.x} cy={p.y} r={5} className={styles.dot} data-testid="chart-point" />))}
            <circle cx={here.x} cy={here.y} r={9} className={styles.dotActive} data-testid="chart-point-active" />
            <g data-testid="chart-tip">
              <rect x={bubble.x} y={bubble.y} width={bubble.width} height={bubble.height} rx={14} className={styles.bubble} />
              <text x={bubble.x + bubble.width / 2} y={26} textAnchor="middle" className={styles.bubbleValue}>
                {shown.value}
              </text>
              <text x={bubble.x + bubble.width / 2} y={45} textAnchor="middle" className={styles.bubbleWhen}>
                {shown.when}
              </text>
            </g>
          </svg>
        </div>
      </div>
      <p id={`${id}-readout`} className={styles.srOnly} aria-live={byPointer ? 'off' : 'polite'} data-testid="chart-readout">
        {shown.label}
      </p>
      <p className={styles.srOnly}>{view.summary}</p>
    </section>
  );
}
