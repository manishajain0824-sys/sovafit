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
