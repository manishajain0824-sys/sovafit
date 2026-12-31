// The messages held for the client's private chat with their coach, with both read marks: the newest page, the
// earlier pages asked for, and what a send or Realtime adds. A fresh read replaces what is held, so an edit or delete missed while the phone
// slept or had no signal still arrives (the hook is tested in use-coach-thread.test.ts).
import { useCallback, useEffect, useRef, useState } from 'react';
import { mergeFresh, type QuoteChange } from '@caltracker/shared';
import { applyIfHeld, applyLive, replaceCoachThread, type CoachMessage, type CoachMessageRow } from './coach-chat-logic';
import { loadAround, loadNewer as fetchNewer } from './chat-search-api';
import { MESSAGE_COLUMNS, PAGE_SIZE, loadEarlier as fetchEarlier, loadMessages, loadReads, toMessage } from './messages-api';

/** A fresh read goes back at most this many pages; anything older is dropped and "Show earlier" reads it again. */
export const HELD_PAGES_MAX = 10;

/**
 * The newest page, then earlier pages back to `oldestHeld`, so a person reading earlier messages keeps their place.
 * Throws when the newest page fails. When an earlier page fails the read stops there: those messages were not
 * checked, so they are not returned (`more` stays true and "Show earlier" asks for them).
 */
async function readThread(conversationId: string, oldestHeld: string | null): Promise<{ rows: CoachMessageRow[]; more: boolean }> {
  const rows = [...(await loadMessages(conversationId))];
  const seen = new Set(rows.map((r) => r.id));
  let more = rows.length >= PAGE_SIZE;
  for (let page = 1; more && oldestHeld !== null && page < HELD_PAGES_MAX; page++) {
    const last = rows[rows.length - 1];
    if (!last || Date.parse(last.created_at) <= Date.parse(oldestHeld)) break;
    const older = await fetchEarlier(conversationId, last.created_at).catch(() => null);
    if (!older) break;
    const fresh = older.filter((r) => !seen.has(r.id));
    for (const r of fresh) {
      seen.add(r.id);
      rows.push(r);
    }
    more = older.length >= PAGE_SIZE;
    // A whole page of repeats (that many messages in one instant): no way further back from here.
    if (fresh.length === 0) break;
  }
  return { rows, more };
}

/**
 * A fresh read: around `at` when the chat was opened at one message (search, "Show in chat") and it can still be read,
 * else the newest page and earlier pages back to `oldestHeld`.
 */
async function readFresh(conversationId: string, oldestHeld: string | null, at: string | null): Promise<{ rows: CoachMessageRow[]; more: boolean; newer: boolean; found: boolean }> {
  if (at !== null) {
    const around = await loadAround<CoachMessageRow>({ kind: 'coach', id: conversationId }, at, MESSAGE_COLUMNS);
    if (around) return { rows: around.rows, more: around.olderMore, newer: around.newerMore, found: true };
  }
  const latest = await readThread(conversationId, at !== null ? null : oldestHeld);
  return { ...latest, newer: false, found: false };
}

type Arrival = { n: number; message: CoachMessage };
const since = (list: readonly Arrival[], n: number) => list.filter((x) => x.n > n).map((x) => x.message);

const later = (a: string | null, b: string | null): string | null => (a === null ? b : b === null ? a : Date.parse(b) > Date.parse(a) ? b : a);

export function useCoachThread(me: string) {
  const [messages, setMessages] = useState<CoachMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [offPage, setOffPage] = useState(0);
  const [quoteChanges, setQuoteChanges] = useState<QuoteChange[]>([]);
  // How far each side has read. Never moves back.
  const [myReadAt, setMyReadAt] = useState<string | null>(null);
  const [theirReadAt, setTheirReadAt] = useState<string | null>(null);
  const held = useRef(messages);
  useEffect(() => {
    held.current = messages;
  });
  const more = useRef(false);
  // Opened at one message: `anchor` is it while newer messages are still to come ("Show newer messages"); every fresh
  // read then reads around it again, and a new message heard live is left for "Show newer" (it would sit below a gap).
  const anchor = useRef<string | null>(null);
  const [hasNewer, setHasNewerState] = useState(false);
  const newer = useRef(false);
  const [jumping, setJumping] = useState(false);
  const setNewer = useCallback((value: boolean) => {
    newer.current = value;
    setHasNewerState(value);
    if (!value) anchor.current = null;
  }, []);
  const setMore = useCallback((value: boolean) => {
    more.current = value;
    setHasMore(value);
  }, []);
  // What a send or Realtime brought, numbered: a read puts back only what arrived while it was on its way (the
  // newest 200 are kept).
  const arrived = useRef<Arrival[]>([]);
  const arrivedCount = useRef(0);
  // Fresh reads: each has a number, and `applied` is the newest one shown.
  const run = useRef(0);
  const applied = useRef(0);

  /** A message from a send or from Realtime (new, edited or deleted). */
  const live = useCallback((message: CoachMessage) => {
    // Not held: new, or an edit or delete off the page, which a quote may be showing.
    if (!held.current.some((m) => m.id === message.id)) {
      setOffPage((n) => n + 1);
      // A new message has no cached quote, so naming it changes nothing.
      setQuoteChanges((prev) => [...prev, { id: message.id, deleted: message.removed === true }]);
    }
    arrived.current = [...arrived.current.slice(-199), { n: ++arrivedCount.current, message }];
    setMessages((prev) => (newer.current ? applyIfHeld(prev, message) : applyLive(prev, message, more.current)));
  }, []);

  /** A read mark heard live, or my own after marking the chat read. */
  const heardRead = useCallback(
    (userId: string, at: string) => {
      if (userId === me) setMyReadAt((prev) => later(prev, at));
      else setTheirReadAt((prev) => later(prev, at));
    },
    [me],
  );

  /**
   * Reads the thread again, as far back as it is held, with both read marks, and shows that in place of what was
   * held. Nothing is shown until both have answered: messages without my read mark would all count as unread (the
   * Today, tab and app icon badges). Answers the ids read; throws when the newest page or the read marks could not be
   * read (nothing changes then). An older read that ends after a newer one was shown is dropped; one that ends after
   * a newer one failed is still shown.
   */
  const read = useCallback(
    async (conversationId: string, fromLatest = false): Promise<{ ids: string[]; found: boolean }> => {
      const mine = ++run.current;
      const from = arrivedCount.current;
      const oldestHeld = fromLatest ? null : (held.current[0]?.createdAt ?? null);
      const [result, reads] = await Promise.all([readFresh(conversationId, oldestHeld, anchor.current), loadReads(conversationId, me)]);
      // Shown over by a later read (which read around the same message): what this read found still holds.
      if (mine < applied.current) return { ids: [], found: result.found };
      applied.current = mine;
      // The read marks go first, so no render has the new messages without them.
      setMyReadAt((prev) => later(prev, reads.mine));
      setTheirReadAt((prev) => later(prev, reads.theirs));
      const fetched = new Set(result.rows.map((r) => r.id));
      // Away from the latest, only changes to the messages read are put back (no new ones below the gap).
      const back = since(arrived.current, from).filter((m) => !result.newer || fetched.has(m.id));
      setMessages(replaceCoachThread(result.rows.map(toMessage), back, result.more));
      setMore(result.more);
      setNewer(result.newer);
      return { ids: result.rows.map((r) => r.id), found: result.found };
    },
    [me, setMore, setNewer],
  );
  const readAgain = useCallback(async (conversationId: string): Promise<string[]> => (await read(conversationId)).ids, [read]);

  /** Opens the chat at one message. `found` is false when it is deleted or out of reach (the latest are shown then). */
  const jumpTo = useCallback(
    (conversationId: string, messageId: string) => {
      anchor.current = messageId;
      setJumping(true);
      return read(conversationId).finally(() => setJumping(false));
    },
    [read],
  );

  /** Back to the newest messages (the chat was left, or I send while away). Nothing happens when not away. */
  const leaveAway = useCallback(
    async (conversationId: string): Promise<string[]> => {
      if (anchor.current === null && !newer.current) return [];
      const was = anchor.current;
      // Still away until the latest are read: that read clears it, and a failed one leaves the chat where it was.
      anchor.current = null;
      try {
        return (await read(conversationId, true)).ids;
      } catch (e) {
        anchor.current = was;
        throw e;
      }
    },
    [read],
  );

  /** "Show newer messages": the next page after the newest held. Answers the ids read. Throws when it fails. */
  const loadNewer = useCallback(
    async (conversationId: string): Promise<string[]> => {
      const newest = held.current[held.current.length - 1];
      if (!newest || !newer.current) return [];
      const shown = applied.current;
      const from = arrivedCount.current;
      const page = await fetchNewer<CoachMessageRow>({ kind: 'coach', id: conversationId }, newest.createdAt, MESSAGE_COLUMNS);
      if (shown !== applied.current) return [];
      // What arrived while the last page was on its way is newer than the page, so it is added too.
      const late = since(arrived.current, from);
      const put = page.more ? applyIfHeld : (list: CoachMessage[], m: CoachMessage) => applyLive(list, m, more.current);
      setMessages((prev) => late.reduce(put, mergeFresh(prev, page.rows.map(toMessage))));
      if (!page.more) setNewer(false);
      return page.rows.map((r) => r.id);
    },
    [setNewer],
  );

  /** "Show earlier messages": one page older than the oldest held. Answers the ids read. Throws when it fails. */
  const loadEarlier = useCallback(
    async (conversationId: string): Promise<string[]> => {
      const oldest = held.current[0];
      if (!oldest) return [];
      const shown = applied.current;
      const from = arrivedCount.current;
      const rows = await fetchEarlier(conversationId, oldest.createdAt);
      // The thread was read again meanwhile: this page continues a list that may no longer be the one held (a fresh
      // read can drop the oldest messages). Dropped whole; "Show earlier" asks again from the new oldest.
      if (shown !== applied.current) return [];
      // A page is as old as its request: an edit or delete heard meanwhile for one of its messages goes back on top.
      setMessages((prev) => since(arrived.current, from).reduce(applyIfHeld, mergeFresh(prev, rows.map(toMessage))));
      if (rows.length < PAGE_SIZE) setMore(false);
      return rows.map((r) => r.id);
    },
    [setMore],
  );

  return { messages, offPage, quoteChanges, hasMore, hasNewer, awayFromLatest: hasNewer || jumping, myReadAt, theirReadAt, live, heardRead, readAgain, loadEarlier, jumpTo, leaveAway, loadNewer };
}
