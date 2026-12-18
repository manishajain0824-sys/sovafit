/** The kcal ring's size at normal text. */
export const RING = 128;
/** The ring stops growing here (the words next to it keep growing and wrap). */
const MAX_GROWTH = 1.5;

/** The ring grows with the phone's text size so the kcal number fits inside without wrapping (1,960 never splits to 1,96 / 0). */
export function ringSize(fontScale: number): number {
  const scale = Number.isFinite(fontScale) ? Math.min(MAX_GROWTH, Math.max(1, fontScale)) : 1;
  return Math.round(RING * scale);
}
