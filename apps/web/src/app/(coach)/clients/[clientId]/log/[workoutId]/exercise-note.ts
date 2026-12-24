import { useState } from 'react';
import { setExerciseNote, type LogExerciseDoc, type WorkoutLogDoc } from '@caltracker/shared';
import type { Edit } from './log-parts';

type Op = (l: WorkoutLogDoc) => WorkoutLogDoc;

/** Which note an edit sets: a later edit of the same note makes the earlier ones pointless. */
const noteKeys = new WeakMap<object, string>();

/** An edit that sets an exercise's note to what the box holds now (blank is no note). Keeps spaces as typed. */
export function noteEdit(exerciseId: string, text: string, nowIso: string): Op {
  const op: Op = (l) => setExerciseNote(l, exerciseId, text.trim() ? text : null, nowIso);
  noteKeys.set(op, exerciseId);
  return op;
}

/**
 * The unsaved edits without the earlier ones of the same note as `incoming`. Typing makes one edit per key; each
 * sets the whole note, so only the latest needs saving or replaying on the server's copy (a stale save).
 */
export function dropSuperseded<T extends { edit: object }>(unsaved: T[], incoming: object): T[] {
  const key = noteKeys.get(incoming);
  if (key === undefined) return unsaved;
  return unsaved.filter((u) => noteKeys.get(u.edit) !== key);
}

/**
 * The revision a note edit should carry. The server takes the copy with the higher revision whole, so a tab that
 * typed a long note (one revision per key) would outrank another tab's real change and wipe it. A key typed over the
 * note's own unsent edit (the latest one, not yet sent) takes that edit's revision again: a burst of typing counts once.
 */
export function noteRevision(
  unsaved: { edit: object; revision: number }[],
  incoming: object,
  r: { current: number; next: number; sent: number },
): number {
  const key = noteKeys.get(incoming);
  if (key === undefined || r.current <= r.sent) return r.next;
  const last = unsaved[unsaved.length - 1];
  return last && noteKeys.get(last.edit) === key && last.revision === r.current ? r.current : r.next;
}

/** The note box's words: what is typed while the coach is in it, else the saved note (a blank-looking box stays). */
export function noteShown({ typed, saved, typing }: { typed: string; saved: string; typing: boolean }): string {
  if (typing) return typed;
  return typed.trim() ? saved : saved === '' ? typed : saved;
}

/**
 * An exercise's note box. Every key is an edit through the page's own `edit` (its short wait saves once typing
 * pauses), so Finish, leaving the page or a reload never lose text still in the box. The box keeps its own text, so
 * the cursor and spaces are never touched while typing; when the coach is not in it, a newer saved note shows.
 */
export function useExerciseNote(exercise: LogExerciseDoc, edit: Edit) {
  const saved = exercise.note ?? '';
  const [typed, setTyped] = useState(saved);
  const [typing, setTyping] = useState(false);
  const exerciseId = exercise.id;
  return {
    value: noteShown({ typed, saved, typing }),
    onFocus: () => setTyping(true),
    onChange: (text: string) => {
      setTyped(text);
      edit(noteEdit(exerciseId, text, new Date().toISOString()));
    },
    onBlur: () => {
      setTyping(false);
      setTyped(noteShown({ typed, saved, typing: false }));
    },
  };
}
