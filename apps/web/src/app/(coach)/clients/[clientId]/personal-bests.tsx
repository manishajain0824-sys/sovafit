'use client';

import { Fragment, useId, useState, type ReactNode } from 'react';
import { bestsNewestFirst, formatWeight, RECENT_BESTS_SHOWN, type PersonalBestRow, type Units } from '@caltracker/shared';
import { LocalDate } from '@/app/(coach)/workouts/local-date';
import { Button } from '@/components/ui';
import styles from './stickers-panel.module.css';

/**
 * The Personal bests table: the newest few first, the rest behind "Show all N" (kept open or closed for this page
 * view only). Dates leave out this year's year ("29 Nov"); an older year may go under the day and month, so the column
 * always fits on an iPad.
 */
export function PersonalBests({ bests, units }: { bests: readonly PersonalBestRow[]; units: Units }) {
  const [expanded, setExpanded] = useState(false);
  const tableId = useId();
  if (bests.length === 0) return <p className={styles.caption}>No personal bests yet.</p>;
  const sorted = bestsNewestFirst(bests);
  const more = sorted.length > RECENT_BESTS_SHOWN;
  const shown = expanded || !more ? sorted : sorted.slice(0, RECENT_BESTS_SHOWN);
  return (
    <>
      <p className={styles.caption}>Newest first</p>
      {/* A wide table scrolls sideways in its own box; the box takes keyboard focus so arrow keys can scroll it. */}
      <div className={styles.scroll} tabIndex={0} role="region" aria-label="Personal bests, scrolls sideways">
        <table id={tableId} className={styles.table} aria-label="Personal bests">
          <thead>
            <tr>
              <th scope="col">Exercise</th>
              <th scope="col">Best</th>
              <th scope="col">Est. 1RM</th>
              <th scope="col">Date</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((b) => (
              <tr key={b.exerciseId}>
                <th scope="row">{breakAfterSlashes(b.name)}</th>
                <td className={styles.numeric}>{b.weightKg !== null ? `${formatWeight(b.weightKg, units)} × ${b.reps ?? 1}` : '–'}</td>
                <td className={styles.numeric}>{b.e1rmKg !== null ? formatWeight(b.e1rmKg, units) : '–'}</td>
                <td className={styles.date}>
                  <LocalDate iso={b.achievedAt} short wrapYear />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {more ? (
        // The button stays where it is (under the table) whichever way it goes, so focus never jumps.
        <Button
          variant="quiet"
          size="compact"
          className={styles.toggle}
          aria-expanded={expanded}
          aria-controls={tableId}
          onClick={() => setExpanded((e) => !e)}
        >
          {expanded ? 'Show less' : `Show all ${sorted.length}`}
        </Button>
      ) : null}
    </>
  );
}

/** "Adductor/Groin" may wrap after its "/" in a narrow column, rather than inside a word. */
function breakAfterSlashes(name: string): ReactNode {
  const parts = name.split('/');
  return parts.map((part, i) => (
    <Fragment key={i}>
      {part}
      {i < parts.length - 1 ? (
        <>
          /<wbr />
        </>
      ) : null}
    </Fragment>
  ));
}
