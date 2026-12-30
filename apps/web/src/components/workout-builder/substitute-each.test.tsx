// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { WorkoutBlockDoc, WorkoutSubstituteDoc } from '@caltracker/shared';
import { SubstituteEditor } from './substitute-editor';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const set = { id: ID(9), setType: 'normal', targetRepsMin: 10, targetRepsMax: 10, targetWeightKg: 20, targetDurationS: null, targetDistanceM: null, restSeconds: 60, toFailure: false, note: null };
const sub = (equipment: string, name: string): WorkoutSubstituteDoc =>
  ({ id: ID(2), exerciseId: ID(3), exerciseName: name, trackingType: 'weight_reps', note: null, equipment, sets: [set] }) as unknown as WorkoutSubstituteDoc;
const block = { id: ID(1), kind: 'straight', exercises: [{ id: ID(4), sets: [set], substitutes: [] }] } as unknown as WorkoutBlockDoc;
const actions = { onRemove() {}, onUpdateSet() {}, onRemoveSet() {}, onAddSet() {}, onAddDrop() {}, onNote() {} } as never;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const render = (s: WorkoutSubstituteDoc) =>
  act(() => root.render(<SubstituteEditor block={block} exerciseIndex={0} substitute={s} units="kg" errors={new Map()} actions={actions} />));

describe('a substitute reads "each" like the builder does for dumbbells', () => {
  it('a dumbbell substitute: "each" in the summary and the table', () => {
    render(sub('Dumbbell', 'Dumbbell Row'));
    expect(host.textContent).toContain('each');
  });
  it('a barbell substitute reads as before (no "each")', () => {
    render(sub('Barbell', 'Barbell Row'));
    expect(host.textContent).not.toContain('each');
  });
});

describe('the substitute card', () => {
  it('says what it is, names the exercise, shortens equal sets and keeps the button names', () => {
    render({ ...sub('Dumbbell', 'Dumbbell Row'), sets: [set, set, set] } as unknown as WorkoutSubstituteDoc);
    expect(host.textContent).toContain('Or do this instead');
    expect(host.textContent).toContain('3 × 10 @ 20 kg each');
    expect(host.textContent).not.toMatch(/weight and reps|or: /);
    expect(host.querySelector('[role="group"]')?.getAttribute('aria-label')).toBe('Substitute: Dumbbell Row');
    // The kit's curved accent line (globals.css), not a flat left border.
    expect(host.querySelector('[role="group"]')?.classList.contains('card-accent')).toBe(true);
    const edit = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Edit sets')!;
    expect(edit.getAttribute('aria-expanded')).toBe('false');
    act(() => edit.click());
    expect(edit.textContent).toBe('Hide sets');
    expect(host.querySelector('[aria-label="Remove substitute Dumbbell Row"]')).not.toBeNull();
  });
});
