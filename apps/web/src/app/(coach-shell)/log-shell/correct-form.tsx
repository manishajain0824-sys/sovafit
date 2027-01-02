'use client';

import { useEffect, useState, useTransition } from 'react';
import { isAmrap, liveExercises, type WorkoutLogDoc, type UnitsLike } from '@caltracker/shared';
import { ReloadButton } from '@/components/reload-button';
import { SaveStatus } from '@/components/save-status';
import { Button, ErrorText, errorFromText, type FieldError } from '@/components/ui';
import { failureCode } from '@/lib/action-errors';
import { useAfterAction } from '@/lib/page-refresh';
import { correctLog } from '@/app/(coach)/clients/[clientId]/logs/[logId]/actions';
import { CLIENT_UPDATED_MESSAGE, buildCorrections, logVersion } from './corrections';
import { PlannedVsActual, draftFor, type Drafts } from './planned-vs-actual';
import styles from './log.module.css';
import { useAnalyticsTask } from '@/lib/analytics/use-analytics-task';
import { useUnsavedGuard } from '@/lib/use-unsaved-guard';

const initialDrafts = (log: WorkoutLogDoc, units: UnitsLike): Drafts =>
  Object.fromEntries(log.blocks.flatMap((b) => (isAmrap(b) ? [] : liveExercises(b)).flatMap(({ exercise: e }) => e.sets.filter((s) => s.completedAt !== null).map((s) => [s.id, draftFor(s, e.trackingType, units)]))));

/** Planned vs. actual, with a Correct button (only for finished workouts) that turns the Actual cells into boxes. */
export function CorrectForm({
  log,
  units,
  swappedFrom,
  canCorrect,
  startEditing = false,
  byCoach = false,
}: {
  log: WorkoutLogDoc;
  units: UnitsLike;
  swappedFrom: Record<string, string>;
  /** The coach logged it: exercise notes are theirs ("Note on X"), not the client's. */
  byCoach?: boolean;
  canCorrect: boolean;
  /** Open with the boxes showing ("Edit results" on the calendar, ?edit=1). */
  startEditing?: boolean;
}) {
  const openAtOnce = startEditing && canCorrect;
  const [editing, setEditing] = useState(openAtOnce);
  const afterAction = useAfterAction();
  const completeEdit = useAnalyticsTask('edit_past_workout', editing);
  const [drafts, setDrafts] = useState<Drafts>(() => (openAtOnce ? initialDrafts(log, units) : {}));
  // The boxes' text and the log's version when Correct was clicked. A live update can replace `log` while the coach
  // types; corrections are worked out against these, and saving waits until the coach has seen the newer numbers.
  const [startDrafts, setStartDrafts] = useState<Drafts>(() => (openAtOnce ? initialDrafts(log, units) : {}));
  const [startVersion, setStartVersion] = useState<string | null>(() => (openAtOnce ? logVersion(log) : null));
  // Drop ?edit=1 once it has opened the boxes, so a reload shows the log as it is.
  useEffect(() => {
    if (!startEditing) return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has('edit')) return;
    url.searchParams.delete('edit');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  }, [startEditing]);
  const clientUpdated = editing && startVersion !== null && startVersion !== logVersion(log);
  const [error, setError] = useState<FieldError | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [pending, startTransition] = useTransition();
  // Corrections typed but not saved: Back, links and closing the tab ask "Discard changes?" first (UI rules §8).
  const dirty = editing && JSON.stringify(drafts) !== JSON.stringify(startDrafts);
  const guard = useUnsavedGuard(dirty, { message: 'The corrections you typed aren’t saved yet.' });

  function start() {
    const fresh = initialDrafts(log, units);
    setDrafts(fresh);
    setStartDrafts(fresh);
    setStartVersion(logVersion(log));
    setError(null);
    setEditing(true);
  }

  function save() {
    setError(null);
    if (clientUpdated) return;
    const built = buildCorrections(drafts, startDrafts);
    if ('error' in built) {
      setError(errorFromText(built.error, 'log_numbers_invalid'));
      return;
    }
    const { sets } = built;
    startTransition(async () => {
      try {
        const outcome = await correctLog({ logId: log.id, sets });
        if (!outcome.ok) {
          setError({ code: outcome.code });
          return;
        }
      } catch (e) {
        setError({ code: failureCode(e, 'save_offline') });
        return;
      }
      // Busy until the saved numbers are on screen (a shell page reads the log again).
      await afterAction();
      completeEdit();
      setSavedAt(Date.now());
      setEditing(false);
    });
  }

  return (
    <section className={styles.section} aria-label="Planned and actual">
      {guard.prompt}
      <div className={styles.sectionHead}>
        <h2 className={styles.sectionHeading}>Planned vs. actual</h2>
        <div className={styles.sectionActions}>
          <SaveStatus pending={pending} dirty={false} everSaved={savedAt !== null} savedAt={savedAt} />
          {/* An AMRAP is read-only: a correction changes sets, not rounds, and the two would disagree. */}
          {canCorrect && !editing && (!log.blocks.some(isAmrap) || Object.keys(initialDrafts(log, units)).length > 0) ? (
            <Button variant="secondary" onClick={start}>
              Correct
            </Button>
          ) : null}
        </div>
      </div>
      <PlannedVsActual
        log={log}
        units={units}
        swappedFrom={swappedFrom}
        byCoach={byCoach}
        edit={editing ? { drafts, onChange: (id, patch) => setDrafts((d) => ({ ...d, [id]: { ...d[id], ...patch } })) } : undefined}
      />
      {editing ? (
        <div className={styles.saveBar}>
          {clientUpdated ? (
            <>
              <ErrorText code="log_client_updated">{CLIENT_UPDATED_MESSAGE}</ErrorText>
              <Button variant="secondary" onClick={start} disabled={pending}>
                Use latest numbers
              </Button>
            </>
          ) : error ? (
            <ErrorText code={error.code}>{error.text}</ErrorText>
          ) : null}
          {error?.code === 'stale_deploy' ? <ReloadButton className={styles.smallButton} /> : null}
          <Button variant="secondary" onClick={() => setEditing(false)} disabled={pending}>
            Cancel
          </Button>
          <Button onClick={save} pending={pending} disabled={clientUpdated}>
            {pending ? 'Saving…' : 'Save corrections'}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
