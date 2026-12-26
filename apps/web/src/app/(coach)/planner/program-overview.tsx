'use client';

import { useState } from 'react';
import { COVERAGE_GROUP_NAMES, type ProgramAnalytics, type SetSplit } from '@caltracker/shared';
import { ringArcs } from './sets-ring';
import styles from './program-overview.module.css';

/** Groups shown before "+N more". */
export const VOLUME_ROWS_SHOWN = 6;

/** Sets are whole numbers except in a full program, where they are a per-week average. */
export const fmtSets = (n: number) => (Number.isInteger(n) ? String(n) : (Math.round(n * 10) / 10).toFixed(1));

/** "57 sets · 48 working": the total, then the share that is working (the rest is warm-up, cool-down or cardio/timed). */
export const setsLine = (s: SetSplit) => `${fmtSets(s.total)} sets · ${fmtSets(s.working)} working`;

/** The scope chip's words ("Picked workouts", "Week 3 of 12"). One scope at a time, never mixed. */
export function ScopeChip({ label }: { label: string }) {
  return (
    <span className={styles.chip} data-testid="planner-scope">
      {label}
    </span>
  );
}

const RING_R = 42;
const RING_C = 2 * Math.PI * RING_R;
/** Space between the two arcs, in ring units (of a 264 circumference). */
const RING_GAP = 5;

/** SVG props that draw one arc: a dash of `length` starting `start` along the circle (from the top). */
const arcProps = (a: { start: number; length: number }) => ({
  strokeDasharray: `${a.length} ${RING_C}`,
  strokeDashoffset: -a.start,
  transform: 'rotate(-90 50 50)',
});

/** Program Overview: tiles, Weekly Volume per muscle group (primary muscles, all sets), and the total-sets ring. */
export function ProgramOverview({ analytics, scopeLabel }: { analytics: ProgramAnalytics; scopeLabel: string }) {
  const [all, setAll] = useState(false);
  const { totals } = analytics;
  const rows = analytics.groups.filter((g) => g.volume.total > 0).sort((a, b) => b.volume.total - a.volume.total);
  const shown = all ? rows : rows.slice(0, VOLUME_ROWS_SHOWN);
  const more = rows.length - shown.length;
  const peak = Math.max(1, ...rows.map((g) => g.volume.total));
  const t = totals.sets;
  const arcs = ringArcs(t.working, t.total, RING_C, RING_GAP);
  const other = t.total - t.working;
  const average = analytics.scope === 'full';

  return (
    <section className={styles.overview} aria-labelledby="planner-overview-h">
      <header className={styles.head}>
        <h2 id="planner-overview-h" className={styles.title} tabIndex={-1}>
          Program Overview
        </h2>
        <ScopeChip label={scopeLabel} />
      </header>

      <div className={styles.tiles}>
        <div className={styles.tile}>
          <span className={styles.tileValue} data-testid="ov-workouts">{totals.workouts}</span>
          <span className={styles.tileLabel}>Workouts</span>
        </div>
        <div className={styles.tile}>
          <span className={styles.tileValue} data-testid="ov-exercises">{totals.exercises}</span>
          <span className={styles.tileLabel}>Exercises</span>
        </div>
        <div className={styles.tile}>
          <span className={styles.tileValue} data-testid="ov-sets">{fmtSets(t.total)}</span>
          <span className={styles.tileLabel}>Total sets</span>
        </div>
      </div>

      <div className={styles.body}>
        <div className={styles.volume}>
          <h3 className={styles.subtitle}>Weekly Volume{average ? ' (average per week)' : ''}</h3>
          {rows.length === 0 ? (
            <p className={styles.empty}>No sets on a muscle group yet.</p>
          ) : (
            <ul className={styles.bars} aria-label="Sets per muscle group">
              {shown.map((g) => {
                const working = g.volume.working;
                const other = g.volume.total - working;
                return (
                  <li key={g.id} className={styles.barRow} data-testid={`vol-${g.id}`}>
                    <span className={styles.barName}>{COVERAGE_GROUP_NAMES[g.id]}</span>
                    <span
                      className={styles.track}
                      role="img"
                      aria-label={`${COVERAGE_GROUP_NAMES[g.id]}: ${fmtSets(g.volume.total)} sets, ${fmtSets(working)} working, ${fmtSets(other)} warm-up or other`}
                    >
                      <span className={styles.fillWorking} style={{ width: `${(working / peak) * 100}%` }} />
                      <span className={styles.fillOther} style={{ width: `${(other / peak) * 100}%` }} />
                    </span>
                    <span className={styles.barValue}>{fmtSets(g.volume.total)}</span>
                  </li>
                );
              })}
            </ul>
          )}
          {more > 0 || all ? (
            <button type="button" className={styles.more} aria-expanded={all} onClick={() => setAll((v) => !v)}>
              {all ? 'Show fewer' : `+${more} more`}
            </button>
          ) : null}
        </div>

        <div className={styles.ringRow}>
          <figure className={styles.ringBox}>
            <svg viewBox="0 0 100 100" className={styles.ring} role="img" aria-label={setsLine(t)}>
              <circle cx="50" cy="50" r={RING_R} className={styles.ringTrack} />
              {arcs.other ? <circle cx="50" cy="50" r={RING_R} className={styles.ringOther} data-arc="other" {...arcProps(arcs.other)} /> : null}
              {arcs.working ? <circle cx="50" cy="50" r={RING_R} className={styles.ringArc} data-arc="working" {...arcProps(arcs.working)} /> : null}
            </svg>
            <figcaption className={styles.ringText}>
              <strong data-testid="ov-ring-total">{fmtSets(t.total)}</strong>
              <span>sets</span>
            </figcaption>
          </figure>
          {t.total > 0 ? (
            <ul className={styles.split} aria-label="Working and other sets">
              <li className={styles.splitItem}>
                <span className={styles.keyWorking} aria-hidden="true" />
                <b className={styles.splitNum} data-testid="ov-ring-working">{fmtSets(t.working)}</b>
                <span>Working</span>
              </li>
              {other > 0 ? (
                <li className={styles.splitItem}>
                  <span className={styles.keyOther} aria-hidden="true" />
                  <b className={styles.splitNum} data-testid="ov-ring-other">{fmtSets(other)}</b>
                  <span>Warm-up, cool-down, cardio</span>
                </li>
              ) : null}
            </ul>
          ) : null}
        </div>
      </div>
    </section>
  );
}
