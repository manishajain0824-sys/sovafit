// The messages held for the client's private chat with their coach, with both read marks: the newest page, the
// earlier pages asked for, and what a send or Realtime adds. A fresh read replaces what is held, so an edit or delete missed while the phone
// slept or had no signal still arrives (the hook is tested in use-coach-thread.test.ts).
import { useCallback, useEffect, useRef, useState } from 'react';
import { mergeFresh } from '@caltracker/shared';
import { applyIfHeld, applyLive, keepEarlierPages, replaceCoachThread, type CoachMessage, type CoachMessageRow } from './coach-chat-logic';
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
/** A page "Show earlier" added; `more`: it was a full page, so there may be older messages still. */
type EarlierPage = { n: number; messages: CoachMessage[]; more: boolean };
const at = (m: { createdAt: string }) => Date.parse(m.createdAt);

const later = (a: string | null, b: string | null): string | null => (a === null ? b : b === null ? a : Date.parse(b) > Date.parse(a) ? b : a);

export function useCoachThread(me: string) {
  const [messages, setMessages] = useState<CoachMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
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
  // The pages "Show earlier" added, numbered the same way: a read that was on its way meanwhile keeps them (the
  // newest HELD_PAGES_MAX are remembered).
  const pages = useRef<EarlierPage[]>([]);
  const pageCount = useRef(0);
  // Fresh reads: each has a number, and `applied` is the newest one shown.
  const run = useRef(0);
  const applied = useRef(0);

  /** A message from a send or from Realtime (new, edited or deleted). */
  const live = useCallback((message: CoachMessage) => {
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
   * a newer one failed is still shown. A page "Show earlier" added while the read was on its way stays under it
   * (keepEarlierPages), so a tap during a read is not undone a moment later.
   */
  const readAgain = useCallback(
    async (conversationId: string): Promise<string[]> => {
      const mine = ++run.current;
      const from = arrivedCount.current;
      const fromPage = pageCount.current;
      const anchor = held.current[0] ?? null;
      const [result, reads] = await Promise.all([readThread(conversationId, anchor?.createdAt ?? null), loadReads(conversationId, me)]);
      if (mine < applied.current) return [];
      applied.current = mine;
      // The read marks go first, so no render has the new messages without them.
      setMyReadAt((prev) => later(prev, reads.mine));
      setTheirReadAt((prev) => later(prev, reads.theirs));
      const heard = since(arrived.current, from);
      const fresh = replaceCoachThread(result.rows.map(toMessage), heard, result.more);
      const added = pages.current.filter((p) => p.n > fromPage);
      // With nothing older left on the server the fresh read is the whole thread: nothing to keep under it.
      const kept = result.more ? keepEarlierPages(fresh, added.map((p) => p.messages), heard, anchor) : null;
      const next = kept ?? fresh;
      const moreNow = kept ? (added[added.length - 1]?.more ?? true) : result.more;
      // Held at once (not only after the next render): a page that ends right now is checked against this list.
      held.current = next;
      setMessages(next);
      setMore(moreNow);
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
      // The thread was read again meanwhile. The page still continues it when that read reached back to where the
      // page begins; when it stopped short (a fresh read can drop the oldest messages) the page is dropped whole,
      // never shown above a gap, and "Show earlier" asks again from the new oldest.
      if (shown !== applied.current) {
        const first = held.current[0];
        if (!first || at(first) > at(oldest)) return [];
      }
      const page = rows.map(toMessage);
      const full = rows.length >= PAGE_SIZE;
      pages.current = [...pages.current.slice(-(HELD_PAGES_MAX - 1)), { n: ++pageCount.current, messages: page, more: full }];
      // A page is as old as its request: an edit or delete heard meanwhile for one of its messages goes back on top.
      const add = (prev: CoachMessage[]) => since(arrived.current, from).reduce(applyIfHeld, mergeFresh(prev, page));
      // Held at once, so a read that starts before the next render reads back as far as this page.
      held.current = add(held.current);
      setMessages(add);
      if (!full) setMore(false);
      return rows.map((r) => r.id);
    },
    [setMore],
  );

  return { messages, hasMore, myReadAt, theirReadAt, live, heardRead, readAgain, loadEarlier };
}
