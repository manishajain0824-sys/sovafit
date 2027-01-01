'use client';

import Link from 'next/link';
import { Fragment, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ASSISTANT_LIMITS, assistantSwitchWords, localToday, stripInvisible } from '@caltracker/shared';
import { askSova, emptyThread, type SovaAnswer, type SovaThread } from '@/lib/sova/loop';
import { proxyCaller } from '@/lib/sova/proxy';
import { supabaseReads } from '@/lib/sova/reads';
import { sovaPieces } from '@/lib/sova/render';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { ConfirmCard } from './confirm-card';
import { ChevronIcon, CloseIcon, EyeIcon, LockIcon, OffIcon, PlusIcon, UpIcon } from './icons';
import styles from './sova.module.css';

// Sova's drawer (drawing v3, screens 1 to 3: welcome, a conversation, the Confirm card). The chat lives in this page
// only: nothing is saved (saved chats come later with their own database change). Model text is rendered as plain
// text; links and client rows are drawn by our code from the read tools' results (lib/sova/routes.ts).

type Item = { id: number; kind: 'me'; text: string } | { id: number; kind: 'sova'; answer: SovaAnswer };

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

export function SovaPanel({ open, workspaceId, onClose }: { open: boolean; workspaceId: string; onClose: () => void }) {
  const [items, setItems] = useState<Item[]>([]);
  const [thread, setThread] = useState<SovaThread>(emptyThread);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState('');
  const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map());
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

  useEffect(() => {
    body.current?.scrollTo({ top: body.current.scrollHeight });
  }, [items, busy]);

  async function ask(raw: string) {
    const question = stripInvisible(raw).trim().slice(0, ASSISTANT_LIMITS.maxQuestionChars);
    if (!question || busy) return;
    const mine = chat.current;
    setDraft('');
    setItems((xs) => [...xs, { id: nextId.current++, kind: 'me', text: question }]);
    setBusy(true);
    const today = localToday();
    const out = await askSova({ thread, question, today, proxy: proxyCaller(supabase), reads: supabaseReads(supabase, workspaceId, today) }).catch(() => ({
      thread,
      answer: { texts: [], views: [], read: [], card: null, error: 'Sova can’t answer right now. Try again in a minute.' } satisfies SovaAnswer,
    }));
    if (mine !== chat.current) return; // a new chat was started meanwhile
    setThread(out.thread);
    setItems((xs) => [...xs, { id: nextId.current++, kind: 'sova', answer: out.answer }]);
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
              <button key={c} type="button" className={`${styles.row} ${styles.chip}`} onClick={() => void ask(c)}>
                {c}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className={styles.body} ref={body} aria-live="polite">
          {items.map((it) =>
            it.kind === 'me' ? (
              <div key={it.id} className={styles.me}>
                {it.text}
              </div>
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
        <div className={styles.in}>
          <input
            ref={input}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Ask Sova…"
            aria-label="Ask Sova"
            maxLength={ASSISTANT_LIMITS.maxQuestionChars}
            autoComplete="off"
          />
          <button type="submit" className={styles.go} aria-label="Send question" disabled={busy || draft.trim() === ''}>
            <UpIcon />
          </button>
        </div>
        <p className={styles.fine}>Sova is AI and can be wrong. Nothing changes until you press Confirm.</p>
      </form>
    </div>
  );
}
