'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  assistantSwitchWords,
  draftMinutes,
  draftRows,
  draftSteps,
  noteDraft,
  noteMeasure,
  noteMisfit,
  noteOtherNames,
  noteSetsLine,
  noteSpecOf,
  removeFromDraft,
  stepDraft,
  swapInDraft,
  typeDraft,
  type ExerciseIndexRow,
  type ExerciseLibrary,
  type LeftOut,
  type NoteSaid,
  type NoteSpec,
  type UnitsLike,
  type WorkoutExerciseDoc,
} from '@caltracker/shared';
import { giveToBuilder } from '@/lib/sova/builder-handoff';
import { isOff, namesAnother, type PasteDraft, type PasteSet } from '@/lib/sova/paste';
import { firstName } from '@/lib/sova/skill-base';
import { useDraftOwner } from '@/lib/use-page-draft';
import { ChevronIcon, WarnIcon } from './icons';
import { DraftName, Stepper } from './workout-draft-card';
import base from './sova.module.css';
import paste from './paste.module.css';
import styles from './workout.module.css';

// The drafts made from pasted notes (drawing paste-notes-v2, screens 7 to 9). Every tap is done here, in the page:
// nothing is saved, and none of them asks the model.

const newId = () => crypto.randomUUID();

/** Library search for one exercise of the notes: what can't hold the sets is shown with the reason, never picked. */
export function NoteSearch({ lib, name, words, spec, onBack, onUse }: { lib: ExerciseLibrary; name: string; words: string; spec: NoteSpec; onBack: () => void; onUse: (row: ExerciseIndexRow) => void }) {
  const [text, setText] = useState('');
  const [sel, setSel] = useState<ExerciseIndexRow | null>(null);
  // Typing stays quick in a library of a thousand names: the list follows a moment later.
  const [query, setQuery] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setQuery(text.trim()), 150);
    return () => clearTimeout(t);
  }, [text]);
  const looking = query !== text.trim();
  const found = query ? lib.search(query, 20) : [];
  const shown = sel && found.some((r) => r.id === sel.id) ? sel : null;
  return (
    <>
      <p className={base.lab}>Pick an exercise</p>
      <p className={paste.q}>
        “{name}”<small>{words}</small>
      </p>
      <input className={paste.search} autoFocus value={text} aria-label="Search my library" placeholder="Search my library" autoComplete="off" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} />
      {looking ? (
        <p className={base.fine} role="status">
          Searching…
        </p>
      ) : query && found.length === 0 ? (
        <p className={base.fine} role="status">
          Nothing called “{query}” in your library. Try another name, or go back and skip it.
        </p>
      ) : found.length > 0 ? (
        <div className={paste.results} role="radiogroup" aria-label="Exercises">
          {found.map((r) => {
            const no = noteMisfit(r, spec);
            const other = noteOtherNames(r)[0];
            return (
              <button key={r.id} type="button" role="radio" className={paste.opt} aria-checked={shown?.id === r.id} aria-disabled={no ? true : undefined} onClick={() => !no && setSel(r)}>
                <span className={base.grow}>
                  {r.name}
                  <small>{no ?? [other ? `Also called ${other}` : null, noteMeasure(r)].filter(Boolean).join(' · ')}</small>
                </span>
                <i />
              </button>
            );
          })}
        </div>
      ) : null}
      <p className={base.fine}>Your sets and times stay as you wrote them.</p>
      <div className={`${base.btns} ${styles.btns}`}>
        <button type="button" className={`${base.btn} ${base.sec}`} onClick={onBack}>
          Back
        </button>
        <button type="button" className={`${base.btn} ${base.pri}`} disabled={!shown} onClick={() => shown && onUse(shown)}>
          {shown ? `Use ${shown.name}` : 'Use this one'}
        </button>
      </div>
    </>
  );
}

const WHY = { skipped: 'you skipped it', unread: 'couldn’t read it', limit: 'over the limit for one workout' } as const;
export function LeftOutBox({ out, title, named }: { out: LeftOut[]; title: string; named: boolean }) {
  if (out.length === 0) return null;
  return (
    <div className={paste.out}>
      <b>{title}</b>
      {out.map((o, i) => (
        <span key={i}>
          {named ? `${o.workout}: ` : ''}
          {o.text} · {WHY[o.why]}
        </span>
      ))}
    </div>
  );
}

/** ‹ Pull · Workout 2 of 3 › */
export function WorkoutSteps({ set, drafts, sub, onAt }: { set: PasteSet; drafts: PasteDraft[]; sub: (d: PasteDraft) => string; onAt: (at: number) => void }) {
  const at = Math.min(set.at, drafts.length - 1);
  const d = drafts[at]!;
  return (
    <div className={paste.step}>
      <button type="button" aria-label="Workout before" disabled={at === 0} onClick={() => onAt(at - 1)}>
        ‹
      </button>
      <span role="status">
        {d.doc.name}
        <small>
          Workout {at + 1} of {drafts.length} · {sub(d)}
        </small>
      </span>
      <button type="button" aria-label="Next workout" disabled={at === drafts.length - 1} onClick={() => onAt(at + 1)}>
        ›
      </button>
    </div>
  );
}

/** "I read “…” as: the last of the 3 sets goes to max.", for what the model read. */
function readAs(ex: WorkoutExerciseDoc, said: NoteSaid, units: UnitsLike): string[] {
  return said.check.map((line) => `I read “${line}” as: ${said.lastMax ? `the last of the ${said.lastMax} sets goes to max` : `${ex.exerciseName}, ${noteSetsLine(ex, units, said.rest)}`}.`);
}

/** Who the workouts can't go to, and why: shown before a day can be picked. */
export function stopWords(set: PasteSet): string | null {
  const other = namesAnother(set);
  if (other) return `The notes for this workout name ${other}. Edit the notes before you go on.`;
  return isOff(set.paste, set.client) ? `${assistantSwitchWords.answer(firstName(set.client.name))} You can open this draft in the builder.` : null;
}

export function PasteDraftCard({ set, units, inert, onSet, onRemove, onNotes, onDays, onLeave }: { set: PasteSet; units: UnitsLike; inert: boolean; onSet: (set: PasteSet) => void; onRemove: (key: string) => void; onNotes: () => void; onDays: () => void; onLeave: () => void }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [swap, setSwap] = useState(false);
  const owner = useDraftOwner();
  const many = set.drafts.length > 1;
  const at = Math.min(set.at, set.drafts.length - 1);
  const draft = set.drafts[at]!;
  const { doc, said } = draft;
  const rows = draftRows(doc);
  const who = firstName(set.client.name);
  const stop = stopWords(set);
  const supersets = new Set(doc.blocks.filter((b) => b.kind === 'superset').map((b) => b.id));
  const change = (next: Partial<PasteDraft>) => onSet({ ...set, drafts: set.drafts.map((d, i) => (i === at ? { ...d, ...next } : d)) });
  const edit = (next: PasteDraft['doc']) => change({ doc: next });
  const note = (id: string, more: Partial<NoteSaid>) => ({ ...said, ...(said[id] ? { [id]: { ...said[id], ...more } } : {}) });
  const close = () => {
    setOpenId(null);
    setSwap(false);
  };
  const open = rows.find((r) => r.ex.id === openId)?.ex;

  if (open && swap) {
    return (
      <NoteSearch
        lib={set.paste.lib}
        name={said[open.id]?.wrote ?? open.exerciseName}
        words={noteSetsLine(open, units, false)}
        spec={noteSpecOf(open)}
        onBack={() => setSwap(false)}
        onUse={(row) => {
          change({ doc: swapInDraft(doc, open.id, row), said: note(open.id, { picked: true, wrote: said[open.id]?.wrote ?? open.exerciseName }) });
          setSwap(false);
        }}
      />
    );
  }

  const left = [...draft.out, ...(at === set.drafts.length - 1 ? set.out : [])];
  return (
    <>
      <p className={base.lab}>{many ? `${set.drafts.length} draft workouts` : 'Draft workout'} · not saved</p>
      {many ? (
        <WorkoutSteps
          set={set}
          drafts={set.drafts}
          sub={(d) => `about ${draftMinutes(d.doc)} min`}
          onAt={(i) => {
            close();
            onSet({ ...set, at: i });
          }}
        />
      ) : (
        <DraftName draft={{ doc } as Parameters<typeof DraftName>[0]['draft']} />
      )}
      {doc.notes ? (
        <div className={`${base.msg} ${styles.note}`}>
          Note for {who}: {doc.notes}
        </div>
      ) : null}
      <div>
        {rows.map(({ ex, blockId, sectionId }, i) => {
          const s = said[ex.id];
          const title = (
            <b>
              {ex.exerciseName}
              {s?.check.length ? <em>Check</em> : s?.picked ? <em>You picked</em> : null}
              {draft.marks?.exercises[ex.id] ? <em>{draft.marks.exercises[ex.id]}</em> : null}
              {supersets.has(blockId) ? <em>Superset</em> : null}
              {s?.wrote ? <small>You wrote: {s.wrote}</small> : null}
            </b>
          );
          const head = sectionId !== (rows[i - 1]?.sectionId ?? null) ? doc.sections.find((x) => x.id === sectionId)?.name : null;
          return (
            <div key={ex.id}>
              {head ? <p className={styles.sec2}>{head}</p> : null}
              {openId !== ex.id ? (
                <button type="button" className={`${styles.ex} ${paste.row}`} aria-expanded={false} onClick={() => setOpenId(ex.id)}>
                  {title}
                  <i>
                    <span className={paste.chevRow}>
                      {noteSetsLine(ex, units, !!s?.rest)}
                      <ChevronIcon size={14} />
                    </span>
                  </i>
                </button>
              ) : (
                <div className={styles.edit}>
                  <div className={styles.ex}>{title}</div>
                  {s?.lines.length ? <p className={paste.orig}>Your notes: {s.lines.join(' / ')}</p> : null}
                  {draftSteps(doc, ex.id, units).map((st) => {
                    const by = (next: PasteDraft['doc']) => change({ doc: next, ...(st.field === 'rest' ? { said: note(ex.id, { rest: true }) } : {}) });
                    return <Stepper key={st.field} step={st} onStep={(dir) => by(stepDraft(doc, ex.id, st.field, dir, units, newId))} onType={(v) => by(typeDraft(doc, ex.id, st.field, v, units, newId))} />;
                  })}
                  <label className={styles.noteBox}>
                    <span>Note:</span>
                    <textarea rows={1} maxLength={500} aria-label={`Note for ${ex.exerciseName}`} value={ex.note ?? ''} onChange={(e) => edit(noteDraft(doc, ex.id, e.target.value))} />
                  </label>
                  <div className={paste.links}>
                    <button type="button" className={base.link} onClick={() => setSwap(true)}>
                      Swap
                    </button>
                    <button
                      type="button"
                      className={base.link}
                      disabled={rows.length === 1}
                      onClick={() => {
                        close();
                        edit(removeFromDraft(doc, ex.id));
                      }}
                    >
                      Remove
                    </button>
                    <button type="button" className={`${base.pill} ${styles.chip}`} onClick={close}>
                      Done
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {draft.marks?.removed.length ? <p className={base.fine}>Removed: {draft.marks.removed.map((r) => r.name).join(', ')}</p> : null}
      {rows.flatMap(({ ex }) => (said[ex.id] ? readAs(ex, said[ex.id]!, units) : [])).map((line, i) => (
        <p key={i} className={base.warn}>
          <WarnIcon />
          <span>{line}</span>
        </p>
      ))}
      <LeftOutBox out={left} title={many ? 'Left out of these workouts' : 'Left out of this workout'} named={many && left.some((o) => o.workout !== doc.name)} />
      {stop ? (
        <p className={base.warn}>
          <WarnIcon />
          <span>{stop}</span>
        </p>
      ) : null}
      <div className={`${base.btns} ${styles.btns}`}>
        {many ? (
          <button
            type="button"
            className={`${base.btn} ${base.sec}`}
            onClick={() => {
              close();
              onRemove(draft.key);
            }}
          >
            Remove {doc.name}
          </button>
        ) : (
          <button type="button" className={`${base.btn} ${base.sec}`} onClick={onNotes}>
            Edit notes
          </button>
        )}
        <button type="button" className={`${base.btn} ${base.pri}`} disabled={stop !== null} onClick={onDays}>
          {many ? 'Pick days' : 'Pick a day'}
        </button>
      </div>
      {many ? (
        <button type="button" className={`${base.link} ${styles.text}`} onClick={onNotes}>
          Edit notes
        </button>
      ) : null}
      {owner && !inert ? (
        <Link
          href="/workouts/new"
          className={base.link}
          onClick={(e) => {
            giveToBuilder(owner, doc);
            onLeave();
            // Already on that page: the builder takes a draft only when it opens.
            if (window.location.pathname === '/workouts/new') {
              e.preventDefault();
              // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a fresh load of the page we are on
              window.location.assign('/workouts/new');
            }
          }}
        >
          {many ? `Open ${doc.name} in the builder` : 'Open in the builder'}
          <ChevronIcon size={14} />
        </Link>
      ) : null}
    </>
  );
}

