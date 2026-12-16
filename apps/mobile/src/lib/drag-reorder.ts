// Drag to reorder a short list (Customize metrics, coach feedback 8 Dec), with React Native's own PanResponder and
// Animated (no gesture or animation library: the app stays updatable over the air). Pure, so tested.

export type RowBox = { y: number; height: number };

/**
 * Where row `from` lands after being dragged `dy` points: the row under the dragged row's centre (each row's middle
 * is the line to cross), clamped to the list.
 */
export function dragIndex(rows: readonly RowBox[], from: number, dy: number): number {
  const me = rows[from];
  if (!me) return from;
  const centre = me.y + me.height / 2 + dy;
  let to = from;
  if (dy > 0) {
    for (let i = from + 1; i < rows.length; i += 1) if (centre > rows[i].y + rows[i].height / 2) to = i;
  } else if (dy < 0) {
    for (let i = from - 1; i >= 0; i -= 1) if (centre < rows[i].y + rows[i].height / 2) to = i;
  }
  return to;
}

/** How far row `i` moves to make room while row `from` hovers over place `to`. */
export function dragShift(rows: readonly RowBox[], i: number, from: number, to: number): number {
  const h = rows[from]?.height ?? 0;
  if (from < to && i > from && i <= to) return -h;
  if (from > to && i >= to && i < from) return h;
  return 0;
}
