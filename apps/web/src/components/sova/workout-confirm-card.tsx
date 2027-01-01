'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { assistantSwitchWords, draftClientNotes, draftDayName, draftRows, draftSetsLine, type UnitsLike } from '@caltracker/shared';
import type { WorkoutReads } from '@/lib/sova/workout';
import { afterConfirm, confirmPayload, givenKey, isSaved, whoWords, type ConfirmOutcome, type WorkoutCard } from '@/lib/sova/workout-cards';
import { confirmSovaWorkout } from '@/lib/sova/workout-confirm';
import type { SovaDraft } from '@/lib/sova/workout';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { WarnIcon } from './icons';
import base from './sova.module.css';
import styles from './workout.module.css';

// The workout's Confirm card (drawing workout-v2, screens 5 to 9 and 12). Like the message card, its Confirm button's
// click handler is the only caller of the write (sova-imports.test.ts): no form, no key handler, and never a chat
// "yes". A second press while it works does nothing, and a retry reuses the same ids, so nothing is added twice.

const online = (cb: () => void) => {
  window.addEventListener('online', cb);
  window.addEventListener('offline', cb);
  return () => {
    window.removeEventListener('online', cb);
    window.removeEventListener('offline', cb);
  };
};
const useOnline = () => useSyncExternalStore(online, () => navigator.onLine, () => true);

const first = (name: string) => name.split(' ')[0] || name;

/** "Jordan already has Upper body on Wednesday. This adds a second workout." */
function takenWords(taken: { name: string; workouts: string[] }[], weekday: string): string | null {
  if (taken.length === 0) return null;
  if (taken.length === 1) return `${first(taken[0]!.name)} already has ${taken[0]!.workouts.join(' and ')} on ${weekday}. This adds ${taken[0]!.workouts.length === 1 ? 'a second' : 'another'} workout.`;
  const names = taken.map((t) => first(t.name));
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)!} already have a workout on ${weekday}. This adds another one.`;
}

export function WorkoutConfirmCard({
  card,
  live,
  inert,
  kept,
  stale,
  workspaceId,
  units,
  planned,
  onSending,
  onDraft,
  onDone,
  onCancel,
  onPickDay,
}: {
  card: Extract<WorkoutCard, { kind: 'confirm' }>;
  live: boolean;
  /** A question is running: taps wait. */
  inert: boolean;
  /** "Discard this draft?" is below: it keeps its look, without taps. */
  kept: boolean;
  /** Why it is switched off. */
  stale: string;
  workspaceId: string;
  units: UnitsLike;
  planned: WorkoutReads['planned'];
  onSending: (on: boolean) => void;
  onDraft: (draft: SovaDraft) => void;
  onDone: (draft: SovaDraft) => void;
  onCancel: () => void;
  onPickDay: () => void;
}) {
  const { draft, date } = card;
  const connected = useOnline();
  const [sending, setSending] = useState(false);
  const [outcome, setOutcome] = useState<ConfirmOutcome | null>(null);
  const [offNames, setOffNames] = useState<string[]>([]);
  // What is already planned that day: shown before the coach can confirm. null: still looking.
  const [taken, setTaken] = useState<{ name: string; workouts: string[] }[] | null>(date === null ? [] : null);
  const busy = useRef(false);

  const looked = useRef(draft);
  useEffect(() => {
    if (date === null) return;
    let on = true;
    const d = looked.current;
    const to = d.clients.filter((c) => !d.given?.includes(givenKey(c.id, date)));
    Promise.all(to.map(async (c) => ({ name: c.name, workouts: (await planned(c.id, date, date)).filter((w) => w.date === date).map((w) => w.name) })))
      .then((all) => on && setTaken(all.filter((t) => t.workouts.length > 0)))
      .catch(() => on && setTaken([])); // the calendar could not be read: assigning still works
    return () => {
      on = false;
    };
  }, [date, planned]);

  const past = outcome?.kind === 'failed' && outcome.why === 'past_day';
  const shown = live || kept;
  const nobody = draft.clients.length === 0;
  const ready = connected && taken !== null && !sending && !nobody;

  async function onConfirm() {
    if (busy.current || !live || inert || !ready) return;
    busy.current = true;
    setSending(true);
    onSending(true);
    const result = await confirmSovaWorkout(createBrowserSupabase(), workspaceId, confirmPayload(draft, date));
    const next = afterConfirm(draft, date, result);
    busy.current = false;
    setSending(false);
    onSending(false);
    setOutcome(result);
    if (result.kind === 'off') setOffNames(draft.clients.filter((c) => result.clientIds.includes(c.id)).map((c) => first(c.name)));
    if (result.kind === 'assigned') onDone(next);
    else onDraft(next);
  }

  const who = whoWords(draft.clients);
  const notes = draftClientNotes(draft.doc);
  const supersets = new Set(draft.doc.blocks.filter((b) => b.kind === 'superset').map((b) => b.id));
  const warning = date && taken ? takenWords(taken, draftDayName(date).split(' ')[0]!) : null;
  const problem =
    outcome?.kind === 'unknown'
      ? 'No answer, so it may or may not have gone through. Try again: it won’t be added twice.'
      : outcome?.kind === 'failed'
        ? past
          ? 'This day has passed. Pick another day.'
          : isSaved(draft)
            ? `Saved to your library, but not assigned to ${who}.`
            : 'Couldn’t save or assign. Nothing changed.'
        : null;

  // A warning arrives after the card did: keep the Confirm button in view under it.
  const box = useRef<HTMLFieldSetElement>(null);
  const message = `${warning ?? ''}|${problem ?? ''}|${offNames.length}|${connected}`;
  useEffect(() => {
    if (live) box.current?.scrollIntoView?.({ block: 'end' });
  }, [live, message]);

  return (
    <fieldset ref={box} className={`${base.hero} ${styles.hero} ${shown ? '' : styles.off}`} disabled={!live || inert} aria-label="Assign a workout">
      <p className={base.lab}>Assign a workout</p>
      {nobody ? null : (
        <div className={base.row}>
          <span className={base.grow}>
            <b>To {draft.clients.map((c) => c.name).join(', ')}</b>
            <small>{date === null ? `Any day · ${draft.clients.length === 1 ? `${who} picks when` : 'they pick when'}` : draftDayName(date)}</small>
          </span>
        </div>
      )}
      {shown ? (
        <>
          <p className={styles.sec2}>{draft.doc.name}</p>
          <div className={styles.small}>
            {draftRows(draft.doc).map(({ ex, blockId }) => (
              <div key={ex.id} className={styles.ex}>
                <b>
                  {ex.exerciseName}
                  {supersets.has(blockId) ? <em>Superset</em> : null}
                </b>
                <i>{draftSetsLine(ex, units)}</i>
              </div>
            ))}
          </div>
          {notes.length > 0 ? (
            <div className={`${base.msg} ${styles.note}`}>
              <b>{draft.clients.length === 1 ? who : 'Your clients'} will see these notes</b>
              {notes.map((n, i) => (
                <span key={i}>{n}</span>
              ))}
            </div>
          ) : null}
          {draft.tainted ? (
            <p className={base.warn}>
              <WarnIcon />
              Suggested after reading client messages: check it
            </p>
          ) : null}
        </>
      ) : null}
      {warning ? (
        <p className={base.warn}>
          <WarnIcon />
          {warning}
        </p>
      ) : null}
      {offNames.map((n) => (
        <p key={n} className={base.warn}>
          <WarnIcon />
          <span>
            {assistantSwitchWords.answer(n)} {nobody ? 'Nothing was saved or assigned.' : `Nothing was assigned yet. ${n} is taken off this card.`}
          </span>
        </p>
      ))}
      {problem ? (
        <p className={styles.err} role="status">
          <WarnIcon />
          {problem}
        </p>
      ) : null}
      {live && !connected ? (
        <p className={base.warn} role="status">
          <WarnIcon />
          You’re offline. Confirm works when you’re back.
        </p>
      ) : null}
      {shown && !problem ? <p className={base.fine}>{isSaved(draft) ? 'Already in your workout library.' : 'Also saved to your workout library.'}</p> : null}
      {shown ? null : <p className={base.fine}>{stale}</p>}
      <div className={`${base.btns} ${styles.btns}`}>
        <button type="button" className={`${base.btn} ${base.sec}`} disabled={sending} onClick={onCancel}>
          Cancel
        </button>
        {past ? (
          <button type="button" className={`${base.btn} ${base.pri}`} onClick={onPickDay}>
            Pick a day
          </button>
        ) : (
          <button type="button" className={`${base.btn} ${base.pri}`} disabled={!ready} aria-busy={sending} onClick={() => void onConfirm()}>
            {sending ? 'Assigning…' : problem ? 'Try again' : 'Confirm'}
          </button>
        )}
      </div>
      {shown ? (
        <p className={base.fine} role="status">
          {sending ? 'One moment. The button can’t be pressed twice.' : problem ? '' : 'Nothing is saved or assigned until you press Confirm.'}
        </p>
      ) : null}
    </fieldset>
  );
}
