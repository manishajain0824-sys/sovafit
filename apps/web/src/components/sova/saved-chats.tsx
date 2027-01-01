'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { deleteChats, listChats, takeNotices, type OpenedChat } from '@/lib/sova/history';
import { sovaPieces } from '@/lib/sova/render';
import { groupChats, outcomeWords, SAVED_LABEL, savedFrom, type ChatRow, type SavedCard } from '@/lib/sova/saved-chat';
import { BackIcon, BinIcon, CloseIcon, PlusIcon, WarnIcon } from './icons';
import { Piece } from './reply-blocks';
import base from './sova.module.css';
import styles from './history.module.css';

// Saved chats (drawing history-v2): the list, deleting one or all, and a chat opened again. A saved card is only shown:
// it has no button, so nothing in an old chat can be run.

const KEEP = 'Each chat is deleted 90 days after its last message. Only you can open them in Sovafit. Chats include client details and are deleted if that client leaves. Deleted chats stay in our backups for a while, until the backups expire.';
const AFTER = 'You can’t undo this. Anything you already confirmed stays as it is.';
const DELETE_FAILED = 'Couldn’t delete. Nothing was removed. Try again.';
const OPEN_FAILED = 'Couldn’t open that chat. Check your connection and try again.';

export function Note({ text }: { text: string }) {
  return (
    <p className={`${base.warn} ${styles.note}`} role="status">
      <WarnIcon />
      <span>{text}</span>
    </p>
  );
}

/** The owl, a heading, one line and one button: nothing saved, couldn't load, this chat was deleted. */
export function OwlState({ title, text, button, onClick }: { title: string; text: string; button: string; onClick: () => void }) {
  return (
    <div className={`${base.body} ${base.wel}`}>
      <span className={base.halo}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a static picture; next/image needs the Next server */}
        <img src="/sova/sova-320.png" alt="" width={150} height={150} />
      </span>
      <h2>{title}</h2>
      <p>{text}</p>
      <button type="button" className={`${base.btn} ${base.pri} ${styles.one}`} onClick={onClick}>
        {button}
      </button>
    </div>
  );
}

const noticeLines = (n: { dropped: number; clientRemoved: number }): string[] => [
  ...(n.dropped > 0 ? [n.dropped === 1 ? 'Your oldest chat was removed to keep 30.' : `Your ${n.dropped} oldest chats were removed to keep 30.`] : []),
  ...(n.clientRemoved > 0 ? [n.clientRemoved === 1 ? '1 chat about a removed client was deleted.' : `${n.clientRemoved} chats about a removed client were deleted.`] : []),
];

type Asking = { id: string | null; title: string };

export function SavedChats({ supabase, workspaceId, ready, onBack, onNew, onClose, onOpen, onDeleted }: {
  supabase: SupabaseClient<Database>;
  workspaceId: string;
  /** The chat on screen is saved first, so the list has it. */
  ready: () => Promise<void>;
  onBack: () => void;
  onNew: () => void;
  onClose: () => void;
  /** False: it could not be read. */
  onOpen: (id: string) => Promise<boolean>;
  /** Null: all of them. */
  onDeleted: (id: string | null) => void;
}) {
  const [rows, setRows] = useState<ChatRow[] | null | 'loading'>('loading');
  const [notes, setNotes] = useState<string[]>([]);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [working, setWorking] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [tries, setTries] = useState(0);
  const back = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let live = true;
    void ready()
      .then(() => listChats(supabase, workspaceId))
      .then(async (list) => {
        if (!live) return;
        setNow(new Date());
        setRows(list);
        if (!list) return;
        const told = noticeLines(await takeNotices(supabase, workspaceId));
        if (live && told.length > 0) setNotes(told);
      });
    return () => {
      live = false;
    };
  }, [ready, supabase, workspaceId, tries]);
  useEffect(() => back.current?.focus(), []);

  async function open(id: string) {
    if (working) return;
    setWorking(true);
    const ok = await onOpen(id);
    setWorking(false);
    if (!ok) setNotes([OPEN_FAILED]);
  }
  async function remove({ id }: Asking) {
    if (working) return;
    setWorking(true);
    const ok = await deleteChats(supabase, workspaceId, id);
    setWorking(false);
    setAsking(null);
    back.current?.focus();
    if (!ok) return setNotes([DELETE_FAILED]);
    setNotes([]);
    setRows((xs) => (Array.isArray(xs) && id !== null ? xs.filter((x) => x.id !== id) : []));
    onDeleted(id);
  }
  const retry = () => {
    setRows('loading');
    setTries((n) => n + 1);
  };

  const list = Array.isArray(rows) ? rows : [];
  return (
    <>
      <div className={styles.view} inert={asking !== null}>
        <div className={base.top}>
          <button ref={back} type="button" className={base.ib} aria-label="Back to the chat" onClick={onBack}>
            <BackIcon />
          </button>
          <h2 className={base.title}>Chats</h2>
          <button type="button" className={base.ib} aria-label="New chat" onClick={onNew}>
            <PlusIcon />
          </button>
          <button type="button" className={base.ib} aria-label="Close Sova" onClick={onClose}>
            <CloseIcon />
          </button>
        </div>
        {rows === 'loading' ? (
          <div className={base.body} aria-busy="true">
            <p className={base.fine} role="status">
              Loading your chats…
            </p>
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className={styles.skel} />
            ))}
          </div>
        ) : rows === null ? (
          <OwlState title="Couldn’t load your chats" text="Check your connection. Your chats are still saved." button="Retry" onClick={retry} />
        ) : (
          <>
            {list.length === 0 ? (
              <>
                {notes.length > 0 ? <div className={styles.over}>{notes.map((n) => <Note key={n} text={n} />)}</div> : null}
                <OwlState title="No saved chats" text="Your chats with Sova will show here." button="New chat" onClick={onNew} />
              </>
            ) : (
              <div className={`${base.body} ${styles.list}`}>
                {notes.map((n) => (
                  <Note key={n} text={n} />
                ))}
                {groupChats(list, now).map((g) => (
                  <section key={g.label} className={styles.group} aria-label={g.label}>
                    <h3 className={base.head}>{g.label}</h3>
                    {g.rows.map((r) => (
                      <div key={r.id} className={`${base.row} ${styles.chat}`}>
                        <button type="button" className={`${base.grow} ${styles.openRow}`} disabled={working} onClick={() => void open(r.id)}>
                          <b>{r.title}</b>
                          <small>{r.sub}</small>
                        </button>
                        <button type="button" className={styles.bin} aria-label={`Delete “${r.title}”`} onClick={() => setAsking({ id: r.id, title: r.title })}>
                          <BinIcon />
                        </button>
                      </div>
                    ))}
                  </section>
                ))}
              </div>
            )}
            <div className={base.foot}>
              {list.length > 0 ? (
                <button type="button" className={`${base.btn} ${base.sec} ${styles.all}`} onClick={() => setAsking({ id: null, title: '' })}>
                  Delete all chats
                </button>
              ) : null}
              <p className={base.fine}>{KEEP}</p>
            </div>
          </>
        )}
      </div>
      {asking ? <AskDelete asking={asking} count={list.length} working={working} onCancel={() => { setAsking(null); back.current?.focus(); }} onDelete={() => void remove(asking)} /> : null}
    </>
  );
}

function AskDelete({ asking, count, working, onCancel, onDelete }: { asking: Asking; count: number; working: boolean; onCancel: () => void; onDelete: () => void }) {
  const id = useId();
  const cancel = useRef<HTMLButtonElement>(null);
  const all = asking.id === null;
  useEffect(() => cancel.current?.focus(), []);
  // Escape closes the question, not the drawer behind it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      if (!working) onCancel();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });
  return (
    <div className={styles.sheet}>
      <div className={styles.ask} role="alertdialog" aria-modal="true" aria-labelledby={`${id}-t`} aria-describedby={`${id}-d`}>
        <h3 id={`${id}-t`}>{!all ? 'Delete this chat?' : count === 1 ? 'Delete your 1 chat?' : `Delete all ${count} chats?`}</h3>
        <p id={`${id}-d`}>
          {all ? 'All your saved chats are' : `“${asking.title}” is`} removed now; backup copies stay for a while, until they expire. {AFTER}
        </p>
        <div className={base.btns}>
          <button ref={cancel} type="button" className={`${base.btn} ${base.sec}`} disabled={working} onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className={`${base.btn} ${styles.no}`} disabled={working} onClick={onDelete}>
            {all ? 'Delete all' : 'Delete'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** A card as it was left: its words and how it ended, with nothing to press. */
function SavedCardView({ card, now }: { card: SavedCard; now: Date }) {
  const { mark, text } = outcomeWords(card, now);
  return (
    <section className={base.hero} aria-label={`${SAVED_LABEL[card.kind]}: ${card.title}`}>
      <p className={base.lab}>{SAVED_LABEL[card.kind]}</p>
      <b>{card.title}</b>
      {card.body ? <div className={base.msg}>{card.body}</div> : null}
      <p className={styles.out}>
        {mark ? <span aria-hidden="true">{mark}</span> : null}
        {text}
      </p>
    </section>
  );
}

/** The saved part of a chat opened again, above what is asked next. */
export function SavedTalk({ chat, owl }: { chat: OpenedChat; owl: React.ReactNode }) {
  const [now] = useState(() => new Date());
  return (
    <>
      {chat.tainted ? <Note text="This chat read client messages. Check anything you take from it." /> : null}
      <p className={base.fine}>{savedFrom(chat.lastAt, now)}</p>
      {chat.messages.map((m, i) =>
        m.role === 'coach' || m.role === 'tap' ? (
          <div key={m.id} className={base.me}>
            {m.text}
          </div>
        ) : (
          <div key={m.id} className={base.bot}>
            {['sova', 'card'].includes(chat.messages[i - 1]?.role ?? '') ? <span className={styles.noOwl} /> : owl}
            <div className={base.say}>{m.role === 'card' ? <SavedCardView card={m.card} now={now} /> : sovaPieces(m.text).map((p, k) => <Piece key={k} piece={p} />)}</div>
          </div>
        ),
      )}
    </>
  );
}
