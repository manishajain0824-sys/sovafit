// @vitest-environment jsdom
import { act, useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addChoice, addStraightBlock, addSuperset, editSet, emptyWorkout, type WorkoutDoc } from '@caltracker/shared';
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
  const hook = useRemovalUndo(doc, (fn) => setDoc(fn), inline);
  // Handed to the test after each render (effects run inside act).
  useEffect(() => {
    current = doc;
    edit = (fn) => setDoc(fn);
    api = hook;
  });
  return <div>{hook.toast}</div>;
}

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const toast = () => document.querySelector('[role="status"]');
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
    expect(document.querySelectorAll('[role="status"]')).toHaveLength(1);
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
    expect(document.querySelector('[role="status"]')).toBeNull();
    root = createRoot(host);
  });

  it('in a phone bar it is drawn in place, not in the page-wide corner', () => {
    const d = start();
    mount(d, true);
    act(() => api.removeBlock(d.blocks[0]!.id));
    expect(host.querySelector('[role="status"]')).not.toBeNull();
    expect(document.body.querySelector(':scope > [role="status"]')).toBeNull();
  });

  it('removing something that is not there shows nothing', () => {
    const d = start();
    mount(d);
    act(() => api.removeBlock('nope'));
    expect(toast()).toBeNull();
  });
});
