'use client';

import { useState } from 'react';
import { heaviestChart, heaviestSessions, loadStyleOf, strengthStats, type Units } from '@caltracker/shared';
import { Card, SelectField } from '@/components/ui';
import type { ClientStrength } from '@/lib/client-strength';
import { useLocalToday } from '@/lib/local-today';
import { StrengthLift } from './strength-lift';
import chartStyles from '@/components/charts/client-chart.module.css';
import styles from './stickers-panel.module.css';

/**
 * Strength progress on the client's Training tab: pick an exercise to see one chart of its heaviest weight (the headline,
 * product owner 2026-11-19) and estimated 1-rep max per session, with the picked session's numbers above it. The same
 * shared numbers as Metrics › Strength and the client's own Progress tab.
 */
export function StrengthPanel({ data, units }: { data: ClientStrength; units: Units }) {
  // The coach's own today (the browser's calendar), as the rest of the client page uses.
  const today = useLocalToday();
  const [id, setId] = useState(data[0]?.exerciseId ?? '');
  const chosen = data.find((e) => e.exerciseId === id) ?? data[0];
  const style = chosen ? loadStyleOf(chosen.name) : 'weight';
  const sessions = chosen ? heaviestSessions(chosen.points, style) : [];
  const stats = strengthStats(sessions, units, style, today);
  const chart = chosen ? heaviestChart(chosen.name, sessions, units, style, today) : null;
  return (
    <Card className={styles.card} aria-labelledby="strength-heading">
      <div className={chartStyles.titleRow}>
        <h2 id="strength-heading" className={styles.heading}>Strength</h2>
        {chosen ? (
          <SelectField label="Exercise" className={chartStyles.pick} value={chosen.exerciseId} onChange={(e) => setId(e.target.value)}>
            {data.map((e) => (
              <option key={e.exerciseId} value={e.exerciseId}>{e.name}</option>
            ))}
          </SelectField>
        ) : null}
      </div>
      {!chosen || !chart ? (
        <p className={styles.caption}>No lifts to chart yet. They appear as the client logs weights and reps.</p>
      ) : (
        <StrengthLift key={chosen.exerciseId} name={chosen.name} points={chart.points} sessions={sessions} summary={chart.summary} stats={stats} style={style} units={units} />
      )}
    </Card>
  );
}
