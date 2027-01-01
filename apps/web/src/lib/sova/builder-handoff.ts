import { duplicateWorkoutDoc, WorkoutDoc } from '@caltracker/shared';
import { decodePageDraft, pageDraftKey, readPageDraft, removePageDraft, writePageDraft } from '@/lib/page-draft';

// "Open in the builder" on Sova's draft: the draft goes to the new-workout page in this tab's storage, like any unsaved
// page draft (this coach's only, gone on sign-out), and the builder takes it once. Nothing is saved on the way.

const key = (userId: string) => pageDraftKey(userId, '/workouts/new', 'sova');

/** A copy with its own ids, so saving it in the builder and confirming the chat's draft never overwrite each other. */
export function giveToBuilder(userId: string, doc: WorkoutDoc): void {
  const copy = { ...duplicateWorkoutDoc(doc, () => crypto.randomUUID()), name: doc.name };
  writePageDraft(key(userId), { userId, savedAt: Date.now(), base: 'sova', value: copy });
}

export function takeFromSova(userId: string): WorkoutDoc | null {
  const kept = decodePageDraft(readPageDraft(key(userId)));
  removePageDraft(key(userId));
  if (!kept || kept.userId !== userId || kept.base !== 'sova') return null;
  const doc = WorkoutDoc.safeParse(kept.value);
  return doc.success ? doc.data : null;
}
