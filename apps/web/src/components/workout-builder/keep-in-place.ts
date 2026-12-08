// Keeps an element where it was on screen across a change that rebuilds the list around it (coach report 2026-12-08:
// pressing a Superset chip in a program day's sheet made the whole sheet jump). The chip's cards get new ids on a join
// or split, so they are drawn afresh; this puts the chip back at the height it was pressed at.

type Box = { getBoundingClientRect: () => { top: number } };
type Scrollable = { scrollTop: number; scrollHeight: number; clientHeight: number };
type Node<N> = Box & Scrollable & { parentElement: N | null };

/** The nearest ancestor that scrolls (overflow-y auto or scroll, with more to show), else null (the page). */
export function scrollParent<N extends Node<N>>(el: N, overflowY: (n: N) => string): N | null {
  for (let n = el.parentElement; n; n = n.parentElement) {
    const o = overflowY(n);
    if ((o === 'auto' || o === 'scroll' || o === 'overlay') && n.scrollHeight > n.clientHeight) return n;
  }
  return null;
}

/**
 * Scrolls `el`'s scroller (or `page` when none) so `el` is back at `beforeTop` (its top on screen before the change).
 * Returns the distance scrolled.
 */
export function restoreTop<N extends Node<N>>(el: N, beforeTop: number, overflowY: (n: N) => string, page: Scrollable | null): number {
  const delta = el.getBoundingClientRect().top - beforeTop;
  if (delta === 0) return 0;
  const scroller = scrollParent(el, overflowY) ?? page;
  if (!scroller) return 0;
  const from = scroller.scrollTop;
  scroller.scrollTop = from + delta;
  return scroller.scrollTop - from;
}
