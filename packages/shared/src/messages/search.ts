// Search and Media in a chat's info (client phone, drawing 2026-12-30): the parts without React or the network.
// What the database returns is already limited by row level security (a group member sees nothing from before they
// joined, after they were removed, or from someone they blocked); deleted messages are filtered by the query and
// again here, so a row that slips through is still never shown.
import { thumbPathOf } from './photos';

/** Fewer letters than this ask nothing (every message would match). */
export const SEARCH_MIN_LETTERS = 2;

/** The words asked for, spaces squeezed; null when there is nothing to ask. */
export function searchTerm(raw: string): string | null {
  const term = raw.trim().replace(/\s+/g, ' ');
  return term.length >= SEARCH_MIN_LETTERS ? term : null;
}

/**
 * A case-insensitive "contains" pattern for the database. `%`, `_` and `\` are taken literally. PostgREST reads `*` as
 * `%` before the database sees it (no escape for that), so a `*` asks for any one letter rather than everything.
 */
export function likePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, (c) => `\\${c}`).replace(/\*/g, '_')}%`;
}

export type HighlightPart = { text: string; hit: boolean };

/** The text split into matching and other parts (every match, case ignored). */
export function highlightParts(text: string, term: string): HighlightPart[] {
  const needle = term.toLowerCase();
  if (needle === '') return [{ text, hit: false }];
  const hay = text.toLowerCase();
  const parts: HighlightPart[] = [];
  let at = 0;
  for (let found = hay.indexOf(needle); found >= 0; found = hay.indexOf(needle, found + needle.length)) {
    if (found > at) parts.push({ text: text.slice(at, found), hit: false });
    parts.push({ text: text.slice(found, found + needle.length), hit: true });
    at = found + needle.length;
  }
  if (at < text.length || parts.length === 0) parts.push({ text: text.slice(at), hit: false });
  return parts;
}

/** Letters kept before the first match of a long message. */
const LEAD = 32;

/** The message on one line, starting a little before its first match when that is far in. */
export function searchSnippet(body: string, term: string): string {
  const flat = body.replace(/\s+/g, ' ').trim();
  const found = term === '' ? -1 : flat.toLowerCase().indexOf(term.toLowerCase());
  if (found <= LEAD * 2) return flat;
  const space = flat.indexOf(' ', found - LEAD);
  const from = space >= 0 && space < found ? space + 1 : found - LEAD;
  return `…${flat.slice(from)}`;
}

/** Never a deleted message (its photos and words are gone too). */
export const shownInSearch = (row: { deleted_at: string | null; images_expired_at?: string | null }): boolean => row.deleted_at === null;

export type MediaRow = { id: string; sender_id: string; body: string; created_at: string; image_paths: readonly string[]; deleted_at: string | null; images_expired_at?: string | null };
export type MediaPhoto = { key: string; messageId: string; path: string; thumbPath: string; senderId: string; caption: string; createdAt: string };

/** Each photo once, in the order of the rows (newest message first); none of a deleted message or expired group photos. */
export function mediaPhotos(rows: readonly MediaRow[]): MediaPhoto[] {
  return rows
    .filter((r) => shownInSearch(r) && (r.images_expired_at ?? null) === null)
    .flatMap((r) =>
      r.image_paths.map((path, i) => ({ key: `${r.id}:${i}`, messageId: r.id, path, thumbPath: thumbPathOf(path), senderId: r.sender_id, caption: r.body.trim(), createdAt: r.created_at })),
    );
}

function dayParts(iso: string, timeZone: string): { y: number; m: number; d: number } {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(new Date(iso));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return { y: get('year'), m: get('month'), d: get('day') };
}

const dayNumber = (p: { y: number; m: number; d: number }) => Date.UTC(p.y, p.m - 1, p.d) / 86_400_000;

/** A result's date: "Today", a weekday within the last six days, "12 Dec" this year, "12 Dec 2025" before. */
export function resultDateLabel(iso: string, nowIso: string, timeZone: string): string {
  const day = dayParts(iso, timeZone);
  const today = dayParts(nowIso, timeZone);
  const ago = dayNumber(today) - dayNumber(day);
  if (ago <= 0) return 'Today';
  const date = new Date(iso);
  if (ago < 7) return new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short' }).format(date);
  const short = new Intl.DateTimeFormat('en-GB', { timeZone, day: 'numeric', month: 'short' }).format(date);
  return day.y === today.y ? short : `${short} ${day.y}`;
}

/** An opened photo's day and time: "12 Dec, 5:36 pm". */
export function photoTimeLabel(iso: string, timeZone: string): string {
  const date = new Date(iso);
  const day = new Intl.DateTimeFormat('en-GB', { timeZone, day: 'numeric', month: 'short' }).format(date);
  const time = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit', hour12: true }).format(date).toLowerCase();
  return `${day}, ${time.replace(/\s+/g, ' ')}`;
}

export type MediaSection<T> = { title: string; items: T[] };

/** Photos by month, newest first: "This month" (unless `thisMonth: false`), the month's name, its year when not this year. */
export function mediaSections<T extends { createdAt: string }>(items: readonly T[], nowIso: string, timeZone: string, opts: { thisMonth?: boolean } = {}): MediaSection<T>[] {
  const now = dayParts(nowIso, timeZone);
  const out: MediaSection<T>[] = [];
  let lastKey = '';
  for (const item of items) {
    const p = dayParts(item.createdAt, timeZone);
    const key = `${p.y}-${p.m}`;
    if (key !== lastKey) {
      const month = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'long' }).format(new Date(Date.UTC(p.y, p.m - 1, 15)));
      const title = p.y === now.y && p.m === now.m && opts.thisMonth !== false ? 'This month' : p.y === now.y ? month : `${month} ${p.y}`;
      out.push({ title, items: [] });
      lastKey = key;
    }
    out[out.length - 1]?.items.push(item);
  }
  return out;
}

/** "3 messages" over the results; "30+ messages" while more pages can still come. */
export const resultCountLabel = (n: number, more: boolean): string => `${n}${more ? '+' : ''} ${n === 1 && !more ? 'message' : 'messages'}`;

/** The number beside Media in the info screen; empty when there are none. */
export const mediaCountLabel = (n: number, more: boolean): string => (n === 0 ? '' : `${n}${more ? '+' : ''}`);
