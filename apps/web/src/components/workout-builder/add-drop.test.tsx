// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkoutSetDoc } from '@caltracker/shared';
import { SetTable } from './set-table';

// "Add drop set after this" (coach feedback 11 Dec): on a set's type menu, adds one D row under that set of this
// exercise only (a superset's other exercise is untouched; see the shared test in superset-even-sets.test.ts).

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const set = (i: number, setType: WorkoutSetDoc['setType'] = 'normal'): WorkoutSetDoc =>
  ({ id: `s${i}`, setType, targetRepsMin: 10, targetRepsMax: 10, targetWeightKg: null, targetDurationS: null, targetDistanceM: null, restSeconds: 60, toFailure: false }) as unknown as WorkoutSetDoc;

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

function render(sets: WorkoutSetDoc[], onAddDrop?: (id: string) => void, trackingType: 'weight_reps' | 'cardio' = 'weight_reps') {
  // A fresh tree each time, so an open menu from the last call doesn't carry over.
  act(() => root.unmount());
  root = createRoot(host);
  act(() =>
    root.render(
      <SetTable
        sets={sets}
        names={sets.map((_, i) => `Squat set ${i + 1}`)}
        trackingType={trackingType as never}
        units="kg"
        restShown={sets.map(() => true)}
        errors={new Map()}
        onUpdate={() => {}}
        onRemove={() => {}}
        {...(onAddDrop ? { onAddDrop } : {})}
      />,
    ),
  );
}
const openMenu = (n: number) => {
  const buttons = host.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="menu"]');
  act(() => buttons[n]!.click());
};
const item = (name: string) => document.querySelector<HTMLButtonElement>(`[role="menuitem"][aria-label="${name}"]`);

describe('Add drop set after this', () => {
  it('calls onAddDrop with that set’s id, from a labelled menu item', () => {
    const onAddDrop = vi.fn();
    render([set(1), set(2), set(3)], onAddDrop);
    openMenu(1);
    const b = item('Add drop set after Squat set 2')!;
    expect(b.textContent).toContain('Add drop set after this');
    expect(b.disabled).toBe(false);
    act(() => b.click());
    expect(onAddDrop).toHaveBeenCalledExactlyOnceWith('s2');
    expect(item('Add drop set after Squat set 2')).toBeNull();
  });

  it('is not offered when the table has no onAddDrop, nor on a drop row', () => {
    render([set(1), set(2, 'drop')]);
    openMenu(0);
    expect(document.querySelector('[role="menuitem"]')).toBeNull();
    render([set(1), set(2, 'drop')], vi.fn());
    openMenu(1);
    expect(document.querySelector('[role="menuitem"]')).toBeNull();
  });

  it('is off, saying why, on a warm-up, on cardio and at 20 sets', () => {
    render([set(1, 'warmup'), set(2)], vi.fn());
    openMenu(0);
    expect(item('Add drop set after Squat set 1')!.disabled).toBe(true);
    expect(item('Add drop set after Squat set 1')!.title).toContain('warm-up');
    render([set(1), set(2)], vi.fn(), 'cardio');
    openMenu(1);
    expect(item('Add drop set after Squat set 2')!.disabled).toBe(true);
    render(Array.from({ length: 20 }, (_, i) => set(i + 1)), vi.fn());
    openMenu(0);
    expect(item('Add drop set after Squat set 1')!.disabled).toBe(true);
  });

  it('can be reached with the arrow keys (it is the last item of the menu)', () => {
    render([set(1), set(2)], vi.fn());
    openMenu(1);
    const menu = document.querySelector('[role="menu"]')!;
    const last = item('Add drop set after Squat set 2')!;
    for (let i = 0; i < 3; i += 1) {
      act(() => {
        menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      });
    }
    expect(document.activeElement).toBe(last);
  });
});
