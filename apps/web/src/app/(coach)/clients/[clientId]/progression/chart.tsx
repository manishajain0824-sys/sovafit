'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { fromKg, type ExerciseSeries, type Units } from '@caltracker/shared';
import { SelectField } from '@/components/ui';
import styles from './progression.module.css';

const H = 260;
const L = 44;
const R = 44;
const T = 30;
const B = 36;

const shown = (kg: number, units: Units) => Math.round(fromKg(kg, units) * 10) / 10;
/** Nice axis bounds: whole steps around the data, the span a multiple of 4 steps so the 5 ticks land on whole numbers. */
function bounds(values: number[], step: number): [number, number] {
  const lo = Math.max(Math.floor(Math.min(...values) / step) * step - step, 0);
  const hi = Math.ceil(Math.max(...values) / step) * step + step;
  const quarters = Math.max(Math.ceil((hi - lo) / step / 4), 1);
  return [lo, lo + quarters * 4 * step];
}

/**
 * Weight & Reps Progression: one exercise at a time (the selector), the week's top weight (left axis) and its reps
 * (right axis) across every week of the program. Pick a week by pointer, or Tab to the chart and use the arrow keys;
 * the chosen week's numbers show in the tooltip chip and in the line under the chart (a table for screen readers).
 */
export function ProgressionChart({ exercises, weeks, currentWeek, units }: { exercises: readonly ExerciseSeries[]; weeks: number; currentWeek: number; units: Units }) {
  const selectId = useId();
  const [exerciseId, setExerciseId] = useState(exercises[0]?.exerciseId ?? '');
  const [picked, setPicked] = useState<number | null>(null);
  // The drawing is as wide as its box, so axis text keeps its real size on a phone.
  const plotRef = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  useEffect(() => {
    const el = plotRef.current;
    if (!el) return;
    const read = () => setW(Math.max(Math.round(el.getBoundingClientRect().width), 280));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const exercise = exercises.find((e) => e.exerciseId === exerciseId) ?? exercises[0];
  if (!exercise) return <p className={styles.empty}>No weights logged in this program yet.</p>;

  const pts = exercise.weeks.map((w) => ({ week: w.week, weight: shown(w.weightKg, units), reps: w.reps }));
  const step = units === 'kg' ? 5 : 10;
  const [wLo, wHi] = bounds(pts.map((p) => p.weight), step);
  const [rLo, rHi] = bounds(pts.map((p) => p.reps), 1);
  const x = (week: number) => L + ((week - 1) / Math.max(weeks - 1, 1)) * (W - L - R);
  const yW = (v: number) => T + (1 - (v - wLo) / (wHi - wLo || 1)) * (H - T - B);
  const yR = (v: number) => T + (1 - (v - rLo) / (rHi - rLo || 1)) * (H - T - B);
  const active = pts.find((p) => p.week === picked) ?? pts[pts.length - 1]!;
  const line = (f: (p: (typeof pts)[number]) => number) => pts.map((p) => `${x(p.week)},${f(p)}`).join(' ');
  const wTicks = Array.from({ length: 5 }, (_, i) => Math.round(wLo + ((wHi - wLo) * i) / 4));
  const rTicks = Array.from({ length: 5 }, (_, i) => Math.round(rLo + ((rHi - rLo) * i) / 4));

  function nearest(clientX: number, svg: SVGSVGElement) {
    const rect = svg.getBoundingClientRect();
    const sx = ((clientX - rect.left) / rect.width) * W;
    return pts.reduce((best, p) => (Math.abs(x(p.week) - sx) < Math.abs(x(best.week) - sx) ? p : best), pts[0]!).week;
  }
  function onKey(e: KeyboardEvent) {
    const i = pts.findIndex((p) => p.week === active.week);
    const to = e.key === 'ArrowLeft' ? i - 1 : e.key === 'ArrowRight' ? i + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? pts.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    setPicked(pts[Math.min(Math.max(to, 0), pts.length - 1)]!.week);
  }
  // A phone has no room for every week's label: every other one.
  const labelEvery = (W - L - R) / weeks < 34 ? 2 : 1;
  const tipLeft = `${(x(active.week) / W) * 100}%`;

  return (
    <div className={styles.chartBox}>
      <div className={styles.chartHead}>
        <h2 className={styles.cardTitle}>Weight &amp; Reps Progression</h2>
        <SelectField
          id={selectId}
          label="Exercise"
          className={styles.exercisePick}
          value={exercise.exerciseId}
          onChange={(e) => {
            setExerciseId(e.target.value);
            setPicked(null);
          }}
        >
          {exercises.map((e) => (
            <option key={e.exerciseId} value={e.exerciseId}>
              {e.name}
            </option>
          ))}
        </SelectField>
      </div>
      <div className={styles.plot} ref={plotRef}>
        <div className={styles.tipRow}>
          <div className={styles.tip} style={{ left: tipLeft }} data-testid="progression-tip">
            <span className={styles.tipWeek}>W{active.week}</span>
            <span className={styles.tipWeight}>{active.weight} {units}</span>
            <span className={styles.tipReps}>{active.reps} reps</span>
          </div>
        </div>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className={styles.svg}
          role="group"
          tabIndex={0}
          aria-label={`${exercise.name}: weight and reps by week. Use the arrow keys to move between weeks.`}
          onKeyDown={onKey}
          onPointerMove={(e) => setPicked(nearest(e.clientX, e.currentTarget))}
          onPointerDown={(e) => setPicked(nearest(e.clientX, e.currentTarget))}
        >
          <text x={L - 8} y={10} className={styles.axisTitle} textAnchor="end">{units}</text>
          <text x={W - R + 8} y={10} className={styles.axisTitle} textAnchor="start">Reps</text>
          {wTicks.map((t, i) => (
            <g key={t}>
              <line x1={L} x2={W - R} y1={yW(t)} y2={yW(t)} className={styles.grid} />
              <text x={L - 8} y={yW(t) + 4} className={styles.axis} textAnchor="end">{t}</text>
              <text x={W - R + 8} y={yR(rTicks[i]!) + 4} className={styles.axis} textAnchor="start">{rTicks[i]}</text>
            </g>
          ))}
          {Array.from({ length: weeks }, (_, i) => i + 1).filter((w) => w % labelEvery === 1 % labelEvery).map((w) => (
            <text key={w} x={x(w)} y={H - 12} className={w === currentWeek ? styles.axisNow : styles.axis} textAnchor="middle">W{w}</text>
          ))}
          <line x1={x(active.week)} x2={x(active.week)} y1={T} y2={H - B} className={styles.cursor} />
          <polyline points={line((p) => yW(p.weight))} className={styles.lineWeight} />
          <polyline points={line((p) => yR(p.reps))} className={styles.lineReps} />
          {pts.map((p) => (
            <g key={p.week}>
              <circle cx={x(p.week)} cy={yW(p.weight)} r={p.week === active.week ? 6 : 4} className={styles.dotWeight} />
              <circle cx={x(p.week)} cy={yR(p.reps)} r={p.week === active.week ? 6 : 4} className={styles.dotReps} />
            </g>
          ))}
        </svg>
      </div>
      <ul className={styles.legend} aria-label="Legend">
        <li><span className={`${styles.swatch} ${styles.swatchWeight}`} aria-hidden="true" />Weight ({units})</li>
        <li><span className={`${styles.swatch} ${styles.swatchReps}`} aria-hidden="true" />Reps</li>
      </ul>
      <table className={styles.srOnly}>
        <caption>{exercise.name}, top set by week</caption>
        <thead>
          <tr><th scope="col">Week</th><th scope="col">Weight ({units})</th><th scope="col">Reps</th></tr>
        </thead>
        <tbody>
          {pts.map((p) => (
            <tr key={p.week}><th scope="row">{p.week}</th><td>{p.weight}</td><td>{p.reps}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
