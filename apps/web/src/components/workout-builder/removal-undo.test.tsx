// @vitest-environment jsdom
import { act, useEffect, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_BLOCKS, addChoice, addStraightBlock, addSuperset, editSet, emptyWorkout, type WorkoutDoc } from '@caltracker/shared';
import { useRemovalUndo } from './removal-undo';

// Removing an exercise or a group from the workout builder shows "Removed … · Undo" (UI rules 10.4: Undo, no confirm).

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const pick = (i: number) => ({ id: `10000000-0000-4000-8000-${String(i).padStart(12, '0')}`, name: `Exercise ${i}`, trackingType: 'weight_reps' as const });

function start(): WorkoutDoc {
  let d = emptyWorkout(id, 'W');
  d = addStraightBlock(d, pick(1), id);
  d = addSuperset(d, [pick(2), pick(3)], id);
  d = addChoice(d, [pick(4), pick(5)], id);
  return d;
}

let host: HTMLDivElement;
let root: Root;
let api: ReturnType<typeof useRemovalUndo>;
let current: WorkoutDoc;
let edit: (fn: (d: WorkoutDoc) => WorkoutDoc) => void;

function Harness({ initial, inline = false }: { initial: WorkoutDoc; inline?: boolean }) {
  const [doc, setDoc] = useState(initial);
  const latest = useRef(doc);
  useEffect(() => {
    latest.current = doc;
  }, [doc]);
  const hook = useRemovalUndo(doc, () => latest.current, (fn) => setDoc(fn), inline);
  // Handed to the test after each render (effects run inside act).
  useEffect(() => {
    current = doc;
    edit = (fn) => setDoc(fn);
    api = hook;
  });
  return (
    <div>
      {hook.announcer}
      {hook.toast}
    </div>
  );
}

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  act(() => root.unmount());
  host.remove();
});

const toast = () => document.querySelector('[data-testid="undo-toast"]');
const said = () => document.querySelector('[data-testid="undo-announcer"]')?.textContent?.replace(/\u00a0/g, '');
/** Pretend the last thing used was the keyboard (jsdom has no :focus-visible). */
const byKeyboard = () => vi.spyOn(Element.prototype, 'matches').mockImplementation((sel) => sel === ':focus-visible' || sel.startsWith('button'));
const frame = () => act(() => new Promise<void>((r) => requestAnimationFrame(() => r())));
const undoButton = () => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Undo');
const mount = (initial: WorkoutDoc, inline = false) => act(() => root.render(<Harness initial={initial} inline={inline} />));

describe('removal Undo', () => {
  it('removing an exercise shows its name and Undo, and Undo puts the same exercise back', () => {
    const d = start();
    mount(d);
    const b = d.blocks[0]!;
    act(() => api.removeExercise(b.id, b.exercises[0]!.id));
    expect(current.blocks).toHaveLength(2);
    expect(toast()?.textContent).toContain('Removed Exercise 1');
    act(() => undoButton()!.click());
    expect(current).toEqual(d);
    expect(toast()).toBeNull();
  });

  it('a superset and a pick-one group are named and come back whole', () => {
    const d = start();
    mount(d);
    act(() => api.removeBlock(d.blocks[1]!.id));
    expect(toast()?.textContent).toContain('Removed superset');
    act(() => undoButton()!.click());
    expect(current).toEqual(d);
    act(() => api.removeBlock(d.blocks[2]!.id));
    expect(toast()?.textContent).toContain('Removed pick-one group');
    act(() => undoButton()!.click());
    expect(current).toEqual(d);
  });

  it('Undo after another edit keeps that edit', () => {
    const d = start();
    mount(d);
    act(() => api.removeBlock(d.blocks[1]!.id));
    const first = d.blocks[0]!;
    act(() => edit((x) => editSet(x, first.id, first.exercises[0]!.id, first.exercises[0]!.sets[0]!.id, { targetWeightKg: 61 })));
    act(() => undoButton()!.click());
    expect(current.blocks.map((x) => x.id)).toEqual(d.blocks.map((x) => x.id));
    expect(current.blocks[0]!.exercises[0]!.sets[0]!.targetWeightKg).toBe(61);
    expect(current.blocks[1]).toEqual(d.blocks[1]);
  });

  it('two removals in a row: one toast at a time; Undo brings back the latest', () => {
    const d = start();
    mount(d);
    act(() => api.removeBlock(d.blocks[0]!.id));
    act(() => api.removeBlock(d.blocks[2]!.id));
    expect(document.querySelectorAll('[data-testid="undo-toast"]')).toHaveLength(1);
    expect(toast()?.textContent).toContain('Removed pick-one group');
    act(() => undoButton()!.click());
    expect(current.blocks.map((x) => x.id)).toEqual([d.blocks[1]!.id, d.blocks[2]!.id]);
  });

  it('leaving the page while it shows leaves nothing behind', () => {
    const d = start();
    mount(d);
    act(() => api.removeBlock(d.blocks[0]!.id));
    expect(toast()).not.toBeNull();
    act(() => root.unmount());
    expect(toast()).toBeNull();
    root = createRoot(host);
  });

  it('in a phone bar it is drawn in place, not in the page-wide corner', () => {
    const d = start();
    mount(d, true);
    act(() => api.removeBlock(d.blocks[0]!.id));
    expect(host.querySelector('[data-testid="undo-toast"]')).not.toBeNull();
    expect(document.querySelector('[data-undo-region]')).toBeNull();
  });

  it('removing something that is not there shows nothing', () => {
    const d = start();
    mount(d);
    act(() => api.removeBlock('nope'));
    expect(toast()).toBeNull();
  });
});

describe('removal Undo that cannot work, and from a keyboard', () => {
  it('no room any more: says so in the bar and out loud, with no Undo to press, and changes nothing', () => {
    let d = emptyWorkout(id, 'Full');
    for (let i = 0; i < MAX_BLOCKS; i++) d = addStraightBlock(d, pick(100 + i), id);
    mount(d);
    act(() => api.removeBlock(d.blocks[5]!.id));
    act(() => edit((x) => addStraightBlock(x, pick(200), id)));
    const full = current;
    act(() => undoButton()!.click());
    expect(current).toBe(full);
    expect(toast()?.textContent).toBe("Can't undo: a workout holds at most 30 exercises and groups.");
    expect(undoButton()).toBeUndefined();
    expect(said()).toBe("Can't undo: a workout holds at most 30 exercises and groups.");
  });

  it('the live region is there before anything is said, and only its words change', () => {
    const d = start();
    mount(d);
    const region = document.querySelector('[role="status"]')!;
    expect(region.textContent).toBe('');
    act(() => api.removeBlock(d.blocks[0]!.id));
    expect(document.querySelectorAll('[role="status"]')).toHaveLength(1);
    expect(document.querySelector('[role="status"]')).toBe(region);
    expect(said()).toBe('Removed Exercise 1. Undo is at the bottom.');
    act(() => undoButton()!.click());
    expect(said()).toBe('Undone.');
  });

  it('removed from the keyboard: focus goes to Undo and the bar waits for it; Escape closes and gives focus back', async () => {
    const d = start();
    mount(d);
    const other = document.createElement('button');
    document.body.append(other);
    other.focus();
    byKeyboard();
    vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
    act(() => api.removeBlock(d.blocks[0]!.id));
    await frame();
    expect(document.activeElement).toBe(undoButton());
    act(() => void undoButton()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(toast()).toBeNull();
    await frame();
    expect(document.activeElement).toBe(other);
    other.remove();
  });

  it('stays while it has focus, then 3 seconds more; without focus, 5 seconds', () => {
    vi.useFakeTimers();
    const d = start();
    mount(d);
    act(() => api.removeBlock(d.blocks[0]!.id));
    act(() => undoButton()!.focus());
    act(() => void vi.advanceTimersByTime(20_000));
    expect(toast()).not.toBeNull();
    act(() => undoButton()!.blur());
    act(() => void vi.advanceTimersByTime(2_900));
    expect(toast()).not.toBeNull();
    act(() => void vi.advanceTimersByTime(200));
    expect(toast()).toBeNull();
    act(() => api.removeBlock(d.blocks[1]!.id));
    act(() => void vi.advanceTimersByTime(5_100));
    expect(toast()).toBeNull();
  });

  it('removed with a pointer: focus is left alone', async () => {
    const d = start();
    mount(d);
    act(() => api.removeBlock(d.blocks[0]!.id));
    await frame();
    expect(document.activeElement).not.toBe(undoButton());
  });
});
