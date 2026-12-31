'use client';

import type { ErrorCode } from '@caltracker/shared';
import { useId, useRef, useState, useTransition } from 'react';
import { GOAL_MAX_LENGTH, NOTE_MAX_LENGTH, countdownLabel, daysUntil, type IsoDate } from '@caltracker/shared';
import { LocalDate } from '@/app/(coach)/workouts/local-date';
import { CardIcon } from '@/components/ui/card-icon';
import { Button, Card, ErrorText, TextAreaField, TextField } from '@/components/ui';
import { failureCode } from '@/lib/action-errors';
import type { OverviewNote } from '@/lib/client-overview';
import { addNote, clearGoal, deleteNote, saveGoal, updateNote, type RecordOutcome } from '../overview-actions';
import styles from '../client-page.module.css';
import { useUnsavedGuard } from '@/lib/use-unsaved-guard';

/** Runs a save, keeps the button busy meanwhile, and turns a failure (or a dropped connection) into a message. */
function useSave() {
  const [pending, start] = useTransition();
  const [error, setError] = useState<ErrorCode | null>(null);
  function run(action: () => Promise<RecordOutcome>, onDone: () => void) {
    setError(null);
    start(async () => {
      try {
        const outcome = await action();
        if (outcome.ok) onDone();
        else setError(outcome.code);
      } catch (e) {
        setError(failureCode(e, 'save_offline'));
      }
    });
  }
  return { pending, error, run, clear: () => setError(null) };
}

export function GoalCard({
  clientId,
  firstName,
  goal,
  today,
  readOnly,
}: {
  clientId: string;
  firstName: string;
  goal: { goal: string; targetDate: IsoDate | null } | null;
  today: IsoDate;
  readOnly: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(goal?.goal ?? '');
  const [date, setDate] = useState(goal?.targetDate ?? '');
  const save = useSave();
  const editButton = useRef<HTMLButtonElement>(null);
  // An unsaved goal: Back, links and closing the tab ask "Discard changes?" first (UI rules §8).
  const guard = useUnsavedGuard(editing && (text.trim() !== (goal?.goal ?? '').trim() || date !== (goal?.targetDate ?? '')), {
    message: 'The goal you typed isn’t saved yet.',
  });

  function open() {
    setText(goal?.goal ?? '');
    setDate(goal?.targetDate ?? '');
    save.clear();
    setEditing(true);
  }
  const close = () => {
    setEditing(false);
    requestAnimationFrame(() => editButton.current?.focus());
  };

  return (
    <Card className={styles.card} aria-labelledby="goal-heading">
      {guard.prompt}
      <div data-card-head="">
        <CardIcon name="goal" />
        <span data-card-title="">
          <h2 id="goal-heading" className={styles.heading}>Goal &amp; countdown</h2>
          <span className={styles.caption}>Shared with {firstName}.</span>
        </span>
        {readOnly || editing ? null : (
          <button ref={editButton} type="button" className={styles.headButton} onClick={open} aria-label={goal ? 'Edit goal' : undefined}>
            {goal ? 'Edit' : 'Set goal'}
          </button>
        )}
      </div>
      {editing ? (
        <form
          className={styles.editor}
          onSubmit={(e) => {
            e.preventDefault();
            save.run(() => saveGoal(clientId, text, date || null), close);
          }}
        >
          <TextField label="Goal" value={text} onChange={(e) => setText(e.target.value)} maxLength={GOAL_MAX_LENGTH} required autoFocus placeholder="Run the Dubai half marathon" />
          <TextField label="Target date (optional)" type="date" value={date} onChange={(e) => setDate(e.target.value)} min="2000-01-01" />
          {save.error ? <ErrorText code={save.error} /> : null}
          <div className={styles.actions}>
            <Button type="submit" pending={save.pending}>{save.pending ? 'Saving…' : 'Save goal'}</Button>
            <Button variant="secondary" onClick={close} disabled={save.pending}>Cancel</Button>
            {goal ? (
              <button type="button" className={styles.textButton} disabled={save.pending} onClick={() => save.run(() => clearGoal(clientId), close)}>
                Remove goal
              </button>
            ) : null}
          </div>
        </form>
      ) : goal ? (
        <>
          <div className={styles.goalBox}>
            <p className={styles.goalText}>{goal.goal}</p>
            {goal.targetDate ? (
              <p className={styles.countdown} aria-label={`${countdownLabel(goal.targetDate, today)}, target ${goal.targetDate}`}>
                <Countdown target={goal.targetDate} today={today} />
              </p>
            ) : null}
          </div>
          {goal.targetDate ? <p className={styles.caption}>Target date: <LocalDate iso={`${goal.targetDate}T12:00:00Z`} /></p> : null}
        </>
      ) : (
        <p className={styles.caption}>No goal yet.</p>
      )}
    </Card>
  );
}

/** "46" over "days left"; today or passed reads as words. */
function Countdown({ target, today }: { target: IsoDate; today: IsoDate }) {
  const days = daysUntil(target, today);
  if (days < 1) return <span className={styles.countdownWords}>{countdownLabel(target, today)}</span>;
  return (
    <>
      <span className={styles.countdownNumber}>{days}</span>
      <span className={styles.countdownWords}>{days === 1 ? 'day left' : 'days left'}</span>
    </>
  );
}

function NoteItem({ note, readOnly }: { note: OverviewNote; readOnly: boolean }) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [text, setText] = useState(note.body);
  const save = useSave();
  const labelId = useId();
  const edited = note.updatedAt.slice(0, 19) !== note.createdAt.slice(0, 19);
  return (
    <li className={styles.note} aria-labelledby={labelId}>
      <span id={labelId} className={styles.caption}>
        <LocalDate iso={note.createdAt} />
        {edited ? ' · edited' : ''}
      </span>
      {editing ? (
        <form
          className={styles.editor}
          onSubmit={(e) => {
            e.preventDefault();
            save.run(() => updateNote(note.id, text), () => setEditing(false));
          }}
        >
          <TextAreaField label="Edit note" value={text} onChange={(e) => setText(e.target.value)} maxLength={NOTE_MAX_LENGTH} rows={3} autoFocus />
          {save.error ? <ErrorText code={save.error} /> : null}
          <div className={styles.actions}>
            <Button type="submit" pending={save.pending}>{save.pending ? 'Saving…' : 'Save'}</Button>
            <Button variant="secondary" onClick={() => setEditing(false)} disabled={save.pending}>Cancel</Button>
          </div>
        </form>
      ) : (
        <p className={styles.body}>{note.body}</p>
      )}
      {readOnly || editing ? null : confirming ? (
        <div className={styles.actions} role="group" aria-label="Delete this note?">
          <span className={styles.caption}>Delete this note?</span>
          <button type="button" className={styles.textButton} disabled={save.pending} onClick={() => save.run(() => deleteNote(note.id), () => setConfirming(false))}>
            {save.pending ? 'Deleting…' : 'Delete'}
          </button>
          <button type="button" className={styles.textButton} onClick={() => setConfirming(false)}>Keep</button>
        </div>
      ) : (
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.textButton}
            onClick={() => {
              setText(note.body);
              save.clear();
              setEditing(true);
            }}
          >
            Edit
          </button>
          <button type="button" className={styles.textButton} onClick={() => setConfirming(true)}>Delete</button>
        </div>
      )}
      {!editing && save.error ? <ErrorText code={save.error} /> : null}
    </li>
  );
}

export function NotesCard({ clientId, notes, readOnly }: { clientId: string; notes: OverviewNote[]; readOnly: boolean }) {
  const [text, setText] = useState('');
  const [status, setStatus] = useState('');
  const [adding, setAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const save = useSave();
  const close = () => {
    setAdding(false);
    requestAnimationFrame(() => addButton.current?.focus());
  };
  return (
    <Card className={styles.card} aria-labelledby="notes-heading">
      <div data-card-head="">
        <CardIcon name="notes" />
        <span data-card-title="">
          <h2 id="notes-heading" className={styles.heading}>Notes</h2>
          <span className={styles.caption}>Only you can see these.</span>
        </span>
        {readOnly || adding ? null : (
          <button
            ref={addButton}
            type="button"
            className={styles.headButton}
            onClick={() => {
              setStatus('');
              save.clear();
              setAdding(true);
            }}
          >
            + Note
          </button>
        )}
      </div>
      {readOnly || !adding ? null : (
        <form
          className={styles.editor}
          onSubmit={(e) => {
            e.preventDefault();
            setStatus('');
            save.run(() => addNote(clientId, text), () => {
              setText('');
              setStatus('Note added.');
              close();
            });
          }}
        >
          <TextAreaField label="New note" value={text} onChange={(e) => setText(e.target.value)} maxLength={NOTE_MAX_LENGTH} rows={3} autoFocus placeholder="Prefers morning sessions." />
          {save.error ? <ErrorText code={save.error} /> : null}
          <div className={styles.actions}>
            <Button type="submit" variant="secondary" pending={save.pending} disabled={!text.trim()}>
              {save.pending ? 'Adding…' : 'Add note'}
            </Button>
            <Button variant="secondary" onClick={close} disabled={save.pending}>Cancel</Button>
          </div>
        </form>
      )}
      {readOnly ? null : <p role="status" className={styles.status}>{status}</p>}
      {notes.length === 0 ? (
        <p className={styles.caption}>No notes yet.</p>
      ) : (
        <ul className={styles.notes} aria-label="Notes, newest first">
          {notes.map((n) => (
            <NoteItem key={`${n.id}-${n.updatedAt}`} note={n} readOnly={readOnly} />
          ))}
        </ul>
      )}
    </Card>
  );
}
