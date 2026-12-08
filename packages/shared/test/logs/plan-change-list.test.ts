import { describe, expect, it } from 'vitest';
import { describePlanChanges, planChangeChip, planChangeItems, type PlanChangeItem } from '../../src/logs/plan-change-list';

const items: PlanChangeItem[] = [
  { kind: 'added', name: 'Seated Cable Rows' },
  { kind: 'swapped', name: 'Seated Dumbbell Press', detail: 'Seated Barbell Military Press' },
  { kind: 'added', name: 'Face Pull' },
  { kind: 'partial', name: 'Leg Extension', detail: '2 of 3 sets' },
  { kind: 'skipped', name: 'Hip CARS' },
  { kind: 'picked', name: 'Medicine Ball Slam', detail: 'Finisher' },
];

describe('describePlanChanges', () => {
  it('heads the list with a count per kind, in a fixed order', () => {
    expect(describePlanChanges(items).headline).toBe('Swapped 1 · Added 2 · Skipped 1 · Part done 1 · Picked 1');
  });

  it('lists one short line per change, grouped by kind', () => {
    expect(describePlanChanges(items).items.map((i) => i.line)).toEqual([
      'Swapped Seated Dumbbell Press for Seated Barbell Military Press',
      'Added Seated Cable Rows',
      'Added Face Pull',
      'Skipped Hip CARS',
      'Part done Leg Extension · 2 of 3 sets',
      'Picked Medicine Ball Slam · Finisher',
    ]);
    expect(describePlanChanges(items).items[0]).toMatchObject({
      kind: 'swapped',
      verb: 'Swapped',
      text: 'Seated Dumbbell Press for Seated Barbell Military Press',
    });
    expect(describePlanChanges(items).count).toBe(6);
  });

  it('is empty when nothing changed', () => {
    expect(describePlanChanges([])).toEqual({ headline: '', items: [], count: 0 });
  });
});

describe('planChangeChip', () => {
  it('names the one change', () => {
    expect(planChangeChip(describePlanChanges([{ kind: 'skipped', name: 'Hip CARS' }]))).toBe('Skipped Hip CARS');
  });

  it('names the first and counts the rest', () => {
    expect(planChangeChip(describePlanChanges(items))).toBe('Swapped Seated Dumbbell Press for Seated Barbell Military Press · +5 more');
  });

  it('is null when nothing changed', () => {
    expect(planChangeChip(describePlanChanges([]))).toBeNull();
  });
});

describe('planChangeItems', () => {
  it('turns a plan comparison into items', () => {
    expect(
      planChangeItems({
        swaps: [{ done: 'Push-up', planned: 'Dumbbell Bench Press' }],
        added: 1,
        removed: 1,
        addedNames: ['Plank'],
        removedNames: ['Hip CARS'],
      }),
    ).toEqual([
      { kind: 'swapped', name: 'Push-up', detail: 'Dumbbell Bench Press' },
      { kind: 'added', name: 'Plank' },
      { kind: 'skipped', name: 'Hip CARS' },
    ]);
  });
});
