import { useLayoutEffect, useRef } from 'react';
import { clockMs, grabPlace, placeShift, scrollerOf, type Place } from './keep-place';

/**
 * Call the returned function right before a tap changes the list (with the tapped row's key, or null): once that change
 * is drawn, the page scrolls by how far the row moved, so it stays where it was on the screen.
 * `marks` and `open` are the state a tap changes. Only a change of those is corrected, once: a later save or refresh
 * render never scrolls the page.
 */
export function useKeepPlace(marks: unknown, open: unknown): (key: string | null) => void {
  const place = useRef<Place | null>(null);
  useLayoutEffect(() => {
    const held = place.current;
    place.current = null;
    const moved = held && placeShift(document, held, clockMs());
    if (moved && moved.shift !== 0) scrollerOf(moved.row).scrollBy({ top: moved.shift, behavior: 'instant' });
  }, [marks, open]);
  return (key) => {
    place.current = grabPlace(document, key, window.innerHeight, clockMs());
  };
}
