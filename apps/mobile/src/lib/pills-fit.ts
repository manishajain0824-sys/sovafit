/**
 * Whether the Sets card's pills sit beside the "Sets" title or move together to the line below. All widths are measured
 * (title, the pills together, "Mark all", the gaps between them, the header). Unmeasured (0 header): beside.
 */
export function pillsBelow(m: { header: number; title: number; pills: number; markAll: number; gap: number }): boolean {
  if (m.header <= 0 || m.pills <= 0) return false;
  // The row is title, pills, a spacer and (when shown) Mark all, with a gap between each: 3 gaps with Mark all, else 2.
  const gaps = m.markAll > 0 ? 3 : 2;
  return m.title + m.pills + m.markAll + gaps * m.gap > m.header;
}
