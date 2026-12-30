import { useLayoutEffect, useRef } from 'react';

/** The smallest a name gets; a word still wider than its day is cut with "…" (CSS). */
const MIN_PX = 11;

/** Shrinks the text until its widest word fits the box (the CSS breaks between words only). */
function fit(el: HTMLElement) {
  el.style.fontSize = '';
  if (el.clientWidth === 0) return; // hidden: the phone strip has no names
  let size = parseFloat(getComputedStyle(el).fontSize) || 13;
  while (el.scrollWidth > el.clientWidth && size > MIN_PX) {
    size = Math.max(MIN_PX, Math.min(size - 0.1, Math.floor((size * el.clientWidth * 10) / el.scrollWidth) / 10));
    el.style.fontSize = `${size.toFixed(1)}px`;
  }
}

/** A workout's name in a calendar day: never broken inside a word, never under 11 px, at most 3 lines. */
export function FitName({ name, className }: { name: string; className?: string | undefined }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    fit(el);
    let live = true;
    // The web font can arrive after the first measure.
    void document.fonts?.ready.then(() => live && fit(el));
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => fit(el));
    observer?.observe(el);
    return () => {
      live = false;
      observer?.disconnect();
    };
  }, [name]);
  return (
    <span ref={ref} className={className}>
      {name}
    </span>
  );
}
