'use client';

import { useState } from 'react';
import { STRENGTH_RANGES, STRENGTH_RANGE_LABELS, addDays, diffDays, formatWeight, pointsInRange, shortDate, strengthLabels, type HeaviestChartPoint, type LoadStyle, type StrengthRange, type Units } from '@caltracker/shared';
import { LineChart } from '@/components/charts/line-chart';
import { useLocalToday } from '@/lib/local-today';
import styles from '../../metrics.module.css';

const EPOCH = '2000-01-01';
const WINDOW_DAYS: Record<StrengthRange, number | null> = { '1m': 30, '3m': 91, all: null };

/**
 * The exercise's chart: the heaviest weight per session (solid) and the estimated 1-rep max (dashed, where there is
 * one), over 1 month, 3 months or all time like the client's app. The x-axis spans the chosen window, so the ranges
 * look different even when every session is recent. A client component because the chart's axis labels are functions.
 */
export function ExerciseChart({ name, points, summary, style, units }: { name: string; points: readonly HeaviestChartPoint[]; summary: string; style: LoadStyle; units: Units }) {
  const today = useLocalToday();
  const labels = strengthLabels(style);
  const [range, setRange] = useState<StrengthRange>('3m');
  const inRange = pointsInRange(points, range, today);
  const hasE1rm = inRange.some((p) => p.e1rmKg !== null);
  const days = WINDOW_DAYS[range];
  const first = inRange[0];
  const xDomain: [number, number] | undefined =
    days !== null ? [diffDays(EPOCH, addDays(today, -days)), diffDays(EPOCH, today)] : first ? [diffDays(EPOCH, first.date), diffDays(EPOCH, today)] : undefined;
  return (
    <>
      <ul className={styles.ranges} aria-label="Range">
        {STRENGTH_RANGES.map((r) => (
          <li key={r} style={{ display: 'contents' }}>
            <button type="button" className={styles.range} aria-pressed={range === r} onClick={() => setRange(r)}>
              {STRENGTH_RANGE_LABELS[r]}
            </button>
          </li>
        ))}
      </ul>
      <LineChart
        resetKey={range}
        title={`${name}, ${labels.tile.toLowerCase()} per session${hasE1rm ? ' and estimated 1-rep max' : ''}`}
        name={labels.tile}
        points={inRange.map((p) => ({ x: diffDays(EPOCH, p.date), y: p.heaviestKg, label: p.label }))}
        secondary={hasE1rm ? { name: 'Estimated 1-rep max', values: inRange.map((p) => p.e1rmKg) } : undefined}
        xDomain={xDomain}
        summary={inRange.length > 0 ? summary : `No ${name} sessions in this range.`}
        summaryHidden={inRange.length > 0}
        yLabel={(y) => formatWeight(y, units)}
        xLabel={(x) => shortDate(addDays(EPOCH, x))}
      />
    </>
  );
}
