// Keeps the row the coach is looking at where it was on the screen when rows above it appear, go or change height
// (Findings: a body-map pick adds a row, "Change" opens a menu, a row moves to another section). Browsers only do this
// by themselves in newer Safari versions, so we correct the scroll ourselves. No layout or look change.

/** `rows`: what to hold, best first. `known`: every row there was, so a row that only just appeared can be told apart. */
export type Place = { rows: { key: string; top: number }[]; known: Set<string>; at: number };

/** A place older than this was never followed by a change; it is dropped, not applied to some later render. */
export const PLACE_MAX_AGE_MS = 1500;

const ROW_SELECTOR = '[data-place-key]';

/** The nearest ancestor that scrolls (or the page's own scroller). */
export function scrollerOf(el: Element): HTMLElement {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if (/auto|scroll/.test(oy) && p.scrollHeight > p.clientHeight + 1) return p;
  }
  return (document.scrollingElement ?? document.documentElement) as HTMLElement;
}

const allRows = (root: ParentNode) => [...root.querySelectorAll<HTMLElement>(ROW_SELECTOR)];
const keyOf = (e: HTMLElement) => e.dataset.placeKey ?? '';
const nameOf = (key: string) => key.split('|')[0];

/**
 * The rows to hold, best first: the one with `key` when it is on screen, then every other row fully on screen, top first.
 * A key is `muscle|section`: one muscle can have a row in two sections. `now` is injected for tests.
 */
export function grabPlace(root: ParentNode, key: string | null, viewportHeight: number, now: number): Place | null {
  const rows = allRows(root);
  const seen = rows.flatMap((e) => {
    const r = e.getBoundingClientRect();
    return r.height > 0 && r.top >= 0 && r.bottom <= viewportHeight ? [{ key: keyOf(e), top: r.top }] : [];
  });
  if (seen.length === 0) return null;
  return { rows: [...seen.filter((r) => r.key === key), ...seen.filter((r) => r.key !== key)], known: new Set(rows.map(keyOf)), at: now };
}

/**
 * How far the held row moved since it was grabbed (px; positive = it went down). A row that moved to another section is
 * followed there; one that was taken away hands over to the next held row. Null when all are gone or the place is stale.
 */
export function placeShift(root: ParentNode, place: Place, now: number): { shift: number; row: HTMLElement } | null {
  if (now - place.at > PLACE_MAX_AGE_MS) return null;
  const rows = allRows(root);
  for (const held of place.rows) {
    const row = rows.find((e) => keyOf(e) === held.key) ?? rows.find((e) => nameOf(keyOf(e)) === nameOf(held.key) && !place.known.has(keyOf(e)));
    if (row) return { shift: row.getBoundingClientRect().top - held.top, row };
  }
  return null;
}

/** The clock, kept here so components stay free of impure calls. */
export const clockMs = () => Date.now();
