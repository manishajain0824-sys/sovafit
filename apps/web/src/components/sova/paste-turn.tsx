'use client';

import { useState, type ReactNode } from 'react';
import { draftDayName, formatTimeOfDay, NOTES_WORKOUTS_MAX, noteRowNames, noteSpecWords, noteWorkoutName, type ExerciseIndexRow, type IsoDate, type NoteQuestion, type UnitsLike } from '@caltracker/shared';
import type { SovaQuota } from '@/lib/sova/limits';
import { begun, exercisesRead, forAnother, isOff, leftLines, pasteStale, plural, removeWorkout, withDays, type Paste, type PasteCard, type PasteSet } from '@/lib/sova/paste';
import { calendarLink, workoutLink } from '@/lib/sova/routes';
import { firstName } from '@/lib/sova/skill-base';
import type { SovaClient } from '@/lib/sova/tools';
import type { WorkoutReads } from '@/lib/sova/workout';
import { ChipButton, ChipRow, People } from './chat-bits';
import { ChevronIcon, WarnIcon } from './icons';
import { PasteConfirmCard, stopLine } from './paste-confirm-card';
import { PasteDaysCard } from './paste-days-card';
import { LeftOutBox, NoteSearch, PasteDraftCard } from './paste-draft-card';
import { Row } from './reply-blocks';
import base from './sova.module.css';
import paste from './paste.module.css';
import styles from './workout.module.css';

// One step of the pasted notes in the chat (drawing paste-notes-v2). The steps themselves are in lib/sova/paste.ts; here
// each tap says which one comes next. Only the newest card takes taps, and every handler checks that again.

export type PasteActions = {
  /** The next step for these notes, decided by nextPaste; `me` is the coach's answer as a bubble. */
  step: (me: string | null, p: Paste) => void;
  go: (me: string | null, card: PasteCard) => void;
  /** The same card, changed in place. */
  put: (card: PasteCard) => void;
  /** The notes go back in the box; nothing is sent. */
  notes: (text: string) => void;
  /** Opens the notes box again. */
  again: () => void;
  sending: (on: boolean) => void;
  /** Closes "Discard?" again. */
  back: () => void;
  discard: (via: 'close' | 'new') => void;
  leave: () => void;
};

export const NOTES_CHIP = 'Turn my notes into a workout';
const WORDS = ['no', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const word = (n: number) => WORDS[n] ?? String(n);

function Buttons({ children }: { children: ReactNode }) {
  return <div className={`${base.btns} ${styles.btns}`}>{children}</div>;
}
function Btn({ main, off, onClick, children }: { main?: boolean; off?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className={`${base.btn} ${main ? base.pri : base.sec}`} disabled={off} onClick={onClick}>
      {children}
    </button>
  );
}
const Warn = ({ children }: { children: ReactNode }) => (
  <p className={base.warn}>
    <WarnIcon />
    <span>{children}</span>
  </p>
);

const LAB: Partial<Record<PasteCard['kind'], string>> = { weeks: 'Weeks in your notes', workouts: 'Workouts in your notes', who: 'Who is it for', left: 'Lines I couldn’t read', names: 'Check the names', drafts: 'Draft workout', days: 'Pick a day', confirm: 'Assign', more: 'Give them to another client', leave: 'Discard the drafts' };
/** A closed card keeps the label it had, also for several workouts. */
const oldLabel = (card: PasteCard): string | undefined => {
  const n = 'set' in card && card.set ? card.set.drafts.length : 1;
  const several = n < 2 ? undefined : { drafts: `${n} draft workouts`, days: 'Pick days', confirm: `Assign ${n} workouts` }[card.kind as string];
  return several ?? (card.kind === 'confirm' ? 'Assign a workout' : LAB[card.kind]);
};

function lead(card: PasteCard): string | null {
  switch (card.kind) {
    case 'start':
      return 'Paste your notes in the box below. One exercise per line works best.';
    case 'nothing':
      return 'I couldn’t find any sets or reps in that, so I made nothing. Try a line like “Bench 4x8 @ 60kg”.';
    case 'weeks':
      return `Your notes have ${card.paste.read.weeks.length} weeks. I make one week at a time. Which one?`;
    case 'workouts':
      return `Your notes have ${card.paste.workouts!.length} workouts. Which ones do you want?`;
    case 'who':
      return `I read ${plural(exercisesRead(card.paste), 'exercise')}. ${card.some ? `Your notes say ${[...new Set(card.people.map((p) => firstName(p.client.name)))].join(' and ')}. Which one?` : 'Who is it for?'}`;
    case 'left':
      return card.why === 'client' || card.why === 'unread' ? `I read ${plural(exercisesRead(card.paste), 'exercise')}.` : `I read ${plural(exercisesRead(card.paste), 'line')} without AI, so your draft is ready.`;
    case 'names':
      return card.questions.length === 1 ? 'One name needs you. I won’t guess.' : `${word(card.questions.length)} names need you. I won’t guess.`;
    case 'empty':
      return 'Everything in your notes was left out, so I made nothing.';
    case 'drafts':
      return card.set.drafts.length > 1 ? 'Check each one. Tap an exercise to edit it.' : isOff(card.set.paste, card.set.client) ? 'Here is your draft. Tap an exercise to edit it.' : 'Here is your draft. Tap an exercise to edit it, or just tell me.';
    case 'days':
      return card.set.drafts.length > 1 ? `Which days should ${firstName(card.set.client.name)} do them?` : `Which day should ${firstName(card.set.client.name)} do it?`;
    case 'confirm':
      return 'Check it, then press Confirm.';
    case 'more':
      return 'Who else should get them?';
    case 'cancelled':
      return 'Cancelled. Nothing saved.';
    default:
      return null;
  }
}

/** Ticks for the workouts, and the client they are for. */
function Workouts({ p, step, onCancel }: { p: Paste; step: PasteActions['step']; onCancel: () => void }) {
  const [on, setOn] = useState<string[]>(() => p.workouts!.filter((w) => !w.optional).slice(0, NOTES_WORKOUTS_MAX).map((w) => w.id));
  const [client, setClient] = useState<SovaClient | null>(p.client);
  const [choosing, setChoosing] = useState(false);
  const full = on.length >= NOTES_WORKOUTS_MAX;
  const named = p.named && client?.id === p.client?.id;
  if (choosing) {
    return (
      <>
        <p className={base.lab}>Who are they for</p>
        <div className={styles.list}>
          <People
            people={p.people}
            onPick={(c) => {
              setClient(c);
              setChoosing(false);
            }}
          />
        </div>
      </>
    );
  }
  return (
    <>
      <p className={base.lab}>Workouts in your notes</p>
      <div>
        {p.workouts!.map((w) => {
          const sel = on.includes(w.id);
          const no = !sel && full;
          const names = noteRowNames(w);
          return (
            <button key={w.id} type="button" role="checkbox" className={`${paste.opt} ${paste.pick}`} aria-checked={sel} aria-disabled={no ? true : undefined} onClick={() => !no && setOn((x) => (sel ? x.filter((id) => id !== w.id) : [...x, w.id]))}>
              <i aria-hidden>{sel ? '✓' : ''}</i>
              <span className={base.grow}>
                {w.day && w.title ? `${w.day} · ${w.title}` : noteWorkoutName(w)}
                <small>
                  {plural(w.rows.length, 'exercise')}
                  {names.length ? ` · ${names.slice(0, 3).join(', ')}${names.length > 3 ? '…' : ''}` : ''}
                </small>
              </span>
            </button>
          );
        })}
      </div>
      <button type="button" className={`${base.row} ${styles.rowButton}`} onClick={() => setChoosing(true)}>
        <span className={base.grow}>
          <b>{client ? `For ${client.name}` : 'Who are they for?'}</b>
          <small>{client ? `${named ? 'Named in your notes · ' : ''}tap to change` : 'Tap to pick a client'}</small>
        </span>
        <span className={base.chev}>
          <ChevronIcon />
        </span>
      </button>
      <Buttons>
        <Btn onClick={onCancel}>Cancel</Btn>
        <Btn main off={on.length === 0 || !client} onClick={() => step(`Make ${plural(on.length, 'draft')}`, { ...p, picked: on, client, named })}>
          Make {plural(on.length, 'draft')}
        </Btn>
      </Buttons>
      <p className={base.fine}>Seven workouts at most in one go.</p>
    </>
  );
}

const WHY: Record<NoteQuestion['why'], string> = { several: 'more than one match', none: 'not in your library', measure: 'your library counts it differently' };
function Names({ p, questions, step, onCancel }: { p: Paste; questions: NoteQuestion[]; step: PasteActions['step']; onCancel: () => void }) {
  const [picks, setPicks] = useState<Record<string, ExerciseIndexRow | 'skip'>>({});
  const [searching, setSearching] = useState<string | null>(null);
  const done = questions.filter((q) => picks[q.key]).length;
  const ready = done === questions.length;
  const asked = questions.find((q) => q.key === searching);
  const pick = (key: string, to: ExerciseIndexRow | 'skip') => setPicks((x) => ({ ...x, [key]: to }));
  if (asked) {
    return (
      <NoteSearch
        lib={p.lib}
        name={asked.name}
        words={noteSpecWords(asked.spec)}
        spec={asked.spec}
        onBack={() => setSearching(null)}
        onUse={(row) => {
          pick(asked.key, row);
          setSearching(null);
        }}
      />
    );
  }
  return (
    <>
      <p className={base.lab}>
        Check the names · {done} of {questions.length} done
      </p>
      {questions.map((q) => {
        const now = picks[q.key];
        const found = now && now !== 'skip' && !q.options.some((o) => o.id === now.id) ? [now] : [];
        return (
          <div key={q.key} className={paste.question} role="radiogroup" aria-label={q.name}>
            <p className={paste.q}>
              “{q.name}”
              <small>
                {noteSpecWords(q.spec)} · {WHY[q.why]}
                {q.times > 1 ? ` · ${q.times} times in your notes` : ''}
              </small>
            </p>
            {[...q.options, ...found].map((r) => (
              <button key={r.id} type="button" role="radio" className={paste.opt} aria-checked={now !== 'skip' && now?.id === r.id} onClick={() => pick(q.key, r)}>
                <span className={base.grow}>{r.name}</span>
                <i />
              </button>
            ))}
            <button type="button" role="radio" className={paste.opt} aria-checked={now === 'skip'} onClick={() => pick(q.key, 'skip')}>
              <span className={base.grow}>
                Skip it<small>Leaves it out and says so on the draft</small>
              </span>
              <i />
            </button>
            <button type="button" className={`${base.link} ${styles.text}`} onClick={() => setSearching(q.key)}>
              Search my library
              <ChevronIcon size={14} />
            </button>
          </div>
        );
      })}
      <Buttons>
        <Btn onClick={onCancel}>Cancel</Btn>
        <Btn main off={!ready} onClick={() => step('Show the draft', { ...p, choices: { ...p.choices, ...picks } })}>
          Show the draft
        </Btn>
      </Buttons>
      {ready ? null : <p className={base.fine}>{questions.length === 1 ? 'Answer it to go on.' : questions.length === 2 ? 'Answer both to go on.' : 'Answer all of them to go on.'}</p>}
    </>
  );
}

function Left({ card, quota, actions }: { card: Extract<PasteCard, { kind: 'left' }>; quota: SovaQuota | null; actions: PasteActions }) {
  const { paste: p, why } = card;
  const lines = leftLines(p);
  const n = plural(lines.length, 'line');
  const out = () => actions.step('Leave them out', { ...p, leave: true });
  const retry = why === 'uses' || why === 'paused' ? 'Try later' : 'Try again';
  const mine = why === 'client' || why === 'unread';
  const until = quota?.resetsAt ? ` until ${formatTimeOfDay(quota.resetsAt)}` : ' today';
  return (
    <>
      <p className={base.lab}>{why === 'unread' ? `${n} I couldn’t read` : why === 'client' ? `${n} I can’t send` : `${n} ${lines.length === 1 ? 'needs' : 'need'} Sova’s AI`}</p>
      {lines.map((l) => (
        <p key={l.id} className={paste.orig}>
          {l.text}
        </p>
      ))}
      {why === 'uses' ? <Warn>You have no uses left{until}.</Warn> : null}
      {why === 'paused' ? <Warn>Sova can’t answer that right now. Please try again later.</Warn> : null}
      {why === 'client' ? <Warn>{firstName(p.client!.name)} turned off Sova for their data, so these lines stay here.</Warn> : null}
      {why === 'failed' ? (
        <p className={styles.err} role="status">
          <WarnIcon />
          <span>Sova didn’t answer. Nothing was lost.</span>
        </p>
      ) : null}
      {why === 'unread' ? <p className={base.fine}>They won’t be in the draft. You can add them there.</p> : null}
      <Buttons>
        {mine ? (
          <>
            <Btn onClick={() => actions.notes(p.text)}>Edit notes</Btn>
            <Btn main onClick={out}>
              Leave them out
            </Btn>
          </>
        ) : why === 'failed' ? (
          <>
            <Btn onClick={out}>Leave them out</Btn>
            <Btn main onClick={() => actions.step(null, p)}>
              {retry}
            </Btn>
          </>
        ) : (
          <>
            <Btn onClick={() => actions.step(null, p)}>{retry}</Btn>
            <Btn main onClick={out}>
              Leave them out
            </Btn>
          </>
        )}
      </Buttons>
      {why === 'client' ? <p className={base.fine}>The lines I read without AI still make a draft.</p> : null}
      {why === 'uses' || why === 'paused' ? <p className={base.fine}>Leave them out: the draft opens now and lists them. Try later: this card waits while this chat is open. Closing the chat loses the lines.</p> : null}
    </>
  );
}

function Done({ set, leave, onMore }: { set: PasteSet; leave: () => void; onMore: () => void }) {
  const done = set.drafts.filter((d) => d.result === 'assigned');
  const who = firstName(set.client.name);
  const date = done.flatMap((d) => (d.date ? [d.date] : [])).sort()[0] ?? null;
  const calendar = calendarLink(set.client.id, date);
  return (
    <>
      {done.length > 0 ? (
        <p>
          <span className={styles.ok}>✓</span> {plural(done.length, 'workout')} assigned to {who}.
        </p>
      ) : null}
      {done.length < set.drafts.length ? <p className={base.done}>{stopLine(set).replace('Stop here: ', '')}</p> : null}
      {done.map((d) => (
        <Row key={d.key} href={workoutLink(d.doc.id) ?? '/workouts'} title={d.doc.name} sub={d.date ? draftDayName(d.date) : 'Any day'} onClick={leave} />
      ))}
      {calendar ? <Row href={calendar} title={`${who}’s calendar`} sub="See the week" onClick={leave} /> : null}
      {done.length > 0 ? <ChipRow>
        <ChipButton label={done.length === 1 ? 'Give it to more clients' : 'Give them to more clients'} onClick={onMore} />
      </ChipRow> : null}
    </>
  );
}

export function PasteTurn({ card, next, live, busy, today, units, workspaceId, planned, quota, notesMode, actions }: { card: PasteCard; /** The card that took this one's place. */ next: PasteCard | undefined; live: boolean; busy: boolean; today: IsoDate; units: UnitsLike; workspaceId: string; planned: WorkoutReads['planned']; quota: SovaQuota | null; notesMode: boolean; actions: PasteActions }) {
  // "Discard these drafts?" is below: it keeps its look, without taps.
  const kept = next?.kind === 'leave';
  const on = live && !busy;
  const guard = <A extends unknown[]>(fn: (...a: A) => void) => (...a: A) => {
    if (on) fn(...a);
  };
  const act: PasteActions = { ...actions, step: guard(actions.step), go: guard(actions.go), put: guard(actions.put), notes: guard(actions.notes), again: guard(actions.again), discard: guard(actions.discard), back: guard(actions.back) };
  const words = lead(card);
  const say = words ? <p>{words}</p> : null;
  const hero = (inside: ReactNode) =>
    live || kept ? (
      <fieldset className={`${base.hero} ${styles.hero} ${paste.hero}`} disabled={!on} aria-label={LAB[card.kind]}>
        {inside}
      </fieldset>
    ) : (
      <fieldset className={`${base.hero} ${styles.hero} ${paste.old}`} disabled aria-label={oldLabel(card)}>
        <p className={base.lab}>{oldLabel(card)}</p>
        <p className={base.fine}>{pasteStale(card, next)}</p>
      </fieldset>
    );
  const cancel = (set: PasteSet | null) => act.go('Cancel', { kind: 'cancelled', set });

  switch (card.kind) {
    case 'start':
      return (
        <>
          {say}
          {live ? <p className={base.fine} style={{ textAlign: 'left' }}>{notesMode ? 'Lines I can read without AI don’t take a use.' : 'Two or more lines with sets and reps turn the box into Workout notes by themselves.'}</p> : null}
        </>
      );
    case 'nothing':
      return say;
    case 'cancelled':
      return say;
    case 'weeks':
      return (
        <>
          {say}
          {live || kept ? (
            <fieldset className={styles.plain} disabled={!on}>
              <ChipRow>
                {card.paste.read.weeks.map((w, i) => (
                  <ChipButton key={i} label={w.label ?? `Week ${i + 1}`} onClick={() => act.step(w.label ?? `Week ${i + 1}`, { ...card.paste, workouts: w.workouts })} />
                ))}
              </ChipRow>
              <Row href="/programs" title="Programs" sub="Build all the weeks there" onClick={actions.leave} />
            </fieldset>
          ) : (
            <p className={base.fine}>{pasteStale(card, next)}</p>
          )}
        </>
      );
    case 'who':
    case 'more': {
      const people = card.kind === 'who' ? card.people : card.set.paste.people.filter((p) => p.client.id !== card.set.client.id);
      const pick = (c: SovaClient) => (card.kind === 'who' ? act.step(c.name, { ...card.paste, client: c, named: false }) : act.go(c.name, { kind: 'days', set: forAnother(card.set, c, () => crypto.randomUUID()) }));
      return (
        <>
          {say}
          {live || kept ? (
            <fieldset className={styles.plain} disabled={!on}>
              {people.length === 0 ? <p className={base.fine}>There is no one {card.kind === 'who' ? '' : 'else '}to give it to.</p> : null}
              <People people={people} onPick={pick} />
              {card.kind === 'who' && card.some ? (
                <ChipRow>
                  <ChipButton label="Someone else" onClick={() => act.go('Someone else', { ...card, people: card.paste.people, some: false })} />
                </ChipRow>
              ) : null}
            </fieldset>
          ) : (
            <p className={base.fine}>{pasteStale(card, next)}</p>
          )}
        </>
      );
    }
    case 'send':
      return null;
    case 'workouts':
      return (
        <>
          {say}
          {hero(<Workouts p={card.paste} step={act.step} onCancel={() => cancel(null)} />)}
        </>
      );
    case 'left':
      return (
        <>
          {say}
          {hero(<Left card={card} quota={quota} actions={act} />)}
          {live && card.why === 'uses' ? (
            <>
              <p>You can still paste other notes:</p>
              <ChipRow>
                <ChipButton label={NOTES_CHIP} onClick={act.again} />
              </ChipRow>
            </>
          ) : null}
        </>
      );
    case 'names':
      return (
        <>
          {say}
          {hero(<Names p={card.paste} questions={card.questions} step={act.step} onCancel={() => cancel(null)} />)}
        </>
      );
    case 'empty':
      return (
        <>
          {say}
          <LeftOutBox out={card.out} title="Left out" named={false} />
          {live ? (
            <ChipRow>
              <ChipButton label="Edit notes" onClick={() => act.notes(card.paste.text)} />
            </ChipRow>
          ) : null}
        </>
      );
    case 'drafts':
      return (
        <>
          {say}
          {hero(
            <PasteDraftCard
              set={card.set}
              units={units}
              inert={!on}
              onSet={(set) => act.put({ ...card, set })}
              onRemove={(key) => act.put({ ...card, set: removeWorkout(card.set, key) })}
              onNotes={() => act.notes(card.set.paste.text)}
              onDays={() => act.go(card.set.drafts.length > 1 ? 'Pick days' : 'Pick a day', { kind: 'days', set: withDays(card.set, today) })}
              onLeave={actions.leave}
            />,
          )}
        </>
      );
    case 'days': {
      const { set } = card;
      const back = () => act.go('Back', set.saved ? { kind: 'more', set: { ...set, drafts: set.drafts } } : begun(set) ? { kind: 'confirm', set } : { kind: 'drafts', set: { ...set, at: 0 } });
      return (
        <>
          {say}
          {hero(<PasteDaysCard set={set} today={today} planned={planned} onSet={(s) => act.put({ ...card, set: s })} onBack={back} onNext={() => act.go(null, { kind: 'confirm', set: { ...set, at: 0, drafts: set.drafts.map((d) => (d.result === 'past' || d.result === 'failed' ? { ...d, result: undefined } : d)) } })} />)}
        </>
      );
    }
    case 'confirm':
      return (
        <>
          {say}
          {hero(
            <PasteConfirmCard
              set={card.set}
              live={live}
              inert={busy}
              workspaceId={workspaceId}
              units={units}
              planned={planned}
              onSending={actions.sending}
              // The answer to a write is kept whatever is on screen by then.
              onSet={(set) => actions.put({ ...card, set })}
              onDone={(set) => actions.go(null, { kind: 'done', set })}
              onCancel={() => act.go(begun(card.set) ? 'Stop here' : 'Cancel', begun(card.set) ? { kind: 'done', set: card.set } : { kind: 'cancelled', set: card.set })}
              onPickDays={() => act.go('Pick a day', { kind: 'days', set: withDays({ ...card.set, drafts: card.set.drafts.map((d) => (d.result === 'past' ? { ...d, date: undefined } : d)) }, today) })}
            />,
          )}
        </>
      );
    case 'done':
      return (
        <fieldset className={styles.plain} disabled={!on}>
          <Done set={card.set} leave={actions.leave} onMore={() => act.go('Give them to more clients', { kind: 'more', set: card.set })} />
        </fieldset>
      );
    case 'leave': {
      const one = card.set.drafts.length === 1;
      return hero(
        <>
          <p className={base.lab}>Discard {one ? 'this draft' : 'these drafts'}?</p>
          <p className={base.fine}>{one ? 'It isn’t saved to your library.' : 'They aren’t saved to your library.'} This chat keeps {one ? 'it' : 'them'} if you keep editing.</p>
          <Buttons>
            <Btn onClick={act.back}>Keep editing</Btn>
            <Btn main onClick={() => act.discard(card.via)}>
              Discard
            </Btn>
          </Buttons>
        </>,
      );
    }
  }
}

