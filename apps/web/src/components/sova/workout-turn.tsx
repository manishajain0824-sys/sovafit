'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { draftDayName, type IsoDate, type UnitsLike } from '@caltracker/shared';
import { calendarLink, workoutLink } from '@/lib/sova/routes';
import type { SovaClient } from '@/lib/sova/tools';
import type { SovaDraft, WorkoutReads } from '@/lib/sova/workout';
import { cancelWords, cardFor, confirmCard, dayWords, staleLine, whoWords, type WorkoutCard } from '@/lib/sova/workout-cards';
import { ChevronIcon } from './icons';
import { Row } from './reply-blocks';
import base from './sova.module.css';
import { DraftName, WorkoutDayCard, WorkoutDraftCard } from './workout-draft-card';
import { WorkoutConfirmCard } from './workout-confirm-card';
import styles from './workout.module.css';

// One step of "build and assign a workout" in the chat (drawing workout-v2): Sova's line and the card under it. Only
// the newest step takes taps; older ones switch off and say why.

export type WorkoutActions = {
  /** Adds the coach's words (when there are any) and the next card. */
  go: (me: string | null, card: WorkoutCard) => void;
  /** Replaces this card in place (edits by hand, a try that failed). */
  update: (card: WorkoutCard) => void;
  /** Takes this card away again, back to the one before it. */
  back: () => void;
  /** Puts words in the write box. */
  fill: (text: string) => void;
  /** Asks Sova, showing `shown` as the coach's words. Only a name picked before there is any draft uses it. */
  ask: (question: string, shown: string) => void;
  sending: (on: boolean) => void;
  discard: (via: 'close' | 'new') => void;
  /** A link was followed. */
  leave: () => void;
  clients: () => Promise<{ client: SovaClient; line: string }[]>;
};

const first = (name: string) => name.split(' ')[0] || name;
const COUNT = ['', '', 'Two', 'Three', 'Four', 'Five'];

function ChipRow({ children }: { children: ReactNode }) {
  return <div className={`${base.wrap} ${styles.chips}`}>{children}</div>;
}
function ChipButton({ label, on, onClick }: { label: string; on?: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`${base.pill} ${styles.chip} ${on ? styles.chipOn : ''}`} aria-pressed={on} onClick={onClick}>
      {label}
    </button>
  );
}

function People({ people, onPick }: { people: { client: SovaClient; line: string }[]; onPick: (c: SovaClient) => void }) {
  return (
    <>
      {people.map(({ client, line }) => (
        <button key={client.id} type="button" className={`${base.row} ${styles.rowButton}`} onClick={() => onPick(client)}>
          <span className={base.grow}>
            <b>{client.name}</b>
            <small>{line}</small>
          </span>
          <span className={base.chev}>
            <ChevronIcon />
          </span>
        </button>
      ))}
    </>
  );
}

function Ask({ card, fill }: { card: Extract<WorkoutCard, { kind: 'ask' }>; fill: (text: string) => void }) {
  const [picks, setPicks] = useState<(string | null)[]>(() => card.rows.map(() => null));
  const pick = (row: number, label: string) => {
    const next = picks.map((p, i) => (i === row ? (p === label ? null : label) : p));
    setPicks(next);
    fill(next.filter((p) => p !== null).join(', '));
  };
  return card.rows.map((labels, row) => (
    <ChipRow key={row}>
      {labels.map((label) => (
        <ChipButton key={label} label={label} on={picks[row] === label} onClick={() => pick(row, label)} />
      ))}
    </ChipRow>
  ));
}

function More({ card, onNext, onBack }: { card: Extract<WorkoutCard, { kind: 'more' }>; onNext: (clients: SovaClient[]) => void; onBack: () => void }) {
  const [on, setOn] = useState<string[]>([]);
  return (
    <>
      <p className={base.lab}>Give it to more clients</p>
      {card.people.length === 0 ? <p className={base.fine}>There is no one else to give it to.</p> : null}
      <div className={styles.list}>
        {card.people.map((c) => (
          <label key={c.id} className={styles.tick}>
            <input type="checkbox" checked={on.includes(c.id)} onChange={() => setOn((x) => (x.includes(c.id) ? x.filter((id) => id !== c.id) : [...x, c.id]))} />
            {c.name}
          </label>
        ))}
      </div>
      <div className={`${base.btns} ${styles.btns}`}>
        <button type="button" className={`${base.btn} ${base.sec}`} onClick={onBack}>
          Back
        </button>
        <button type="button" className={`${base.btn} ${base.pri}`} disabled={on.length === 0} onClick={() => onNext(card.people.filter((c) => on.includes(c.id)))}>
          Pick a day
        </button>
      </div>
    </>
  );
}

/** Sova's line above a card, or null where the card says it all. */
function lead(card: WorkoutCard): ReactNode {
  switch (card.kind) {
    case 'ask':
      return card.question;
    case 'which':
      return `${COUNT[card.people.length] ?? card.people.length} clients are called ${card.typed}. Which one?`;
    case 'nobody':
      return `I can’t find a client called ${card.typed}. Pick from your clients.`;
    case 'clients':
      return card.people.length ? 'Who is it for?' : 'There are no clients I can use here.';
    case 'missing':
      return `${card.name} isn’t in your library.`;
    case 'draft':
      return card.lead;
    case 'day':
      return `Which day should ${card.draft.clients.length === 1 ? whoWords(card.draft.clients) : 'they'} do it?`;
    case 'confirm':
      return 'Check it, then press Confirm.';
    case 'more':
      return 'Who else should get it?';
    case 'cancelled':
      return cancelWords(card.draft);
    case 'done':
      return (
        <>
          <span className={styles.ok}>✓</span> Assigned to {whoWords(card.draft.clients)} {card.date === null ? 'for any day' : `for ${draftDayName(card.date)}`}.
        </>
      );
    case 'leave':
      return null;
  }
}

export function WorkoutTurn({
  card,
  next,
  live,
  busy,
  today,
  units,
  workspaceId,
  planned,
  actions,
}: {
  card: WorkoutCard;
  /** The card that took this one's place. */
  next: WorkoutCard | undefined;
  live: boolean;
  /** A question is running: taps wait. */
  busy: boolean;
  today: IsoDate;
  units: UnitsLike;
  workspaceId: string;
  planned: WorkoutReads['planned'];
  actions: WorkoutActions;
}) {
  const { go, update, back, fill, ask } = actions;
  const stale = live ? '' : staleLine(card, next, today);
  const show = (draft: SovaDraft) => cardFor({ kind: 'draft', draft });
  const toDay = (me: string, draft: SovaDraft) => go(me, { kind: 'day', draft });
  const toConfirm = (date: IsoDate | null, draft: SovaDraft) => go(dayWords(date, today), confirmCard(draft, date, () => crypto.randomUUID()));

  /** A name picked from a list. Swapping one client of a finished draft happens here; otherwise Sova goes on with it. */
  const pick = (c: SovaClient) => {
    if (card.kind === 'which' && card.draft && card.replaces) {
      const clients = card.draft.clients.map((x) => (x.id === card.replaces ? c : x)).filter((x, i, all) => all.findIndex((y) => y.id === x.id) === i);
      return go(c.name, show({ ...card.draft, clients }));
    }
    ask(`I mean ${c.name}, client id ${c.id}.`, c.name);
  };

  let inside: ReactNode;
  switch (card.kind) {
    case 'draft':
      inside = (
        <WorkoutDraftCard
          draft={card.draft}
          live={live || next?.kind === 'leave'}
          inert={busy || !live}
          stale={stale}
          units={units}
          onDraft={(draft) => update({ ...card, draft })}
          onChange={() => fill('')}
          onPickDay={() => toDay('Looks good', card.draft)}
          onLeave={actions.leave}
        />
      );
      break;
    case 'day':
      inside = <WorkoutDayCard draft={card.draft} live={live || next?.kind === 'leave'} inert={busy || !live} stale={stale} today={today} planned={planned} onBack={back} onNext={(date) => toConfirm(date, card.draft)} />;
      break;
    case 'confirm':
      inside = (
        <WorkoutConfirmCard
          card={card}
          live={live}
          inert={busy}
          kept={next?.kind === 'leave'}
          stale={stale}
          workspaceId={workspaceId}
          units={units}
          planned={planned}
          onSending={actions.sending}
          onDraft={(draft) => update({ ...card, draft })}
          onDone={(draft) => go(null, { kind: 'done', draft, date: card.date })}
          onCancel={() => go('Cancel', { kind: 'cancelled', draft: card.draft })}
          onPickDay={() => go('Pick another day', { kind: 'day', draft: card.draft })}
        />
      );
      break;
    case 'leave':
      inside = (
        <>
          <div className={`${base.hero} ${styles.hero}`}>
            <p className={base.lab}>Draft workout · not saved</p>
            <DraftName draft={card.draft} />
          </div>
          <div className={`${base.hero} ${styles.hero}`} role="group" aria-label="Discard this draft?">
            <p className={base.lab}>Discard this draft?</p>
            <p className={base.fine}>It isn’t saved to your library. This chat keeps it if you keep editing.</p>
            <div className={`${base.btns} ${styles.btns}`}>
              <button type="button" className={`${base.btn} ${base.sec}`} onClick={back}>
                Keep editing
              </button>
              <button type="button" className={`${base.btn} ${base.pri}`} onClick={() => actions.discard(card.via)}>
                Discard
              </button>
            </div>
          </div>
          <p className={base.fine}>“Open in the builder” carries your changes over, still unsaved.</p>
        </>
      );
      break;
    case 'ask':
      inside = <Ask card={card} fill={fill} />;
      break;
    case 'which':
    case 'clients':
      inside = (
        <div className={card.kind === 'clients' ? `${styles.plain} ${styles.list}` : styles.plain}>
          <People people={card.people} onPick={pick} />
        </div>
      );
      break;
    case 'nobody':
      inside = (
        <ChipRow>
          <ChipButton label="Show my clients" onClick={() => void actions.clients().then((people) => go('Show my clients', { kind: 'clients', people, draft: card.draft }))} />
        </ChipRow>
      );
      break;
    case 'missing':
      inside = (
        <ChipRow>
          <ChipButton label="Pick another" onClick={() => fill(`Instead of ${card.name}, use `)} />
          {live ? (
            <Link href="/exercises" className={`${base.pill} ${styles.chip} ${styles.linkChip}`} onClick={actions.leave}>
              Open the library
            </Link>
          ) : (
            <ChipButton label="Open the library" onClick={() => undefined} />
          )}
        </ChipRow>
      );
      break;
    case 'more':
      inside = (
        <div className={`${base.hero} ${styles.hero}`}>
          <More card={card} onBack={back} onNext={(clients) => toDay(clients.map((c) => first(c.name)).join(', '), { ...card.draft, clients })} />
        </div>
      );
      break;
    case 'cancelled':
      inside = (
        <ChipRow>
          <ChipButton label="Show the draft again" onClick={() => go('Show the draft again', show(card.draft))} />
        </ChipRow>
      );
      break;
    case 'done': {
      const workout = workoutLink(card.draft.doc.id);
      const { clients } = card.draft;
      inside = (
        <>
          {workout ? <Row href={workout} title={card.draft.doc.name} sub="Open the workout" onClick={actions.leave} /> : null}
          {clients.slice(0, 3).map((c) => {
            const href = calendarLink(c.id, card.date);
            return href ? <Row key={c.id} href={href} title={`${first(c.name)}’s calendar`} sub="See the week" onClick={actions.leave} /> : null;
          })}
          <ChipRow>
            <ChipButton
              label="Give it to more clients"
              onClick={() => void actions.clients().then((all) => go('Give it to more clients', { kind: 'more', draft: card.draft, people: all.map((p) => p.client).filter((c) => !clients.some((x) => x.id === c.id)) }))}
            />
            <ChipButton label="Add another day" onClick={() => toDay('Add another day', card.draft)} />
          </ChipRow>
        </>
      );
      break;
    }
  }

  const line = lead(card);
  const own = card.kind === 'draft' || card.kind === 'day' || card.kind === 'confirm';
  return (
    <>
      {line ? <p>{line}</p> : null}
      {own ? (
        inside
      ) : (
        // Older chips and rows are switched off; what the coach picked stays filled in.
        <fieldset className={`${styles.plain} ${live ? '' : styles.stale}`} disabled={!live || (busy && card.kind !== 'leave')}>
          {inside}
        </fieldset>
      )}
      {!own && !live && next ? <p className={base.read}>{card.kind === 'done' ? 'Continued below' : stale}</p> : null}
    </>
  );
}
