'use client';

import { useEffect, useRef, useState } from 'react';
import { assistantSwitchWords, draftClientNotes, draftDayName, draftRows, noteSetsLine, type UnitsLike } from '@caltracker/shared';
import { begun, dayShort, partWords, pastePayload, rangeWords, takenLines, unsent, withResult, type PasteSet, type Planned } from '@/lib/sova/paste';
import { firstName } from '@/lib/sova/skill-base';
import type { WorkoutReads } from '@/lib/sova/workout';
import { confirmSovaWorkout } from '@/lib/sova/workout-confirm';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { useOnline } from './chat-bits';
import { WarnIcon } from './icons';
import { LeftOutBox } from './paste-draft-card';
import base from './sova.module.css';
import paste from './paste.module.css';
import styles from './workout.module.css';

// The Confirm card of pasted notes (drawing paste-notes-v2, screens 11 and 13): one press, one write per workout, each
// all or nothing. Like the workout card, its button's click handler is the only caller of the write
// (sova-imports.test.ts). A retry sends the same ids and only what is still missing, so nothing is ever added twice.

export function PasteConfirmCard({ set, live, inert, workspaceId, units, planned, onSending, onSet, onDone, onCancel, onPickDays }: { set: PasteSet; live: boolean; inert: boolean; workspaceId: string; units: UnitsLike; planned: WorkoutReads['planned']; onSending: (on: boolean) => void; onSet: (set: PasteSet) => void; onDone: (set: PasteSet) => void; onCancel: () => void; onPickDays: () => void }) {
  const connected = useOnline();
  const [at, setAt] = useState<number | null>(null);
  const [off, setOff] = useState(false);
  const dates = unsent(set).flatMap((d) => (d.date ? [d.date] : [])).sort();
  const from = dates[0];
  const to = dates.at(-1);
  const clientId = set.client.id;
  // What is already planned on those days: shown before the coach can confirm. null: still looking.
  const [found, setFound] = useState<Planned | null>(from ? null : []);
  const busy = useRef(false);
  const looked = useRef({ from, to });
  useEffect(() => {
    const range = looked.current;
    if (!range.from || !range.to) return;
    let on = true;
    planned(clientId, range.from, range.to)
      .then((all) => on && setFound(all))
      .catch(() => on && setFound([])); // the calendar could not be read: assigning still works
    return () => {
      on = false;
    };
  }, [clientId, planned]);

  const sending = at !== null;
  const many = set.drafts.length > 1;
  const who = firstName(set.client.name);
  const ready = connected && found !== null && !sending && !off;
  const tried = begun(set);
  const problem = off && !tried ? null : partWords(set);
  const past = set.drafts.some((d) => d.result === 'past');
  const waiting = unsent(set);

  async function onConfirm() {
    if (busy.current || !live || inert || !ready) return;
    busy.current = true;
    onSending(true);
    let now = set;
    let refused = false;
    for (const [i, d] of set.drafts.entries()) {
      if (refused || d.result === 'assigned') continue;
      setAt(i + 1);
      const result = await confirmSovaWorkout(createBrowserSupabase(), workspaceId, pastePayload(now, d));
      if (result.kind === 'off') setOff(true);
      now = withResult(now, d.key, result);
      refused = result.kind !== 'assigned';
    }
    busy.current = false;
    setAt(null);
    onSending(false);
    if (refused) onSet(now);
    else onDone(now);
  }

  const taken = found ? takenLines(set, found) : [];
  const checks = set.drafts.flatMap((d) => draftRows(d.doc).filter(({ ex }) => d.said[ex.id]?.check.length));
  const wrote = [...new Set(set.drafts.flatMap((d) => draftRows(d.doc).flatMap(({ ex }) => d.said[ex.id]?.check ?? [])))];
  const notes = set.drafts.flatMap((d) => draftClientNotes(d.doc).map((n) => (many ? `${d.doc.name}: ${n}` : n)));
  const box = useRef<HTMLDivElement>(null);
  const message = `${taken.length}|${problem ?? ''}|${off}|${connected}`;
  // A warning arrives after the card did: keep the Confirm button in view under it.
  useEffect(() => {
    if (live) box.current?.scrollIntoView?.({ block: 'end' });
  }, [live, message]);

  const state = (d: PasteSet['drafts'][number]) =>
    d.result === 'assigned' ? <i className={paste.yes}>Assigned</i> : <i>{d.result === 'unknown' ? 'No answer' : d.result === 'past' ? 'This day has passed' : 'Not assigned'}</i>;
  return (
    <div ref={box} className={styles.plain}>
      <p className={base.lab}>{many ? `Assign ${set.drafts.length} workouts` : 'Assign a workout'}</p>
      <div className={base.row}>
        <span className={base.grow}>
          <b>To {set.client.name}</b>
          <small>{rangeWords(set)}</small>
        </span>
      </div>
      {problem && !sending ? (
        <>
          <p className={styles.err} role="status">
            <WarnIcon />
            <span>{problem}</span>
          </p>
          <div>
            {set.drafts.map((d) => (
              <div key={d.key} className={`${styles.ex} ${paste.row}`}>
                <b>
                  {d.doc.name} · {d.date ? dayShort(d).replace(/^(\w{3})\w*/, '$1') : 'Any day'}
                </b>
                {state(d)}
              </div>
            ))}
          </div>
        </>
      ) : (
        <>
          {set.drafts.map((d) => {
            const supersets = new Set(d.doc.blocks.filter((b) => b.kind === 'superset').map((b) => b.id));
            return (
              <div key={d.key}>
                <p className={styles.sec2}>{many ? `${d.doc.name} · ${d.date ? draftDayName(d.date) : 'Any day'}` : d.doc.name}</p>
                <div className={styles.small}>
                  {draftRows(d.doc).map(({ ex, blockId }) => (
                    <div key={ex.id} className={`${styles.ex} ${paste.row}`}>
                      <b>
                        {ex.exerciseName}
                        {d.said[ex.id]?.check.length ? <em>Check</em> : null}
                        {supersets.has(blockId) ? <em>Superset</em> : null}
                      </b>
                      <i>{noteSetsLine(ex, units, !!d.said[ex.id]?.rest)}</i>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
          {checks.length > 0 ? (
            <p className={base.warn}>
              <WarnIcon />
              <span>
                {checks.length === 1 ? '1 row marked Check was' : `${checks.length} rows marked Check were`} read by AI. You wrote: {wrote.map((w) => `“${w}”`).join(', ')}.
              </span>
            </p>
          ) : null}
          <LeftOutBox out={[...set.drafts.flatMap((d) => d.out), ...set.out]} title={many ? 'Left out of these workouts' : 'Left out of this workout'} named={many} />
          {notes.length > 0 ? (
            <div className={`${base.msg} ${styles.note}`}>
              <b>{who} will see these notes</b>
              {notes.map((n, i) => (
                <span key={i}>{n}</span>
              ))}
            </div>
          ) : null}
        </>
      )}
      {taken.map((t) => (
        <p key={t} className={base.warn}>
          <WarnIcon />
          <span>{t}</span>
        </p>
      ))}
      {off ? (
        <p className={base.warn} role="status">
          <WarnIcon />
          <span>
            {assistantSwitchWords.answer(who)} {tried ? 'Nothing more was assigned.' : 'Nothing was saved or assigned.'}
          </span>
        </p>
      ) : null}
      {live && !connected ? (
        <p className={base.warn} role="status">
          <WarnIcon />
          You’re offline. Confirm works when you’re back.
        </p>
      ) : null}
      <div className={`${base.btns} ${styles.btns}`}>
        <button type="button" className={`${base.btn} ${base.sec} ${paste.stop}`} disabled={sending} onClick={onCancel}>
          {tried ? 'Stop here' : 'Cancel'}
        </button>
        {past ? (
          <button type="button" className={`${base.btn} ${base.pri}`} onClick={onPickDays}>
            Pick a day
          </button>
        ) : (
          <button type="button" className={`${base.btn} ${base.pri}`} disabled={!ready} aria-busy={sending} onClick={() => void onConfirm()}>
            <span aria-live="polite">{sending ? (many ? `Saving ${at} of ${set.drafts.length}…` : 'Saving…') : problem ? (waiting.length === 1 && many ? `Try ${waiting[0]!.doc.name} again` : 'Try again') : many ? `Confirm ${waiting.length}` : 'Confirm'}</span>
          </button>
        )}
      </div>
      <p className={base.fine} role="status">
        {sending
          ? ''
          : problem
            ? tried
              ? `Trying again never adds a workout twice. ${stopLine(set)}`
              : 'Trying again never adds a workout twice.'
            : `${set.saved ? 'Already in your workout library.' : 'Also saved to your library.'} Nothing is saved or assigned until you press Confirm.`}
      </p>
    </div>
  );
}

/** What "Stop here" leaves behind. */
export function stopLine(set: PasteSet): string {
  const unsure = set.drafts.filter((d) => d.result === 'unknown').map((d) => d.doc.name);
  const not = set.drafts.filter((d) => d.result !== 'assigned' && d.result !== 'unknown').map((d) => d.doc.name);
  const was = (names: string[]) => `${names.join(', ')} ${names.length === 1 ? 'is' : 'are'}`;
  return `Stop here: ${[not.length ? `${was(not)} not ${set.saved ? 'assigned' : 'saved'}` : '', unsure.length ? `check ${firstName(set.client.name)}’s calendar for ${unsure.join(', ')}` : ''].filter(Boolean).join('; ')}.`;
}
