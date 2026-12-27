// Where the held message sits in the chat (chat actions PR 9, pictures hold-1 and big-1). Pure numbers; the list in
// components/messages/hold-list.tsx applies them.

/** The row of six reactions: 44 pt faces plus its padding and border; it keeps this size at every text size. */
export const TRAY_HEIGHT = 54;
/** Space kept between the held message and the list's edges, and between its parts. */
export const HOLD_GAP = 8;
const ACTION_ROW = 51;
const SHORTEST = 96;

/** One action row grows with the text size (label 15 pt, 20 pt line, 15 pt padding either side), never under 51. */
export function actionRowHeight(fontScale: number): number {
  return Math.max(ACTION_ROW, Math.round(20 * fontScale) + 31);
}

/**
 * How tall the held bubble may be so the reactions above it and the actions under it fit in the list without
 * scrolling. A taller message is cut off there and fades out (picture big-1, "Small phone, very long message").
 */
export function heldBubbleMaxHeight(o: { listHeight: number; actions: number; tray: boolean; fontScale: number }): number {
  const menu = o.actions > 0 ? o.actions * actionRowHeight(o.fontScale) + HOLD_GAP : 0;
  const tray = o.tray ? TRAY_HEIGHT + HOLD_GAP : 0;
  return Math.max(SHORTEST, Math.floor(o.listHeight - tray - menu - 2 * HOLD_GAP));
}

/**
 * How far to scroll so the whole held row (reactions, message, actions) is on screen, in screen points: positive
 * moves the chat down (the row was cut off at the top), negative moves it up, 0 when it already fits. A row taller
 * than the list is shown from its top.
 */
export function heldScrollBy(o: { listTop: number; listHeight: number; heldTop: number; heldHeight: number }): number {
  const top = o.listTop + HOLD_GAP;
  const bottom = o.listTop + o.listHeight - HOLD_GAP;
  if (o.heldTop < top || o.heldHeight > bottom - top) return Math.round(top - o.heldTop);
  const end = o.heldTop + o.heldHeight;
  return end > bottom ? -Math.round(end - bottom) : 0;
}
