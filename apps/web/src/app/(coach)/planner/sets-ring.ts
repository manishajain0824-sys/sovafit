export type Arc = { start: number; length: number };

/**
 * The Program Overview ring's two arcs along a circle of circumference `circ`, starting at the top: working first,
 * the rest after it, with `gap` between them at both joins. Only one kind of set = one full ring, no gap; no sets = no arcs.
 */
export function ringArcs(working: number, total: number, circ: number, gap: number): { working: Arc | null; other: Arc | null } {
  if (total <= 0) return { working: null, other: null };
  if (working >= total) return { working: { start: 0, length: circ }, other: null };
  if (working <= 0) return { working: null, other: { start: 0, length: circ } };
  const share = (working / total) * circ;
  return {
    working: { start: gap / 2, length: Math.max(0, share - gap) },
    other: { start: share + gap / 2, length: Math.max(0, circ - share - gap) },
  };
}
