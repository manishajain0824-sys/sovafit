/**
 * Whether the Sets card's pills sit beside the "Sets" title or move together to the line below. All widths are measured
 * (title, the pills together, "Mark all", the gaps between them, the header). Unmeasured (0 header): beside.
 */
export function pillsBelow(m: { header: number; title: number; pills: number; markAll: number; gap: number }): boolean {
  if (m.header <= 0 || m.pills <= 0) return false;
  const markAll = m.markAll > 0 ? m.markAll + m.gap : 0;
  return m.title + m.gap + m.pills + markAll > m.header;
}
