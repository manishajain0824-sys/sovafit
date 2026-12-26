/**
 * A phone or tablet (an iPad with a keyboard still counts): there Return adds a new line and Send sends. On a computer
 * Enter sends. iPadOS reports itself as a Mac, so it is told apart by its touch screen.
 */
export function isTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) return true;
  const nav = window.navigator;
  return /iPad|iPhone|iPod/.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
}
