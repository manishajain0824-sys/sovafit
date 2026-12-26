// @vitest-environment jsdom
import { act, createElement, useEffect, type FC } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DraftOwner } from './use-page-draft';
import { useWorkoutDraft } from './use-workout-draft';
import { readWorkoutDraft, workoutDraftKey } from './workout-draft';

vi.mock('next/navigation', () => ({ usePathname: () => '/workouts/w1' }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const saved = { blocks: [], name: 'Saved' };
const key = workoutDraftKey('u1', 'w1');
let root: Root | null = null;
type Api = ReturnType<typeof useWorkoutDraft<typeof saved>>;
const seen: { api: Api | null } = { api: null };
const get = (): Api => seen.api as Api;

let restored: typeof saved | null = null;
let page = { dirty: false, doc: saved };

function Probe() {
  const draft = useWorkoutDraft({ workoutId: 'w1', savedJson: JSON.stringify(saved), ...page, restored, parse: (r) => (r as typeof saved) });
  useEffect(() => {
    seen.api = draft;
  });
  return null;
}
const mount = () => {
  const el = document.createElement('div');
  root = createRoot(el);
  act(() => root!.render(createElement(DraftOwner as FC<{ userId: string }>, { userId: 'u1' }, createElement(Probe))));
};

beforeEach(() => {
  restored = null;
  page = { dirty: false, doc: saved };
  localStorage.clear();
  localStorage.setItem(key, JSON.stringify({ userId: 'u1', savedAt: Date.now() - 1000, base: 'x', doc: { blocks: [], name: 'Edited' } }));
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
});

describe('useWorkoutDraft', () => {
  it('mount with a stored draft and close without choosing keeps the draft', () => {
    mount();
    expect(get().offer?.doc.name).toBe('Edited');
    expect(readWorkoutDraft(key)).not.toBeNull();
    act(() => root?.unmount());
    root = null;
    expect(readWorkoutDraft(key)).not.toBeNull();
  });

  it('Discard removes the draft', () => {
    mount();
    act(() => get().discard());
    expect(readWorkoutDraft(key)).toBeNull();
    expect(get().offer).toBeNull();
  });

  it('a save removes the stored copy under the saved id, even when it is not this key', () => {
    const other = workoutDraftKey('u1', 'w0');
    localStorage.setItem(other, JSON.stringify({ userId: 'u1', savedAt: Date.now() - 1000, base: 'x', doc: { blocks: [], name: 'Before reload' } }));
    mount();
    act(() => get().saved('w0'));
    expect(readWorkoutDraft(other)).toBeNull();
  });

  it('the page already put the same changes back: no offer, and later edits are kept again', () => {
    vi.useFakeTimers();
    try {
      restored = { blocks: [], name: 'Edited' };
      page = { dirty: true, doc: restored };
      mount();
      expect(get().offer).toBeNull();
      expect(readWorkoutDraft(key)).not.toBeNull();
      page = { dirty: true, doc: { blocks: [], name: 'Edited more' } };
      act(() => root!.render(createElement(DraftOwner as FC<{ userId: string }>, { userId: 'u1' }, createElement(Probe))));
      act(() => void vi.advanceTimersByTime(60_000));
      expect(readWorkoutDraft(key)).toContain('Edited more');
    } finally {
      vi.useRealTimers();
    }
  });

  it('after a reload put the changes back, nothing is written until the coach edits: another window\'s copy stays', () => {
    vi.useFakeTimers();
    try {
      // As on the page: the stored copy is read first, and the page's own changes are back a render later.
      restored = null;
      page = { dirty: false, doc: saved };
      mount();
      restored = { blocks: [], name: 'Edited' };
      page = { dirty: true, doc: restored };
      const rerender = () => act(() => root!.render(createElement(DraftOwner as FC<{ userId: string }>, { userId: 'u1' }, createElement(Probe))));
      rerender();
      expect(get().offer).toBeNull();
      const other = JSON.stringify({ userId: 'u1', savedAt: Date.now(), base: 'x', doc: { blocks: [], name: 'Other window' } });
      localStorage.setItem(key, other);
      act(() => void vi.advanceTimersByTime(60_000));
      expect(readWorkoutDraft(key)).toBe(other);
      // An edit is kept as always, and so is going back to what the reload put back.
      page = { dirty: true, doc: { blocks: [], name: 'Edited more' } };
      rerender();
      act(() => void vi.advanceTimersByTime(60_000));
      expect(readWorkoutDraft(key)).toContain('Edited more');
      page = { dirty: true, doc: { blocks: [], name: 'Edited' } };
      rerender();
      act(() => void vi.advanceTimersByTime(60_000));
      expect(readWorkoutDraft(key)).toContain('"Edited"');
    } finally {
      vi.useRealTimers();
    }
  });

  it('changes put back by a reload, then discarded, then typed again are kept', () => {
    vi.useFakeTimers();
    try {
      const rerender = () => act(() => root!.render(createElement(DraftOwner as FC<{ userId: string }>, { userId: 'u1' }, createElement(Probe))));
      mount();
      restored = { blocks: [], name: 'Edited' };
      page = { dirty: true, doc: restored };
      rerender();
      page = { dirty: false, doc: saved };
      rerender();
      expect(readWorkoutDraft(key)).toBeNull();
      page = { dirty: true, doc: { blocks: [], name: 'Edited' } };
      rerender();
      act(() => void vi.advanceTimersByTime(60_000));
      expect(readWorkoutDraft(key)).toContain('"Edited"');
    } finally {
      vi.useRealTimers();
    }
  });

  it('the stored copy holds other changes than the page put back: still offered, not overwritten', () => {
    vi.useFakeTimers();
    try {
      restored = { blocks: [], name: 'From this tab' };
      page = { dirty: true, doc: restored };
      mount();
      expect(get().offer?.doc.name).toBe('Edited');
      act(() => void vi.advanceTimersByTime(60_000));
      expect(readWorkoutDraft(key)).toContain('"Edited"');
    } finally {
      vi.useRealTimers();
    }
  });
});
