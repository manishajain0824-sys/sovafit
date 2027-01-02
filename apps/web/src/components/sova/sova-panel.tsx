'use client';

import Link from 'next/link';
import { Fragment, useEffect, useId, useMemo, useRef, useState, type ClipboardEvent, type FormEvent } from 'react';
import { ASSISTANT_LIMITS, assistantSwitchWords, localAnswerWords, localToday, looksLikeNotes, noteLines, offClientNamed, stripInvisible, type UnitsLike } from '@caltracker/shared';
import { mayShare, sendFeedback } from '@/lib/sova/feedback';
import { limitLine, limitStop, quotaExpired, type SovaQuota, type SovaStop } from '@/lib/sova/limits';
import { openChat, type OpenedChat } from '@/lib/sova/history';
import { askSova, emptyThread, type SovaAnswer, type SovaThread } from '@/lib/sova/loop';
import { proxyCaller, sovaStatus } from '@/lib/sova/proxy';
import { readyAnswer } from '@/lib/sova/ready';
import { supabaseReads } from '@/lib/sova/reads';
import { asSovaDraft, askForLines, fromSovaDraft, namesAnother, nextPaste, openPaste, pastedWords, pasteToLose, typedPasteStep, withDays, type Paste, type PasteCard } from '@/lib/sova/paste';
import { assignFrom, currentMeal, mealCardFor, mealToLose, typedMealStep, type MealCard } from '@/lib/sova/meal-cards';
import { supabaseMealReads } from '@/lib/sova/meal-reads';
import { sovaPieces } from '@/lib/sova/render';
import { messagesLink } from '@/lib/sova/routes';
import { reopenedThread, type CardOutcome, type SovaItem, type SovaItemBody } from '@/lib/sova/saved-chat';
import { openSettings, typedSettingsCancel, type SettingsChatCard } from '@/lib/sova/settings-cards';
import { supabaseSettingsReads } from '@/lib/sova/settings-reads';
import { firstName, peopleRows } from '@/lib/sova/skill-base';
import { cardFor, confirmCard, currentDraft, draftToLose, isGiven, typedStep, type WorkoutCard } from '@/lib/sova/workout-cards';
import { supabaseWorkoutReads } from '@/lib/sova/workout-reads';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { ConfirmCard } from './confirm-card';
import { Feedback, ReadyAnswer, type SendFeedback } from './ready-answer';
import { Chips, Piece, Row, Tiles, WhatICanDo } from './reply-blocks';
import { ChevronIcon, CloseIcon, EyeIcon, HistoryIcon, LockIcon, OffIcon, PlusIcon, UpIcon, WarnIcon } from './icons';
import { ChipButton, ChipRow } from './chat-bits';
import { MealTurn, type MealActions } from './meal-turn';
import { NotesBox, NotesBubble, overNotes, overQuestion, TooLong } from './notes-box';
import { NOTES_CHIP, PasteTurn, type PasteActions } from './paste-turn';
import { OwlState, SavedChats, SavedTalk } from './saved-chats';
import { SettingsTurn, type SettingsActions } from './settings-turn';
import { useSavedChat, type SaveTrouble } from './use-saved-chat';
import { WorkoutTurn, type WorkoutActions } from './workout-turn';
import styles from './sova.module.css';
import history from './history.module.css';

// Sova's drawer (drawing v3, screens 1 to 3: welcome, a conversation, the Confirm card). The chat is saved as it goes, for
// this coach only (use-saved-chat.ts), and opened again from the list (saved-chats.tsx). Model text draws only headings,
// lists and bold (lib/sova/render.ts); links and client rows are drawn by our code from the read tools' results (lib/sova/routes.ts).

type New = SovaItemBody;
type Item = SovaItem;
type WorkoutItem = Extract<Item, { kind: 'workout' }>;
type MealItem = Extract<Item, { kind: 'meal' }>;
type SettingsItem = Extract<Item, { kind: 'settings' }>;
type PasteItem = Extract<Item, { kind: 'paste' }>;
type SkillItem = WorkoutItem | MealItem | SettingsItem | PasteItem;
/** The ones with a draft to lose. */
type DraftItem = WorkoutItem | MealItem | PasteItem;
const isWorkout = (it: Item): it is WorkoutItem => it.kind === 'workout';
const isMeal = (it: Item): it is MealItem => it.kind === 'meal';
const isSettings = (it: Item): it is SettingsItem => it.kind === 'settings';
const isPaste = (it: Item): it is PasteItem => it.kind === 'paste';
const isSkill = (it: Item): it is SkillItem => isWorkout(it) || isMeal(it) || isSettings(it) || isPaste(it);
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

/** A day's limit (the coach's, the team's or everyone's), not the money stop. */
const dayLimit = (q: SovaQuota | null) => !!q?.reached && q.reached !== 'paused' && q.resetsAt !== null;

/** Nothing to draw: the question was refused before Sova said or found anything. */
const isEmpty = (a: SovaAnswer) => a.texts.length === 0 && a.views.length === 0 && a.read.length === 0 && !a.card && !a.error;

/** The time when a question is asked or answered (only ever called from `ask`, never while drawing). */
const clock = () => Date.now();

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Cards that stay open while the coach asks something else; the others are questions, over once answered. */
const NEEDS_DRAFT: readonly string[] = ['draft', 'day', 'confirm', 'leave', 'cancelled', 'done', 'more', 'swap', 'check', 'short', 'start', 'low', 'end', 'ended', 'card', 'switch'];
const MAX_CHIPS = 3;
const NAME_CHARS = 30;

/** The next steps offered under an answer, made from its tool results only (never from model text). */
export function sovaChips(answer: SovaAnswer): string[] {
  if (answer.card) return [];
  const chips = answer.views.flatMap((v) => {
    if (v.kind === 'week') return ['Draft the check-in'];
    const first = v.kind === 'clients' ? firstName(v.rows[0]?.name ?? '').slice(0, NAME_CHARS) : '';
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
  canShare,
  onPick,
  onAskInstead,
  onCardEnd,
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
  /** May this question be shared, given the clients the answer used? Not given: no. */
  canShare?: ((question: string, clientIds: readonly string[]) => Promise<boolean>) | undefined;
  onPick?: (clientId: string, name: string) => void;
  onAskInstead?: (() => void) | undefined;
  /** The message card was confirmed, cancelled or failed. */
  onCardEnd?: (outcome: CardOutcome) => void;
}) {
  const leave = () => onLeave?.();
  const ask = (question: string) => onAsk?.(question);
  const maySend = (q: string) => canShare?.(q, answer.read) ?? Promise.resolve(false);
  if (answer.ready) {
    return (
      <div className={styles.bot}>
        <Owl small />
        <div className={styles.say}>
          <ReadyAnswer answer={answer} asked={asked} send={send ?? noSend} canShare={maySend} onLeave={leave} onAsk={ask} onPick={(id, name) => onPick?.(id, name)} onAskInstead={onAskInstead} />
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
        {answer.card ? <ConfirmCard card={answer.card} workspaceId={workspaceId} onEnd={onCardEnd} /> : null}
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
        {send && question && rateable(answer) ? <Feedback kind="ai" question={question} send={send} canShare={maySend} /> : null}
      </div>
    </div>
  );
}

const noSend: SendFeedback = () => Promise.resolve(false);

/** Thumbs go under an answer Sova gave, not under an error, a card to confirm or a client who turned off AI. */
const rateable = (a: SovaAnswer) => !a.error && !a.card && !a.views.some((v) => v.kind === 'off') && (a.texts.some((t) => t.trim()) || a.views.length > 0);

/** Said at the end of a chat that is not, or not all, being saved. */
const NOT_SAVED: Record<Exclude<SaveTrouble, 'gone' | null>, string> = {
  client_gone: 'This chat isn’t being saved: a client in it is no longer yours.',
  full: 'This chat is full, so new messages aren’t saved. Start a new chat with the + button.',
  failed: 'Couldn’t save this chat. It will be saved with your next message.',
};

/** At the limit, these need the AI to write something: said with the drawing's words and a row to write it yourself. */
const DRAFTING = /^(draft|write|reply)\b/i;

export function SovaPanel({ open, workspaceId, units, initialQuota = null, onClose, onUnits }: { open: boolean; workspaceId: string; units: UnitsLike; initialQuota?: SovaQuota | null; onClose: () => void; /** The coach's own units were changed here: the page shows the new ones. */ onUnits?: () => void }) {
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
  /** The box takes pasted notes instead of a question; both write the same text. */
  const [notesMode, setNotesMode] = useState(false);
  const notesInput = useRef<HTMLTextAreaElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const supabase = useMemo(() => createBrowserSupabase(), []);
  // The steps of the workout, meal plan and settings cards (workout-turn.tsx, meal-turn.tsx, settings-turn.tsx). Their taps change this list;
  // none of them counts as a question. Only the newest card of all takes taps.
  const workouts = items.filter(isWorkout);
  const cards = workouts.map((w) => w.card);
  const meals = items.filter(isMeal);
  const mealCards = meals.map((m) => m.card);
  const settings = items.filter(isSettings);
  const settingsCards = settings.map((m) => m.card);
  const pastes = items.filter(isPaste);
  const pasteCards = pastes.map((m) => m.card);
  const newest = items.filter(isSkill).at(-1);
  const today = localToday();
  const workoutReads = useMemo(() => supabaseWorkoutReads(supabase, workspaceId, today), [supabase, workspaceId, today]);
  /** For the note on a workout draft (lib/sova/sore.ts): shown to the coach, never sent to the AI. */
  const clientMessages = useMemo(() => (id: string) => supabaseReads(supabase, workspaceId, today).messages(id), [supabase, workspaceId, today]);
  const mealReads = useMemo(() => supabaseMealReads(supabase, workspaceId, workoutReads), [supabase, workspaceId, workoutReads]);
  const settingsReads = useMemo(() => supabaseSettingsReads(supabase, workspaceId, workoutReads), [supabase, workspaceId, workoutReads]);
  const [sending, setSending] = useState(false);
  /** A tap on a meal or settings card is reading what the next card needs: not a question. */
  const [looking, setLooking] = useState(false);

  /** A saved chat opened again: shown above what is asked next, never run again. */
  const [saved, setSaved] = useState<OpenedChat | null>(null);
  const [list, setList] = useState(false);
  /** The chat asked for, or the one that was open here, was deleted. */
  const [missing, setMissing] = useState(false);
  const opening = useRef(0);
  const { trouble, begin, currentId, settled } = useSavedChat(supabase, workspaceId, items, thread, busy || looking || sending);
  const gone = missing || trouble === 'gone';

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
  }, [items, busy, saved]);

  const add = (...more: New[]) => setItems((xs) => [...xs, ...more.map((m) => ({ ...m, id: nextId.current++ }))]);
  const said = (me: string | null): New[] => (me ? [{ kind: 'me', text: me, tap: true }] : []);
  const go = (me: string | null, card: WorkoutCard) => add(...said(me), { kind: 'workout', card, read: 0 });
  const goMeal = (me: string | null, card: MealCard) => add(...said(me), { kind: 'meal', card, read: 0 });
  const goPaste = (me: string | null, card: PasteCard) => add(...said(me), { kind: 'paste', card, read: 0 });
  /** "Discard this draft?" goes once the coach does something else. */
  const dropLeave = () => setItems((xs) => xs.filter((x) => !isLeave(x)));
  const goSettings = (me: string | null, card: SettingsChatCard) => {
    add(...said(me), { kind: 'settings', card, read: 0 });
    if (card.kind === 'switched' && card.card.ask.kind === 'units') onUnits?.();
  };
  /** A tap whose next card has to be read first (recipes, a client's plans or targets): done here, without the model. */
  async function runCard(me: string | null, next: () => Promise<New>, error: string) {
    if (busy || looking) return;
    const mine = chat.current;
    add(...said(me));
    setLooking(true);
    const item = await next().catch(() => null);
    if (mine !== chat.current) return;
    setLooking(false);
    dropLeave();
    add(item ?? { kind: 'sova', answer: { texts: [], views: [], read: [], card: null, error } });
  }
  const runMeal = (me: string | null, next: () => Promise<MealCard>) => runCard(me, async () => ({ kind: 'meal', card: await next(), read: 0 }), 'Couldn’t read your recipes or clients. Nothing changed. Try that again.');
  const runSettings = (me: string | null, next: () => Promise<SettingsChatCard>, error = 'Couldn’t read their nutrition. Nothing changed. Try that again.') => runCard(me, async () => ({ kind: 'settings', card: await next(), read: 0 }), error);

  /** The notes box, with text in it or the coach's own; the chat isn't touched. */
  const openNotes = (text?: string) => {
    if (text !== undefined) setDraft(text);
    setNotesMode(true);
    setTimeout(() => notesInput.current?.focus(), 0);
  };
  /** The chip: no question and no use. It works with no uses left, because notes are read here. */
  const startNotes = () => {
    if (busy || looking || sending) return;
    dropLeave();
    goPaste(NOTES_CHIP, { kind: 'start' });
    openNotes();
  };
  /** The next step of pasted notes. Only the step "send" asks the model: once, for the lines no reader could read. */
  async function pasteStep(me: string | null, from: Paste) {
    if (busy || looking || sending) return;
    dropLeave();
    const makeId = () => crypto.randomUUID();
    let card = nextPaste(from, units, makeId);
    if (card.kind !== 'send') return goPaste(me, card);
    const mine = chat.current;
    add(...said(me));
    if (!limitStop(quota, clock())) asked.current++;
    setBusy(true);
    const out = await askForLines(from, { today, proxy: proxyCaller(supabase), off: () => supabaseReads(supabase, workspaceId, today).off(), id: makeId(), quota, now: clock }).catch(() => ({ paste: from, why: 'failed' as const, quota: undefined }));
    if (out.quota) {
      setQuota(out.quota);
      setNow(clock());
    }
    if (mine !== chat.current) return;
    setBusy(false);
    card = out.why ? { kind: 'left', paste: out.paste, why: out.why } : nextPaste(out.paste, units, makeId);
    add({ kind: 'paste', card, read: 0 });
  }
  /** Sends the notes box: read here, in the page. The conversation keeps only that notes were pasted. */
  async function sendNotes(text: string) {
    if (busy || looking || sending || overNotes(text) > 0 || text.trim() === '') return;
    const mine = chat.current;
    const lines = noteLines(text).length;
    setDraft('');
    setNotesMode(false);
    dropLeave();
    add({ kind: 'notes', text, lines });
    setLooking(true);
    const reads = supabaseReads(supabase, workspaceId, today);
    const got = await Promise.all([reads.clients(), reads.off(), workoutReads.library()])
      .then(async ([readable, off, lib]) => openPaste(text, await peopleRows(readable, workoutReads, today), off, lib))
      .catch(() => null);
    if (mine !== chat.current) return;
    setLooking(false);
    if (!got) {
      add({ kind: 'sova', answer: { texts: [], views: [], read: [], card: null, error: 'Couldn’t read your clients or exercises. Your notes are back in the box. Try again.' } });
      return openNotes(text);
    }
    setThread((t) => ({ ...t, turns: [...t.turns, { role: 'user', content: pastedWords(lines) }, { role: 'assistant', content: [{ type: 'text', text: 'The app read them into cards. I did not see the notes.' }] }] }));
    void pasteStep(null, got);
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
    const typed = !opts.ai && !opts.pick;
    const settingsStep = typed && active === 'settings' ? typedSettingsCancel(question, settingsCards.at(-1)) : null;
    if (settingsStep) {
      setDraft('');
      dropLeave();
      return goSettings(question, settingsStep);
    }
    const pasteCard = pasteCards.filter((c) => c.kind !== 'leave').at(-1);
    const pasteTyped = typed && active === 'paste' ? typedPasteStep(question, pasteCard) : null;
    const pasteSet = active === 'paste' && pasteCard && (pasteCard.kind === 'drafts' || pasteCard.kind === 'days' || pasteCard.kind === 'confirm') ? pasteCard.set : null;
    if (pasteTyped && pasteCard) {
      setDraft('');
      dropLeave();
      if (pasteTyped === 'days' && pasteSet) return goPaste(question, { kind: 'days', set: withDays(pasteSet, today) });
      return goPaste(question, { kind: 'cancelled', set: 'set' in pasteCard ? pasteCard.set : null });
    }
    // One draft from pasted notes can be changed in words too, like any draft. One that names another client is never sent.
    const pasteDraft = pasteSet && namesAnother(pasteSet) === null ? asSovaDraft(pasteSet) : null;
    const step = typed && active === 'workout' ? typedStep(question, open.at(-1), today) : null;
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
    if (!opts.quiet) add({ kind: 'me', text: shown ?? question, ...(shown || opts.pick ? { tap: true as const } : {}) });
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
    const out = await askSova({ thread, question, today, proxy: proxyCaller(supabase), reads, workout: { reads: workoutReads, units, draft: pasteDraft ?? sovaDraft }, meal: { reads: mealReads, draft: mealDraft }, settings: { reads: settingsReads, card: active === 'settings' ? openSettings(settingsCards.at(-1)) : null }, active: pasteDraft ? 'workout' : active === 'workout' || active === 'meal' || active === 'settings' ? active : null }).catch(() => ({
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
    const changed = pasteDraft && pasteSet && answer.workout?.kind === 'draft' ? fromSovaDraft(pasteSet, answer.workout.draft) : null;
    if (changed) add({ kind: 'paste', card: { kind: 'drafts', set: changed }, read: answer.read.length });
    else if (answer.workout) add({ kind: 'workout', card: cardFor(answer.workout), read: answer.read.length });
    else if (answer.meal) add({ kind: 'meal', card: mealCardFor(answer.meal, today), read: answer.read.length });
    else if (answer.settings) add({ kind: 'settings', card: answer.settings, read: answer.read.length });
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
    opening.current++;
    begin();
    setSaved(null);
    setMissing(false);
    setList(false);
    setItems([]);
    setThread(emptyThread());
    setBusy(false);
    setLooking(false);
    setDraft('');
    setNotesMode(false);
    input.current?.focus();
  }

  /** What closing would lose, the newest first: at most one workout, one meal plan and the drafts from one paste. */
  const lostWorkout = draftToLose(cards);
  const lostMeal = mealToLose(mealCards);
  const lostPaste = pasteToLose(pasteCards);
  const lost = { workout: lostWorkout, meal: lostMeal, paste: lostPaste };
  const askDiscard = (kind: DraftItem['kind'], via: 'close' | 'new') => {
    if (kind === 'meal' && lostMeal) goMeal(null, { kind: 'leave', draft: lostMeal, via });
    else if (kind === 'workout' && lostWorkout) go(null, { kind: 'leave', draft: lostWorkout, via });
    else if (kind === 'paste' && lostPaste) goPaste(null, { kind: 'leave', set: lostPaste, via });
    else return false;
    return true;
  };
  const otherKinds = (kind: DraftItem['kind']) => (['workout', 'meal', 'paste'] as const).filter((k) => k !== kind);
  function leaveNow(via: 'close' | 'new') {
    newChat();
    if (via === 'close') onClose();
  }
  function backToChat() {
    opening.current++;
    setList(false);
  }
  /** Opens a saved chat in place of this one; an unsaved draft here is asked about first. False: it could not be read. */
  async function openSaved(id: string): Promise<boolean> {
    if (id === currentId() || sending) {
      backToChat();
      return true;
    }
    if (!gone && (lostWorkout || lostMeal || lostPaste)) {
      leaveChat('new');
      return true;
    }
    const mine = ++opening.current;
    const found = await openChat(supabase, workspaceId, id);
    if (found === 'failed') return false;
    if (found === 'gone') {
      if (mine !== opening.current) return true;
      newChat();
      setMissing(true);
      return true;
    }
    const reads = supabaseReads(supabase, workspaceId, today);
    // Not knowing who turned off AI means the old questions stay here: the chat starts from nothing for the AI.
    const before = await Promise.all([reads.off(), reads.clients()])
      .then(([off, readable]) => reopenedThread(found.messages, found.clients, found.tainted, off, readable))
      .catch(() => reopenedThread([], found.clients, found.tainted, [], []));
    if (mine !== opening.current) return true;
    newChat();
    begin(found);
    setSaved(found);
    setThread(before);
    return true;
  }
  /** Chats were deleted in the list (null: all). The one open here goes with them. */
  function chatsDeleted(id: string | null) {
    if (!(saved || items.length > 0) || (id !== null && id !== currentId())) return;
    newChat();
    setMissing(true);
    setList(true);
  }
  /** Closing or a new chat with an unsaved draft open asks first. While it is being saved, × only hides the chat. */
  function leaveChat(via: 'close' | 'new') {
    backToChat();
    if (gone) return leaveNow(via);
    if (sending) return via === 'close' ? onClose() : undefined;
    if (newest?.card.kind === 'leave') return dropLeave();
    const kind = newest && newest.kind !== 'settings' ? newest.kind : 'workout';
    if ([kind, ...otherKinds(kind)].some((k) => askDiscard(k, via))) return;
    if (via === 'close') onClose();
    else newChat();
  }
  /** "Discard" on one draft; an unsaved one of another kind is asked about next. */
  function discard(item: DraftItem, via: 'close' | 'new') {
    const next = otherKinds(item.kind).find((k) => lost[k]);
    if (!next) return leaveNow(via);
    dropLeave();
    if (item.kind === 'meal' && lostMeal) goMeal(null, { kind: 'cancelled', draft: lostMeal });
    else if (item.kind === 'workout' && lostWorkout) go(null, { kind: 'cancelled', draft: lostWorkout });
    else if (item.kind === 'paste' && lostPaste) goPaste(null, { kind: 'cancelled', set: lostPaste });
    askDiscard(next, via);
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
  const undo = (item: DraftItem, to: readonly string[]): boolean => {
    const i = items.findIndex((x) => x.id === item.id);
    const before = items[i - 2];
    if (items[i - 1]?.kind !== 'me' || !before || before.kind !== item.kind || !to.includes(before.card.kind)) return false;
    setItems((xs) => xs.filter((x) => x.id !== item.id && x.id !== items[i - 1]!.id));
    return true;
  };
  const shared = (item: DraftItem) => ({ fill, clients, sending: setSending, leave: onClose, discard: (via: 'close' | 'new') => discard(item, via) });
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
  const settingsActions: SettingsActions = { go: goSettings, run: (me, next, error) => void runSettings(me, next, error), fill, clients, sending: setSending, leave: onClose };
  const pasteActionsFor = (item: PasteItem): PasteActions => ({
    step: (me, p) => void pasteStep(me, p),
    go: goPaste,
    put: (card) => setItems((xs) => xs.map((x) => (x.id === item.id ? { ...item, card } : x))),
    notes: openNotes,
    again: startNotes,
    sending: setSending,
    back: dropLeave,
    discard: (via) => discard(item, via),
    leave: onClose,
  });
  const isLive = (it: SkillItem) => it === newest && (it.kind === 'paste' || NEEDS_DRAFT.includes(it.card.kind) || it === items.at(-1));
  /** An unsaved draft the chat moved on from: its last card offers the way back to it. */
  const wayBack = (it: SkillItem): (() => void) | null => {
    if (it.kind === 'settings') return null;
    if (it.kind === 'paste') {
      if (it !== pastes.at(-1)) return null;
      const { card } = it;
      if (card.kind === 'cancelled') return card.set ? () => goPaste('Show the draft again', { kind: 'drafts', set: { ...card.set!, at: 0 } }) : null;
      if (it === newest || card.kind === 'start' || card.kind === 'nothing' || card.kind === 'done' || card.kind === 'leave') return null;
      return () => goPaste('set' in card ? 'Show the draft again' : 'Back to my notes', card);
    }
    const last = it.kind === 'workout' ? workouts.at(-1) : meals.at(-1);
    if (it !== last || (it === newest && it.card.kind !== 'ended' && it.card.kind !== 'cancelled')) return null;
    if (it.kind === 'workout') return lostWorkout ? () => go('Show the draft again', cardFor({ kind: 'draft', draft: lostWorkout })) : null;
    return lostMeal ? () => goMeal('Show the draft again', mealCardFor({ kind: 'draft', draft: { ...lostMeal, revised: false } }, today)) : null;
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (notesMode) void sendNotes(draft);
    else if (overQuestion(draft) === 0) void ask(draft);
  };
  /** Two or more lines with sets and reps, pasted: the box becomes Workout notes. Typing never does that. */
  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text');
    if (!looksLikeNotes(text)) return;
    e.preventDefault();
    const { selectionStart: from, selectionEnd: to } = e.currentTarget;
    openNotes(draft.slice(0, from ?? draft.length) + text.replace(/\r\n?/g, '\n') + draft.slice(to ?? draft.length));
  };
  const over = notesMode ? overNotes(draft) : overQuestion(draft);

  const before = items.at(-2);
  const answering = busy && !!before && isSkill(before) && before.card.kind === 'ask' ? before.kind : null;
  const first = (i: number) => firstName([...names.values()][i] ?? '');
  const a = first(0);
  const b = first(1) || a;
  const chips = ['Who needs me today?', a ? `Summarise ${a}’s week` : 'Summarise a client’s week', b ? `Draft a reply to ${b}` : 'Draft a reply to a client', NOTES_CHIP];

  return (
    <div className={styles.drawer} role="dialog" aria-label="Sova" hidden={!open}>
      {list ? <SavedChats supabase={supabase} workspaceId={workspaceId} ready={settled} onBack={backToChat} onNew={() => leaveChat('new')} onClose={() => leaveChat('close')} onOpen={openSaved} onDeleted={chatsDeleted} /> : null}
      {/* Hidden, not taken away: a card being sent keeps its state. */}
      <div className={history.view} hidden={list}>
      <div className={styles.top}>
        <Owl />
        <h2 className={styles.title}>
          Sova <span className={styles.ai}>AI</span>
        </h2>
        <button type="button" className={styles.ib} aria-label="Saved chats" onClick={() => setList(true)}>
          <HistoryIcon />
        </button>
        <button type="button" className={styles.ib} aria-label="New chat" onClick={() => leaveChat('new')}>
          <PlusIcon />
        </button>
        <button type="button" className={styles.ib} aria-label="Close Sova" onClick={() => leaveChat('close')}>
          <CloseIcon />
        </button>
      </div>
      {gone ? (
        <OwlState title="This chat was deleted" text="It’s no longer saved. Start a new chat to carry on." button="New chat" onClick={newChat} />
      ) : items.length === 0 && !saved ? (
        <div className={`${styles.body} ${styles.wel}`}>
          <span className={styles.halo}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a static picture; next/image needs the Next server */}
            <img src={SOVA_OWL_LARGE} alt="" width={150} height={150} />
          </span>
          <h2>Hi, I’m Sova</h2>
          <p>Ask about your clients, find a page, or have me draft a plan.</p>
          <div className={styles.chips}>
            {chips.map((c) => (
              <button key={c} type="button" className={`${styles.row} ${styles.chip}`} disabled={stop !== null && c !== NOTES_CHIP} onClick={() => (c === NOTES_CHIP ? startNotes() : void ask(c))}>
                {c}
              </button>
            ))}
          </div>
          {stop ? <p className={styles.chipsOff}>{stop.chips}</p> : null}
        </div>
      ) : (
        <div className={`${styles.body} ${styles.talk} ${saved ? history.again : ''}`} ref={body} aria-live="polite">
          {saved ? <SavedTalk chat={saved} owl={<Owl small />} /> : null}
          {chatLine ? <p className={styles.read}>{chatLine}</p> : null}
          {items.map((it) =>
            it.kind === 'notes' ? (
              <NotesBubble key={it.id} text={it.text} lines={it.lines} />
            ) : it.kind === 'me' ? (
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
                      messages={clientMessages}
                      actions={actionsFor(it)}
                    />
                  ) : it.kind === 'paste' ? (
                    <PasteTurn
                      card={it.card}
                      next={pasteCards[pastes.indexOf(it) + 1]}
                      live={isLive(it)}
                      busy={busy || looking}
                      today={today}
                      units={units}
                      workspaceId={workspaceId}
                      planned={workoutReads.planned}
                      quota={quota}
                      notesMode={notesMode}
                      actions={pasteActionsFor(it)}
                    />
                  ) : it.kind === 'settings' ? (
                    <SettingsTurn card={it.card} next={settingsCards[settings.indexOf(it) + 1]} live={isLive(it)} busy={busy || looking} workspaceId={workspaceId} reads={settingsReads} actions={settingsActions} />
                  ) : (
                    <MealTurn card={it.card} next={mealCards[meals.indexOf(it) + 1]} live={isLive(it)} busy={busy || looking} today={today} workspaceId={workspaceId} reads={mealReads} actions={mealActionsFor(it)} />
                  )}
                  {wayBack(it) ? (
                    <ChipRow>
                      <ChipButton label={it.kind === 'paste' && !('set' in it.card) ? 'Back to my notes' : 'Show the draft again'} onClick={() => !busy && !looking && !sending && wayBack(it)?.()} />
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
              <Fragment key={it.id}>
                <SovaStopView stop={it.stop} />
                {stop && it === items.at(-1) ? (
                  <div className={styles.bot}>
                    <Owl small />
                    <div className={styles.say}>
                      <p>You can still paste other notes:</p>
                      <ChipRow>
                        <ChipButton label={NOTES_CHIP} onClick={startNotes} />
                      </ChipRow>
                    </div>
                  </div>
                ) : null}
              </Fragment>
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
                canShare={(q, ids) => mayShare(supabaseReads(supabase, workspaceId, today), q, ids)}
                onPick={(id, name) => void ask(name, undefined, { pick: id })}
                onCardEnd={(outcome) => setItems((xs) => xs.map((x) => (x.id === it.id && x.kind === 'sova' ? { ...x, sent: { outcome, at: new Date().toISOString() } } : x)))}
                onAskInstead={stop || !it.question ? undefined : () => askInstead(it)}
              />
            ),
          )}
          {busy || looking ? (
            <div className={styles.bot}>
              <Owl small />
              <p className={`${styles.say} ${styles.thinking}`}>{looking ? 'One moment…' : answering === 'meal' ? 'Got it. Building it from your recipes and the food database…' : answering === 'workout' ? 'Got it. Writing a draft…' : 'Sova is thinking…'}</p>
            </div>
          ) : null}
          {trouble ? <p className={styles.fine}>{NOT_SAVED[trouble]}</p> : null}
        </div>
      )}
      {gone ? null : <form className={styles.foot} onSubmit={onSubmit}>
        {line ? (
          <p id={lineId} className={`${styles.left} ${line.strong ? styles.low : ''}`}>
            {line.strong ? <WarnIcon /> : null}
            <span>{line.text}</span>
          </p>
        ) : null}
        {/* At a limit the box is read-only, not disabled: it keeps focus, and the reason above is read out with it. */}
        <TooLong over={over} notes={notesMode} />
        {notesMode ? (
          <NotesBox value={draft} onChange={setDraft} onQuestion={blocked ? null : () => { setNotesMode(false); setTimeout(() => input.current?.focus(), 0); }} waiting={busy || sending || looking} input={notesInput} units={units} describedBy={line ? lineId : undefined} />
        ) : (
        <div className={`${styles.in} ${blocked ? styles.inOff : ''}`}>
          <input
            ref={input}
            value={draft.replace(/\s*\n\s*/g, ' ')}
            onChange={(e) => setDraft(e.target.value)}
            onPaste={onPaste}
            placeholder={blocked && stop ? stop.placeholder : 'Ask Sova…'}
            aria-label="Ask Sova"
            aria-describedby={line ? lineId : undefined}
            aria-disabled={blocked ? true : undefined}
            readOnly={blocked}
            maxLength={ASSISTANT_LIMITS.maxQuestionChars}
            autoComplete="off"
          />
          <button type="submit" className={styles.go} aria-label="Send question" disabled={busy || sending || looking || blocked || over > 0 || draft.trim() === ''}>
            <UpIcon />
          </button>
        </div>
        )}
        <p className={styles.fine}>Sova is AI and can be wrong. Nothing changes until you press Confirm.</p>
      </form>}
      </div>
    </div>
  );
}
