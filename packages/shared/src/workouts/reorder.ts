import type { WorkoutDoc } from './schema';

/**
 * The Reorder window's list: one flat list of section headings and blocks, in the order the coach sees them. Blocks
 * before the first heading have no section; every block after a heading belongs to that section. A superset or a
 * pick-one group is one block, so it always moves as one.
 */
export type ReorderEntry = { kind: 'section'; id: string } | { kind: 'block'; id: string };

/**
 * The doc as a Reorder list: the unsectioned blocks first (a block whose section is unknown counts as unsectioned,
 * as in sectionRuns), then each section's heading and its blocks, in section order. A section with no blocks yet
 * (freshly added) shows its heading too, so it can be moved.
 */
export function reorderEntries(doc: WorkoutDoc): ReorderEntry[] {
  const known = new Set(doc.sections.map((s) => s.id));
  const block = (id: string): ReorderEntry => ({ kind: 'block', id });
  const heading = (id: string): ReorderEntry => ({ kind: 'section', id });
  return [
    ...doc.blocks.filter((b) => b.sectionId === null || !known.has(b.sectionId)).map((b) => block(b.id)),
    ...doc.sections.flatMap((s) => [
      heading(s.id),
      ...doc.blocks.filter((b) => b.sectionId === s.id).map((b) => block(b.id)),
    ]),
  ];
}

/** The section each block sits in, read from the list (null: before the first heading). */
export function entrySections(entries: readonly ReorderEntry[]): Map<string, string | null> {
  const out = new Map<string, string | null>();
  let current: string | null = null;
  for (const e of entries) {
    if (e.kind === 'section') current = e.id;
    else out.set(e.id, current);
  }
  return out;
}

/** A heading and the blocks under it: its place in the list and how many entries it spans (heading included). */
function sectionSpan(entries: readonly ReorderEntry[], sectionId: string): { start: number; length: number } | null {
  const start = entries.findIndex((e) => e.kind === 'section' && e.id === sectionId);
  if (start < 0) return null;
  let end = start + 1;
  while (end < entries.length && entries[end]!.kind === 'block') end += 1;
  return { start, length: end - start };
}

/** The headings in list order. */
const headings = (entries: readonly ReorderEntry[]) => entries.flatMap((e) => (e.kind === 'section' ? [e.id] : []));

/**
 * Moves a block to place `to` of the list without it (0 = the very top). Past a heading it joins that section; above
 * the first heading it has no section.
 */
export function moveBlockEntry(entries: readonly ReorderEntry[], blockId: string, to: number): ReorderEntry[] {
  const from = entries.findIndex((e) => e.kind === 'block' && e.id === blockId);
  if (from < 0) return [...entries];
  const out = [...entries];
  const [moved] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(out.length, to)), 0, moved!);
  return out;
}

/**
 * Moves a section, heading and blocks together, to place `to` among the sections (0 = the first section). The
 * unsectioned blocks always stay at the top, above every heading.
 */
export function moveSectionEntry(entries: readonly ReorderEntry[], sectionId: string, to: number): ReorderEntry[] {
  const span = sectionSpan(entries, sectionId);
  if (!span) return [...entries];
  const rest = [...entries];
  const group = rest.splice(span.start, span.length);
  const others = headings(rest);
  const target = Math.max(0, Math.min(others.length, to));
  // Before the heading now at `target`, or at the end when it goes last.
  const at = target < others.length ? sectionSpan(rest, others[target]!)!.start : rest.length;
  rest.splice(at, 0, ...group);
  return rest;
}

/**
 * ↑ / ↓: a block steps one row, so at the edge of a section it crosses its heading into the neighbouring section (or
 * out of the first section to the unsectioned top). A heading swaps with the neighbouring section, blocks and all.
 */
export function stepEntry(entries: readonly ReorderEntry[], entry: ReorderEntry, delta: -1 | 1): ReorderEntry[] {
  if (entry.kind === 'section') {
    const at = headings(entries).indexOf(entry.id);
    return at < 0 ? [...entries] : moveSectionEntry(entries, entry.id, at + delta);
  }
  const from = entries.findIndex((e) => e.kind === 'block' && e.id === entry.id);
  return from < 0 ? [...entries] : moveBlockEntry(entries, entry.id, from + delta);
}

/** Whether ↑ (-1) or ↓ (1) can move this entry at all. */
export function canStepEntry(entries: readonly ReorderEntry[], entry: ReorderEntry, delta: -1 | 1): boolean {
  if (entry.kind === 'section') {
    const list = headings(entries);
    const at = list.indexOf(entry.id);
    return at >= 0 && at + delta >= 0 && at + delta < list.length;
  }
  const from = entries.findIndex((e) => e.kind === 'block' && e.id === entry.id);
  return from >= 0 && from + delta >= 0 && from + delta < entries.length;
}

/**
 * The Reorder window's Done: the sections in the list's order, each block in the section it sits under, and the
 * blocks in the list's order. A section is never left empty: one that had blocks and has none now is dropped, as
 * moveBlockToSection does (a freshly added section that had none yet stays). Refused (same doc) unless the list holds
 * exactly the doc's blocks and sections, each once.
 */
export function applyReorder(doc: WorkoutDoc, entries: readonly ReorderEntry[]): WorkoutDoc {
  const blockIds = entries.flatMap((e) => (e.kind === 'block' ? [e.id] : []));
  const sectionIds = headings(entries);
  const byId = new Map(doc.blocks.map((b) => [b.id, b]));
  const sameSet = (list: string[], known: readonly string[]) =>
    list.length === known.length && new Set(list).size === list.length && list.every((id) => known.includes(id));
  if (!sameSet(blockIds, doc.blocks.map((b) => b.id)) || !sameSet(sectionIds, doc.sections.map((s) => s.id))) return doc;
  const placed = entrySections(entries);
  const blocks = blockIds.map((id) => {
    const b = byId.get(id)!;
    const sectionId = placed.get(id) ?? null;
    return b.sectionId === sectionId ? b : { ...b, sectionId };
  });
  const hadBlocks = new Set(doc.blocks.map((b) => b.sectionId));
  const hasBlocks = new Set(blocks.map((b) => b.sectionId));
  const sections = sectionIds
    .filter((id) => hasBlocks.has(id) || !hadBlocks.has(id))
    .map((id) => doc.sections.find((s) => s.id === id)!);
  return { ...doc, sections, blocks };
}
