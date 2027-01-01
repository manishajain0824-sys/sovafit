'use client';

import Link from 'next/link';
import { Fragment, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { ASSISTANT_LIMITS, assistantSwitchWords, localToday, stripInvisible } from '@caltracker/shared';
import { limitLine, limitStop, quotaExpired, type SovaQuota, type SovaStop } from '@/lib/sova/limits';
import { askSova, emptyThread, type SovaAnswer, type SovaThread } from '@/lib/sova/loop';
import { proxyCaller, sovaStatus } from '@/lib/sova/proxy';
import { supabaseReads } from '@/lib/sova/reads';
import { sovaPieces } from '@/lib/sova/render';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { ConfirmCard } from './confirm-card';
import { ChevronIcon, CloseIcon, EyeIcon, LockIcon, OffIcon, PlusIcon, UpIcon, WarnIcon } from './icons';
import styles from './sova.module.css';

// Sova's drawer (drawing v3, screens 1 to 3: welcome, a conversation, the Confirm card). The chat lives in this page
// only: nothing is saved (saved chats come later with their own database change). Model text is rendered as plain
// text; links and client rows are drawn by our code from the read tools' results (lib/sova/routes.ts).

type Item = { id: number; kind: 'me'; text: string } | { id: number; kind: 'sova'; answer: SovaAnswer } | { id: number; kind: 'stop'; stop: SovaStop };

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

/** One answer: the model's plain text, then what our code drew (client rows, links, the card), then what Sova read. */
export function SovaAnswerView({ answer, workspaceId, names, onLeave }: { answer: SovaAnswer; workspaceId: string; names: ReadonlyMap<string, string>; onLeave?: () => void }) {
  const leave = () => onLeave?.();
  const off = answer.views.find((v) => v.kind === 'off');
  const readNames = answer.read.map((id) => names.get(id)).filter((n): n is string => !!n);
  return (
    <div className={styles.bot}>
      <Owl small />
      <div className={styles.say}>
        {answer.texts.flatMap((t, i) =>
          sovaPieces(t).map((p, j) =>
            p.kind === 'quote' ? (
              <div key={`${i}-${j}`} className={styles.quote}>
                {p.text}
              </div>
            ) : (
              <p key={`${i}-${j}`}>{p.text}</p>
            ),
          ),
        )}
        {/* With a card, the card is the next step: page links would only compete with it. */}
        {answer.views.filter((v) => !answer.card || v.kind !== 'link').map((v, i) =>
          v.kind === 'clients' ? (
            v.rows.map((r) => (
              <Link key={`${i}-${r.clientId}`} href={r.href} className={styles.row} onClick={leave}>
                <span className={styles.grow}>
                  <b>{r.name}</b>
                  <small>{r.line}</small>
                </span>
                <span className={styles.chev}>
                  <ChevronIcon />
                </span>
              </Link>
            ))
          ) : v.kind === 'off' ? (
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
          ) : (
            <Link key={i} href={v.href} className={styles.link} onClick={leave}>
              {v.label}
              <ChevronIcon size={14} />
            </Link>
          ),
        )}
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
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function SovaPanel({ open, workspaceId, initialQuota = null, onClose }: { open: boolean; workspaceId: string; initialQuota?: SovaQuota | null; onClose: () => void }) {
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

  // Client names for the suggestions and for "What Sova read". Read with the coach's token, in the Sova workspace.
  useEffect(() => {
    if (!open) return;
    let live = true;
    supabaseReads(supabase, workspaceId, localToday())
      .clients()
      .then((list) => live && setNames(new Map(list.map((c) => [c.id, c.name]))))
      .catch(() => {});
    input.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      live = false;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, supabase, workspaceId, onClose]);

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

  async function ask(raw: string) {
    const question = stripInvisible(raw).trim().slice(0, ASSISTANT_LIMITS.maxQuestionChars);
    if (!question || busy || limitStop(quota, clock())) return;
    asked.current++;
    const mine = chat.current;
    setDraft('');
    setItems((xs) => [...xs, { id: nextId.current++, kind: 'me', text: question }]);
    setBusy(true);
    const today = localToday();
    const out = await askSova({ thread, question, today, proxy: proxyCaller(supabase), reads: supabaseReads(supabase, workspaceId, today) }).catch(() => ({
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
    const stopped = limitStop(out.quota ?? null, at);
    const next: Item[] = [];
    if (!stopped || !isEmpty(out.answer)) next.push({ id: nextId.current++, kind: 'sova', answer: out.answer });
    if (stopped) next.push({ id: nextId.current++, kind: 'stop', stop: stopped });
    setItems((xs) => [...xs, ...next]);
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

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void ask(draft);
  };

  const first = (i: number) => [...names.values()][i]?.split(' ')[0];
  const a = first(0);
  const b = first(1) ?? a;
  const chips = ['Who needs me today?', a ? `Summarise ${a}’s week` : 'Summarise a client’s week', b ? `Draft a reply to ${b}` : 'Draft a reply to a client', 'Where do I change units?'];

  return (
    <div className={styles.drawer} role="dialog" aria-label="Sova" hidden={!open}>
      <div className={styles.top}>
        <Owl />
        <h2 className={styles.title}>
          Sova <span className={styles.ai}>AI</span>
        </h2>
        <button type="button" className={styles.ib} aria-label="New chat" onClick={newChat}>
          <PlusIcon />
        </button>
        <button type="button" className={styles.ib} aria-label="Close Sova" onClick={onClose}>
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
        <div className={styles.body} ref={body} aria-live="polite">
          {items.map((it) =>
            it.kind === 'me' ? (
              <div key={it.id} className={styles.me}>
                {it.text}
              </div>
            ) : it.kind === 'stop' ? (
              <SovaStopView key={it.id} stop={it.stop} />
            ) : (
              <SovaAnswerView key={it.id} answer={it.answer} workspaceId={workspaceId} names={names} onLeave={onClose} />
            ),
          )}
          {busy ? (
            <div className={styles.bot}>
              <Owl small />
              <p className={`${styles.say} ${styles.thinking}`}>Sova is thinking…</p>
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
          <button type="submit" className={styles.go} aria-label="Send question" disabled={busy || stop !== null || draft.trim() === ''}>
            <UpIcon />
          </button>
        </div>
        <p className={styles.fine}>Sova is AI and can be wrong. Nothing changes until you press Confirm.</p>
      </form>
    </div>
  );
}
