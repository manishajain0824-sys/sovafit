'use client';

import Link from 'next/link';
import { Fragment, useEffect, useState } from 'react';
import {
  addDays,
  draftMinutes,
  draftMonthName,
  draftRows,
  draftSetsLine,
  draftSteps,
  draftWeek,
  noMarks,
  noteDraft,
  removeFromDraft,
  stepDraft,
  typeDraft,
  type DraftRow,
  type DraftStep,
  type IsoDate,
  type UnitsLike,
} from '@caltracker/shared';
import { giveToBuilder } from '@/lib/sova/builder-handoff';
import { workoutLink } from '@/lib/sova/routes';
import type { SovaDraft, WorkoutReads } from '@/lib/sova/workout';
import { isChanged, isGiven, isSaved, whoWords } from '@/lib/sova/workout-cards';
import { useDraftOwner } from '@/lib/use-page-draft';
import { soreLine } from '@/lib/sova/sore';
import type { SovaClient, SovaReads } from '@/lib/sova/tools';
import { ChevronIcon, WarnIcon } from './icons';
import base from './sova.module.css';
import styles from './workout.module.css';

// The draft and the day picker (drawing workout-v2, screens 2 to 4 and 11). Everything here happens in this page:
// nothing is saved, and no tap asks the model.

const newId = () => crypto.randomUUID();
export const LAST_WEEK = 26;

/** Name, minutes and count. */
export function DraftName({ draft, pill }: { draft: SovaDraft; pill?: boolean }) {
  const n = draftRows(draft.doc).length;
  return (
    <div className={base.row}>
      <span className={base.grow}>
        <b>
          {draft.doc.name}
          {pill ? <em>Changed</em> : null}
        </b>
        <small>
          About {draftMinutes(draft.doc)} min · {n} {n === 1 ? 'exercise' : 'exercises'}
        </small>
      </span>
    </div>
  );
}

/** What the client wrote lately about something sore. Kept in this component only (lib/sova/sore.ts says why). */
function SoreNote({ client, messages, today }: { client: SovaClient; messages: SovaReads['messages']; today: IsoDate }) {
  const [line, setLine] = useState<string | null>(null);
  useEffect(() => {
    let on = true;
    void soreLine(messages, client, today).then((l) => {
      if (on) setLine(l);
    });
    return () => {
      on = false;
    };
  }, [client, messages, today]);
  return line ? (
    <p className={base.warn} role="status">
      <WarnIcon />
      {line}
    </p>
  ) : null;
}

export function Stepper({ step, onStep, onType }: { step: DraftStep; onStep: (dir: -1 | 1) => void; onType: (n: number) => void }) {
  const [typing, setTyping] = useState<string | null>(null);
  const done = () => {
    const n = Number((typing ?? '').replace(',', '.'));
    if (typing?.trim() && Number.isFinite(n) && n >= 0) onType(n);
    setTyping(null);
  };
  return (
    <div className={styles.step}>
      <span>{step.label}</span>
      <span>
        <button type="button" className={styles.round} aria-label={`${step.label}, ${step.text}, decrease`} onClick={() => onStep(-1)}>
          −
        </button>
        {typing === null ? (
          <button type="button" className={styles.value} aria-label={`${step.label}, ${step.text}, type a number`} onClick={() => setTyping(step.value === null ? '' : String(Math.round(step.value * 100) / 100))}>
            {step.text}
          </button>
        ) : (
          <input
            className={styles.value}
            autoFocus
            inputMode="decimal"
            aria-label={step.field === 'time' || step.field === 'rest' ? `${step.label} in seconds` : step.field === 'distance' ? 'Distance in metres' : step.label}
            value={typing}
            onChange={(e) => setTyping(e.target.value)}
            onBlur={done}
            onKeyDown={(e) => {
              if (e.key === 'Enter') done();
              if (e.key === 'Escape') {
                e.stopPropagation();
                setTyping(null);
              }
            }}
          />
        )}
        <button type="button" className={styles.round} aria-label={`${step.label}, ${step.text}, increase`} onClick={() => onStep(1)}>
          +
        </button>
      </span>
    </div>
  );
}

export function WorkoutDraftCard({
  draft,
  live,
  inert,
  stale,
  units,
  today,
  messages,
  onDraft,
  onChange,
  onPickDay,
  onLeave,
}: {
  draft: SovaDraft;
  live: boolean;
  /** Not tappable for now, but not replaced either (a question is running, or "Discard this draft?" is below). */
  inert: boolean;
  stale: string;
  units: UnitsLike;
  today: IsoDate;
  messages: SovaReads['messages'];
  onDraft: (d: SovaDraft) => void;
  onChange: () => void;
  onPickDay: () => void;
  onLeave: () => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [unfolded, setUnfolded] = useState<string[]>([]);
  const owner = useDraftOwner();
  const { doc, marks } = draft;
  const rows = draftRows(doc);
  const saved = isSaved(draft);
  const edit = (next: SovaDraft['doc']) => onDraft({ ...draft, doc: next });

  if (!live) {
    return (
      <fieldset className={`${base.hero} ${styles.hero} ${styles.off}`} disabled aria-label="Draft workout">
        <p className={base.lab}>Draft workout</p>
        <p className={base.fine}>{stale}</p>
        <div className={`${base.btns} ${styles.btns}`}>
          <button type="button" className={`${base.btn} ${base.sec}`}>
            Change
          </button>
          <button type="button" className={`${base.btn} ${base.pri}`}>
            Pick a day
          </button>
        </div>
      </fieldset>
    );
  }

  // Rows in order, one group per section.
  const groups: { id: string | null; rows: DraftRow[] }[] = [];
  for (const r of rows) {
    const last = groups.at(-1);
    if (last && last.id === r.sectionId) last.rows.push(r);
    else groups.push({ id: r.sectionId, rows: [r] });
  }
  const supersets = new Set(doc.blocks.filter((b) => b.kind === 'superset').map((b) => b.id));
  const lost = marks.removed.filter((r) => !groups.some((g) => g.id === r.sectionId));
  const removedLine = (list: typeof marks.removed) => (list.length ? <p className={base.fine}>Removed: {list.map((r) => r.name).join(', ')}</p> : null);

  const row = ({ ex, blockId }: DraftRow) => {
    const pill = marks.exercises[ex.id];
    const title = (
      <b>
        {ex.exerciseName}
        {pill ? <em>{pill}</em> : null}
        {supersets.has(blockId) ? <em>Superset</em> : null}
      </b>
    );
    if (openId !== ex.id) {
      return (
        <button key={ex.id} type="button" className={styles.ex} aria-expanded={false} onClick={() => setOpenId(ex.id)}>
          {title}
          <i>{draftSetsLine(ex, units)}</i>
        </button>
      );
    }
    return (
      <div key={ex.id} className={styles.edit}>
        <div className={styles.ex}>{title}</div>
        {draftSteps(doc, ex.id, units).map((s) => (
          <Stepper key={s.field} step={s} onStep={(dir) => edit(stepDraft(doc, ex.id, s.field, dir, units, newId))} onType={(n) => edit(typeDraft(doc, ex.id, s.field, n, units, newId))} />
        ))}
        <label className={styles.noteBox}>
          <span>Note:</span>
          <textarea rows={1} maxLength={500} aria-label={`Note for ${ex.exerciseName}`} value={ex.note ?? ''} onChange={(e) => edit(noteDraft(doc, ex.id, e.target.value))} />
        </label>
        <div className={styles.editEnd}>
          <button
            type="button"
            className={`${base.link} ${styles.text}`}
            disabled={rows.length === 1}
            onClick={() => {
              setOpenId(null);
              edit(removeFromDraft(doc, ex.id));
            }}
          >
            Remove exercise
          </button>
          <button type="button" className={`${base.pill} ${styles.chip}`} onClick={() => setOpenId(null)}>
            Done
          </button>
        </div>
      </div>
    );
  };

  return (
    <fieldset className={`${base.hero} ${styles.hero}`} disabled={inert} aria-label="Draft workout">
      <p className={base.lab}>Draft workout · {saved ? 'in your library' : 'not saved'}</p>
      {!draft.revised || marks.name ? <DraftName draft={draft} pill={draft.revised && marks.name} /> : null}
      {doc.notes && (!draft.revised || marks.notes) ? (
        <div className={`${base.msg} ${styles.note}`}>
          Note for {whoWords(draft.clients)}: {doc.notes}
          {draft.revised ? <em>Changed</em> : null}
        </div>
      ) : draft.revised && marks.notes ? (
        <p className={base.fine}>Removed: the workout’s note</p>
      ) : null}
      {draft.tainted ? (
        <p className={base.warn}>
          <WarnIcon />
          Suggested after reading client messages: check it
        </p>
      ) : null}
      {draft.clients.length === 1 ? <SoreNote key={draft.clients[0]!.id} client={draft.clients[0]!} messages={messages} today={today} /> : null}
      {removedLine(lost)}
      {groups.map((g, i) => {
        const name = doc.sections.find((s) => s.id === g.id)?.name;
        const removed = marks.removed.filter((r) => r.sectionId === g.id);
        const gid = g.rows[0]!.ex.id;
        const folded = draft.revised && removed.length === 0 && !g.rows.some((r) => marks.exercises[r.ex.id]) && !unfolded.includes(gid);
        if (folded) {
          return (
            <button key={gid} type="button" className={`${base.fine} ${styles.fold}`} aria-expanded={false} onClick={() => setUnfolded((x) => [...x, gid])}>
              {name ?? (groups.length > 1 ? 'Other exercises' : 'Exercises')} unchanged ({g.rows.length} {g.rows.length === 1 ? 'exercise' : 'exercises'})
            </button>
          );
        }
        return (
          <Fragment key={gid}>
            {name ? <p className={styles.sec2}>{name}</p> : null}
            <div>{g.rows.map(row)}</div>
            {removedLine(groups.findIndex((x) => x.id === g.id) === i ? removed : [])}
          </Fragment>
        );
      })}
      <div className={`${base.btns} ${styles.btns}`}>
        {draft.revised || isChanged(draft) ? (
          <button
            type="button"
            className={`${base.btn} ${base.sec}`}
            onClick={() => {
              setOpenId(null);
              onDraft({ ...draft, doc: draft.base, marks: noMarks(), revised: false });
            }}
          >
            Undo changes
          </button>
        ) : (
          <button type="button" className={`${base.btn} ${base.sec}`} onClick={onChange}>
            Change
          </button>
        )}
        <button type="button" className={`${base.btn} ${base.pri}`} onClick={onPickDay}>
          Pick a day
        </button>
      </div>
      {inert ? null : saved ? (
        <Link href={workoutLink(doc.id) ?? '/workouts'} className={base.link} onClick={onLeave}>
          Open the workout
          <ChevronIcon size={14} />
        </Link>
      ) : owner ? (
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
          Open in the builder
          <ChevronIcon size={14} />
        </Link>
      ) : null}
    </fieldset>
  );
}

type Day = ReturnType<typeof draftWeek>[number];
/** One week of days; a day with a `why` says it and can't be picked. */
export function DayGrid({ days, has, picked, why, onTap }: { days: Day[]; has: ReadonlySet<string>; picked: IsoDate | null; why: (d: Day) => string; onTap: (d: Day, why: string) => void }) {
  return (
    <div className={styles.days}>
      {days.map((d) => {
        const no = why(d);
        const dot = has.has(d.date);
        const sel = picked === d.date;
        return (
          <button
            key={d.date}
            type="button"
            className={`${styles.day} ${no ? styles.past : ''} ${dot ? styles.has : ''} ${sel ? styles.sel : ''}`}
            aria-disabled={no ? true : undefined}
            aria-pressed={sel}
            aria-label={`${d.weekday.slice(0, 3)} ${d.day}${dot ? ', has a workout' : ''}${no ? `, ${no.toLowerCase()}` : ''}`}
            title={no || undefined}
            onClick={() => onTap(d, no)}
          >
            {d.weekday.slice(0, 3)}
            <b>{d.day}</b>
            <u />
          </button>
        );
      })}
    </div>
  );
}

export function WorkoutDayCard({
  draft,
  live,
  inert,
  stale,
  today,
  planned,
  onBack,
  onNext,
}: {
  draft: SovaDraft;
  live: boolean;
  inert: boolean;
  stale: string;
  today: IsoDate;
  planned: WorkoutReads['planned'];
  onBack: () => void;
  onNext: (date: IsoDate | null) => void;
}) {
  const start = draft.day && draft.day >= today && !isGiven(draft, draft.day) ? draft.day : null;
  const [picked, setPicked] = useState<IsoDate | null>(start);
  const [week, setWeek] = useState(() => {
    for (let w = 0; start && w <= LAST_WEEK; w++) if (draftWeek(today, w).some((d) => d.date === start)) return w;
    return 0;
  });
  const [busyDays, setBusyDays] = useState<ReadonlySet<string>>(new Set());
  const [said, setSaid] = useState('');
  const days = draftWeek(today, week);
  const from = days[0]!.date;
  const ids = draft.clients.map((c) => c.id).join(',');

  useEffect(() => {
    let on = true;
    Promise.all(ids.split(',').map((id) => planned(id, from, addDays(from, 6))))
      .then((all) => on && setBusyDays((old) => new Set([...old, ...all.flat().map((w) => w.date)])))
      .catch(() => {}); // no dots: the Confirm card looks again
    return () => {
      on = false;
    };
  }, [ids, from, planned]);

  const who = whoWords(draft.clients);
  const one = draft.clients.length === 1;
  const anyGiven = isGiven(draft, null);
  const turn = (by: number) => {
    setWeek((w) => Math.min(LAST_WEEK, Math.max(0, w + by)));
    setSaid('');
  };
  return (
    <fieldset className={`${base.hero} ${styles.hero} ${live ? '' : styles.off}`} disabled={!live || inert} aria-label="Pick a day">
      {/* The week's Thursday names its month. */}
      <p className={base.lab}>Pick a day · {draftMonthName(days[3]!.date)}</p>
      <DayGrid
        days={days}
        has={busyDays}
        picked={picked}
        why={(d) => (d.past ? 'This day has passed' : isGiven(draft, d.date) ? 'Already assigned' : '')}
        onTap={(d, why) => {
          setSaid(why);
          if (!why) setPicked(d.date);
        }}
      />
      <p className={base.fine} role="status">
        {!live ? stale : said || `Dots are days ${one ? `${who} already has` : 'they already have'} a workout.`}
      </p>
      <div className={`${base.wrap} ${styles.chips}`}>
        <button type="button" className={`${base.pill} ${styles.chip}`} disabled={week === 0} onClick={() => turn(-1)}>
          ‹ Earlier
        </button>
        <button type="button" className={`${base.pill} ${styles.chip}`} disabled={week === LAST_WEEK} onClick={() => turn(1)}>
          Later ›
        </button>
        {anyGiven ? null : (
          <button type="button" className={`${base.pill} ${styles.chip}`} onClick={() => onNext(null)}>
            Any day
          </button>
        )}
      </div>
      <div className={`${base.btns} ${styles.btns}`}>
        <button type="button" className={`${base.btn} ${base.sec}`} onClick={onBack}>
          Back
        </button>
        <button type="button" className={`${base.btn} ${base.pri}`} disabled={!picked} onClick={() => picked && onNext(picked)}>
          Next
        </button>
      </div>
    </fieldset>
  );
}
