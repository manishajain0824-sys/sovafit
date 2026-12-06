import { describe, expect, it } from 'vitest';
import { addSection, addStraightBlock, addSuperset, emptyWorkout } from '../../src/workouts/doc-ops';
import type { ExercisePick } from '../../src/workouts/doc-ops';
import {
  applyReorder,
  canStepEntry,
  entrySections,
  moveBlockEntry,
  moveSectionEntry,
  reorderEntries,
  stepEntry,
  type ReorderEntry,
} from '../../src/workouts/reorder';
import { WorkoutDoc } from '../../src/workouts/schema';

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let counter = 5000;
const makeId = () => ID(++counter);
const pick = (n: number): ExercisePick => ({ id: ID(n), name: `Exercise ${n}`, trackingType: 'weight_reps' });
const valid = (d: unknown) => WorkoutDoc.parse(d);

/** Exercise 1 (no section) · Warm-Up: 2, superset 3+4 · Main: 5, 6. */
function workout() {
  let d = emptyWorkout(makeId, 'Lower');
  d = addStraightBlock(d, pick(1), makeId);
  d = addSection(d, 'Warm-Up', makeId);
  d = addStraightBlock(d, pick(2), makeId);
  d = addSuperset(d, [pick(3), pick(4)], makeId);
  d = addSection(d, 'Main', makeId);
  d = addStraightBlock(d, pick(5), makeId);
  d = addStraightBlock(d, pick(6), makeId);
  return valid(d);
}

/** The list as short labels: section names, and each block's first exercise number. */
function labels(d: WorkoutDoc, entries: readonly ReorderEntry[]): string[] {
  return entries.map((e) =>
    e.kind === 'section'
      ? d.sections.find((s) => s.id === e.id)!.name
      : String(Number(d.blocks.find((b) => b.id === e.id)!.exercises[0]!.exerciseId.slice(-12))),
  );
}
/** The doc as the same labels, in order. */
const docLabels = (d: WorkoutDoc) => labels(d, reorderEntries(d));
const blockEntry = (d: WorkoutDoc, n: number): ReorderEntry => ({ kind: 'block', id: d.blocks.find((b) => b.exercises[0]!.exerciseId === ID(n))!.id });
const sectionEntry = (d: WorkoutDoc, name: string): ReorderEntry => ({ kind: 'section', id: d.sections.find((s) => s.name === name)!.id });

describe('reorderEntries', () => {
  it('lists the unsectioned blocks first, then each heading with its blocks; a superset is one entry', () => {
    const d = workout();
    expect(docLabels(d)).toEqual(['1', 'Warm-Up', '2', '3', 'Main', '5', '6']);
  });

  it('shows a freshly added empty section, and counts an unknown section as none', () => {
    let d = addSection(workout(), 'Finisher', makeId);
    expect(docLabels(d)).toEqual(['1', 'Warm-Up', '2', '3', 'Main', '5', '6', 'Finisher']);
    d = { ...d, blocks: d.blocks.map((b, i) => (i === 4 ? { ...b, sectionId: ID(1) } : b)) };
    expect(docLabels(d)).toEqual(['1', '6', 'Warm-Up', '2', '3', 'Main', '5', 'Finisher']);
  });

  it('entrySections reads each block’s section from the heading above it', () => {
    const d = workout();
    const s = entrySections(reorderEntries(d));
    expect(s.get(blockEntry(d, 1).id)).toBeNull();
    expect(s.get(blockEntry(d, 3).id)).toBe(sectionEntry(d, 'Warm-Up').id);
    expect(s.get(blockEntry(d, 6).id)).toBe(sectionEntry(d, 'Main').id);
  });
});

describe('moving entries', () => {
  it('moves a block past a heading into that section', () => {
    const d = workout();
    // Exercise 2 to just after the Main heading (index 4 of the list without it).
    const r = moveBlockEntry(reorderEntries(d), blockEntry(d, 2).id, 4);
    expect(labels(d, r)).toEqual(['1', 'Warm-Up', '3', 'Main', '2', '5', '6']);
  });

  it('moves a block above the first heading, out of any section', () => {
    const d = workout();
    expect(labels(d, moveBlockEntry(reorderEntries(d), blockEntry(d, 5).id, 0))).toEqual(['5', '1', 'Warm-Up', '2', '3', 'Main', '6']);
  });

  it('moves a whole section with its blocks, and the unsectioned top run stays on top', () => {
    const d = workout();
    const list = reorderEntries(d);
    expect(labels(d, moveSectionEntry(list, sectionEntry(d, 'Main').id, 0))).toEqual(['1', 'Main', '5', '6', 'Warm-Up', '2', '3']);
    expect(labels(d, moveSectionEntry(list, sectionEntry(d, 'Warm-Up').id, 1))).toEqual(['1', 'Main', '5', '6', 'Warm-Up', '2', '3']);
    // Out-of-range places clamp.
    expect(labels(d, moveSectionEntry(list, sectionEntry(d, 'Main').id, -3))).toEqual(['1', 'Main', '5', '6', 'Warm-Up', '2', '3']);
    expect(labels(d, moveSectionEntry(list, sectionEntry(d, 'Warm-Up').id, 9))).toEqual(['1', 'Main', '5', '6', 'Warm-Up', '2', '3']);
  });

  it('↑ / ↓ on a block crosses into the neighbouring section at the edge', () => {
    const d = workout();
    const list = reorderEntries(d);
    // The superset is the last of Warm-Up: ↓ puts it first in Main.
    expect(labels(d, stepEntry(list, blockEntry(d, 3), 1))).toEqual(['1', 'Warm-Up', '2', 'Main', '3', '5', '6']);
    // Exercise 5 is first in Main: ↑ puts it last in Warm-Up.
    expect(labels(d, stepEntry(list, blockEntry(d, 5), -1))).toEqual(['1', 'Warm-Up', '2', '3', '5', 'Main', '6']);
    // Exercise 2 is first in Warm-Up: ↑ takes it to the unsectioned top.
    expect(labels(d, stepEntry(list, blockEntry(d, 2), -1))).toEqual(['1', '2', 'Warm-Up', '3', 'Main', '5', '6']);
  });

  it('↑ / ↓ on a heading swaps sections, and the ends are disabled', () => {
    const d = workout();
    const list = reorderEntries(d);
    expect(labels(d, stepEntry(list, sectionEntry(d, 'Main'), -1))).toEqual(['1', 'Main', '5', '6', 'Warm-Up', '2', '3']);
    expect(canStepEntry(list, sectionEntry(d, 'Warm-Up'), -1)).toBe(false);
    expect(canStepEntry(list, sectionEntry(d, 'Main'), 1)).toBe(false);
    expect(canStepEntry(list, sectionEntry(d, 'Main'), -1)).toBe(true);
    expect(canStepEntry(list, blockEntry(d, 1), -1)).toBe(false);
    expect(canStepEntry(list, blockEntry(d, 6), 1)).toBe(false);
    expect(canStepEntry(list, blockEntry(d, 2), -1)).toBe(true);
  });
});

describe('applyReorder', () => {
  it('leaves the doc as it was for its own list', () => {
    const d = workout();
    const r = applyReorder(d, reorderEntries(d));
    expect(r.blocks).toEqual(d.blocks);
    expect(r.sections).toEqual(d.sections);
  });

  it('moves a block across sections: its section changes and the order follows the list', () => {
    const d = workout();
    const r = valid(applyReorder(d, stepEntry(reorderEntries(d), blockEntry(d, 5), -1)));
    expect(docLabels(r)).toEqual(['1', 'Warm-Up', '2', '3', '5', 'Main', '6']);
    expect(r.blocks.find((b) => b.id === blockEntry(d, 5).id)!.sectionId).toBe(sectionEntry(d, 'Warm-Up').id);
  });

  it('moves a section: new section order, blocks follow', () => {
    const d = workout();
    const r = valid(applyReorder(d, moveSectionEntry(reorderEntries(d), sectionEntry(d, 'Main').id, 0)));
    expect(r.sections.map((s) => s.name)).toEqual(['Main', 'Warm-Up']);
    expect(docLabels(r)).toEqual(['1', 'Main', '5', '6', 'Warm-Up', '2', '3']);
  });

  it('moves a superset as one block, both exercises together', () => {
    const d = workout();
    const superset = blockEntry(d, 3);
    const r = valid(applyReorder(d, moveBlockEntry(reorderEntries(d), superset.id, 0)));
    const moved = r.blocks[0]!;
    expect(moved.id).toBe(superset.id);
    expect(moved.kind).toBe('superset');
    expect(moved.exercises.map((e) => e.exerciseId)).toEqual([ID(3), ID(4)]);
    expect(moved.sectionId).toBeNull();
  });

  it('keeps unsectioned blocks at the top, before the first heading', () => {
    const d = workout();
    const r = valid(applyReorder(d, moveBlockEntry(reorderEntries(d), blockEntry(d, 6).id, 1)));
    expect(docLabels(r)).toEqual(['1', '6', 'Warm-Up', '2', '3', 'Main', '5']);
    expect(r.blocks.slice(0, 2).map((b) => b.sectionId)).toEqual([null, null]);
  });

  it('drops a section emptied by the reorder', () => {
    const d = workout();
    let list = reorderEntries(d);
    list = stepEntry(list, blockEntry(d, 5), -1);
    list = stepEntry(list, blockEntry(d, 6), -1);
    expect(labels(d, list)).toEqual(['1', 'Warm-Up', '2', '3', '5', '6', 'Main']);
    const r = valid(applyReorder(d, list));
    expect(r.sections.map((s) => s.name)).toEqual(['Warm-Up']);
    expect(r.blocks.every((b) => b.sectionId !== sectionEntry(d, 'Main').id)).toBe(true);
  });

  it('keeps a freshly added section that had no blocks yet, wherever it was moved', () => {
    const d = addSection(workout(), 'Finisher', makeId);
    const r = applyReorder(d, moveSectionEntry(reorderEntries(d), sectionEntry(d, 'Finisher').id, 0));
    expect(r.sections.map((s) => s.name)).toEqual(['Finisher', 'Warm-Up', 'Main']);
  });

  it('refuses a list that misses, repeats or invents an entry', () => {
    const d = workout();
    const list = reorderEntries(d);
    expect(applyReorder(d, list.slice(1))).toBe(d);
    expect(applyReorder(d, [...list, list[0]!])).toBe(d);
    expect(applyReorder(d, [...list, { kind: 'block', id: ID(1) }])).toBe(d);
    expect(applyReorder(d, list.filter((e) => e.kind !== 'section'))).toBe(d);
  });
});
