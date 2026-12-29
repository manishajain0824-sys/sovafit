import { addStraightBlock, emptyWorkout, startLogFromWorkout, updateActual } from '@caltracker/shared';
import { messageDraftKey, writeMessageDraft } from './message-draft';
import { pageDraftKey, writePageDraft } from './page-draft';
import { writeDraft } from './session-draft';
import { workoutDraftKey, writeWorkoutDraft } from './workout-draft';

// Test data only: the four kinds of copies a coach's browser keeps, written the way the pages write them.

export const ME = '11111111-1111-4111-8111-111111111111';
export const OTHER = '22222222-2222-4222-8222-222222222222';

let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

/** A live session with one weight that isn't on the server. */
export function sets(userId: string, savedAt = Date.now()): void {
  const w = addStraightBlock(emptyWorkout(id, 'Legs'), { id: id(), name: 'Squat', trackingType: 'weight_reps' }, id);
  const base = { ...startLogFromWorkout(w, id, '2026-12-28T10:00:00.000Z'), revision: 1 };
  const doc = updateActual(base, base.blocks[0]!.exercises[0]!.sets[0]!.id, { actualWeightKg: 47 });
  writeDraft({ userId, tabId: `tab-${userId}`, savedAt, base, doc });
}
/** A planned workout with unsaved changes. */
export const planned = (userId: string, savedAt = Date.now()) =>
  writeWorkoutDraft(workoutDraftKey(userId, 'w1'), { userId, savedAt, base: 'b', doc: { name: 'Legs' } });

export function keep(userId: string): void {
  sets(userId);
  planned(userId);
  writeMessageDraft(messageDraftKey(userId, 'c1'), 'See you Monday');
  writePageDraft(pageDraftKey(userId, '/assessments', 'form'), { userId, savedAt: Date.now(), base: 'b', value: 'x' });
}

/** Which kinds are there for this coach. */
export function kept(userId: string): string[] {
  const kinds: [string, Storage, string][] = [
    ['message', sessionStorage, 'ct-message-draft:'],
    ['page', sessionStorage, 'caltracker:page-draft:'],
    ['planned', localStorage, 'sovafit:workout-draft:'],
    ['sets', localStorage, 'caltracker:session-draft:'],
  ];
  return kinds
    .filter(([, s, prefix]) => Array.from({ length: s.length }, (_, i) => s.key(i)!).some((k) => k.startsWith(prefix) && `${k}${s.getItem(k)}`.includes(userId)))
    .map(([kind]) => kind);
}
