'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { dayLabel, isAlreadyUploaded, mergeById, mergeOutbox, messageYoutubeIds, seenMessageId, thumbPathOf, type PhotoExt } from '@caltracker/shared';
import type { ErrorCode, Message, OutboxItem } from '@caltracker/shared';
import { ErrorText, errorFromText, type FieldError } from '@/components/ui';
import { SharpPhoto } from '@/components/sharp-photo';
import { cx } from '@/components/ui/cx';
import { failureCode } from '@/lib/action-errors';
import type { ActionFailure } from '@/lib/action-result';
import { PhotoError, compressPhoto } from '@/lib/image-resize';
import { Composer, type Draft } from './composer';
import { createReadMarker } from './read-marker';
import { clockTime, useNow, useTimeZone } from './time';
import { useBrowserSupabase, useChanges, useOnWake, type ChangeSpec } from './use-realtime';
import styles from './messages.module.css';

// The thread shared by a client conversation and a group chat: messages, photos, sending and live updates. What
// differs (tables, bucket, who is who) comes in as a ThreadSource.

/** `removed`: a coach removed it. `expired`: its photos are past the 90 days groups keep them. */
export type ThreadMessage = Message & { removed?: boolean; expired?: boolean };

export type ThreadSource = {
  /** The conversation or group id; null when there is nothing to read or send. */
  id: string | null;
  bucket: string;
  signedSeconds: number;
  resignAfterMs: number;
  maxPhotos?: number | undefined;
  maxPhotoBytes?: number | undefined;
  /** A page of messages, newest first. */
  load: (before?: string) => Promise<ThreadMessage[]>;
  /** The other person's last read time (client conversations only). */
  loadReadAt?: (() => Promise<string | null>) | undefined;
  /** `ok: false`: not marked, so it is tried again. */
  markRead: () => Promise<{ ok: boolean }>;
  changes: ChangeSpec[];
  /** A changed row from Realtime: a message, or the other person's read mark. */
  fromChange: (table: ChangeSpec['table'], row: Record<string, unknown>) => { message?: ThreadMessage; readAt?: string };
  photoPaths: (photoId: string, ext?: PhotoExt) => { full: string; thumb: string };
  send: (input: { body: string; imagePaths: string[]; clientMsgId: string }) => Promise<{ ok: true; message: ThreadMessage } | ActionFailure>;
};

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
}: {
  item: ThreadMessage | Pending;
  mine: boolean;
  seen: boolean;
  sender?: string | undefined;
  urls: Record<string, string>;
  timeZone: string;
  onRetry: (p: Pending) => void;
  onRemove?: (() => void) | undefined;
}) {
  const pending = 'state' in item ? item : null;
  const stored: ThreadMessage | null = 'state' in item ? null : item;
  const removed = stored?.removed === true;
  const youtube = removed ? [] : messageYoutubeIds(item.body);
  // A message on its way shows the local files; a sent one shows the full photo, its thumbnail as the placeholder.
  const photos = pending
    ? pending.previews.map((src) => ({ full: src, thumb: undefined }))
    : item.imagePaths.map((p) => ({ full: urls[p], thumb: urls[thumbPathOf(p)] }));
  return (
    <div className={cx(styles.item, mine ? styles.itemMine : styles.itemTheirs)} data-message={pending ? 'pending' : 'sent'}>
      {sender ? <span className={styles.sender}>{sender}</span> : null}
      <div className={cx(styles.bubble, pending?.state === 'failed' && styles.bubbleFailed)}>
        {removed ? <p className={cx(styles.text, styles.gone)}>Message removed</p> : null}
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
        {stored?.expired && !removed ? <p className={cx(styles.text, styles.gone)}>Photo no longer kept</p> : null}
        {youtube.map((id) => (
          <a key={id} className={styles.youtube} href={`https://www.youtube.com/watch?v=${id}`} target="_blank" rel="noreferrer">
            {/* eslint-disable-next-line @next/next/no-img-element -- YouTube's public thumbnail */}
            <img src={`https://img.youtube.com/vi/${id}/hqdefault.jpg`} alt="" loading="lazy" />
            <span>Watch on YouTube</span>
          </a>
        ))}
      </div>
      <div className={styles.meta}>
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
          <time dateTime={item.createdAt}>{clockTime(item.createdAt, timeZone)}</time>
        )}
        {seen ? <span>Seen</span> : null}
        {onRemove && stored && !removed ? (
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
  onRemove?: ((messageId: string, done: () => void) => void) | undefined;
};

export function Thread({ source, me, initial, pageSize, initialReadAt = null, readOnly, logLabel, emptyText, note, initialBody, draftKey, senderName, onRemove }: ThreadProps) {
  const supabase = useBrowserSupabase();
  const timeZone = useTimeZone();
  const [now, refreshNow] = useNow();
  const [messages, setMessages] = useState<ThreadMessage[]>(() => mergeById([], initial));
  const [hasMore, setHasMore] = useState(initial.length >= pageSize);
  const [theirReadAt, setTheirReadAt] = useState(initialReadAt);
  const [pending, setPending] = useState<Pending[]>([]);
  const [tick, setTick] = useState(0);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const sourceRef = useRef(source);
  useEffect(() => {
    sourceRef.current = source;
  });
  const { id } = source;

  // Fresh data from the server (after a router refresh) joins the local copy; it never wipes live messages.
  const [shownRows, setShownRows] = useState(initial);
  if (shownRows !== initial) {
    setShownRows(initial);
    setMessages((prev) => mergeById(prev, initial));
    setTheirReadAt((prev) => (initialReadAt && (!prev || Date.parse(initialReadAt) > Date.parse(prev)) ? initialReadAt : prev));
  }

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
    Promise.all([s.load(), s.loadReadAt?.() ?? Promise.resolve(null)]).then(
      ([latest, read]) => {
        setMessages((prev) => mergeById(prev, latest));
        setTheirReadAt((prev) => (read && (!prev || Date.parse(read) > Date.parse(prev)) ? read : prev));
        markIfVisible(latest);
      },
      () => {
        // Offline for now: the next focus or reconnect tries again.
      },
    );
  }, [id, markIfVisible]);

  useChanges(supabase, `thread-${id ?? 'none'}`, source.changes, {
    onChange: (table, row) => {
      const change = sourceRef.current.fromChange(table, row);
      if (change.message) {
        const m = change.message;
        setMessages((prev) => mergeById(prev, [m]));
        if (m.senderId !== me) markIfVisible([m]);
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

  const items = useMemo(() => {
    const outbox: OutboxItem[] = pending.map(({ clientMsgId, body, imagePaths, createdAt, state }) => ({ clientMsgId, body, imagePaths, createdAt, state }));
    return mergeOutbox(messages, outbox);
  }, [messages, pending]);
  const pendingById = useMemo(() => new Map(pending.map((p) => [p.clientMsgId, p])), [pending]);
  const seenId = useMemo(() => seenMessageId(messages, me, theirReadAt), [messages, me, theirReadAt]);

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
    try {
      const older = await source.load(messages[0]!.createdAt);
      heightBefore.current = listRef.current?.scrollHeight ?? null;
      stick.current = false;
      setMessages((prev) => mergeById(prev, older));
      if (older.length < pageSize) setHasMore(false);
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
      setMessages((prev) => mergeById(prev, [out.message]));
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
    setPending((prev) => [...prev, p]);
    void deliver(p);
  }

  const markRemoved = (messageId: string) =>
    setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, removed: true, body: '', imagePaths: [] } : m)));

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
        onRemove={onRemove && stored ? () => onRemove(stored.id, () => markRemoved(stored.id)) : undefined}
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
        }}
      >
        {hasMore ? (
          <button type="button" className={styles.more} onClick={() => void loadEarlier()} disabled={loadingEarlier}>
            Show earlier messages
          </button>
        ) : null}
        {items.length === 0 ? <p className={styles.placeholder}>{emptyText}</p> : body}
      </div>
      {note ?? <Composer key={draftKey} onSend={send} initialBody={initialBody} draftKey={draftKey} maxPhotos={source.maxPhotos} />}
    </>
  );
}
