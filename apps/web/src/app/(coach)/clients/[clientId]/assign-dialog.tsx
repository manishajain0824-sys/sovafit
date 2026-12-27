'use client';

import { useEffect, useId, useRef, useState } from 'react';
import {
  IsoDateSchema,
  addDays,
  earliestProgramStart,
  isoWeekday,
  programDayToDate,
  programEndDate,
  programClashes,
  programStartError,
} from '@caltracker/shared';
import type { ErrorCode, IsoDate } from '@caltracker/shared';
import { formatShortDay } from '@/components/calendar/format';
import { ReloadButton } from '@/components/reload-button';
import { QuickDayPicker, type QuickDayPickerHandle } from '@/components/assign/quick-day-picker';
import { AdaptiveDialog, Button, ButtonLink, ErrorText, type AdaptiveDialogHandle } from '@/components/ui';
import { failureCode } from '@/lib/action-errors';
import { reloadAfterDeploy } from '@/lib/page-draft';
import { RestoredNote, usePageDraft } from '@/lib/use-page-draft';
import { assignProgram } from './actions';
import { prepareAssignSource, type AssignBlank } from '../../assign/prepare-actions';
import { BlankExercisesPanel } from '@/components/workout-builder/blank-exercises-prompt';
import { useRouter } from 'next/navigation';
import { navigate } from '@/lib/client-shell-nav';
import type { PickerProgram } from './client-calendar';
import styles from '@/components/calendar/calendar.module.css';
import { useAnalyticsTask } from '@/lib/analytics/use-analytics-task';

export type ExistingWorkout = { id: string; date: IsoDate; name: string };

/** The Monday after `today` (a week on, when today is a Monday). */
const nextMonday = (today: IsoDate) => addDays(today, 8 - isoWeekday(today));

/** "8 workouts from Mon 9 Nov to Sun 6 Dec": the program's slots inside its length, from the start to its last day. */
export function assignPreview(program: PickerProgram, start: IsoDate): string {
  const dates = program.slots.filter((s) => s.week <= program.weeks).map((s) => programDayToDate(start, s.week, s.day));
  const n = dates.length;
  return `${n} ${n === 1 ? 'workout' : 'workouts'} from ${formatShortDay(start)} to ${formatShortDay(programEndDate(start, program.weeks))}`;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** "4 weeks · 12 workouts": the program's length and the workouts inside it. */
export const programSize = (p: PickerProgram) => `${plural(p.weeks, 'week')} · ${plural(p.slots.filter((s) => s.week <= p.weeks).length, 'workout')}`;

/**
 * The programs as rows to tap, each with its full name (wrapping, never cut short like a native select's) and its
 * size. Radio buttons, so arrow keys move between them and a screen reader hears "Program, radio group".
 */
function ProgramChoices({ programs, value, onChange }: { programs: PickerProgram[]; value: string; onChange: (id: string) => void }) {
  const name = useId();
  const listRef = useRef<HTMLDivElement>(null);
  // The picked program (the last assigned one) may be far down a long list: show it.
  useEffect(() => {
    listRef.current?.querySelector<HTMLInputElement>('input:checked')?.scrollIntoView({ block: 'nearest' });
  }, []);
  return (
    <fieldset className={styles.programChoices} data-ph-capture-attribute-label="assign_pick_program">
      <legend className={styles.programChoicesLegend}>Program</legend>
      <div ref={listRef} className={styles.programList}>
        {programs.map((p) => (
          <label key={p.id} className={styles.programChoice}>
            <input
              type="radio"
              name={name}
              value={p.id}
              checked={p.id === value}
              onChange={() => onChange(p.id)}
              aria-labelledby={`${name}-${p.id}-name`}
              aria-describedby={`${name}-${p.id}-size`}
            />
            <span id={`${name}-${p.id}-name`} className={styles.programChoiceName}>{p.name}</span>
            <span id={`${name}-${p.id}-size`} className={styles.programChoiceSize}>{programSize(p)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * Assign a program to the client from a start date; the database copies its workouts onto the calendar. The
 * assignment id is made once each time the dialog opens, so a double click or a retry sends the same id and the
 * program is copied only once (Review Focus 4). If a first try did go through and the coach then changes the program
 * or date, the database refuses the reused id (23505) and the coach is told, instead of getting a second copy.
 * A program can start up to 7 days back (for a client who already began); the server checks the same.
 */
export function AssignDialog({
  clientId,
  clientName,
  programs,
  defaultProgramId = null,
  existing,
  today,
  onAssigned,
  onAddWorkout,
  onClose,
}: {
  clientId: string;
  clientName: string;
  programs: PickerProgram[];
  /** The coach's most recently assigned program: picked to start with (else the first). */
  defaultProgramId?: string | null;
  /** The client's workouts already on the calendar from a week back on, to warn about days the program lands on. */
  existing: readonly ExistingWorkout[];
  /** The coach's own today, from the browser. */
  today: IsoDate;
  /** `fillNote`: what the assign filled in the program's workouts (board WB2), for the toast; null when nothing. */
  onAssigned: (programName: string, count: number, fillNote: string | null) => void;
  /** With no programs yet: add a single workout instead (closes this and opens "+ Add workout"). */
  onAddWorkout?: () => void;
  onClose: () => void;
}) {
  const completeAssign = useAnalyticsTask('assign_program');
  const dialogRef = useRef<AdaptiveDialogHandle>(null);
  const [initialProgramId] = useState(() => programs.find((p) => p.id === defaultProgramId)?.id ?? programs[0]?.id ?? '');
  const [programId, setProgramId] = useState(initialProgramId);
  const [initialStart] = useState(() => nextMonday(today));
  const [startDate, setStartDate] = useState(initialStart);
  // The picks survive a reload (the dialog reopens from ?sheet=), a deploy's automatic one included (lib/page-draft.ts).
  // Not after a failure that may have reached the server: a reload makes a new assignment id, so assigning again
  // could copy the program twice.
  const [maybeSent, setMaybeSent] = useState(false);
  const draft = usePageDraft<{ programId: string; startDate: string }>({
    scope: 'assign-program',
    base: 'assign',
    value: { programId, startDate },
    dirty: !maybeSent && (programId !== initialProgramId || startDate !== initialStart),
    parse: (raw) => {
      const v = raw as { programId?: unknown; startDate?: unknown } | null;
      return v && typeof v.programId === 'string' && typeof v.startDate === 'string' && programs.some((p) => p.id === v.programId)
        ? { programId: v.programId, startDate: v.startDate }
        : null;
    },
    onRestore: (v) => {
      setProgramId(v.programId);
      setStartDate(v.startDate);
    },
  });
  const [assignmentId] = useState(() => crypto.randomUUID());
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const busy = useRef(false);
  // Board WB2: the program's exercises with no values, asked about once before assigning.
  const [blanks, setBlanks] = useState<AssignBlank[] | null>(null);
  const router = useRouter();

  const program = programs.find((p) => p.id === programId) ?? null;
  const validStart = IsoDateSchema.safeParse(startDate).success;
  const startError = !validStart ? 'Pick a start date.' : programStartError(startDate, today);
  const inPast = startError === null && startDate < today;
  // Assigning over days that already have workouts adds the program's workouts alongside them (no replacing), so
  // say which days first; the coach can pick another start date, add alongside, or cancel.
  const clashes = program && startError === null ? programClashes(program, startDate, existing) : [];
  const dateInputId = useId();
  const clashTitleId = useId();
  const dayPicker = useRef<QuickDayPickerHandle>(null);

  async function assign(clientPicks: readonly string[] | null = null) {
    if (busy.current || !program || startError) return;
    busy.current = true;
    setPending(true);
    setError(null);
    try {
      const prep = await prepareAssignSource({ kind: 'program', id: program.id }, clientPicks);
      if (!prep.ok) {
        setError(prep.code);
        return;
      }
      if (prep.ask) {
        setBlanks(prep.ask);
        return;
      }
      setBlanks(null);
      const outcome = await assignProgram({ assignmentId, programId: program.id, clientId, startDate, today });
      if (outcome.ok) {
        completeAssign();
        // Close first (its step of history goes with it), then report.
        await dialogRef.current?.close();
        onAssigned(program.name, outcome.count, prep.note);
        return;
      }
      setError(outcome.code);
    } catch (e) {
      // The same id is kept, so trying again can't copy the program twice.
      const code = failureCode(e, 'assign_offline');
      // After a deploy nothing reached the server: reload once (the dialog and its picks come back).
      if (code === 'stale_deploy' && reloadAfterDeploy()) return;
      if (code !== 'stale_deploy') setMaybeSent(true);
      setError(code);
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  const cancel = () => dialogRef.current?.requestClose();
  return (
    <AdaptiveDialog
      ref={dialogRef}
      historyId="assign-program"
      title="Assign a program"
      titleSafe
      onClose={onClose}
      busy={pending}
      noKeyboardOnTouch
      fullScreenOnPhone
      // The buttons stay pinned under the scrolling body on every size (the Assign button was cut off on iPad).
      footer={
        <>
          {error === 'stale_deploy' ? <ReloadButton className={styles.smallButton} /> : null}
          <Button variant="secondary" onClick={cancel} disabled={pending} data-ph-capture-attribute-label="assign_cancel" data-ph-safe="">
            Cancel
          </Button>
          {clashes.length > 0 && !blanks ? (
            <Button variant="secondary" onClick={() => dayPicker.current?.openField()} disabled={pending}>
              Pick another date
            </Button>
          ) : null}
          {programs.length > 0 && !blanks ? (
            <Button onClick={() => void assign()} pending={pending} disabled={!program || startError !== null} data-ph-capture-attribute-label="assign_save" data-ph-safe="">
              {pending ? 'Assigning…' : clashes.length > 0 ? 'Add alongside' : 'Assign'}
            </Button>
          ) : null}
        </>
      }
    >
      {programs.length === 0 ? (
        <>
          <p className={styles.dialogBody}>
            You have no programs yet. Build one to plan weeks at once, or add a single workout to {clientName}&apos;s
            calendar now.
          </p>
          <div className={styles.emptyActions}>
            <ButtonLink href="/programs/new">Build a program</ButtonLink>
            {onAddWorkout ? (
              <Button
                variant="secondary"
                onClick={() => {
                  // No dialog opens another: this one closes first.
                  void dialogRef.current?.close().then(onAddWorkout);
                }}
              >
                Add a single workout
              </Button>
            ) : null}
          </div>
        </>
      ) : blanks && program ? (
        <BlankExercisesPanel
          blanks={blanks}
          addValuesLabel="Add values in the program"
          onAddValues={() => {
            const href = `/programs/${program.id}`;
            void dialogRef.current?.close().then(() => navigate(router, href));
          }}
          onClientPicks={() => void assign(blanks.map((b) => b.id))}
        />
      ) : (
        <>
          <p className={styles.dialogBody}>Copies the program&apos;s workouts onto {clientName}&apos;s calendar.</p>
          <ProgramChoices
            programs={programs}
            value={programId}
            onChange={(id) => {
              setProgramId(id);
              setError(null);
              setBlanks(null);
            }}
          />
          <QuickDayPicker
            ref={dayPicker}
            legend="Start"
            today={today}
            value={startDate}
            onChange={(d) => {
              setStartDate(d);
              setError(null);
            }}
            inputId={dateInputId}
            captureLabel="assign_pick_date"
            fieldLabel="Start date"
            fieldMin={earliestProgramStart(today)}
            error={startError}
          />
          {program && startError === null ? <p className={styles.preview}>{assignPreview(program, startDate)}</p> : null}
          {inPast ? (
            <p className={styles.pastNote}>
              <span aria-hidden="true" className={styles.pastMarker}>●</span>
              <span>This start date is in the past. Workouts before today will show as missed later.</span>
            </p>
          ) : null}
          {clashes.length > 0 ? (
            <section className={styles.clashNote} aria-labelledby={clashTitleId} role="status">
              <p id={clashTitleId} className={styles.clashTitle}>
                <span aria-hidden="true" className={styles.pastMarker}>●</span>{' '}
                {clashes.length === 1 ? '1 day already has' : `${clashes.length} days already have`} a workout for {clientName}
              </p>
              <ul className={styles.clashList}>
                {clashes.map((c) => (
                  <li key={c.date}>
                    {formatShortDay(c.date)}: {c.names.join(', ')}
                  </li>
                ))}
              </ul>
              <p className={styles.dialogBody}>
                Pick another start date, or add the program&apos;s workouts alongside these. Nothing already there is
                replaced.
              </p>
            </section>
          ) : null}
        </>
      )}
      <RestoredNote draft={draft} inline />
      {error ? <ErrorText code={error} /> : null}
    </AdaptiveDialog>
  );
}
