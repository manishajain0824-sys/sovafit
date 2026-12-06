// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addSection, addStraightBlock, addSubstitute, addSuperset, emptyWorkout, startLogFromWorkout, type WorkoutLogDoc } from '@caltracker/shared';
import { ExercisesMenu } from './exercises-menu';

// "Exercises · N of M" on an iPad (head coach, 5 Dec: a tapped exercise never opened). Safari doesn't focus a button
// that is tapped or clicked: it focuses the nearest focusable element around it (the coach pages' <main tabindex="-1">)
// before the click. That must not close the list before the row's click lands. Focus going anywhere else still does.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const ex = (name: string) => ({ id: uuid(), name, trackingType: 'weight_reps' as const });

function sampleLog(): WorkoutLogDoc {
  let d = emptyWorkout(uuid, 'Lower');
  d = addStraightBlock(d, ex('Plank'), uuid, 3);
  d = addSuperset(d, [ex('Rope Jumping'), ex('Pushups')], uuid, 3);
  d = addStraightBlock(d, ex('Bodyweight Squat'), uuid, 3);
  const b = d.blocks[2]!;
  d = addSubstitute(d, b.id, b.exercises[0]!.id, ex('Barbell Squat'), uuid);
  d = addSection(d, 'Finisher', uuid);
  d = addStraightBlock(d, ex('Cable Crossover'), uuid, 3);
  return startLogFromWorkout(d, uuid, '2026-12-05T10:00:00.000Z');
}

let host: HTMLElement;
let root: Root;
let outsideButton: HTMLButtonElement;
const main = () => document.querySelector('main')!;
const list = () => document.querySelector('[role="dialog"]');
const row = (name: RegExp) => [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((b) => name.test(b.textContent ?? ''))!;

beforeEach(() => {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  // As on the coach pages: the menu sits inside <main tabindex="-1">, next to other buttons.
  document.body.innerHTML = '<main tabindex="-1"><div id="host"></div><button id="other">Swap</button></main>';
  host = document.getElementById('host')!;
  outsideButton = document.getElementById('other') as HTMLButtonElement;
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
});

function render(onJump: (i: number) => void, page = 0) {
  act(() => root.render(createElement(ExercisesMenu, { log: sampleLog(), page, onJump })));
}

function open() {
  const button = document.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')!;
  act(() => button.click());
  expect(list()).not.toBeNull();
}

/** A tap or click on a row as Safari delivers it: pointerdown, focus moves to <main>, then the click. */
function safariPress(target: HTMLButtonElement) {
  act(() => {
    target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    main().focus();
  });
  act(() => target.click());
}

describe('ExercisesMenu on Safari (iPad and Mac)', () => {
  it.each([
    ['a superset', /^Rope Jumping \+ Pushups/, 1],
    ['an exercise with a substitute', /^Bodyweight Squat/, 2],
    ["the Finisher's exercise", /^Cable Crossover/, 3],
    ['the current one', /^Plank/, 0],
  ])('a tap on %s jumps to it and closes the list', (_kind, name, index) => {
    const onJump = vi.fn();
    render(onJump);
    open();
    safariPress(row(name));
    expect(onJump).toHaveBeenCalledExactlyOnceWith(index);
    expect(list()).toBeNull();
  });

  it('focus moving to something else on the page still closes it, without a jump', () => {
    const onJump = vi.fn();
    render(onJump);
    open();
    act(() => outsideButton.focus());
    expect(list()).toBeNull();
    expect(onJump).not.toHaveBeenCalled();
  });
});
