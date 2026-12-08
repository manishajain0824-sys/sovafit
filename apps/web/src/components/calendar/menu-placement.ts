/** Gap kept between a menu and the edge of what's visible. */
const EDGE = 8;

/**
 * Whether a menu that normally opens below its button should open above it instead: when it would run past the
 * bottom of what's visible (`visibleBottom`) and there is more room above the button (down to `visibleTop`).
 */
const GAP = 4;

export function menuOpensUp(input: { buttonTop: number; buttonBottom: number; menuHeight: number; visibleTop: number; visibleBottom: number }): boolean {
  const { buttonTop, buttonBottom, menuHeight, visibleTop, visibleBottom } = input;
  const below = visibleBottom - EDGE - buttonBottom;
  const above = buttonTop - EDGE - visibleTop;
  return menuHeight > below && above > below;
}

/** A CSS length in pixels (env() can't be read as a number), measured with a probe under `parent`. */
function measure(parent: Element, length: string): number {
  const probe = parent.ownerDocument.createElement('div');
  probe.style.cssText = `position:fixed;left:0;bottom:0;width:0;height:${length};visibility:hidden;pointer-events:none`;
  parent.appendChild(probe);
  const height = probe.getBoundingClientRect().height;
  probe.remove();
  return height;
}

/**
 * Bars that cover the page while stuck or fixed: `data-overlay-edge="top"` (the client page's sticky bar and tabs on a
 * phone) or `"bottom"` (a toast, the phone's tab bar). Returns the lowest top bar's bottom and the highest bottom bar's top; a bar that
 * scrolls with the page (static, as on a laptop) doesn't count.
 */
function overlayEdges(doc: Document, top: number, bottom: number): { top: number; bottom: number } {
  const win = doc.defaultView;
  for (const el of doc.querySelectorAll<HTMLElement>('[data-overlay-edge]')) {
    const position = win?.getComputedStyle(el).position;
    if (position !== 'sticky' && position !== 'fixed') continue;
    const r = el.getBoundingClientRect();
    if (r.height === 0) continue;
    if (el.dataset.overlayEdge === 'top') top = Math.max(top, r.bottom);
    else if (el.dataset.overlayEdge === 'bottom') bottom = Math.min(bottom, r.top);
  }
  return { top, bottom };
}

/**
 * Boxes around `el` that clip it (overflow other than visible, such as the month grid's sideways scroll: overflow-x
 * auto also clips top and bottom). Narrows `top`/`bottom` to the part all of them leave visible, so a menu isn't
 * flipped above (or opened below) the edge of a box that would cut it off. An absolutely placed menu is clipped only by
 * its containing block (offsetParent) and the boxes around that, so the walk starts there. A fixed menu is placed
 * against the window, out of every scrolling box, so none of them clip it.
 */
function clippingEdges(el: HTMLElement, top: number, bottom: number): { top: number; bottom: number } {
  const doc = el.ownerDocument;
  const win = doc.defaultView;
  if (win?.getComputedStyle(el).position === 'fixed') return { top, bottom };
  const start = el.offsetParent instanceof HTMLElement ? el.offsetParent : el.parentElement;
  for (let p = start; p && p !== doc.body && p !== doc.documentElement; p = p.parentElement) {
    const style = win?.getComputedStyle(p);
    // The shorthand too: browsers expand it into both axes, jsdom (the unit tests) doesn't.
    const values = [style?.overflowX, style?.overflowY, ...(style?.overflow ?? '').split(' ')];
    if (values.every((v) => !v || v === 'visible')) continue;
    const r = p.getBoundingClientRect();
    top = Math.max(top, r.top);
    bottom = Math.min(bottom, r.bottom);
  }
  return { top, bottom };
}

/**
 * For an open menu under `button`: true when it should flip above the button to stay on screen. Uses the visual
 * viewport (the part of the page left on screen when Safari's bars or the keyboard cover some of it) and keeps clear
 * of the home indicator, a stuck bar on top, the phone's tab bar or a toast at the bottom, and the edges of a
 * scrolling box around the menu (the month grid), which would cut it off.
 */
export function shouldOpenUp(button: HTMLElement, menu: HTMLElement): boolean {
  const doc = button.ownerDocument;
  const win = doc.defaultView;
  if (!win) return false;
  const vv = win.visualViewport;
  const top = vv ? vv.offsetTop : 0;
  const height = vv ? vv.height : win.innerHeight;
  const b = button.getBoundingClientRect();
  const screen = overlayEdges(doc, top, top + height - measure(doc.body, 'env(safe-area-inset-bottom, 0px)'));
  const edges = clippingEdges(menu, screen.top, screen.bottom);
  return menuOpensUp({
    buttonTop: b.top,
    buttonBottom: b.bottom,
    menuHeight: menu.getBoundingClientRect().height,
    visibleTop: edges.top,
    visibleBottom: edges.bottom,
  });
}

export type MenuPlacement = { placement: 'up' | 'down' } | { placement: 'fixed'; top: number; right: number };

/**
 * Like shouldOpenUp, plus a way out of a scrolling box that is too short for the menu on either side of its button
 * (a month grid's row: the box cuts the menu off, and the clicks land on whatever is under it). The menu is then
 * placed fixed on the screen, below the button if it fits there, else above. 7 Dec 2026: coaches couldn't reach
 * "Edit" or "Log session" on some calendar rows.
 */
export function placeMenu(button: HTMLElement, menu: HTMLElement): MenuPlacement {
  const doc = button.ownerDocument;
  const win = doc.defaultView;
  if (!win) return { placement: 'down' };
  const vv = win.visualViewport;
  const top = vv ? vv.offsetTop : 0;
  const height = vv ? vv.height : win.innerHeight;
  const b = button.getBoundingClientRect();
  const screen = overlayEdges(doc, top, top + height - measure(doc.body, 'env(safe-area-inset-bottom, 0px)'));
  const edges = clippingEdges(menu, screen.top, screen.bottom);
  const menuHeight = menu.getBoundingClientRect().height;
  const input = { buttonTop: b.top, buttonBottom: b.bottom, menuHeight };
  const fixed = fixedMenuTop({ ...input, visibleTop: edges.top, visibleBottom: edges.bottom, screenTop: screen.top, screenBottom: screen.bottom });
  if (fixed !== null) return { placement: 'fixed', top: fixed, right: Math.max(0, win.innerWidth - b.right) };
  return { placement: menuOpensUp({ ...input, visibleTop: edges.top, visibleBottom: edges.bottom }) ? 'up' : 'down' };
}

/**
 * The fixed top for a menu its scrolling box cuts off on both sides of the button but the screen has room for; null
 * when the box has room on one side (the normal up/down choice) or the screen has none either.
 */
export function fixedMenuTop(input: {
  buttonTop: number;
  buttonBottom: number;
  menuHeight: number;
  visibleTop: number;
  visibleBottom: number;
  screenTop: number;
  screenBottom: number;
}): number | null {
  const { buttonTop, buttonBottom, menuHeight, visibleTop, visibleBottom, screenTop, screenBottom } = input;
  const fitsInBox = menuHeight <= visibleBottom - EDGE - buttonBottom || menuHeight <= buttonTop - EDGE - visibleTop;
  if (fitsInBox) return null;
  if (menuHeight <= screenBottom - EDGE - buttonBottom) return buttonBottom + GAP;
  if (menuHeight <= buttonTop - EDGE - screenTop) return buttonTop - GAP - menuHeight;
  return null;
}
