'use client';

import { useId, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { fromKg, placePointNumbers, pointNumbersFit, repsAxis, weightAxis, type ExerciseSeries, type Units } from '@caltracker/shared';
import { nearestIndex, textWidth } from '@/components/charts/chart-geometry';
import { SeriesHead } from '@/components/charts/series-head';
import { useBoxWidth } from '@/components/charts/use-box-width';
import { SelectField } from '@/components/ui';
import chart from '@/components/charts/client-chart.module.css';
import styles from './progression.module.css';

/** Sizes from the approved drawing: room for the side numbers, the two plots and the week names. */
const LEFT = 40;
const WEIGHT = { height: 146, top: 30, bottom: 140 };
const REPS = { height: 142, top: 26, bottom: 110, weeksAt: 134 };
const BAND = 44;
const BAR = 24;

const shown = (kg: number, units: Units) => Math.round(fromKg(kg, units) * 10) / 10;

/**
 * Weight & Reps Progression: one exercise at a time (the selector). The week's top weight is a line and the reps on
 * that set are bars below it, each with its own side numbers, across every week of the program. Pick a week by pointer,
 * or Tab to the chart and use the arrow keys; the picked week is shaded in both and named above each plot (a table for
 * screen readers).
 */
export function ProgressionChart({ exercises, weeks, units }: { exercises: readonly ExerciseSeries[]; weeks: number; units: Units }) {
  const selectId = useId();
  const [exerciseId, setExerciseId] = useState(exercises[0]?.exerciseId ?? '');
  const [picked, setPicked] = useState<number | null>(null);
  // Only keyboard moves are announced (a hover would read every week).
  const [byKey, setByKey] = useState(false);
  const [plot, W] = useBoxWidth<HTMLDivElement>();
  const exercise = exercises.find((e) => e.exerciseId === exerciseId) ?? exercises[0];
  if (!exercise) return <p className={styles.empty}>No weights logged in this program yet.</p>;

  const pts = exercise.weeks.map((w) => ({ week: w.week, weight: shown(w.weightKg, units), reps: w.reps }));
  const slot = (W - LEFT) / Math.max(weeks, 1);
  const x = (week: number) => LEFT + slot * (week - 0.5);
  const xs = pts.map((p) => x(p.week));
  const active = pts.find((p) => p.week === picked) ?? pts[pts.length - 1]!;
  const wTicks = weightAxis(pts.map((p) => p.weight), units);
  const rTicks = repsAxis(pts.map((p) => p.reps));
  const place = (box: { top: number; bottom: number }, ticks: readonly number[]) => (v: number) =>
    box.bottom - ((v - ticks[0]!) / (ticks[ticks.length - 1]! - ticks[0]!)) * (box.bottom - box.top);
  const yW = place(WEIGHT, wTicks);
  const yR = place(REPS, rTicks);
  // Too many points for every number: only the picked week keeps its own.
  const numbered = (values: readonly number[]) => {
    const all = pointNumbersFit(xs, Math.max(...values.map((v) => textWidth(String(v), 14))) + 6);
    return (week: number) => all || week === active.week;
  };
  // A weight's number also moves (or goes) rather than sit on the line or touch a neighbour.
  const dots = pts.map((p) => ({ x: x(p.week), y: yW(p.weight) }));
  const weightNumber = numbered(pts.map((p) => p.weight));
  const weightSpots = placePointNumbers({
    dots,
    widths: pts.map((p) => textWidth(String(p.weight), 14)),
    picked: pts.indexOf(active),
    lines: [dots],
    left: LEFT,
    right: W,
  });
  const repsNumber = numbered(pts.map((p) => p.reps));
  // A phone has no room for every week's name: every other one (or fewer), and always the picked one.
  const every = Math.max(Math.ceil(30 / slot), 1);
  const named = Array.from({ length: weeks }, (_, i) => i + 1).filter(
    (w) => w === active.week || ((w - 1) % every === 0 && Math.abs(w - active.week) * slot >= 30),
  );
  const bandW = Math.min(BAND, slot);
  const barW = Math.min(BAR, slot * 0.6);

  const pickAt = (e: PointerEvent<Element>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const sx = ((e.clientX - r.left) * W) / (r.width || W);
    setByKey(false);
    setPicked(pts[Math.max(nearestIndex(xs, sx), 0)]!.week);
  };
  function onKey(e: KeyboardEvent) {
    const i = pts.findIndex((p) => p.week === active.week);
    const to = e.key === 'ArrowLeft' ? i - 1 : e.key === 'ArrowRight' ? i + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? pts.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    setByKey(true);
    setPicked(pts[Math.min(Math.max(to, 0), pts.length - 1)]!.week);
  }
  const grid = (ticks: readonly number[], y: (v: number) => number) =>
    ticks.map((t) => (
      <g key={t}>
        <line x1={LEFT} x2={W} y1={y(t)} y2={y(t)} className={chart.grid} />
        <text x={LEFT - 10} y={y(t) + 4} textAnchor="end">{t}</text>
      </g>
    ));
  const band = (height: number) => <rect x={x(active.week) - bandW / 2} y={0} width={bandW} height={height} rx={10} className={chart.band} />;

  return (
    <div className={styles.chartBox}>
      <div className={chart.titleRow}>
        <h2 className={styles.cardTitle}>Weight &amp; Reps Progression</h2>
        <SelectField
          id={selectId}
          label="Exercise"
          className={chart.pick}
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
      <div
        ref={plot}
        className={chart.plot}
        role="group"
        tabIndex={0}
        aria-label={`${exercise.name}: weight and reps by week. Use the arrow keys to move between weeks.`}
        onKeyDown={onKey}
        data-testid="progression-plot"
        // A grey box in session recordings: the numbers are the client's own.
        data-ph-block=""
      >
        <SeriesHead tone="weight" name="Weight" note={units} value={`W${active.week}: ${active.weight} ${units}`} testId="progression-weight" />
        <svg viewBox={`0 0 ${W} ${WEIGHT.height}`} className={chart.svg} aria-hidden="true" focusable="false" onPointerMove={pickAt} onPointerDown={pickAt}>
          {band(WEIGHT.height)}
          {grid(wTicks, yW)}
          <polyline points={pts.map((p) => `${x(p.week)},${yW(p.weight)}`).join(' ')} className={chart.line} />
          {pts.map((p, i) => (
            <g key={p.week}>
              <circle cx={x(p.week)} cy={yW(p.weight)} r={p.week === active.week ? 7 : 5} className={chart.dot} />
              {weightNumber(p.week) && weightSpots[i] ? (
                <text x={weightSpots[i].x} y={weightSpots[i].y} textAnchor="middle" className={chart.number}>{p.weight}</text>
              ) : null}
            </g>
          ))}
        </svg>
        <hr className={chart.rule} />
        <SeriesHead tone="second" name="Reps" note="on the heaviest set" value={`W${active.week}: ${active.reps} reps`} testId="progression-reps" />
        <svg viewBox={`0 0 ${W} ${REPS.height}`} className={chart.svg} aria-hidden="true" focusable="false" onPointerMove={pickAt} onPointerDown={pickAt}>
          {band(REPS.height)}
          {grid(rTicks, yR)}
          {pts.map((p) => (
            <g key={p.week}>
              <rect x={x(p.week) - barW / 2} y={yR(p.reps)} width={barW} height={yR(0) - yR(p.reps)} rx={5} className={chart.bar} />
              {repsNumber(p.week) ? (
                <text x={x(p.week)} y={yR(p.reps) - 7} textAnchor="middle" className={chart.number}>{p.reps}</text>
              ) : null}
            </g>
          ))}
          {named.map((w) => (
            <text key={w} x={x(w)} y={REPS.weeksAt} textAnchor="middle" className={w === active.week ? chart.on : undefined}>W{w}</text>
          ))}
        </svg>
      </div>
      <p className={chart.srOnly} aria-live={byKey ? 'polite' : 'off'}>
        Week {active.week}: {active.weight} {units}, {active.reps} reps
      </p>
      {/* Hidden by its box: a table ignores width: 1px, so on its own it widened the page on a phone. */}
      <div className={chart.srOnly}>
        <table>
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
    </div>
  );
}
