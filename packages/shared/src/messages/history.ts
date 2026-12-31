// The messages a chat window holds, as one unbroken run back from the latest, so "Show earlier messages" can continue
// from the oldest one held.
import { mergeFresh } from './chat-view';

type Held = Parameters<typeof mergeFresh>[0][number];

export type History<T> = {
  /** Oldest first. */
  messages: T[];
  /** Ids read as part of a page. A message only heard live does not show that a later page reaches the ones held. */
  paged: ReadonlySet<string>;
  hasMore: boolean;
  /** Goes up each time the run starts again: a page asked for before that no longer continues it. */
  resets: number;
};

export function startHistory<T extends Held>(initial: T[], pageSize: number): History<T> {
  return { messages: mergeFresh([], initial), paged: new Set(initial.map((m) => m.id)), hasMore: initial.length >= pageSize, resets: 0 };
}

/** The latest page, read again. When it is full and does not reach the ones paged, the run starts again from it. */
export function catchUpHistory<T extends Held>(h: History<T>, latest: T[], pageSize: number): History<T> {
  const ids = latest.map((m) => m.id);
  if (latest.length < pageSize || ids.some((id) => h.paged.has(id))) {
    return { ...h, messages: mergeFresh(h.messages, latest), paged: new Set([...h.paged, ...ids]) };
  }
  const from = Math.min(...latest.map((m) => Date.parse(m.createdAt)));
  const newer = h.messages.filter((m) => Date.parse(m.createdAt) >= from);
  return { messages: mergeFresh(newer, latest), paged: new Set(ids), hasMore: true, resets: h.resets + 1 };
}

/** The page before the oldest held; `resets` is what it was when the page was asked for. */
export function earlierHistory<T extends Held>(h: History<T>, older: T[], pageSize: number, resets: number): History<T> {
  if (h.resets !== resets) return h;
  return {
    ...h,
    messages: mergeFresh(h.messages, older),
    paged: new Set([...h.paged, ...older.map((m) => m.id)]),
    hasMore: h.hasMore && older.length >= pageSize,
  };
}

/** One message from a send, an action or Realtime. */
export function liveHistory<T extends Held>(h: History<T>, message: T): History<T> {
  const oldest = h.messages[0];
  const before = h.hasMore && oldest !== undefined && Date.parse(message.createdAt) < Date.parse(oldest.createdAt);
  if (before && !h.messages.some((m) => m.id === message.id)) return h;
  return { ...h, messages: mergeFresh(h.messages, [message]) };
}
