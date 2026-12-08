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

function Probe() {
  const draft = useWorkoutDraft({ workoutId: 'w1', savedJson: JSON.stringify(saved), dirty: false, doc: saved, parse: (r) => (r as typeof saved) });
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
});
