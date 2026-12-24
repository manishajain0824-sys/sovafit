'use client';

import { useState, type ReactNode } from 'react';
import { deleteQuestion, restoreQuestion, type FormDoc } from '@caltracker/shared';
import { UndoToast } from '@/components/forms/undo-toast';

type Deleted = { key: number; text: string; before: FormDoc; questionId: string };

/**
 * "Deleted “Sleep per night” · Undo" for the form builder's ⋯ menu (UI rules 10.4). The delete has already autosaved,
 * so Undo restores the question from the document as it was (shared `restoreQuestion`: same id, place, options and
 * follow-up rules) into the latest document, keeping later edits, and saves through `apply` again. One toast at a time.
 */
export function useQuestionUndo(doc: FormDoc, latest: () => FormDoc, apply: (doc: FormDoc) => void, inline = false) {
  const [deleted, setDeleted] = useState<Deleted | null>(null);
  const [count, setCount] = useState(0);
  const toast: ReactNode = deleted ? (
    <UndoToast
      key={deleted.key}
      text={deleted.text}
      inline={inline}
      onDone={() => setDeleted(null)}
      onUndo={() => {
        const d = deleted;
        setDeleted(null);
        apply(restoreQuestion(latest(), d.before, d.questionId));
      }}
    />
  ) : null;
  return {
    deleteQuestion: (questionId: string) => {
      const title = doc.sections.flatMap((s) => s.questions).find((q) => q.id === questionId)?.title;
      if (title === undefined) return;
      setCount((c) => c + 1);
      setDeleted({ key: count + 1, text: `Deleted “${title.length > 40 ? `${title.slice(0, 39)}…` : title}”`, before: doc, questionId });
      apply(deleteQuestion(doc, questionId));
    },
    toast,
  };
}
