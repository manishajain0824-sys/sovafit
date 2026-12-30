// The messages held for the client's private chat with their coach, with both read marks: the newest page, the
// earlier pages asked for, and what a send or Realtime adds. A fresh read replaces what is held, so an edit or delete missed while the phone
// slept or had no signal still arrives (the hook is tested in use-coach-thread.test.ts).
import { useCallback, useEffect, useRef, useState } from 'react';
import { mergeFresh } from '@caltracker/shared';
import { applyIfHeld, applyLive, replaceCoachThread, type CoachMessage, type CoachMessageRow } from './coach-chat-logic';
import { PAGE_SIZE, loadEarlier as fetchEarlier, loadMessages, loadReads, toMessage } from './messages-api';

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

type Arrival = { n: number; message: CoachMessage };
const since = (list: readonly Arrival[], n: number) => list.filter((x) => x.n > n).map((x) => x.message);

const later = (a: string | null, b: string | null): string | null => (a === null ? b : b === null ? a : Date.parse(b) > Date.parse(a) ? b : a);

export function useCoachThread(me: string) {
  const [messages, setMessages] = useState<CoachMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [offPage, setOffPage] = useState(0);
  // How far each side has read. Never moves back.
  const [myReadAt, setMyReadAt] = useState<string | null>(null);
  const [theirReadAt, setTheirReadAt] = useState<string | null>(null);
  const held = useRef(messages);
  useEffect(() => {
    held.current = messages;
  });
  const more = useRef(false);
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
    if (!held.current.some((m) => m.id === message.id)) setOffPage((n) => n + 1);
    arrived.current = [...arrived.current.slice(-199), { n: ++arrivedCount.current, message }];
    setMessages((prev) => applyLive(prev, message, more.current));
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
  const readAgain = useCallback(
    async (conversationId: string): Promise<string[]> => {
      const mine = ++run.current;
      const from = arrivedCount.current;
      const [result, reads] = await Promise.all([readThread(conversationId, held.current[0]?.createdAt ?? null), loadReads(conversationId, me)]);
      if (mine < applied.current) return [];
      applied.current = mine;
      // The read marks go first, so no render has the new messages without them.
      setMyReadAt((prev) => later(prev, reads.mine));
      setTheirReadAt((prev) => later(prev, reads.theirs));
      setMessages(replaceCoachThread(result.rows.map(toMessage), since(arrived.current, from), result.more));
      setMore(result.more);
      return result.rows.map((r) => r.id);
    },
    [me, setMore],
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

  return { messages, offPage, hasMore, myReadAt, theirReadAt, live, heardRead, readAgain, loadEarlier };
}
