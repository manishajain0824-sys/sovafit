'use client';

import Link from 'next/link';
import { Fragment, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { ASSISTANT_LIMITS, assistantSwitchWords, localAnswerWords, localToday, offClientNamed, stripInvisible, type UnitsLike } from '@caltracker/shared';
import { sendFeedback } from '@/lib/sova/feedback';
import { limitLine, limitStop, quotaExpired, type SovaQuota, type SovaStop } from '@/lib/sova/limits';
import { askSova, emptyThread, type SovaAnswer, type SovaThread } from '@/lib/sova/loop';
import { proxyCaller, sovaStatus } from '@/lib/sova/proxy';
import { readyAnswer } from '@/lib/sova/ready';
import { supabaseReads } from '@/lib/sova/reads';
import { assignFrom, currentMeal, mealCardFor, mealToLose, typedMealStep, type MealCard } from '@/lib/sova/meal-cards';
import { supabaseMealReads } from '@/lib/sova/meal-reads';
import { sovaPieces } from '@/lib/sova/render';
import { messagesLink } from '@/lib/sova/routes';
import { peopleRows } from '@/lib/sova/skill-base';
import { cardFor, confirmCard, currentDraft, draftToLose, isGiven, typedStep, type WorkoutCard } from '@/lib/sova/workout-cards';
import { supabaseWorkoutReads } from '@/lib/sova/workout-reads';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { ConfirmCard } from './confirm-card';
import { Feedback, ReadyAnswer, type SendFeedback } from './ready-answer';
import { Chips, Piece, Row, Tiles, WhatICanDo } from './reply-blocks';
import { ChevronIcon, CloseIcon, EyeIcon, LockIcon, OffIcon, PlusIcon, UpIcon, WarnIcon } from './icons';
import { ChipButton, ChipRow } from './chat-bits';
import { MealTurn, type MealActions } from './meal-turn';
import { WorkoutTurn, type WorkoutActions } from './workout-turn';
import styles from './sova.module.css';

// Sova's drawer (drawing v3, screens 1 to 3: welcome, a conversation, the Confirm card). The chat lives in this page
// only: nothing is saved (saved chats come later with their own database change). Model text draws only headings,
// lists and bold (lib/sova/render.ts); links and client rows are drawn by our code from the read tools' results (lib/sova/routes.ts).

type New =
  | { kind: 'me'; text: string }
  /** `question`: what was asked, for thumbs and "Ask Sova instead"; `asked`: that was pressed. */
  | { kind: 'sova'; answer: SovaAnswer; question?: string; asked?: boolean }
  /** `read`: how many clients Sova read for it. */
  | { kind: 'workout'; card: WorkoutCard; read: number }
  | { kind: 'meal'; card: MealCard; read: number }
  | { kind: 'stop'; stop: SovaStop }
  /** The coach's own questions are used up and this one needs the AI (drawing free-v1, screen 8). */
  | { kind: 'used'; who: { name: string; href: string } | null };
type Item = New & { id: number };
type WorkoutItem = Extract<Item, { kind: 'workout' }>;
type MealItem = Extract<Item, { kind: 'meal' }>;
type SkillItem = WorkoutItem | MealItem;
const isWorkout = (it: Item): it is WorkoutItem => it.kind === 'workout';
const isMeal = (it: Item): it is MealItem => it.kind === 'meal';
const isSkill = (it: Item): it is SkillItem => isWorkout(it) || isMeal(it);
const isLeave = (it: Item) => isSkill(it) && it.card.kind === 'leave';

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
/** A day's limit (the coach's, the team's or everyone's), not the money stop. */
const dayLimit = (q: SovaQuota | null) => !!q?.reached && q.reached !== 'paused' && q.resetsAt !== null;

const isEmpty = (a: SovaAnswer) => a.texts.length === 0 && a.views.length === 0 && a.read.length === 0 && !a.card && !a.error;

/** The time when a question is asked or answered (only ever called from `ask`, never while drawing). */
const clock = () => Date.now();

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Cards that stay open while the coach asks something else; the others are questions, over once answered. */
const NEEDS_DRAFT: readonly string[] = ['draft', 'day', 'confirm', 'leave', 'cancelled', 'done', 'more', 'swap', 'check', 'short', 'start', 'low', 'end', 'ended'];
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
export function SovaAnswerView({
  answer,
  workspaceId,
  names,
  onLeave,
  onAsk,
  question,
  asked = false,
  send,
  onPick,
  onAskInstead,
}: {
  answer: SovaAnswer;
  workspaceId: string;
  names: ReadonlyMap<string, string>;
  onLeave?: () => void;
  onAsk?: (question: string) => void;
  /** With `send`: thumbs under the answer. */
  question?: string | undefined;
  asked?: boolean;
  send?: SendFeedback | undefined;
  onPick?: (clientId: string, name: string) => void;
  onAskInstead?: (() => void) | undefined;
}) {
  const leave = () => onLeave?.();
  const ask = (question: string) => onAsk?.(question);
  if (answer.ready) {
    return (
      <div className={styles.bot}>
        <Owl small />
        <div className={styles.say}>
          <ReadyAnswer answer={answer} asked={asked} send={send ?? noSend} onLeave={leave} onAsk={ask} onPick={(id, name) => onPick?.(id, name)} onAskInstead={onAskInstead} />
        </div>
      </div>
    );
  }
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
        {answer.notIncluded ? <p className={styles.muted}>{localAnswerWords.notIncluded(answer.notIncluded)}</p> : null}
        {answer.read.length > 0 ? (
          <p className={styles.read} title={readNames.join(', ')}>
            <EyeIcon />
            What Sova read: {plural(answer.read.length, 'client')}
            {answer.messages ? `, ${plural(answer.messages, 'message')}` : ''}
          </p>
        ) : null}
        <Chips labels={sovaChips(answer)} onAsk={ask} />
        {send && question && rateable(answer) ? <Feedback kind="ai" question={question} send={send} /> : null}
      </div>
    </div>
  );
}

const noSend: SendFeedback = () => Promise.resolve(false);

/** Thumbs go under an answer Sova gave, not under an error, a card to confirm or a client who turned off AI. */
const rateable = (a: SovaAnswer) => !a.error && !a.card && !a.views.some((v) => v.kind === 'off') && (a.texts.some((t) => t.trim()) || a.views.length > 0);

/** At the limit, these need the AI to write something: said with the drawing's words and a row to write it yourself. */
const DRAFTING = /^(draft|write|reply)\b/i;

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
  // The steps of the workout and the meal plan cards (workout-turn.tsx, meal-turn.tsx). Their taps change this list;
  // none of them counts as a question. Only the newest card of all takes taps.
  const workouts = items.filter(isWorkout);
  const cards = workouts.map((w) => w.card);
  const meals = items.filter(isMeal);
  const mealCards = meals.map((m) => m.card);
  const newest = items.filter(isSkill).at(-1);
  const today = localToday();
  const workoutReads = useMemo(() => supabaseWorkoutReads(supabase, workspaceId, today), [supabase, workspaceId, today]);
  const mealReads = useMemo(() => supabaseMealReads(supabase, workspaceId, workoutReads), [supabase, workspaceId, workoutReads]);
  const [sending, setSending] = useState(false);
  /** A tap on a meal card is reading what the next card needs: not a question. */
  const [looking, setLooking] = useState(false);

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
  // A day's limit stops AI questions only: the box stays open for ready answers (drawing free-v1, screen 8). Nothing can
  // be asked while Sova is paused.
  const blocked = stop !== null && !dayLimit(quota);
  // The coach's own limit, in a chat: said once at the top of the chat instead of above the box.
  const chatLine = stop && quota?.reached === 'coach_day' && items.length > 0 ? localAnswerWords.limit.left(quota.left, quota.limit) : null;
  const line = chatLine ? null : stop ? { text: stop.line, strong: true } : limitLine(quota, now);
  const send: SendFeedback = (f) => sendFeedback(supabase, workspaceId, f);

  useEffect(() => {
    body.current?.scrollTo({ top: body.current.scrollHeight });
  }, [items, busy]);

  const add = (...more: New[]) => setItems((xs) => [...xs, ...more.map((m) => ({ ...m, id: nextId.current++ }))]);
  const said = (me: string | null): New[] => (me ? [{ kind: 'me', text: me }] : []);
  const go = (me: string | null, card: WorkoutCard) => add(...said(me), { kind: 'workout', card, read: 0 });
  const goMeal = (me: string | null, card: MealCard) => add(...said(me), { kind: 'meal', card, read: 0 });
  /** "Discard this draft?" goes once the coach does something else. */
  const dropLeave = () => setItems((xs) => xs.filter((x) => !isLeave(x)));
  /** A tap whose next card needs the coach's own recipes or a client's plans: read here, without the model. */
  async function runMeal(me: string | null, next: () => Promise<MealCard>) {
    if (busy || looking) return;
    const mine = chat.current;
    add(...said(me));
    setLooking(true);
    const card = await next().catch(() => null);
    if (mine !== chat.current) return;
    setLooking(false);
    dropLeave();
    add(card ? { kind: 'meal', card, read: 0 } : { kind: 'sova', answer: { texts: [], views: [], read: [], card: null, error: 'Couldn’t read your recipes or clients. Nothing changed. Try that again.' } });
  }

  /**
   * `shown`: the coach's words in the chat, when they differ from the question. `ai`: straight to the AI ("Ask Sova
   * instead"), `quiet`: without repeating the question. `pick`: a client id tapped in "Which one?".
   */
  async function ask(raw: string, shown?: string, opts: { ai?: boolean; quiet?: boolean; pick?: string } = {}) {
    const question = stripInvisible(raw).trim().slice(0, ASSISTANT_LIMITS.maxQuestionChars);
    if (!question || busy || sending || looking) return;
    const open = cards.filter((c) => c.kind !== 'leave');
    const active = items.filter((x) => isSkill(x) && !isLeave(x)).at(-1)?.kind;
    const mealDraft = currentMeal(mealCards);
    // "Thursday", "looks good" or "cancel" about the open draft needs no model.
    const mealStep = !opts.ai && !opts.pick && active === 'meal' ? typedMealStep(question, mealCards.filter((c) => c.kind !== 'leave').at(-1)) : null;
    if (mealStep === 'cancel' || (mealStep === 'assign' && mealDraft)) {
      setDraft('');
      dropLeave();
    }
    if (mealStep === 'cancel') return goMeal(question, { kind: 'cancelled', draft: mealCards.filter((c) => c.kind !== 'leave').at(-1)?.kind === 'end' ? null : mealDraft });
    if (mealStep === 'assign' && mealDraft) return void runMeal(question, () => assignFrom(mealDraft, mealReads, today, () => crypto.randomUUID()));
    const step = !opts.ai && !opts.pick && active === 'workout' ? typedStep(question, open.at(-1), today) : null;
    const sovaDraft = currentDraft(open);
    const local = step !== null && sovaDraft !== null;
    const stopped = limitStop(quota, clock());
    if (!local && stopped && (opts.ai || !dayLimit(quota))) return;
    const mine = chat.current;
    setDraft('');
    dropLeave();
    if (step && sovaDraft) {
      if (step.to === 'cancel') return go(question, { kind: 'cancelled', draft: sovaDraft });
      if (step.to === 'day' || isGiven(sovaDraft, step.date)) return go(question, { kind: 'day', draft: sovaDraft });
      return go(question, confirmCard(sovaDraft, step.date, () => crypto.randomUUID()));
    }
    asked.current++;
    if (!opts.quiet) add({ kind: 'me', text: shown ?? question });
    setBusy(true);
    const reads = supabaseReads(supabase, workspaceId, today);
    if (!opts.ai) {
      // A ready answer: no AI, not counted, and it works after the day's limit (plan sova-cost.md 1b-1f).
      const ready = await readyAnswer({ thread, question, today, reads, ...(opts.pick ? { pick: opts.pick } : {}) }).catch(() => null);
      if (mine !== chat.current) return;
      const at = clock();
      const limit = limitStop(quota, at);
      if (ready) {
        setThread(ready.thread);
        add({ kind: 'sova', answer: ready.answer, question });
      } else if (opts.pick) {
        add({ kind: 'sova', answer: { texts: [], views: [], read: [], card: null, error: 'Sova can’t answer right now. Try again in a minute.' } });
      } else if (limit) {
        const who = quota?.reached === 'coach_day' && DRAFTING.test(question) ? offClientNamed(question, [...names].map(([id, name]) => ({ id, name })), []) : null;
        const href = who && messagesLink(who.id);
        add(quota?.reached === 'coach_day' && DRAFTING.test(question) ? { kind: 'used', who: who && href ? { name: who.name, href } : null } : { kind: 'stop', stop: limit });
      }
      if (ready || opts.pick || limit) {
        setBusy(false);
        return;
      }
    }
    const out = await askSova({ thread, question, today, proxy: proxyCaller(supabase), reads, workout: { reads: workoutReads, units, draft: sovaDraft }, meal: { reads: mealReads, draft: mealDraft }, active: active === 'workout' || active === 'meal' ? active : null }).catch(() => ({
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
    const after = limitStop(out.quota ?? null, at);
    if (answer.workout) add({ kind: 'workout', card: cardFor(answer.workout), read: answer.read.length });
    else if (answer.meal) add({ kind: 'meal', card: mealCardFor(answer.meal, today), read: answer.read.length });
    else if (!after || !isEmpty(answer)) add({ kind: 'sova', answer, question });
    if (after) add({ kind: 'stop', stop: after });
    setBusy(false);
  }

  /** "Ask Sova instead": the same question, to the AI; the ready answer stays and says so. */
  function askInstead(item: Extract<Item, { kind: 'sova' }>) {
    if (busy || sending || !item.question) return;
    setItems((xs) => xs.map((x) => (x.id === item.id ? { ...item, asked: true } : x)));
    void ask(item.question, undefined, { ai: true, quiet: true });
  }

  function newChat() {
    chat.current++;
    setItems([]);
    setThread(emptyThread());
    setBusy(false);
    setLooking(false);
    setDraft('');
    input.current?.focus();
  }

  /** What closing would lose, the newest first: at most one workout and one meal plan. */
  const lostWorkout = draftToLose(cards);
  const lostMeal = mealToLose(mealCards);
  const askDiscard = (kind: SkillItem['kind'], via: 'close' | 'new') => {
    if (kind === 'meal' && lostMeal) goMeal(null, { kind: 'leave', draft: lostMeal, via });
    else if (kind === 'workout' && lostWorkout) go(null, { kind: 'leave', draft: lostWorkout, via });
    else return false;
    return true;
  };
  const otherKind = (kind: SkillItem['kind']) => (kind === 'meal' ? 'workout' : 'meal');
  function leaveNow(via: 'close' | 'new') {
    newChat();
    if (via === 'close') onClose();
  }
  /** Closing or a new chat with an unsaved draft open asks first. While it is being saved, × only hides the chat. */
  function leaveChat(via: 'close' | 'new') {
    if (sending) return via === 'close' ? onClose() : undefined;
    if (newest?.card.kind === 'leave') return dropLeave();
    const kind = newest?.kind ?? 'workout';
    if (askDiscard(kind, via) || askDiscard(otherKind(kind), via)) return;
    if (via === 'close') onClose();
    else newChat();
  }
  /** "Discard" on one draft; an unsaved one of the other kind is asked about next. */
  function discard(item: SkillItem, via: 'close' | 'new') {
    if (!(item.kind === 'meal' ? lostWorkout : lostMeal)) return leaveNow(via);
    dropLeave();
    if (item.kind === 'meal' && lostMeal) goMeal(null, { kind: 'cancelled', draft: lostMeal });
    else if (lostWorkout) go(null, { kind: 'cancelled', draft: lostWorkout });
    askDiscard(otherKind(item.kind), via);
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && leaveChat('close');
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const fill = (text: string) => {
    if (text) setDraft(text);
    input.current?.focus();
  };
  const clients = async () => peopleRows(await supabaseReads(supabase, workspaceId, today).clients().catch(() => []), workoutReads, today);
  /** Takes a card and the coach's words above it away again, when the card before it can take over. */
  const undo = (item: SkillItem, to: readonly string[]): boolean => {
    const i = items.findIndex((x) => x.id === item.id);
    const before = items[i - 2];
    if (items[i - 1]?.kind !== 'me' || !before || before.kind !== item.kind || !to.includes(before.card.kind)) return false;
    setItems((xs) => xs.filter((x) => x.id !== item.id && x.id !== items[i - 1]!.id));
    return true;
  };
  const shared = (item: SkillItem) => ({ fill, clients, sending: setSending, leave: onClose, discard: (via: 'close' | 'new') => discard(item, via) });
  const actionsFor = (item: WorkoutItem): WorkoutActions => ({
    ...shared(item),
    go,
    update: (card) => setItems((xs) => xs.map((x) => (x.id === item.id ? { ...item, card } : x))),
    back: () => {
      if (item.card.kind === 'leave') dropLeave();
      else if (!undo(item, ['draft', 'done', 'more']) && 'draft' in item.card && item.card.draft) go('Back', cardFor({ kind: 'draft', draft: item.card.draft }));
    },
    ask: (question, shown) => void ask(question, shown),
  });
  const mealActionsFor = (item: MealItem): MealActions => ({
    ...shared(item),
    go: goMeal,
    run: (me, next) => void runMeal(me, next),
    update: (card) => setItems((xs) => xs.map((x) => (x.id === item.id ? { ...item, card } : x))),
    back: () => {
      if (item.card.kind === 'leave') dropLeave();
      else if (!undo(item, ['draft', 'done', 'more']) && 'draft' in item.card && item.card.draft) goMeal('Back', mealCardFor({ kind: 'draft', draft: item.card.draft }, today));
    },
  });
  const isLive = (it: SkillItem) => it === newest && (NEEDS_DRAFT.includes(it.card.kind) || it === items.at(-1));
  /** An unsaved draft the chat moved on from: its last card offers the way back to it. */
  const wayBack = (it: SkillItem): (() => void) | null => {
    const last = it.kind === 'workout' ? workouts.at(-1) : meals.at(-1);
    if (it !== last || (it === newest && it.card.kind !== 'ended' && it.card.kind !== 'cancelled')) return null;
    if (it.kind === 'workout') return lostWorkout ? () => go('Show the draft again', cardFor({ kind: 'draft', draft: lostWorkout })) : null;
    return lostMeal ? () => goMeal('Show the draft again', mealCardFor({ kind: 'draft', draft: { ...lostMeal, revised: false } }, today)) : null;
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void ask(draft);
  };

  const before = items.at(-2);
  const answering = busy && !!before && isSkill(before) && before.card.kind === 'ask' ? before.kind : null;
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
          {chatLine ? <p className={styles.read}>{chatLine}</p> : null}
          {items.map((it) =>
            it.kind === 'me' ? (
              <div key={it.id} className={styles.me}>
                {it.text}
              </div>
            ) : isSkill(it) ? (
              <div key={it.id} className={styles.bot}>
                <Owl small />
                <div className={styles.say}>
                  {it.kind === 'workout' ? (
                    <WorkoutTurn
                      card={it.card}
                      next={cards[workouts.indexOf(it) + 1]}
                      live={isLive(it)}
                      busy={busy || looking}
                      today={today}
                      units={units}
                      workspaceId={workspaceId}
                      planned={workoutReads.planned}
                      actions={actionsFor(it)}
                    />
                  ) : (
                    <MealTurn card={it.card} next={mealCards[meals.indexOf(it) + 1]} live={isLive(it)} busy={busy || looking} today={today} workspaceId={workspaceId} reads={mealReads} actions={mealActionsFor(it)} />
                  )}
                  {wayBack(it) ? (
                    <ChipRow>
                      <ChipButton label="Show the draft again" onClick={() => !busy && !looking && !sending && wayBack(it)?.()} />
                    </ChipRow>
                  ) : null}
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
            ) : it.kind === 'used' ? (
              <div key={it.id} className={styles.bot}>
                <Owl small />
                <div className={styles.say}>
                  <p>{localAnswerWords.limit.used}</p>
                  {it.who ? <Row href={it.who.href} title={it.who.name} sub={localAnswerWords.limit.writeYourself} onClick={onClose} /> : null}
                </div>
              </div>
            ) : (
              <SovaAnswerView
                key={it.id}
                answer={it.answer}
                workspaceId={workspaceId}
                names={names}
                onLeave={onClose}
                onAsk={(q) => void ask(q)}
                question={it.question}
                asked={it.asked ?? false}
                send={send}
                onPick={(id, name) => void ask(name, undefined, { pick: id })}
                onAskInstead={stop || !it.question ? undefined : () => askInstead(it)}
              />
            ),
          )}
          {busy || looking ? (
            <div className={styles.bot}>
              <Owl small />
              <p className={`${styles.say} ${styles.thinking}`}>{looking ? 'One moment…' : answering === 'meal' ? 'Got it. Building it from your recipes and the food database…' : answering ? 'Got it. Writing a draft…' : 'Sova is thinking…'}</p>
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
        <div className={`${styles.in} ${blocked ? styles.inOff : ''}`}>
          <input
            ref={input}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={blocked && stop ? stop.placeholder : 'Ask Sova…'}
            aria-label="Ask Sova"
            aria-describedby={line ? lineId : undefined}
            aria-disabled={blocked ? true : undefined}
            readOnly={blocked}
            maxLength={ASSISTANT_LIMITS.maxQuestionChars}
            autoComplete="off"
          />
          <button type="submit" className={styles.go} aria-label="Send question" disabled={busy || sending || looking || blocked || draft.trim() === ''}>
            <UpIcon />
          </button>
        </div>
        <p className={styles.fine}>Sova is AI and can be wrong. Nothing changes until you press Confirm.</p>
      </form>
    </div>
  );
}
