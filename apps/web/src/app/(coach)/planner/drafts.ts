import type { WorkoutDoc } from '@caltracker/shared';

/**
 * The Planner's unsaved changes, per workout (the same workout on two days shows the same change). While a workout
 * saves, its draft is locked: edits and Discard are ignored, so what was sent is what the screen shows. A save that
 * worked drops the draft only if it is still the very doc that was sent; a failed save keeps it to try again.
 */
export type DraftState = {
  drafts: Readonly<Record<string, WorkoutDoc>>;
  /** The doc being saved, per workout. */
  saving: Readonly<Record<string, WorkoutDoc>>;
};

export type DraftAction =
  | { type: 'edit'; id: string; doc: WorkoutDoc }
  | { type: 'discard'; id: string }
  | { type: 'saveStart'; id: string }
  | { type: 'saveEnd'; id: string; ok: boolean };

export const NO_DRAFTS: DraftState = { drafts: {}, saving: {} };

const without = <T,>(r: Readonly<Record<string, T>>, id: string): Record<string, T> =>
  Object.fromEntries(Object.entries(r).filter(([k]) => k !== id));

export const isSaving = (s: DraftState, id: string | null): boolean => id !== null && s.saving[id] !== undefined;

export function draftsReducer(s: DraftState, a: DraftAction): DraftState {
  switch (a.type) {
    case 'edit':
      return isSaving(s, a.id) ? s : { ...s, drafts: { ...s.drafts, [a.id]: a.doc } };
    case 'discard':
      return isSaving(s, a.id) || s.drafts[a.id] === undefined ? s : { ...s, drafts: without(s.drafts, a.id) };
    case 'saveStart': {
      const doc = s.drafts[a.id];
      return !doc || isSaving(s, a.id) ? s : { ...s, saving: { ...s.saving, [a.id]: doc } };
    }
    case 'saveEnd': {
      const sent = s.saving[a.id];
      if (!sent) return s;
      const drafts = a.ok && s.drafts[a.id] === sent ? without(s.drafts, a.id) : s.drafts;
      return { drafts, saving: without(s.saving, a.id) };
    }
  }
}
