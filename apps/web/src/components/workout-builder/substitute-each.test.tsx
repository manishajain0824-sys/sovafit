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
