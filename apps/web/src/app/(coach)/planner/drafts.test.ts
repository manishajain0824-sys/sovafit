import { describe, expect, it } from 'vitest';
import { emptyWorkout, type WorkoutDoc } from '@caltracker/shared';
import { NO_DRAFTS, draftsReducer, isSaving, type DraftAction, type DraftState } from './drafts';

let n = 0;
const makeId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const doc = (name: string): WorkoutDoc => emptyWorkout(makeId, name);
const run = (s: DraftState, ...actions: DraftAction[]) => actions.reduce(draftsReducer, s);

describe('Planner drafts', () => {
  const W = 'w1';
  const first = doc('Upper A');
  const second = doc('Upper A (edited again)');

  it('keeps an edit until a save of exactly that doc works', () => {
    const s = run(NO_DRAFTS, { type: 'edit', id: W, doc: first }, { type: 'saveStart', id: W });
    expect(isSaving(s, W)).toBe(true);
    const done = draftsReducer(s, { type: 'saveEnd', id: W, ok: true });
    expect(done.drafts[W]).toBeUndefined();
    expect(isSaving(done, W)).toBe(false);
  });

  it('locks the draft while it saves: an edit or Discard during the save is ignored', () => {
    const saving = run(NO_DRAFTS, { type: 'edit', id: W, doc: first }, { type: 'saveStart', id: W });
    expect(draftsReducer(saving, { type: 'edit', id: W, doc: second })).toBe(saving);
    expect(draftsReducer(saving, { type: 'discard', id: W })).toBe(saving);
    // A second Save while the first is on its way does nothing.
    expect(draftsReducer(saving, { type: 'saveStart', id: W })).toBe(saving);
  });

  it('keeps a newer draft when the save that ends was of an older one', () => {
    // Only reachable if the lock is bypassed; the save still never drops changes it didn't send.
    const s: DraftState = { drafts: { [W]: second }, saving: { [W]: first } };
    const done = draftsReducer(s, { type: 'saveEnd', id: W, ok: true });
    expect(done.drafts[W]).toBe(second);
    expect(isSaving(done, W)).toBe(false);
  });

  it('keeps the draft after a failed save, to try again', () => {
    const s = run(NO_DRAFTS, { type: 'edit', id: W, doc: first }, { type: 'saveStart', id: W }, { type: 'saveEnd', id: W, ok: false });
    expect(s.drafts[W]).toBe(first);
    expect(isSaving(s, W)).toBe(false);
  });

  it('Discard drops the draft; other workouts keep theirs', () => {
    const other = doc('Lower');
    const s = run(NO_DRAFTS, { type: 'edit', id: W, doc: first }, { type: 'edit', id: 'w2', doc: other }, { type: 'discard', id: W });
    expect(s.drafts).toEqual({ w2: other });
    expect(draftsReducer(s, { type: 'discard', id: 'missing' })).toBe(s);
    expect(draftsReducer(s, { type: 'saveStart', id: 'missing' })).toBe(s);
    expect(draftsReducer(s, { type: 'saveEnd', id: 'missing', ok: true })).toBe(s);
  });
});
