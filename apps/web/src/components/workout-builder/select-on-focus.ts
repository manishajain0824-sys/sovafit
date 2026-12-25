import { useRef, type FocusEvent, type PointerEvent } from 'react';

/** Selects the whole box, so the next key replaces the number (10 → 8, not 108). */
export function selectAll(el: HTMLInputElement, onlyIfStill?: string) {
  // `onlyIfStill`: the text when the box got focus; a key typed since is not wiped by a late selection.
  if (onlyIfStill !== undefined && el.value !== onlyIfStill) return;
  if (document.activeElement === el) el.setSelectionRange(0, el.value.length);
}

/** A finger or mouse that moved this far (px) between down and up was a swipe or a drag, not a tap. */
export const TAP_SLOP = 8;

/** True when the pointer moved less than a tap's slop between down and up. */
export function isTap(down: { x: number; y: number }, up: { x: number; y: number }): boolean {
  return Math.hypot(up.x - down.x, up.y - down.y) <= TAP_SLOP;
}

type Handlers<E extends HTMLInputElement | HTMLTextAreaElement = HTMLInputElement> = {
  onFocus?: ((e: FocusEvent<E>) => void) | undefined;
  onPointerDown?: ((e: PointerEvent<E>) => void) | undefined;
  onPointerUp?: ((e: PointerEvent<E>) => void) | undefined;
};

/**
 * Tapping or tabbing into a filled number box selects its number, so typing replaces it instead of landing
 * mid-number. Shared by the workout builder and the live session. iOS ignores a selection made inside the focus event
 * (so it is made once the event has settled), and Safari places the caret when the focusing tap ends, undoing the
 * selection (so it is made again then). A second tap in a box that already has focus still places the caret, and a
 * swipe across a box (the pointer moved) never selects. Pass the box's own handlers; they run first.
 */
export function useSelectOnFocus(own: Handlers = {}) {
  const focusingTap = useRef(false);
  const down = useRef<{ x: number; y: number } | null>(null);
  return {
    onFocus: (e: FocusEvent<HTMLInputElement>) => {
      own.onFocus?.(e);
      const el = e.currentTarget;
      const at = el.value;
      setTimeout(() => selectAll(el, at), 0);
    },
    onPointerDown: (e: PointerEvent<HTMLInputElement>) => {
      own.onPointerDown?.(e);
      focusingTap.current = document.activeElement !== e.currentTarget;
      down.current = { x: e.clientX, y: e.clientY };
    },
    onPointerUp: (e: PointerEvent<HTMLInputElement>) => {
      own.onPointerUp?.(e);
      if (!focusingTap.current) return;
      focusingTap.current = false;
      const start = down.current;
      if (start && !isTap(start, { x: e.clientX, y: e.clientY })) return;
      const el = e.currentTarget;
      const at = el.value;
      requestAnimationFrame(() => selectAll(el, at));
    },
  };
}
