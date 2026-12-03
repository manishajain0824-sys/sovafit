/** Where the ⋯ that opened the menu sits on screen (measureInWindow). */
export type MenuAnchor = { x: number; y: number; width: number; height: number };

/** On an iPad a menu with an anchor is a card this wide beside its ⋯, not a sheet across the whole screen. */
export const MENU_POPOVER_WIDTH = 320;
const TABLET_MIN = 600;

/**
 * Where the iPad menu card goes: its right edge under (or, without room below, above) the ⋯, kept inside the screen.
 * Null on a phone-sized window: the usual bottom sheet.
 */
export function menuPopoverPlace(
  anchor: MenuAnchor,
  window: { width: number; height: number },
  cardHeight: number,
  margin: number,
): { right: number; top: number } | { right: number; bottom: number } | null {
  if (Math.min(window.width, window.height) < TABLET_MIN) return null;
  const right = Math.max(margin, Math.min(window.width - (anchor.x + anchor.width), window.width - MENU_POPOVER_WIDTH - margin));
  const below = anchor.y + anchor.height + margin;
  if (below + cardHeight <= window.height - margin) return { right, top: below };
  return { right, bottom: Math.max(margin, window.height - anchor.y + margin) };
}
