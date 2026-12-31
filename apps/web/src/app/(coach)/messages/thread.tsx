'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import {
  applyMessageReaction,
  canDeleteMessage,
  canEditMessage,
  canReactToMessage,
  dayLabel,
  deletedLine,
  editedLabel,
  isAlreadyUploaded,
  mergeFresh,
  mergeOutbox,
  messageMenuItems,
  messageReactionSummary,
  messageYoutubeIds,
  nextReactionOnTap,
  reactionPill,
  reactionPillFace,
  reconcileMessageReactions,
  seenMessageId,
  thumbPathOf,
  type MenuItem,
  type MessageReactionRow,
  type PhotoExt,
  type ReactionKey,
  catchUpHistory,
  earlierHistory,
  startHistory,
  type History,
} from '@caltracker/shared';
import type { ErrorCode, Message, OutboxItem } from '@caltracker/shared';
import { ErrorText, errorFromText, type FieldError } from '@/components/ui';
import { SharpPhoto } from '@/components/sharp-photo';
import { cx } from '@/components/ui/cx';
import { failureCode } from '@/lib/action-errors';
import type { ActionFailure } from '@/lib/action-result';
import { PhotoError, compressPhoto } from '@/lib/image-resize';
import { isTouchDevice } from '@/lib/touch-device';
import { useConfirm } from '../community/use-confirm';
import { Composer, type Draft } from './composer';
import { createReadMarker } from './read-marker';
import { clockTime, messageTime, useNow, useTimeZone } from './time';
import { useBrowserSupabase, useChanges, useOnWake, type ChangeSpec } from './use-realtime';
import { EditBar, MessageMenu, ReactionPill, ToolButton, WhoReacted, boxOf, type MenuOpen } from './message-actions';
import { MIN_BESIDE, roomBeside } from './place-popover';
import acts from './message-actions.module.css';
import styles from './messages.module.css';

// The thread shared by a client conversation and a group chat: messages, photos, sending and live updates. What
// differs (tables, bucket, who is who) comes in as a ThreadSource.

/**
 * `removed`: a coach removed it. `selfDeleted`: its sender deleted it. `expired`: its photos are past the 90 days groups
 * keep them. `editedAt` / `deletedAt` come from the server and decide which copy of a message is the newer one.
 */
export type ThreadMessage = Message & {
  removed?: boolean;
  selfDeleted?: boolean;
  expired?: boolean;
  editedAt?: string | null;
  deletedAt?: string | null;
};

/** One person's reaction to one message, as loaded or as a live change. */
export type ReactionEntry = MessageReactionRow & { messageId: string };

/** Reactions, edit and delete (group and private chats). Without them a thread only shows and sends messages. */
export type ThreadActions = {
  /** Archived group, paused or past client: no new reactions or taking one off, no edit; deleting your own still works. */
  archived: boolean;
  /** The hint in the write box. */
  placeholder: string;
  /** Who a delete is for, in the question that asks first. */
  deleteBody: string;
  /** The viewer's own name (for the avatar in "who reacted"). */
  meName: string;
  nameOf: (userId: string) => string;
  loadReactions: (messageIds: string[]) => Promise<ReactionEntry[]>;
  /** `null` takes the reaction off. */
  react: (messageId: string, key: ReactionKey | null) => Promise<{ ok: true; row?: { reaction: ReactionKey | null; updatedAt: string } | null } | ActionFailure>;
  /** `message` is left out when the save worked but reading the row back failed. */
  edit: (messageId: string, body: string) => Promise<{ ok: true; message?: ThreadMessage } | ActionFailure>;
  delete: (messageId: string) => Promise<{ ok: true; message?: ThreadMessage } | ActionFailure>;
  /** The server's clock now (null if unknown): the 15 minutes to edit are counted by it, not by this computer's clock. */
  serverTime?: () => Promise<string | null>;
};

export type ThreadSource = {
  /** The conversation or group id; null when there is nothing to read or send. */
  id: string | null;
  bucket: string;
  signedSeconds: number;
  resignAfterMs: number;
  maxPhotos?: number | undefined;
  maxPhotoBytes?: number | undefined;
  /** Some messages by id (older ones on screen are read again after a reconnect). Left out where nothing needs it. */
  loadMany?: ((ids: string[]) => Promise<ThreadMessage[]>) | undefined;
  /** A page of messages, newest first. */
  load: (before?: string) => Promise<ThreadMessage[]>;
  /** The other person's last read time (client conversations only). */
  loadReadAt?: (() => Promise<string | null>) | undefined;
  /** `ok: false`: not marked, so it is tried again. */
  markRead: () => Promise<{ ok: boolean }>;
  changes: ChangeSpec[];
  /** A changed row from Realtime: a message, or the other person's read mark. */
  fromChange: (table: ChangeSpec['table'], row: Record<string, unknown>) => { message?: ThreadMessage; readAt?: string; reaction?: ReactionEntry };
  photoPaths: (photoId: string, ext?: PhotoExt) => { full: string; thumb: string };
  send: (input: { body: string; imagePaths: string[]; clientMsgId: string }) => Promise<{ ok: true; message: ThreadMessage } | ActionFailure>;
  actions?: ThreadActions | undefined;
};

/**
 * The pill as drawn (react-1): three emojis at most and "99+" over 99. The screen-reader words stay this site's own:
 * the pill opens the who-reacted list, and they count everyone, not only the three shown.
 */
function pillOf(summary: Parameters<typeof reactionPill>[0]) {
  const model = reactionPill(summary);
  const face = reactionPillFace(summary);
  return model && face ? { ...model, emojis: face.emojis, countLabel: face.countLabel } : null;
}

/** What a stored message of an actions-enabled thread needs from the Thread to draw its buttons and pill. */
type BubbleActs = {
  /** Open menu on this message: 'touch' moves the neighbours apart (room above and under), 'mouse' moves nothing. */
  lifted: false | 'mouse' | 'touch';
  roomAbove: number;
  roomBelow: number;
  /** The room opened above this message for the list of who reacted (0: none). */
  whoRoom: number;
  /** Its words are in the edit bar. */
  editing: boolean;
  canReact: boolean;
  /** The menu has something in it (not for a client's photo alone in a private chat). */
  hasMenu: boolean;
  pill: ReturnType<typeof pillOf>;
  onOpen: (el: HTMLElement, mode: 'react' | 'actions', byKeyboard: boolean) => void;
  onHold: (el: HTMLElement) => void;
  onWho: (el: HTMLElement) => void;
};

/** Between the list of who reacted and the message under it. */
const WHO_GAP = 12;
/** Where that list goes beside: the whole message in height (name, bubble and time), the bubble in width. */
function besideBox(itemEl: HTMLElement) {
  const bubble = boxOf(itemEl.querySelector('[data-bubble]') ?? itemEl);
  return { ...boxOf(itemEl), left: bubble.left, width: bubble.width };
}

/** A finger may move this far during a press and hold without cancelling it. */
const HOLD_SLOP_PX = 10;
/**
 * Letting go after a press and hold is not a tap. The menu has opened under the finger by then, so the browser's click
 * would land on a reaction or on the menu (or on a link in the bubble). That one click is dropped, wherever it lands;
 * a new touch or key ends the wait at once.
 */
function dropReleaseClick() {
  const drop = (e: Event) => {
    e.preventDefault();
    if (e.type !== 'click') return;
    e.stopPropagation();
    end();
  };
  const released = () => setTimeout(end, 400); // the click comes straight after the release
  const end = () => {
    for (const type of ['mousedown', 'click']) window.removeEventListener(type, drop, true);
    for (const type of ['pointerup', 'pointercancel']) window.removeEventListener(type, released, true);
    for (const type of ['pointerdown', 'keydown']) window.removeEventListener(type, end, true);
  };
  for (const type of ['mousedown', 'click']) window.addEventListener(type, drop, true);
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, released, true);
  for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, end, true);
}
/** The time of a reaction that only the screen has seen yet: older than any the server can send. */
const GUESS_TIME = '1970-01-01T00:00:00.000Z';
/** Stamp of a delete or edit that only the screen has seen: older than any row the server sends, so the server's wins. */
const LOCAL_STAMP = '1970-01-01T00:00:00.001Z';

type Pending = OutboxItem & { photoIds: string[]; files: File[]; previews: string[]; error?: FieldError | undefined };
type Compressed = { full: Blob; thumb: Blob; ext: PhotoExt };

class SendError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode) {
    super(code);
    this.code = code;
  }
}

/**
 * Short-lived signed URLs for private photos, renewed before they run out and when the window wakes up. A photo the
 * viewer can no longer read (removed meanwhile, with no Realtime event) calls `onUnreadable` once.
 */
function useSignedUrls(source: ThreadSource, paths: string[], tick: number, onUnreadable: () => void): Record<string, string> {
  const supabase = useBrowserSupabase();
  const { bucket, signedSeconds, resignAfterMs } = source;
  const [signed, setSigned] = useState<Record<string, { url: string; at: number }>>({});
  const ref = useRef(signed);
  const unreadable = useRef(onUnreadable);
  const reported = useRef(new Set<string>());
  useEffect(() => {
    ref.current = signed;
    unreadable.current = onUnreadable;
  });
  const key = paths.join('|');
  useEffect(() => {
    const wanted = key ? key.split('|') : [];
    const stale = wanted.filter((p) => {
      const have = ref.current[p];
      return !have || Date.now() - have.at > resignAfterMs;
    });
    if (stale.length === 0) return;
    let cancelled = false;
    void supabase.storage
      .from(bucket)
      .createSignedUrls(stale, signedSeconds)
      .then(({ data }) => {
        if (cancelled || !data) return;
        const at = Date.now();
        setSigned((prev) => {
          const next = { ...prev };
          for (const item of data) if (item.path && item.signedUrl) next[item.path] = { url: item.signedUrl, at };
          return next;
        });
        const lost = data.filter((i) => i.error && i.path && !reported.current.has(i.path));
        if (lost.length === 0) return;
        for (const i of lost) reported.current.add(i.path!);
        unreadable.current();
      });
    return () => {
      cancelled = true;
    };
  }, [supabase, bucket, signedSeconds, resignAfterMs, key, tick]);
  return useMemo(() => Object.fromEntries(Object.entries(signed).map(([p, v]) => [p, v.url])), [signed]);
}

function Bubble({
  item,
  mine,
  seen,
  sender,
  urls,
  timeZone,
  onRetry,
  onRemove,
  menu,
}: {
  item: ThreadMessage | Pending;
  mine: boolean;
  seen: boolean;
  sender?: string | undefined;
  urls: Record<string, string>;
  timeZone: string;
  onRetry: (p: Pending) => void;
  onRemove?: (() => void) | undefined;
  /** Reactions, edit and delete: the buttons beside the bubble, the pill and the press-and-hold. */
  menu?: BubbleActs | undefined;
}) {
  const pending = 'state' in item ? item : null;
  const stored: ThreadMessage | null = 'state' in item ? null : item;
  const removed = stored?.removed === true;
  const selfDeleted = stored?.selfDeleted === true;
  const deleted = removed || selfDeleted;
  const youtube = deleted ? [] : messageYoutubeIds(item.body);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopHold = () => {
    if (hold.current) clearTimeout(hold.current);
    hold.current = null;
  };
  useEffect(() => stopHold, []);
  // A message on its way shows the local files; a sent one shows the full photo, its thumbnail as the placeholder.
  const photos = pending
    ? pending.previews.map((src) => ({ full: src, thumb: undefined }))
    : item.imagePaths.map((p) => ({ full: urls[p], thumb: urls[thumbPathOf(p)] }));
  const live = menu && stored && !deleted ? menu : undefined;
  /** Press and hold opens something. */
  const holds = Boolean(live && (live.canReact || live.hasMenu));
  const edited = menu && stored && !deleted ? editedLabel(stored.editedAt) : null;
  // Press and hold (touch): moves of up to 10 px (a real finger jitters) do not cancel it; once it has fired, the
  // release must not tap anything (dropReleaseClick), and the timer and "contextmenu" (the same hold) open the menu only once.
  const start = useRef<{ x: number; y: number } | null>(null);
  const held = useRef(false);
  const fingerDown = useRef(false);
  const fire = (el: HTMLElement) => {
    stopHold();
    held.current = true;
    // Only a finger that is still down sends a click at its release. A screen reader's long press sends none, and its
    // next click is a real one.
    if (fingerDown.current) dropReleaseClick();
    live?.onHold(el);
  };
  const toolMeta = live?.hasMenu ? (
    <span className={acts.toolMeta} data-bubble-meta-tools>
      <ToolButton kind="more" label="More actions" onOpen={(el, keys) => live.onOpen(el, 'actions', keys)} />
    </span>
  ) : null;
  const pill = live?.pill ? <ReactionPill model={live.pill} onOpen={live.onWho} /> : null;
  const bubble = (
    <div
      ref={bubbleRef}
      data-bubble={menu ? '' : undefined}
      className={cx(styles.bubble, pending?.state === 'failed' && styles.bubbleFailed)}
      onPointerDown={
        holds
          ? (e: ReactPointerEvent) => {
              held.current = false;
              if (e.pointerType !== 'touch' || !bubbleRef.current) return;
              stopHold();
              fingerDown.current = true;
              start.current = { x: e.clientX, y: e.clientY };
              const el = bubbleRef.current;
              hold.current = setTimeout(() => fire(el), 450);
            }
          : undefined
      }
      onPointerUp={
        holds
          ? () => {
              stopHold();
              fingerDown.current = false;
              if (held.current) setTimeout(() => (held.current = false), 400);
            }
          : undefined
      }
      onPointerCancel={
        holds
          ? () => {
              stopHold();
              fingerDown.current = false;
            }
          : undefined
      }
      onPointerMove={
        holds
          ? (e: ReactPointerEvent) => {
              const from = start.current;
              if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > HOLD_SLOP_PX) stopHold();
            }
          : undefined
      }
      onContextMenu={
        holds
          ? (e) => {
              if (!isTouchDevice() || !bubbleRef.current) return;
              e.preventDefault();
              if (!held.current) fire(bubbleRef.current);
            }
          : undefined
      }
    >
      {removed ? <p className={cx(styles.text, styles.gone)}>Message removed</p> : null}
      {selfDeleted ? <p className={cx(styles.text, styles.gone)}>{deletedLine('sender', mine)}</p> : null}
      {photos.length > 0 ? (
        <div className={styles.photos}>
          {photos.map((p, i) => (
            <a key={i} className={styles.photo} href={p.full} target="_blank" rel="noreferrer" aria-label={`Open photo ${i + 1}`}>
              {p.full ? <SharpPhoto full={p.full} thumb={p.thumb} alt={`Photo ${i + 1}`} maxHeight="360px" /> : null}
            </a>
          ))}
        </div>
      ) : null}
      {item.body ? <p className={styles.text}>{item.body}</p> : null}
      {stored?.expired && !deleted ? <p className={cx(styles.text, styles.gone)}>Photo no longer kept</p> : null}
      {youtube.map((id) => (
        <a key={id} className={styles.youtube} href={`https://www.youtube.com/watch?v=${id}`} target="_blank" rel="noreferrer">
          {/* eslint-disable-next-line @next/next/no-img-element -- YouTube's public thumbnail */}
          <img src={`https://img.youtube.com/vi/${id}/hqdefault.jpg`} alt="" loading="lazy" />
          <span>Watch on YouTube</span>
        </a>
      ))}
    </div>
  );
  return (
    <div
      className={cx(styles.item, mine ? styles.itemMine : styles.itemTheirs, menu && acts.acts)}
      data-message={pending ? 'pending' : 'sent'}
      data-message-id={menu ? stored?.id : undefined}
      data-mine={menu ? mine || undefined : undefined}
      data-lifted={live?.lifted || undefined}
      data-editing={live?.editing || undefined}
      data-who-room={live?.whoRoom ? '' : undefined}
      style={live?.whoRoom ? ({ '--who-room': `${live.whoRoom}px` } as React.CSSProperties) : live?.lifted === 'touch' ? ({ '--room-above': `${live.roomAbove}px`, '--room-below': `${live.roomBelow}px` } as React.CSSProperties) : undefined}
    >
      {sender ? <span className={styles.sender}>{sender}</span> : null}
      {live ? (
        <div className={cx(acts.row, mine && acts.rowMine)} data-bubble-row>
          {bubble}
          <span className={acts.tools} data-bubble-tools>
            {live.canReact ? <ToolButton kind="react" label="React" onOpen={(el, keys) => live.onOpen(el, 'react', keys)} /> : null}
            {live.hasMenu ? <ToolButton kind="more" label="More actions" onOpen={(el, keys) => live.onOpen(el, 'actions', keys)} /> : null}
          </span>
        </div>
      ) : (
        bubble
      )}
      {/* Reading and Tab order match what is seen: mine "··· Seen time · Edited 💪", theirs "💪 time · Edited ···". */}
      <div className={cx(styles.meta, live && acts.metaActs)}>
        {mine ? toolMeta : pill}
        {seen && menu ? <span>Seen</span> : null}
        {pending ? (
          pending.state === 'sending' ? (
            <span>Sending…</span>
          ) : (
            <>
              <span>Didn&apos;t send ·</span>
              <button type="button" className={styles.retry} onClick={() => onRetry(pending)}>Retry</button>
            </>
          )
        ) : (
          <time dateTime={item.createdAt}>{(menu ? messageTime : clockTime)(item.createdAt, timeZone)}</time>
        )}
        {edited ? <span>· {edited}</span> : null}
        {seen && !menu ? <span>Seen</span> : null}
        {mine ? pill : toolMeta}
        {onRemove && stored && !deleted && !menu ? (
          <button type="button" className={styles.retry} onClick={onRemove} aria-label="Remove message">
            Remove
          </button>
        ) : null}
      </div>
      {pending?.state === 'failed' && pending.error ? (
        <ErrorText code={pending.error.code} className={styles.error}>
          {pending.error.text}
        </ErrorText>
      ) : null}
    </div>
  );
}

export type ThreadProps = {
  source: ThreadSource;
  me: string;
  /** Latest messages, newest first. */
  initial: ThreadMessage[];
  pageSize: number;
  initialReadAt?: string | null | undefined;
  /** Nothing is marked read. */
  readOnly: boolean;
  logLabel: string;
  emptyText: string;
  /** Shown instead of the reply box (read-only, paused, archived). */
  note?: ReactNode;
  initialBody?: string | undefined;
  draftKey: string;
  /** Who sent a message of someone else (group chats). */
  senderName?: ((userId: string) => string) | undefined;
  /** Coach moderation: ask to remove a message; `done` marks it removed on screen. */
  onRemove?: ((messageId: string, done: () => void, closed: () => void) => void) | undefined;
};

export function Thread({ source, me, initial, pageSize, initialReadAt = null, readOnly, logLabel, emptyText, note, initialBody, draftKey, senderName, onRemove }: ThreadProps) {
  const supabase = useBrowserSupabase();
  const timeZone = useTimeZone();
  const [now, refreshNow] = useNow();
  // The messages held, as one run back from the latest (history.ts): "Show earlier" continues from the oldest.
  const [history, setHistory] = useState<History<ThreadMessage>>(() => startHistory(initial, pageSize));
  const { messages, hasMore } = history;
  const setMessages = useCallback((to: (prev: ThreadMessage[]) => ThreadMessage[]) => setHistory((h) => ({ ...h, messages: to(h.messages) })), []);
  const resets = useRef(history.resets);
  useEffect(() => {
    resets.current = history.resets;
  });
  const [theirReadAt, setTheirReadAt] = useState(initialReadAt);
  const [pending, setPending] = useState<Pending[]>([]);
  const [tick, setTick] = useState(0);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const sourceRef = useRef(source);
  useEffect(() => {
    sourceRef.current = source;
  });
  const { id } = source;
  const actions = source.actions;
  const messagesRef = useRef<ThreadMessage[]>([]);
  // This computer's clock against the server's, measured whenever the page (re)connects, never taken from a cached page.
  const skewMs = useRef(0);
  const serverNow = useCallback(() => new Date(Date.now() + skewMs.current).toISOString(), []);
  const syncClock = useCallback(() => {
    const ask = sourceRef.current.actions?.serverTime;
    if (!ask) return;
    const sent = Date.now();
    ask().then(
      (at) => {
        const t = at ? Date.parse(at) : Number.NaN;
        if (Number.isFinite(t)) skewMs.current = t - (sent + Date.now()) / 2;
      },
      () => undefined,
    );
  }, []);
  const confirm = useConfirm();
  const [reactions, setReactions] = useState<Record<string, MessageReactionRow[]>>({});
  const [menu, setMenu] = useState<(MenuOpen & { touch: boolean; returnTo: HTMLElement | null }) | null>(null);
  const [who, setWho] = useState<{ id: string; anchor: ReturnType<typeof boxOf>; bounds: ReturnType<typeof boxOf>; mine: boolean; room: number; returnTo: HTMLElement } | null>(null);
  const [editing, setEditing] = useState<{ id: string; body: string; createdAt: string } | null>(null);
  const [actionError, setActionError] = useState<ErrorCode | null>(null);
  const reactionsAsked = useRef(new Set<string>());
  // When a live change or my own tap last touched a person's reaction (a counter), so a read that began earlier
  // never removes or replaces what is newer than it.
  const reactionEpoch = useRef(0);
  const reactionTouched = useRef(new Map<string, number>());
  const touchReaction = (messageId: string, userId: string) => reactionTouched.current.set(`${messageId}:${userId}`, ++reactionEpoch.current);
  // Reads of reactions are numbered per message when they START; an answer older than the last one applied is ignored.
  const readCount = useRef(0);
  const readApplied = useRef(new Map<string, number>());

  // Fresh data from the server (after a router refresh) joins the local copy; it never wipes live messages.
  const [shownRows, setShownRows] = useState(initial);
  if (shownRows !== initial) {
    setShownRows(initial);
    setHistory((h) => catchUpHistory(h, initial, pageSize));
    setTheirReadAt((prev) => (initialReadAt && (!prev || Date.parse(initialReadAt) > Date.parse(prev)) ? initialReadAt : prev));
  }

  useEffect(() => {
    messagesRef.current = messages;
  });
  const listRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const heightBefore = useRef<number | null>(null);
  const compressed = useRef(new Map<string, Compressed[]>());
  const pendingRef = useRef(pending);
  useEffect(() => {
    pendingRef.current = pending;
  });
  useEffect(
    () => () => {
      for (const p of pendingRef.current) p.previews.forEach((u) => URL.revokeObjectURL(u));
    },
    [],
  );

  // Marked when it opens and for each new message of someone else's; every mark makes the inbox read itself again.
  const marker = useRef<{ id: string; seen: ReturnType<typeof createReadMarker> } | null>(null);
  const markIfVisible = useCallback(
    (list: readonly ThreadMessage[]) => {
      if (readOnly || !id) return;
      if (marker.current?.id !== id) {
        marker.current = {
          id,
          seen: createReadMarker({
            mark: async () => (await sourceRef.current.markRead()).ok,
            canMark: () => document.visibilityState === 'visible',
          }),
        };
      }
      marker.current.seen(list.filter((m) => m.senderId !== me));
    },
    [readOnly, id, me],
  );
  const opened = useRef(initial);
  useEffect(() => {
    markIfVisible(opened.current);
  }, [markIfVisible]);

  /** Catches up on anything Realtime missed (a sleeping laptop, a dropped connection, a removed message). */
  const refetch = useCallback(() => {
    if (!id) return;
    const s = sourceRef.current;
    syncClock();
    Promise.all([s.load(), s.loadReadAt?.() ?? Promise.resolve(null)]).then(
      ([latest, read]) => {
        setHistory((h) => catchUpHistory(h, latest, pageSize));
        // Older messages on screen are not in that page: read them again, so an edit or delete made meanwhile shows.
        const newest = new Set(latest.map((m) => m.id));
        const older = messagesRef.current.filter((m) => !m.deletedAt && !newest.has(m.id)).map((m) => m.id);
        if (s.loadMany) {
          for (let i = 0; i < older.length; i += 100) {
            s.loadMany(older.slice(i, i + 100)).then(
              (rows) => setMessages((prev) => mergeFresh(prev, rows)),
              () => undefined,
            );
          }
        }
        setTheirReadAt((prev) => (read && (!prev || Date.parse(read) > Date.parse(prev)) ? read : prev));
        markIfVisible(latest);
        // Reactions may have changed while we were away (nothing replays a missed change).
        reactionsAsked.current.clear();
      },
      () => {
        // Offline for now: the next focus or reconnect tries again.
      },
    );
  }, [id, markIfVisible, syncClock, pageSize]);

  useChanges(supabase, `thread-${id ?? 'none'}`, source.changes, {
    onChange: (table, row) => {
      const change = sourceRef.current.fromChange(table, row);
      if (change.message) {
        const m = change.message;
        setMessages((prev) => mergeFresh(prev, [m]));
        if (m.senderId !== me) markIfVisible([m]);
      }
      if (change.reaction) {
        const { messageId, ...row } = change.reaction;
        touchReaction(messageId, row.userId);
        setReactions((prev) => ({ ...prev, [messageId]: applyMessageReaction(prev[messageId] ?? [], row) }));
      }
      if (change.readAt) {
        const at = change.readAt;
        setTheirReadAt((prev) => (!prev || Date.parse(at) > Date.parse(prev) ? at : prev));
      }
    },
    onReady: refetch,
  });
  useOnWake(() => {
    refreshNow();
    setTick((t) => t + 1);
    refetch();
  });
  // Links are short-lived, so a window left open renews them too.
  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), source.resignAfterMs + 1000);
    return () => clearInterval(timer);
  }, [source.resignAfterMs]);

  // Reactions of the messages on screen: asked for once per message, and again after a reconnect.
  useEffect(() => {
    if (!actions) return;
    const wanted = messages.filter((m) => !m.deletedAt && !m.removed && !m.selfDeleted && !reactionsAsked.current.has(m.id)).map((m) => m.id);
    for (let i = 0; i < wanted.length; i += 100) {
      const chunk = wanted.slice(i, i + 100);
      for (const m of chunk) reactionsAsked.current.add(m);
      const began = reactionEpoch.current;
      const seq = ++readCount.current;
      sourceRef.current.actions?.loadReactions(chunk).then(
        (entries) => {
          // An answer older than one already applied for the message is dropped (a failed read never counts as applied).
          const fresh = chunk.filter((m) => seq > (readApplied.current.get(m) ?? 0));
          for (const m of fresh) readApplied.current.set(m, seq);
          // My own tap wins over the answer while it is being saved, and when made after this read began.
          const mine = new Set(fresh.filter((m) => (reactTaps.current.get(m)?.inFlight ?? 0) > 0 || (reactionTouched.current.get(`${m}:${me}`) ?? 0) > began));
          setReactions((prev) => {
            // The read gives only reactions still on: for each message asked about, what is held and not in it was
            // taken off while the page was away, unless a change newer than this read began says otherwise.
            const next = { ...prev };
            for (const m of fresh) {
              const snapshot = entries.filter((e) => e.messageId === m).map((e) => ({ userId: e.userId, reaction: e.reaction, updatedAt: e.updatedAt, name: e.name }));
              next[m] = reconcileMessageReactions(next[m] ?? [], snapshot, (userId) => (reactionTouched.current.get(`${m}:${userId}`) ?? 0) <= began, (userId) => userId === me && mine.has(m));
            }
            return next;
          });
        },
        () => {
          for (const m of chunk) reactionsAsked.current.delete(m);
        },
      );
    }
  }, [actions, messages, tick, me]);

  const items = useMemo(() => {
    const outbox: OutboxItem[] = pending.map(({ clientMsgId, body, imagePaths, createdAt, state }) => ({ clientMsgId, body, imagePaths, createdAt, state }));
    return mergeOutbox(messages, outbox);
  }, [messages, pending]);
  const pendingById = useMemo(() => new Map(pending.map((p) => [p.clientMsgId, p])), [pending]);
  const seenId = useMemo(() => seenMessageId(messages.filter((m) => !m.deletedAt), me, theirReadAt), [messages, me, theirReadAt]);

  const allPaths = useMemo(() => {
    const out = new Set<string>();
    for (const m of messages) for (const p of m.imagePaths) out.add(p).add(thumbPathOf(p));
    return [...out];
  }, [messages]);
  const urls = useSignedUrls(source, allPaths, tick, refetch);

  // Stay at the bottom for new messages unless the coach scrolled up; keep the place after loading earlier ones.
  const lastKey = items.at(-1)?.clientMsgId;
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    if (heightBefore.current !== null) {
      el.scrollTop += el.scrollHeight - heightBefore.current;
      heightBefore.current = null;
    } else if (stick.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [lastKey, items.length, pending.length]);

  async function loadEarlier() {
    if (!id || messages.length === 0) return;
    setLoadingEarlier(true);
    const asked = history.resets;
    try {
      const older = await source.load(messages[0]!.createdAt);
      // Started again meanwhile: this page no longer continues what is held.
      if (resets.current !== asked) return;
      heightBefore.current = listRef.current?.scrollHeight ?? null;
      stick.current = false;
      setHistory((h) => earlierHistory(h, older, pageSize, asked));
    } catch {
      // Stays as it was; the button is still there to try again.
    } finally {
      setLoadingEarlier(false);
    }
  }

  async function deliver(p: Pending) {
    if (!id) return;
    setPending((prev) => prev.map((x) => (x.clientMsgId === p.clientMsgId ? { ...x, state: 'sending', error: undefined } : x)));
    try {
      let imagePaths: string[] = [];
      if (p.files.length > 0) {
        let blobs = compressed.current.get(p.clientMsgId);
        if (!blobs) {
          blobs = await Promise.all(p.files.map((f) => compressPhoto(f, source.maxPhotoBytes)));
          compressed.current.set(p.clientMsgId, blobs);
        }
        // The extension depends on what the browser could encode, so the paths are known only now.
        imagePaths = [];
        for (const [i, b] of blobs.entries()) {
          const paths = source.photoPaths(p.photoIds[i]!, b.ext);
          imagePaths.push(paths.full);
          const type = b.full.type;
          for (const [path, blob] of [[paths.full, b.full], [paths.thumb, b.thumb]] as const) {
            const { error } = await supabase.storage.from(source.bucket).upload(path, blob, { contentType: type, upsert: false });
            // A retry finds the photo already there: that is a success.
            if (error && !isAlreadyUploaded(error)) throw new SendError('message_photo_upload_failed');
          }
        }
      }
      const out = await source.send({ body: p.body, imagePaths, clientMsgId: p.clientMsgId });
      if (!out.ok) throw new SendError(out.code);
      setMessages((prev) => mergeFresh(prev, [out.message]));
      compressed.current.delete(p.clientMsgId);
      setPending((prev) => prev.filter((x) => x.clientMsgId !== p.clientMsgId));
      p.previews.forEach((u) => URL.revokeObjectURL(u));
    } catch (e) {
      const error: FieldError =
        e instanceof SendError ? { code: e.code } : e instanceof PhotoError ? errorFromText(e.message, 'photo_unusable') : { code: failureCode(e, 'message_send_failed') };
      setPending((prev) => prev.map((x) => (x.clientMsgId === p.clientMsgId ? { ...x, state: 'failed', error } : x)));
    }
  }

  function send(draft: Draft) {
    if (!id) return;
    const photoIds = draft.files.map(() => crypto.randomUUID());
    const p: Pending = {
      clientMsgId: crypto.randomUUID(),
      body: draft.body.trim(),
      imagePaths: photoIds.map((photo) => source.photoPaths(photo).full),
      createdAt: new Date().toISOString(),
      state: 'sending',
      photoIds,
      files: draft.files,
      previews: draft.files.map((f) => URL.createObjectURL(f)),
    };
    stick.current = true;
    setActionError(null);
    setPending((prev) => [...prev, p]);
    void deliver(p);
  }

  const messageById = (messageId: string) => messages.find((m) => m.id === messageId);
  const isGone = (messageId: string) => Boolean(messageById(messageId)?.deletedAt);

  /** Puts focus on a message's ··· button (the one that is on screen), else its smiley, else the message itself (it was deleted). */
  function focusMore(messageId: string) {
    // Two frames: a closing pop-up puts focus back where it came from first, and this goes after it.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const itemEl = listRef.current?.querySelector<HTMLElement>(`[data-message-id="${messageId}"]`);
        if (!itemEl) return;
        const tools = [...itemEl.querySelectorAll<HTMLElement>('[data-tool="more"]'), ...itemEl.querySelectorAll<HTMLElement>('[data-tool="react"]')];
        const to = tools.find((el) => el.getClientRects().length > 0) ?? tools[0] ?? itemEl;
        if (to === itemEl) itemEl.tabIndex = -1;
        to.focus();
      }),
    );
  }

  function closeMenu(restoreFocus = true) {
    const back = menu?.returnTo;
    const messageId = menu?.id;
    setMenu(null);
    if (!restoreFocus || !messageId) return;
    // Back to the button that opened it; after a press and hold (a bubble cannot take focus) to the message's ···.
    if (back?.isConnected && back.hasAttribute('data-tool')) requestAnimationFrame(() => back.focus());
    else focusMore(messageId);
  }

  function openMenu(messageId: string, trigger: HTMLElement, mode: 'react' | 'actions' | 'both', byKeyboard = false) {
    const m = messageById(messageId);
    if (!actions || !m) return;
    const itemEl = trigger.closest<HTMLElement>('[data-message-id]');
    const bubbleEl = itemEl?.querySelector<HTMLElement>('[data-bubble]') ?? trigger;
    // Touch (press and hold, or ···): the bubble is lifted and shows both the row and the menu.
    const touch = mode === 'both' || isTouchDevice();
    const mineMsg = m.senderId === me;
    setWho(null);
    setActionError(null);
    setMenu({
      id: m.id,
      mode: touch ? 'both' : mode,
      anchor: boxOf(trigger),
      bubble: boxOf(bubbleEl),
      mine: mineMsg,
      touch,
      byKeyboard,
      returnTo: trigger.hasAttribute('data-tool') ? trigger : null,
      canReact: canReactToMessage({ deleted: Boolean(m.deletedAt), archived: actions.archived }),
      myReaction: (reactions[m.id] ?? []).find((r) => r.userId === me)?.reaction ?? null,
      items: messageMenuItems({
        mine: mineMsg,
        deleted: Boolean(m.deletedAt),
        archived: actions.archived,
        editable: canEditMessage({ senderId: m.senderId, viewerId: me, createdAt: m.createdAt, deletedAt: m.deletedAt ?? null }, serverNow()),
        deletable: canDeleteMessage({ senderId: m.senderId, viewerId: me, createdAt: m.createdAt, deletedAt: m.deletedAt ?? null }, serverNow()),
        hasWords: m.body.trim() !== '',
        canRemove: onRemove !== undefined,
      }),
    });
  }

  /** Measures the lifted bubble again (after the neighbours moved apart, and after every scroll) so the row and menu follow it. */
  const remeasure = useCallback(() => {
    setMenu((cur) => {
      if (!cur?.touch) return cur;
      const el = listRef.current?.querySelector<HTMLElement>(`[data-message-id="${cur.id}"] [data-bubble]`);
      return el ? { ...cur, bubble: boxOf(el) } : cur;
    });
  }, []);
  const liftedId = menu?.touch ? menu.id : null;
  useLayoutEffect(() => {
    if (!liftedId) return;
    // The room above and under is in place by now: bring the message to the middle, then measure.
    listRef.current?.querySelector<HTMLElement>(`[data-message-id="${liftedId}"]`)?.scrollIntoView?.({ block: 'center' });
    remeasure();
  }, [liftedId, remeasure]);

  /**
   * iPad: the messages move apart, so the list of who reacted sits above its message and covers none of them. On a
   * computer it lies over the chat, and they move apart only when a tall message leaves too little room beside it. (At
   * phone width it is a bottom sheet.)
   */
  const openWhoRoom = useCallback((height: number) => {
    if (window.innerWidth < 600) return;
    setWho((cur) => (cur && (isTouchDevice() || roomBeside(cur.anchor, cur.bounds) < Math.min(height, MIN_BESIDE)) ? { ...cur, room: Math.ceil(height) + WHO_GAP } : cur));
  }, []);
  // The last reaction was taken off (or the message deleted) while the list was open: it closes, and so does its room.
  if (who && (isGone(who.id) || !(reactions[who.id] ?? []).some((r) => r.reaction !== null))) setWho(null);
  // However the list closed: focus goes back to the pill, or to the message when the pill is gone too.
  const openWho = useRef<{ id: string; returnTo: HTMLElement } | null>(null);
  useEffect(() => {
    const closed = who ? null : openWho.current;
    openWho.current = who;
    if (!closed) return;
    if (closed.returnTo.isConnected) requestAnimationFrame(() => closed.returnTo.focus());
    else focusMore(closed.id);
  }, [who]);
  // Its message was deleted while the menu was open: the menu is gone, and focus goes to the deleted line.
  const menuGone = menu && isGone(menu.id) ? menu.id : null;
  useEffect(() => {
    if (menuGone) focusMore(menuGone);
  }, [menuGone]);
  const whoId = who?.id ?? null;
  const whoRoom = who?.room ?? 0;
  useLayoutEffect(() => {
    const list = listRef.current;
    const itemEl = whoId && list?.querySelector<HTMLElement>(`[data-message-id="${whoId}"]`);
    if (!list || !itemEl || !whoRoom) return;
    const before = list.scrollTop;
    const pane = list.getBoundingClientRect();
    // The message's end into view first, then the list above it (the list wins when both do not fit).
    list.scrollTop += Math.max(0, itemEl.getBoundingClientRect().bottom - pane.bottom);
    list.scrollTop += Math.min(0, itemEl.getBoundingClientRect().top - whoRoom - pane.top);
    setWho((cur) => (cur?.id === whoId ? { ...cur, anchor: besideBox(itemEl) } : cur));
    return () => {
      // The room is gone by now: back to where the coach was reading.
      list.scrollTop = before;
    };
  }, [whoId, whoRoom]);

  // Per message: the newest tap, the last row the server accepted (what an undo goes back to) and its tap number.
  const reactTaps = useRef(new Map<string, { latest: number; settled: MessageReactionRow | undefined; settledAt: number; inFlight: number }>());
  async function react(messageId: string, key: ReactionKey | null) {
    if (!actions) return;
    const mine = (list: MessageReactionRow[] | undefined) => (list ?? []).find((r) => r.userId === me);
    const put = (row: MessageReactionRow | undefined) => {
      touchReaction(messageId, me);
      setReactions((prev) => ({ ...prev, [messageId]: [...(prev[messageId] ?? []).filter((r) => r.userId !== me), ...(row ? [row] : [])] }));
    };
    // The same, but never over a newer change that arrived live meanwhile (from another device of mine).
    const putUnlessNewer = (row: MessageReactionRow | undefined) => {
      touchReaction(messageId, me);
      setReactions((prev) => {
        const held = mine(prev[messageId]);
        if (held && held.updatedAt !== GUESS_TIME && (!row || Date.parse(held.updatedAt) > Date.parse(row.updatedAt))) return prev;
        return { ...prev, [messageId]: [...(prev[messageId] ?? []).filter((r) => r.userId !== me), ...(row ? [row] : [])] };
      });
    };
    let taps = reactTaps.current.get(messageId);
    if (!taps) {
      taps = { latest: 0, settled: mine(reactions[messageId]), settledAt: 0, inFlight: 0 };
      reactTaps.current.set(messageId, taps);
    }
    // Nothing on its way: what shows now is real, including a change made on another device since the last tap.
    if (taps.inFlight === 0) taps.settled = mine(reactions[messageId]);
    taps.inFlight += 1;
    const tap = ++taps.latest;
    const before = mine(reactions[messageId]);
    // The guess uses the oldest possible time: any change that arrives live (including the server's copy of this one) is newer.
    const guess: MessageReactionRow | undefined = key === null ? (before ? { ...before, reaction: null, updatedAt: GUESS_TIME } : undefined) : { userId: me, reaction: key, updatedAt: GUESS_TIME, name: actions.meName };
    put(guess);
    setActionError(null);
    // Nothing waits in a queue. Only the newest tap may undo, and it goes back to the last row the server accepted.
    const undo = (code: ErrorCode) => {
      if (tap !== taps.latest) return;
      putUnlessNewer(taps.settled);
      setActionError(code);
      if (code === 'message_gone') refetch();
    };
    try {
      const r = await actions.react(messageId, key);
      if (!r.ok) return undo(r.code);
      if (tap > taps.settledAt) {
        taps.settledAt = tap;
        // The server's row wins over the guess (and over this computer's clock).
        taps.settled = r.row ? { userId: me, reaction: r.row.reaction, updatedAt: r.row.updatedAt, name: actions.meName } : guess;
      }
      if (tap === taps.latest && r.row !== undefined) putUnlessNewer(r.row ? { userId: me, reaction: r.row.reaction, updatedAt: r.row.updatedAt, name: actions.meName } : undefined);
    } catch (e) {
      undo(failureCode(e, 'message_react_failed'));
    } finally {
      taps.inFlight -= 1;
      // The end of a save counts as a touch too (a failed read-back puts nothing): a read that began before it never overrides it.
      touchReaction(messageId, me);
    }
  }

  async function saveEdit(messageId: string, body: string): Promise<ErrorCode | null> {
    if (!actions) return 'request_invalid';
    try {
      const r = await actions.edit(messageId, body);
      if (r.ok) {
        const row = r.message;
        if (row) setMessages((prev) => mergeFresh(prev, [row]));
        else {
          // Saved, but the row could not be read back: show the new words with Edited, then read it again.
          setMessages((prev) => prev.map((m) => (m.id === messageId && !m.deletedAt ? { ...m, body, editedAt: LOCAL_STAMP } : m)));
          readAgain(messageId);
        }
        setEditing(null);
        focusMore(messageId);
        return null;
      }
      if (r.code === 'message_gone') refetch();
      return r.code;
    } catch (e) {
      return failureCode(e, 'message_edit_failed');
    }
  }

  /** Reads one message again from the server (after a save whose read-back failed, or a coach's Remove). */
  function readAgain(messageId: string) {
    sourceRef.current.loadMany?.([messageId]).then(
      (rows) => setMessages((prev) => mergeFresh(prev, rows)),
      () => undefined,
    );
  }

  function askDelete(messageId: string) {
    if (!actions) return;
    confirm.ask({
      historyId: `delete-message-${messageId}`,
      title: 'Delete this message?',
      body: actions.deleteBody,
      confirmLabel: 'Delete message',
      onClosed: () => focusMore(messageId),
      onConfirm: async () => {
        try {
          const r = await actions.delete(messageId);
          if (r.ok) {
            const row = r.message;
            if (row) setMessages((prev) => mergeFresh(prev, [row]));
            else {
              // Deleted, but the row could not be read back: draw the deleted line, then read it again.
              setMessages((prev) => prev.map((m) => (m.id === messageId && !m.deletedAt ? { ...m, selfDeleted: true, body: '', imagePaths: [], deletedAt: LOCAL_STAMP } : m)));
              readAgain(messageId);
            }
            // Deleting the message you are editing closes the edit bar too.
            setEditing((cur) => (cur?.id === messageId ? null : cur));
            return { ok: true as const };
          }
          // Already gone (a coach removed it): the question closes and the deleted line shows.
          if (r.code === 'message_gone') {
            refetch();
            return { ok: true as const };
          }
          return r;
        } catch (e) {
          return { ok: false as const, code: failureCode(e, 'message_delete_failed') };
        }
      },
    });
  }

  function pick(item: MenuItem) {
    const m = menu && messageById(menu.id);
    if (!m) return closeMenu();
    if (item === 'copy') {
      void navigator.clipboard?.writeText(m.body).catch(() => undefined);
      return closeMenu();
    }
    if (item === 'edit') {
      setMenu(null);
      setEditing({ id: m.id, body: m.body, createdAt: m.createdAt });
      return;
    }
    closeMenu();
    if (item === 'delete') askDelete(m.id);
    else onRemove?.(m.id, () => markRemoved(m.id), () => focusMore(m.id));
  }

  // An already deleted row is left alone (the sender may have deleted it while the question was open). The stamp is
  // older than any server row, so the server's own row, read again right after, always wins.
  const markRemoved = (messageId: string) => {
    setMessages((prev) => prev.map((m) => (m.id === messageId && !m.deletedAt ? { ...m, removed: true, body: '', imagePaths: [], deletedAt: LOCAL_STAMP } : m)));
    readAgain(messageId);
  };

  // Day dividers between messages of different days.
  const body: ReactNode[] = [];
  let lastDay = '';
  for (const item of items) {
    const label = dayLabel(item.createdAt, now, timeZone);
    if (label !== lastDay) {
      body.push(<div key={`day-${item.createdAt}`} className={styles.day}>{label}</div>);
      lastDay = label;
    }
    const p = pendingById.get(item.clientMsgId);
    const stored: ThreadMessage | null = 'id' in item ? item : null;
    // A pending item whose server copy has arrived is already merged away; `stored` is the one to show then.
    const shown: ThreadMessage | Pending | undefined = stored ?? p;
    if (!shown) continue;
    const mine = stored ? stored.senderId === me : true;
    body.push(
      <Bubble
        key={item.clientMsgId}
        item={shown}
        mine={mine}
        sender={!mine && stored && senderName ? senderName(stored.senderId) : undefined}
        seen={stored !== null && stored.id === seenId}
        urls={urls}
        timeZone={timeZone}
        onRetry={(x) => void deliver(x)}
        onRemove={onRemove && stored ? () => onRemove(stored.id, () => markRemoved(stored.id), () => focusMore(stored.id)) : undefined}
        menu={
          actions && stored
            ? {
                lifted: menu?.id === stored.id ? (menu.touch ? 'touch' : 'mouse') : false,
                roomAbove: menu?.canReact ? 60 : 0,
                roomBelow: menu?.items.length ? menu.items.length * 44 + 24 : 0,
                whoRoom: who?.id === stored.id ? who.room : 0,
                editing: editing?.id === stored.id,
                canReact: canReactToMessage({ deleted: Boolean(stored.deletedAt), archived: actions.archived }),
                hasMenu: mine || onRemove !== undefined || stored.body.trim() !== '',
                pill: stored.deletedAt ? null : pillOf(messageReactionSummary(reactions[stored.id] ?? [], me)),
                onOpen: (el, mode, byKeyboard) => openMenu(stored.id, el, mode, byKeyboard),
                onHold: (el) => openMenu(stored.id, el, 'both'),
                onWho: (el) => {
                  setMenu(null);
                  setActionError(null);
                  const itemEl = el.closest<HTMLElement>('[data-message-id]') ?? el;
                  setWho({ id: stored.id, anchor: besideBox(itemEl), bounds: boxOf(listRef.current ?? document.documentElement), mine, room: 0, returnTo: el });
                },
              }
            : undefined
        }
      />,
    );
  }

  return (
    <>
      <div
        ref={listRef}
        className={styles.messages}
        role="log"
        aria-label={logLabel}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          remeasure();
        }}
      >
        {hasMore ? (
          <button type="button" className={styles.more} onClick={() => void loadEarlier()} disabled={loadingEarlier}>
            Show earlier messages
          </button>
        ) : null}
        {items.length === 0 ? <p className={styles.placeholder}>{emptyText}</p> : body}
      </div>
      {actionError ? <ErrorText code={actionError} className={acts.actionError} /> : null}
      {editing ? (
        <EditBar key={editing.id} original={editing.body} createdAt={editing.createdAt} now={serverNow} onSave={(body) => saveEdit(editing.id, body)} onCancel={() => {
          setEditing(null);
          focusMore(editing.id);
        }} />
      ) : null}
      {note ??
        (actions ? (
          // Kept mounted while editing (photos in the box would be lost), but hidden and out of reach.
          <div className={acts.composerWrap} hidden={editing !== null} inert={editing !== null}>
            <Composer key={draftKey} onSend={send} initialBody={initialBody} draftKey={draftKey} maxPhotos={source.maxPhotos} placeholder={actions.placeholder} />
          </div>
        ) : (
          <Composer key={draftKey} onSend={send} initialBody={initialBody} draftKey={draftKey} maxPhotos={source.maxPhotos} />
        ))}
      {menu && !isGone(menu.id) ? (
        <MessageMenu open={menu} touch={menu.touch} onReact={(key) => {
          const next = nextReactionOnTap(reactions[menu.id] ?? [], me, key);
          closeMenu();
          void react(menu.id, next);
        }} onPick={pick} onClose={() => closeMenu()} />
      ) : null}
      {who && actions ? (
        <WhoReacted
          rows={(reactions[who.id] ?? []).filter((r) => r.reaction !== null)}
          viewerId={me}
          viewerName={actions.meName}
          nameOf={actions.nameOf}
          anchor={who.anchor}
          bounds={who.bounds}
          align={who.mine ? 'end' : 'start'}
          onSize={openWhoRoom}
          canTakeOff={!actions.archived}
          onTakeOff={() => {
            void react(who.id, null);
            setWho(null);
          }}
          onClose={() => setWho(null)}
        />
      ) : null}
      {confirm.dialog}
    </>
  );
}
