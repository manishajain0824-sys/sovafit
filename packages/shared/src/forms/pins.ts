// Pinned forms on the coach's Home (2026-11-28): the order helpers the Home card, its Edit sheet and Assessments ›
// Forms share. Pins are template ids in the coach's order; the database keeps them per coach (form_pins).

/** The pinned forms in pin order (pins of forms that no longer exist are dropped), then every other form as given. */
export function pinnedFirst<T extends { id: string }>(items: readonly T[], pins: readonly string[]): { pinned: T[]; others: T[] } {
  const byId = new Map(items.map((t) => [t.id, t]));
  const seen = new Set<string>();
  const pinned: T[] = [];
  for (const id of pins) {
    const t = byId.get(id);
    if (t && !seen.has(id)) {
      seen.add(id);
      pinned.push(t);
    }
  }
  return { pinned, others: items.filter((t) => !seen.has(t.id)) };
}

/** Pinned at the end (a form already pinned stays where it is). */
export function addPin(pins: readonly string[], id: string): string[] {
  return pins.includes(id) ? [...pins] : [...pins, id];
}

export function removePin(pins: readonly string[], id: string): string[] {
  return pins.filter((p) => p !== id);
}

/** Moves a pin to place `to` (clamped to the list). An id that isn't pinned leaves the list as it is. */
export function movePinTo(pins: readonly string[], id: string, to: number): string[] {
  const from = pins.indexOf(id);
  if (from < 0) return [...pins];
  const out = pins.filter((p) => p !== id);
  out.splice(Math.max(0, Math.min(out.length, to)), 0, id);
  return out;
}

/** Move up (-1) or down (1) one place; nothing happens at either end. */
export function movePin(pins: readonly string[], id: string, by: -1 | 1): string[] {
  const from = pins.indexOf(id);
  const to = from + by;
  if (from < 0 || to < 0 || to >= pins.length) return [...pins];
  return movePinTo(pins, id, to);
}
