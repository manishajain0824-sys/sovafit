// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { describePlanChanges } from '@caltracker/shared';
import { ChangedChip } from './changed-chip';

// The "Changed" tag on a finished workout (head coach feedback, 8 Dec): it says which change, and opens the full list.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('ChangedChip', () => {
  it('names a single change, with nothing to open', () => {
    act(() => root.render(createElement(ChangedChip, { changes: describePlanChanges([{ kind: 'skipped', name: 'Hip CARS' }]) })));
    expect(container.textContent).toBe('Changed · Skipped Hip CARS');
    expect(container.querySelector('button')).toBeNull();
  });

  it('names the first of several and opens the full list', () => {
    const changes = describePlanChanges([
      { kind: 'skipped', name: 'Hip CARS' },
      { kind: 'added', name: 'Face Pull' },
      { kind: 'swapped', name: 'Push-up', detail: 'Bench Press' },
    ]);
    act(() => root.render(createElement(ChangedChip, { changes })));
    const button = container.querySelector('button')!;
    expect(button.textContent).toBe('Changed · Swapped Push-up for Bench Press · +2 more');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(container.querySelector('ul')).toBeNull();
    act(() => button.click());
    expect(button.getAttribute('aria-expanded')).toBe('true');
    const items = [...container.querySelectorAll('li')].map((li) => li.textContent);
    expect(items).toEqual(['Swapped Push-up for Bench Press', 'Added Face Pull', 'Skipped Hip CARS']);
    expect(container.textContent).toContain('Swapped 1 · Added 1 · Skipped 1');
    act(() => button.click());
    expect(container.querySelector('ul')).toBeNull();
  });
});
