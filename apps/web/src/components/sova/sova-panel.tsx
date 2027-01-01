'use client';

import Link from 'next/link';
import { Fragment, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { ASSISTANT_LIMITS, assistantSwitchWords, localToday, stripInvisible, type UnitsLike } from '@caltracker/shared';
import { limitLine, limitStop, quotaExpired, type SovaQuota, type SovaStop } from '@/lib/sova/limits';
import { askSova, emptyThread, type SovaAnswer, type SovaThread } from '@/lib/sova/loop';
import { proxyCaller, sovaStatus } from '@/lib/sova/proxy';
import { supabaseReads } from '@/lib/sova/reads';
import { sovaPieces } from '@/lib/sova/render';
import { peopleRows } from '@/lib/sova/workout';
import { cardFor, confirmCard, currentDraft, draftToLose, isGiven, typedStep, type WorkoutCard } from '@/lib/sova/workout-cards';
import { supabaseWorkoutReads } from '@/lib/sova/workout-reads';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { ConfirmCard } from './confirm-card';
import { Chips, Piece, Row, Tiles, WhatICanDo } from './reply-blocks';
import { ChevronIcon, CloseIcon, EyeIcon, LockIcon, OffIcon, PlusIcon, UpIcon, WarnIcon } from './icons';
import { WorkoutTurn, type WorkoutActions } from './workout-turn';
import styles from './sova.module.css';

// Sova's drawer (drawing v3, screens 1 to 3: welcome, a conversation, the Confirm card). The chat lives in this page
// only: nothing is saved (saved chats come later with their own database change). Model text draws only headings,
// lists and bold (lib/sova/render.ts); links and client rows are drawn by our code from the read tools' results (lib/sova/routes.ts).

type NewItem =
  | { kind: 'me'; text: string }
  | { kind: 'sova'; answer: SovaAnswer }
  | { kind: 'workout'; card: WorkoutCard; read: number }
  | { kind: 'stop'; stop: SovaStop };
type Item = NewItem & { id: number };
type WorkoutItem = Extract<Item, { kind: 'workout' }>;
const isWorkout = (it: Item): it is WorkoutItem => it.kind === 'workout';

export const SOVA_OWL_SMALL = '/sova/sova-96.png';
export const SOVA_OWL_LARGE = '/sova/sova-320.png';

function Owl({ small = false }: { small?: boolean }) {
  return (
    <span className={`${styles.av} ${small ? styles.avSmall : ''}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a small static picture; next/image needs the Next server */}
      <img src={SOVA_OWL_SMALL} alt="" width={small ? 25 : 34} height={small ? 25 : 34} />
    </span>
  );
}

/** What Sova says in the chat when a daily limit is reached (drawing limits-v1, screens 3 to 5). */
export function SovaStopView({ stop }: { stop: SovaStop }) {
  return (
    <div className={styles.bot}>
      <Owl small />
      <div className={styles.say}>
        <p>
          <b>{stop.lead}</b> {stop.rest}
        </p>
        {stop.more ? <p>{stop.more}</p> : null}
      </div>
    </div>
  );
}

/** Nothing to draw: the question was refused before Sova said or found anything. */
const isEmpty = (a: SovaAnswer) => a.texts.length === 0 && a.views.length === 0 && a.read.length === 0 && !a.card && !a.error;

/** The time when a question is asked or answered (only ever called from `ask`, never while drawing). */
const clock = () => Date.now();

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Cards that stay open while the coach asks something else; the others are questions, over once answered. */
const NEEDS_DRAFT: readonly string[] = ['draft', 'day', 'confirm', 'leave', 'cancelled', 'done', 'more'];
const MAX_CHIPS = 3;
const NAME_CHARS = 30;

/** The next steps offered under an answer, made from its tool results only (never from model text). */
export function sovaChips(answer: SovaAnswer): string[] {
  if (answer.card) return [];
  const chips = answer.views.flatMap((v) => {
    if (v.kind === 'week') return ['Draft the check-in'];
    const first = v.kind === 'clients' ? v.rows[0]?.name.split(' ')[0]?.slice(0, NAME_CHARS) : undefined;
    return first ? [`Draft a message to ${first}`] : [];
  });
  return [...new Set(chips)].slice(0, MAX_CHIPS);
}

/**
 * One answer: the model's first lines, then the number tiles, the rest of its words, the rows, links and card our code
 * draws, what Sova read, and the next-step chips.
 */
export function SovaAnswerView({ answer, workspaceId, names, onLeave, onAsk }: { answer: SovaAnswer; workspaceId: string; names: ReadonlyMap<string, string>; onLeave?: () => void; onAsk?: (question: string) => void }) {
  const leave = () => onLeave?.();
  const ask = (question: string) => onAsk?.(question);
  const off = answer.views.find((v) => v.kind === 'off');
  const readNames = answer.read.map((id) => names.get(id)).filter((n): n is string => !!n);
  const [lead, ...rest] = answer.texts.flatMap((t) => sovaPieces(t));
  // With a card, the card is the next step: page and client links would only compete with it.
  const views = answer.views.filter((v) => !answer.card || (v.kind !== 'link' && v.kind !== 'week'));
  return (
    <div className={styles.bot}>
      <Owl small />
      <div className={styles.say}>
        {lead ? <Piece piece={lead} /> : null}
        {views.map((v, i) => (v.kind === 'week' ? <Tiles key={i} tiles={v.tiles} /> : null))}
        {rest.map((p, i) => (
          <Piece key={i} piece={p} />
        ))}
        {views.map((v, i) => {
          switch (v.kind) {
            case 'clients':
              return (
                <Fragment key={i}>
                  <h3 className={styles.head}>Needs attention</h3>
                  {v.rows.map((r) => (
                    <Row key={r.clientId} href={r.href} title={r.name} sub={r.line} person={r.name} onClick={leave} />
                  ))}
                </Fragment>
              );
            case 'week':
              return <Row key={i} href={v.href} title={v.name} sub="Open client" person={v.name} onClick={leave} />;
            case 'link':
              return <Row key={i} href={v.href} title={v.title} sub={v.sub} person={v.person ? v.title : undefined} onClick={leave} />;
            case 'can':
              return <WhatICanDo key={i} onAsk={ask} />;
            case 'off':
              return (
                <Fragment key={i}>
                  <div className={`card-nested ${styles.off}`}>
                    <span className={styles.offIcon}>
                      <OffIcon size={16} />
                    </span>
                    <span>{assistantSwitchWords.answer(v.firstName)}</span>
                  </div>
                  {v.href ? (
                    <Link href={v.href} className={styles.link} onClick={leave}>
                      Open {v.firstName}’s messages
                      <ChevronIcon size={14} />
                    </Link>
                  ) : null}
                </Fragment>
              );
          }
        })}
        {answer.card ? <ConfirmCard card={answer.card} workspaceId={workspaceId} /> : null}
        {answer.error ? <p className={styles.error}>{answer.error}</p> : null}
        {off ? (
          <p className={styles.read}>
            <LockIcon />
            {assistantSwitchWords.answerRead(off.firstName)}
          </p>
        ) : null}
        {answer.read.length > 0 ? (
          <p className={styles.read} title={readNames.join(', ')}>
            <EyeIcon />
            What Sova read: {plural(answer.read.length, 'client')}
            {answer.messages ? `, ${plural(answer.messages, 'message')}` : ''}
          </p>
        ) : null}
        <Chips labels={sovaChips(answer)} onAsk={ask} />
      </div>
    </div>
  );
}

export function SovaPanel({ open, workspaceId, units, initialQuota = null, onClose }: { open: boolean; workspaceId: string; units: UnitsLike; initialQuota?: SovaQuota | null; onClose: () => void }) {
  const [items, setItems] = useState<Item[]>([]);
  const [thread, setThread] = useState<SovaThread>(emptyThread);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState('');
  const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map());
  const [quota, setQuota] = useState<SovaQuota | null>(initialQuota);
  const [now, setNow] = useState(() => Date.now());
  const asked = useRef(0);
  const lineId = useId();
  const nextId = useRef(1);
  const chat = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const supabase = useMemo(() => createBrowserSupabase(), []);
  // The workout card's steps (workout-turn.tsx). Its taps change this list; none of them counts as a question.
  const workouts = items.filter(isWorkout);
  const cards = workouts.map((w) => w.card);
  const today = localToday();
  const workoutReads = useMemo(() => supabaseWorkoutReads(supabase, workspaceId, today), [supabase, workspaceId, today]);
  const [sending, setSending] = useState(false);

  // Client names for the suggestions and for "What Sova read". Read with the coach's token, in the Sova workspace.
  useEffect(() => {
    if (!open) return;
    let live = true;
    supabaseReads(supabase, workspaceId, localToday())
      .clients()
      .then((list) => live && setNames(new Map(list.map((c) => [c.id, c.name]))))
      .catch(() => {});
    input.current?.focus();
    return () => {
      live = false;
    };
  }, [open, supabase, workspaceId]);

  // The clock behind "in 5 h", and the moment the box comes back.
  useEffect(() => {
    if (!open) return;
    const tick = () => setNow(Date.now());
    tick();
    const t = setInterval(tick, 30_000);
    return () => clearInterval(t);
  }, [open]);

  // The count is asked afresh when the drawer opens and when the day resets; while Sova is paused, every 10 minutes
  // (nothing says when that ends). An answer given meanwhile is newer.
  const expired = quotaExpired(quota, now);
  const paused = quota?.reached === 'paused';
  const [recheck, setRecheck] = useState(0);
  useEffect(() => {
    if (!open || !paused) return;
    const t = setInterval(() => setRecheck((n) => n + 1), 600_000);
    return () => clearInterval(t);
  }, [open, paused]);
  useEffect(() => {
    if (!open) return;
    let live = true;
    const before = asked.current;
    void sovaStatus(supabase, workspaceId).then((s) => {
      if (live && before === asked.current && s.on && s.quota) setQuota(s.quota);
    });
    return () => {
      live = false;
    };
  }, [open, expired, recheck, supabase, workspaceId]);

  const stop = limitStop(quota, now);
  const line = stop ? { text: stop.line, strong: true } : limitLine(quota, now);

  useEffect(() => {
    body.current?.scrollTo({ top: body.current.scrollHeight });
  }, [items, busy]);

  const add = (...more: NewItem[]) =>
    setItems((xs) => [...xs, ...more.map((m) => ({ ...m, id: nextId.current++ }))]);
  const go = (me: string | null, card: WorkoutCard) => add(...(me ? [{ kind: 'me' as const, text: me }] : []), { kind: 'workout', card, read: 0 });
  /** "Discard this draft?" goes once the coach does something else. */
  const dropLeave = () => setItems((xs) => xs.filter((x) => !(isWorkout(x) && x.card.kind === 'leave')));

  /** `shown`: the coach's words in the chat, when they differ from the question. */
  async function ask(raw: string, shown?: string) {
    const question = stripInvisible(raw).trim().slice(0, ASSISTANT_LIMITS.maxQuestionChars);
    if (!question || busy || sending) return;
    const open = cards.filter((c) => c.kind !== 'leave');
    // "Thursday", "looks good" or "cancel" about the open draft needs no model.
    const step = typedStep(question, open.at(-1), today);
    const sovaDraft = currentDraft(open);
    const local = step !== null && sovaDraft !== null;
    if (!local && limitStop(quota, clock())) return;
    const mine = chat.current;
    setDraft('');
    dropLeave();
    if (step && sovaDraft) {
      if (step.to === 'cancel') return go(question, { kind: 'cancelled', draft: sovaDraft });
      if (step.to === 'day' || isGiven(sovaDraft, step.date)) return go(question, { kind: 'day', draft: sovaDraft });
      return go(question, confirmCard(sovaDraft, step.date, () => crypto.randomUUID()));
    }
    asked.current++;
    add({ kind: 'me', text: shown ?? question });
    setBusy(true);
    const out = await askSova({ thread, question, today, proxy: proxyCaller(supabase), reads: supabaseReads(supabase, workspaceId, today), workout: { reads: workoutReads, units, draft: sovaDraft } }).catch(() => ({
      thread,
      quota: undefined,
      answer: { texts: [], views: [], read: [], card: null, error: 'Sova can’t answer right now. Try again in a minute.' } satisfies SovaAnswer,
    }));
    const at = clock();
    if (out.quota) {
      setQuota(out.quota);
      setNow(at);
    }
    if (mine !== chat.current) return; // a new chat was started meanwhile
    setThread(out.thread);
    dropLeave();
    const answer: SovaAnswer = out.answer;
    const stopped = limitStop(out.quota ?? null, at);
    if (answer.workout) add({ kind: 'workout', card: cardFor(answer.workout), read: answer.read.length });
    else if (!stopped || !isEmpty(answer)) add({ kind: 'sova', answer });
    if (stopped) add({ kind: 'stop', stop: stopped });
    setBusy(false);
  }

  function newChat() {
    chat.current++;
    setItems([]);
    setThread(emptyThread());
    setBusy(false);
    setDraft('');
    input.current?.focus();
  }

  /** Closing or a new chat with an unsaved workout open asks first. While it is being saved, × only hides the chat. */
  function leaveChat(via: 'close' | 'new') {
    if (sending) return via === 'close' ? onClose() : undefined;
    if (cards.at(-1)?.kind === 'leave') return dropLeave();
    const lost = draftToLose(cards);
    if (lost) return go(null, { kind: 'leave', draft: lost, via });
    if (via === 'close') onClose();
    else newChat();
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && leaveChat('close');
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const actionsFor = (item: WorkoutItem): WorkoutActions => ({
    go,
    update: (card) => setItems((xs) => xs.map((x) => (x.id === item.id ? { ...item, card } : x))),
    back: () => {
      const i = items.findIndex((x) => x.id === item.id);
      const before = items[i - 2];
      if (item.card.kind === 'leave') dropLeave();
      else if (items[i - 1]?.kind === 'me' && before && isWorkout(before) && ['draft', 'done', 'more'].includes(before.card.kind)) setItems((xs) => xs.filter((x) => x.id !== item.id && x.id !== items[i - 1]!.id));
      else if ('draft' in item.card && item.card.draft) go('Back', cardFor({ kind: 'draft', draft: item.card.draft }));
    },
    fill: (text) => {
      if (text) setDraft(text);
      input.current?.focus();
    },
    ask: (question, shown) => void ask(question, shown),
    sending: setSending,
    discard: (via) => {
      newChat();
      if (via === 'close') onClose();
    },
    leave: onClose,
    clients: async () => peopleRows(await supabaseReads(supabase, workspaceId, today).clients().catch(() => []), workoutReads, today),
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void ask(draft);
  };

  const before = items.at(-2);
  const answering = busy && !!before && isWorkout(before) && before.card.kind === 'ask';
  const first = (i: number) => [...names.values()][i]?.split(' ')[0];
  const a = first(0);
  const b = first(1) ?? a;
  const chips = ['Who needs me today?', a ? `Summarise ${a}’s week` : 'Summarise a client’s week', b ? `Draft a reply to ${b}` : 'Draft a reply to a client', 'Turn my notes into a workout'];

  return (
    <div className={styles.drawer} role="dialog" aria-label="Sova" hidden={!open}>
      <div className={styles.top}>
        <Owl />
        <h2 className={styles.title}>
          Sova <span className={styles.ai}>AI</span>
        </h2>
        <button type="button" className={styles.ib} aria-label="New chat" onClick={() => leaveChat('new')}>
          <PlusIcon />
        </button>
        <button type="button" className={styles.ib} aria-label="Close Sova" onClick={() => leaveChat('close')}>
          <CloseIcon />
        </button>
      </div>
      {items.length === 0 ? (
        <div className={`${styles.body} ${styles.wel}`}>
          <span className={styles.halo}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a static picture; next/image needs the Next server */}
            <img src={SOVA_OWL_LARGE} alt="" width={150} height={150} />
          </span>
          <h2>Hi, I’m Sova</h2>
          <p>Ask about your clients, find a page, or have me draft a plan.</p>
          <div className={styles.chips}>
            {chips.map((c) => (
              <button key={c} type="button" className={`${styles.row} ${styles.chip}`} disabled={stop !== null} onClick={() => void ask(c)}>
                {c}
              </button>
            ))}
          </div>
          {stop ? <p className={styles.chipsOff}>{stop.chips}</p> : null}
        </div>
      ) : (
        <div className={`${styles.body} ${styles.talk}`} ref={body} aria-live="polite">
          {items.map((it) =>
            it.kind === 'me' ? (
              <div key={it.id} className={styles.me}>
                {it.text}
              </div>
            ) : it.kind === 'workout' ? (
              <div key={it.id} className={styles.bot}>
                <Owl small />
                <div className={styles.say}>
                  <WorkoutTurn
                    card={it.card}
                    next={cards[workouts.indexOf(it) + 1]}
                    live={it === workouts.at(-1) && (NEEDS_DRAFT.includes(it.card.kind) || it === items.at(-1))}
                    busy={busy}
                    today={today}
                    units={units}
                    workspaceId={workspaceId}
                    planned={workoutReads.planned}
                    actions={actionsFor(it)}
                  />
                  {it.read > 0 ? (
                    <p className={styles.read}>
                      <EyeIcon />
                      What Sova read: {plural(it.read, 'client')}
                    </p>
                  ) : null}
                </div>
              </div>
            ) : it.kind === 'stop' ? (
              <SovaStopView key={it.id} stop={it.stop} />
            ) : (
              <SovaAnswerView key={it.id} answer={it.answer} workspaceId={workspaceId} names={names} onLeave={onClose} onAsk={(q) => void ask(q)} />
            ),
          )}
          {busy ? (
            <div className={styles.bot}>
              <Owl small />
              <p className={`${styles.say} ${styles.thinking}`}>{answering ? 'Got it. Writing a draft…' : 'Sova is thinking…'}</p>
            </div>
          ) : null}
        </div>
      )}
      <form className={styles.foot} onSubmit={onSubmit}>
        {line ? (
          <p id={lineId} className={`${styles.left} ${line.strong ? styles.low : ''}`}>
            {line.strong ? <WarnIcon /> : null}
            <span>{line.text}</span>
          </p>
        ) : null}
        {/* At a limit the box is read-only, not disabled: it keeps focus, and the reason above is read out with it. */}
        <div className={`${styles.in} ${stop ? styles.inOff : ''}`}>
          <input
            ref={input}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={stop ? stop.placeholder : 'Ask Sova…'}
            aria-label="Ask Sova"
            aria-describedby={line ? lineId : undefined}
            aria-disabled={stop ? true : undefined}
            readOnly={stop !== null}
            maxLength={ASSISTANT_LIMITS.maxQuestionChars}
            autoComplete="off"
          />
          <button type="submit" className={styles.go} aria-label="Send question" disabled={busy || sending || stop !== null || draft.trim() === ''}>
            <UpIcon />
          </button>
        </div>
        <p className={styles.fine}>Sova is AI and can be wrong. Nothing changes until you press Confirm.</p>
      </form>
    </div>
  );
}
