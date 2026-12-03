/** A block of the form that must never be cut by the top edge (the "What" heading, one row of metric chips). */
export type FormBlock = { top: number; bottom: number };

export type FormScrollInput = {
  /** Height of the scroll area (between the sheet header and the pinned Save). */
  viewport: number;
  /** Height of the form's content, without any extra room added for this scroll. */
  contentHeight: number;
  /** The blocks the top edge must not cut, top to bottom, in content coordinates. */
  blocks: readonly FormBlock[];
  /** Index in `blocks` of the selected chip's row: kept in view when it fits. Null: none. */
  keep: number | null;
  /** Everything above this (content coordinates) must show: the value field, so typing is always seen. */
  mustShowBottom: number;
  /** Space left above the block at the top edge (half the gap between chip rows). */
  edge: number;
};

/**
 * Where the "Log a metric" form scrolls with the keyboard up. As far down as it can (the date row and the last value
 * show above the pinned Save, b11 review), but never so far that the selected chip's row goes under the header (head
 * coach check, 3 Dec 2026: on an iPhone SE "Weight" disappeared), and never so little that the value field is under
 * the keyboard. The top edge never cuts a chip row or the heading (no half-chip sliver): it moves on to just past that
 * block, adding `extraBottom` of room at the end when the content is too short to scroll that far.
 */
export function formScrollTarget({ viewport, contentHeight, blocks, keep, mustShowBottom, edge }: FormScrollInput): {
  offset: number;
  extraBottom: number;
} {
  const end = Math.max(0, contentHeight - viewport);
  // The value field showing wins over the selected row (both cannot always fit on a small phone).
  const lo = Math.max(0, mustShowBottom - viewport);
  const keepAt = keep === null || !blocks[keep] ? Infinity : Math.max(0, blocks[keep].top - edge);
  const hi = Math.max(lo, keepAt);
  const want = Math.max(lo, Math.min(end, hi));

  const cut = blocks.find((b) => b.top < want && want < b.bottom);
  let offset = want;
  if (cut) {
    const past = cut.bottom + edge;
    const before = Math.max(0, cut.top - edge);
    if (past <= hi) offset = past;
    else if (before >= lo) offset = before;
  }
  return { offset, extraBottom: Math.max(0, offset - end) };
}

/** Chip positions (y, height within their wrapping row container) grouped into rows, offset into content coordinates. */
export function chipRows(chips: readonly { y: number; height: number }[], offsetY: number): FormBlock[] {
  const rows: FormBlock[] = [];
  for (const c of [...chips].sort((a, b) => a.y - b.y)) {
    const top = offsetY + c.y;
    const bottom = top + c.height;
    const row = rows.find((r) => Math.abs(r.top - top) < 1);
    if (row) row.bottom = Math.max(row.bottom, bottom);
    else rows.push({ top, bottom });
  }
  return rows;
}

/**
 * The blocks the top edge must not cut, and which one to keep in view, from the measured chips. Only chips the sheet
 * shows now count (a metric removed meanwhile leaves no phantom row), and none when it shows no chips at all (changing
 * an entry): then only the value field steers the scroll.
 */
export function formBlocks({
  showChips,
  keys,
  chips,
  selected,
  groupY,
  wrapY,
  headingGap,
}: {
  showChips: boolean;
  keys: readonly string[];
  chips: ReadonlyMap<string, { y: number; height: number }>;
  selected: string;
  groupY: number;
  wrapY: number;
  headingGap: number;
}): { blocks: FormBlock[]; keep: number | null } {
  const shown = showChips
    ? keys.flatMap((k) => {
        const c = chips.get(k);
        return c ? [c] : [];
      })
    : [];
  if (shown.length === 0) return { blocks: [], keep: null };
  const chipsTop = groupY + wrapY;
  const rows = chipRows(shown, chipsTop);
  const sel = keys.includes(selected) ? chips.get(selected) : undefined;
  const row = sel ? rows.findIndex((r) => Math.abs(r.top - (chipsTop + sel.y)) < 1) : -1;
  return { blocks: [{ top: groupY, bottom: chipsTop - headingGap }, ...rows], keep: row >= 0 ? row + 1 : null };
}
