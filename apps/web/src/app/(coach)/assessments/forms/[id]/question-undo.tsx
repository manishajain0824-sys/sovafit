'use client';

import { deleteQuestion, FORM_MAX_QUESTIONS, questionRestoreProblem, restoreQuestion, type FormDoc } from '@caltracker/shared';
import { useUndoNotice } from '@/components/forms/undo-toast';

const WHY = {
  full: `Can't undo: a form holds at most ${FORM_MAX_QUESTIONS} questions.`,
  section: "Can't undo: its section was deleted.",
};

/**
 * "Deleted “Sleep per night” · Undo" for the form builder's ⋯ menu (UI rules 10.4). The delete has already autosaved,
 * so Undo restores the question from the document as it was (shared `restoreQuestion`: same id, place, options and
 * follow-up rules) into the latest document, keeping later edits, and saves through `apply` again; or it says why it
 * can't. The builder renders `announcer` at all times.
 */
export function useQuestionUndo(doc: FormDoc, latest: () => FormDoc, apply: (doc: FormDoc) => void, inline = false) {
  const notice = useUndoNotice(inline);
  return {
    deleteQuestion: (questionId: string) => {
      const title = doc.sections.flatMap((s) => s.questions).find((q) => q.id === questionId)?.title;
      if (title === undefined) return;
      const words = `Deleted “${title.length > 40 ? `${title.slice(0, 39)}…` : title}”`;
      notice.show(words, `[data-question-id="${questionId}"]`, () => {
        const problem = questionRestoreProblem(latest(), doc, questionId);
        if (problem !== null) return WHY[problem];
        apply(restoreQuestion(latest(), doc, questionId));
        return null;
      });
      apply(deleteQuestion(doc, questionId));
    },
    toast: notice.toast,
    announcer: notice.announcer,
  };
}
