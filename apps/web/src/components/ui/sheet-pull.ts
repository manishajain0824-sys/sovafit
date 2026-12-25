'use client';

import { useEffect, type RefObject } from 'react';

/** A finger must travel this far before a touch counts as a drag (and not a tap). */
export const PULL_SLOP_PX = 8;
/** Letting go further down than this closes the sheet. */
export const PULL_CLOSE_PX = 90;
/** Or letting go while still moving down faster than this (a quick flick). */
export const FLICK_PX_PER_MS = 1;
/** Letting go this long after the last move counts as no speed at all. */
const REST_MS = 100;
/** After a drag the browser may still send a click: ignore clicks for this long. */
const CLICK_QUIET_MS = 400;

/** Does letting go here close the sheet? Same numbers as the approved demo. */
export function pullCloses(distance: number, speed: number): boolean {
  return distance > PULL_CLOSE_PX || speed > FLICK_PX_PER_MS;
}

/** Is this move a pull down (not a scroll up, not a sideways swipe)? */
export function isPullDown(dx: number, dy: number): boolean {
  return dy > 0 && dy > Math.abs(dx);
}

const FIELD = 'input, textarea, select, [draggable="true"], [contenteditable=""], [contenteditable="true"], [role="slider"], [data-no-sheet-pull]';
const TEXT_FIELD = 'input:not([type="range"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), textarea, [contenteditable=""], [contenteditable="true"]';

/** A touch that starts on a field, slider, draggable row or marked drag handle is theirs (typing, sliding, reordering), never a pull. */
export function startsOnField(target: Element): boolean {
  return target.closest(FIELD) !== null;
}

/** Sideways-scrolling strip between the touch and the sheet: swiping it is for the strip. */
export function inHorizontalScroller(target: Element, dialog: Element): boolean {
  for (let el: Element | null = target; el && el !== dialog; el = el.parentElement) {
    const x = getComputedStyle(el).overflowX;
    if ((x === 'auto' || x === 'scroll') && el.scrollWidth > el.clientWidth) return true;
  }
  return false;
}

/** Content scrolled down anywhere between the touch and the sheet: the pull must wait until it is back at the top. */
export function scrolledDown(target: Element, dialog: Element): boolean {
  for (let el: Element | null = target; el; el = el.parentElement) {
    if (el.scrollTop > 0) return true;
    if (el === dialog) break;
  }
  return false;
}

export type SheetPullOptions = {
  /** Only a bottom sheet pulls: false on iPad and desktop widths, where the dialog is a centred box. */
  isSheet: () => boolean;
  /** False while the sheet must stay (saving): it does not move at all. */
  canPull: () => boolean;
  /** The pull was far or fast enough. Closing is the caller's decision (it may ask "Discard changes?" and stay). */
  onPull: () => void;
};

type Gesture = {
  target: Element;
  x: number;
  y: number;
  lastY: number;
  lastT: number;
  speed: number;
  dy: number;
  state: 'pending' | 'pulling' | 'ignored';
  grab: boolean;
};

/**
 * Touch only: pull a bottom sheet down to close it. Taps, mouse and pen are untouched. Start inside the sheet (the
 * handle, the title, a button, empty space); a touch on a field or slider, in a sideways scroller, or while the content
 * is scrolled down is left alone. A second finger, a cancelled touch or too short a pull springs it back. Returns the
 * cleanup.
 */
export function attachSheetPull(dialog: HTMLDialogElement, o: SheetPullOptions): () => void {
  let g: Gesture | null = null;
  let quietUntil = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const springBack = () => {
    clearTimeout(timer);
    if (reduced()) {
      dialog.style.transition = '';
      dialog.style.transform = '';
      return;
    }
    dialog.style.transition = 'transform 0.2s ease-out';
    dialog.style.transform = '';
    timer = setTimeout(() => (dialog.style.transition = ''), 250);
  };

  const keyboardUp = () => {
    const active = document.activeElement;
    return active instanceof Element && dialog.contains(active) && active.matches(TEXT_FIELD);
  };

  const onStart = (e: TouchEvent) => {
    if (e.touches.length > 1) {
      if (g?.state === 'pulling') springBack();
      g = { ...(g as Gesture), state: 'ignored' };
      return;
    }
    const touch = e.touches[0];
    const target = e.target instanceof Element ? e.target : null;
    if (!touch || !target) return;
    clearTimeout(timer);
    dialog.style.transition = '';
    const grab = target.closest('[data-sheet-grab]') !== null;
    // Another dialog inside this one has its own touches; a field, a sideways strip or a busy sheet is not ours.
    const ours =
      o.isSheet() &&
      o.canPull() &&
      target.closest('dialog') === dialog &&
      !startsOnField(target) &&
      !inHorizontalScroller(target, dialog) &&
      (grab || !keyboardUp());
    g = { target, x: touch.clientX, y: touch.clientY, lastY: touch.clientY, lastT: e.timeStamp, speed: 0, dy: 0, state: ours ? 'pending' : 'ignored', grab };
  };

  const onMove = (e: TouchEvent) => {
    if (!g || g.state === 'ignored') return;
    if (e.touches.length > 1) {
      springBack();
      g.state = 'ignored';
      return;
    }
    const touch = e.touches[0];
    if (!touch) return;
    const dx = touch.clientX - g.x;
    const dy = touch.clientY - g.y;
    if (g.state === 'pending') {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < PULL_SLOP_PX) return;
      // Up, sideways, or the content still has room to scroll: the browser's scroll, not ours.
      if (!isPullDown(dx, dy) || scrolledDown(g.target, dialog)) {
        g.state = 'ignored';
        return;
      }
      g.state = 'pulling';
      dialog.style.transition = 'none';
    }
    if (e.cancelable) e.preventDefault();
    g.dy = Math.max(0, dy);
    if (e.timeStamp > g.lastT) g.speed = (touch.clientY - g.lastY) / (e.timeStamp - g.lastT);
    g.lastY = touch.clientY;
    g.lastT = e.timeStamp;
    dialog.style.transform = g.dy > 0 ? `translateY(${g.dy}px)` : '';
  };

  const onEnd = (e: TouchEvent) => {
    if (!g) return;
    const done = g;
    if (e.touches.length > 0) return;
    g = null;
    if (done.state !== 'pulling') return;
    quietUntil = performance.now() + CLICK_QUIET_MS;
    // No move for a while: the finger is resting, so the last quick move is old news, not a flick.
    const speed = e.timeStamp - done.lastT > REST_MS ? 0 : done.speed;
    const close = e.type === 'touchend' && pullCloses(done.dy, speed);
    springBack();
    if (close) o.onPull();
  };

  // A drag that ends on a button must not press it.
  const onClick = (e: Event) => {
    if (performance.now() < quietUntil) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  dialog.addEventListener('touchstart', onStart, { passive: true });
  dialog.addEventListener('touchmove', onMove, { passive: false });
  dialog.addEventListener('touchend', onEnd);
  dialog.addEventListener('touchcancel', onEnd);
  dialog.addEventListener('click', onClick, true);
  return () => {
    clearTimeout(timer);
    dialog.removeEventListener('touchstart', onStart);
    dialog.removeEventListener('touchmove', onMove);
    dialog.removeEventListener('touchend', onEnd);
    dialog.removeEventListener('touchcancel', onEnd);
    dialog.removeEventListener('click', onClick, true);
    dialog.style.transform = '';
    dialog.style.transition = '';
  };
}

/** Attaches attachSheetPull to a dialog for as long as it is mounted. Keep the options stable (refs). */
export function useSheetPull(ref: RefObject<HTMLDialogElement | null>, options: SheetPullOptions) {
  const { isSheet, canPull, onPull } = options;
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    return attachSheetPull(dialog, { isSheet, canPull, onPull });
  }, [ref, isSheet, canPull, onPull]);
}
