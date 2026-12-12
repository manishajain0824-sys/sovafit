import { describe, expect, it } from 'vitest';
import { decodeWorkoutDraft, offerableDraft, staleWorkoutDraftKeys, workoutDraftKey, WORKOUT_DRAFT_MAX_AGE_MS } from './workout-draft';

const now = 1_800_000_000_000;
const raw = (o: Partial<{ userId: string; savedAt: number; base: string; doc: unknown }> = {}) =>
  JSON.stringify({ userId: 'u1', savedAt: now - 1000, base: 'b1', doc: { name: 'Edited' }, ...o });
const opts = { userId: 'u1', savedJson: JSON.stringify({ name: 'Saved' }), base: 'b1', now };

describe('offerableDraft', () => {
  it('offers a recent draft that differs from the saved copy', () => {
    expect(offerableDraft(raw(), opts)).toEqual({ doc: { name: 'Edited' }, savedAt: now - 1000, changedSince: false });
  });
  it('says so when the workout was saved elsewhere since', () => {
    expect(offerableDraft(raw({ base: 'old' }), opts)?.changedSince).toBe(true);
  });
  it("offers nothing when the draft equals the saved copy, is old, or is another coach's", () => {
    expect(offerableDraft(raw({ doc: { name: 'Saved' } }), opts)).toBeNull();
    expect(offerableDraft(raw({ savedAt: now - WORKOUT_DRAFT_MAX_AGE_MS - 1 }), opts)).toBeNull();
    expect(offerableDraft(raw({ userId: 'u2' }), opts)).toBeNull();
    expect(offerableDraft(null, opts)).toBeNull();
    expect(offerableDraft('{broken', opts)).toBeNull();
  });
});

describe('decodeWorkoutDraft', () => {
  it('rejects a draft without a document', () => {
    expect(decodeWorkoutDraft(raw({ doc: null }))).toBeNull();
  });
});

describe('staleWorkoutDraftKeys', () => {
  it("lists broken, old and other coaches' drafts only", () => {
    const k = (id: string) => workoutDraftKey('u1', id);
    const keys = staleWorkoutDraftKeys(
      [
        { key: k('a'), raw: raw() },
        { key: k('b'), raw: raw({ savedAt: now - WORKOUT_DRAFT_MAX_AGE_MS - 1 }) },
        { key: k('c'), raw: 'nope' },
        { key: workoutDraftKey('u2', 'd'), raw: raw({ userId: 'u2' }) },
        { key: 'unrelated', raw: 'x' },
      ],
      { userId: 'u1', now },
    );
    expect(keys).toEqual([k('b'), k('c'), workoutDraftKey('u2', 'd')]);
  });
});
