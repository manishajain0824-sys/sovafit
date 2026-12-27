export type Box = { top: number; left: number; width: number; height: number };

const GAP = 6;

/**
 * Where a floating menu goes: its corner on the button that opened it, opening up and to the right (or to the left
 * when `align` is 'end'), or under the button when there is no room above. Always kept inside `bounds`.
 */
export function placePopover(input: { anchor: Box; size: { width: number; height: number }; bounds: Box; prefer: 'up' | 'down'; align: 'start' | 'end' }): { top: number; left: number; side: 'up' | 'down' } {
  const { anchor, size, bounds, prefer, align } = input;
  const above = anchor.top - GAP - size.height;
  const below = anchor.top + anchor.height + GAP;
  const fitsAbove = above >= bounds.top;
  const fitsBelow = below + size.height <= bounds.top + bounds.height;
  const side: 'up' | 'down' = prefer === 'up' ? (fitsAbove || !fitsBelow ? 'up' : 'down') : fitsBelow || !fitsAbove ? 'down' : 'up';
  const rawTop = side === 'up' ? above : below;
  const rawLeft = align === 'start' ? anchor.left : anchor.left + anchor.width - size.width;
  const maxTop = Math.max(bounds.top, bounds.top + bounds.height - size.height);
  const maxLeft = Math.max(bounds.left, bounds.left + bounds.width - size.width);
  return { side, top: Math.min(Math.max(rawTop, bounds.top), maxTop), left: Math.min(Math.max(rawLeft, bounds.left), maxLeft) };
}
