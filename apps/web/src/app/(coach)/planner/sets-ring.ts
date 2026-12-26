export type Arc = { start: number; length: number };

/**
 * The Program Overview ring's two arcs along a circle of circumference `circ`, starting at the top: working first,
 * the rest after it, with `gap` between them at both joins. Only one kind of set = one full ring, no gap; no sets = no arcs.
 * A very small share is drawn at a minimum visible length (the gap's own).
 */
export function ringArcs(working: number, total: number, circ: number, gap: number): { working: Arc | null; other: Arc | null } {
  if (total <= 0) return { working: null, other: null };
  if (working >= total) return { working: { start: 0, length: circ }, other: null };
  if (working <= 0) return { working: null, other: { start: 0, length: circ } };
  // A very small share still shows: neither arc is shorter than the gap itself.
  const room = circ - 2 * gap;
  const min = Math.min(gap, room / 2);
  const length = Math.min(Math.max((working / total) * circ - gap, min), room - min);
  return {
    working: { start: gap / 2, length },
    other: { start: gap / 2 + length + gap, length: room - length },
  };
}
