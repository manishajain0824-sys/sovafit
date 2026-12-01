import { isShown } from './logic';
import type { FormAnswers, FormDoc, FormQuestion, FormSection } from './schema';

/**
 * "Show us where" (Luis, Nov 2026): when the client answers Yes to the pain or injury question of a form (the
 * ready-made interview's "Any pain or limits right now?"), the phone offers the body figure under it, so the client can
 * pin each spot as a normal injury flag (You › Injuries & limitations). The written follow-ups stay; the step is
 * optional and saves nothing in the form's answers.
 */

const PAIN_WORDS = /\b(pain|painful|injur(y|ies|ed))\b/i;

/** A flagged Yes / No question about pain or injuries right now (by its words, as coaches may copy and rename it). */
export function isWhereItHurtsQuestion(q: FormQuestion): boolean {
  return q.type === 'yesno' && q.flag === true && PAIN_WORDS.test(q.title);
}

/** The form's pain question: the ready-made one by id when present, else the first flagged pain or injury question. */
export function whereItHurtsQuestion(doc: FormDoc): FormQuestion | null {
  let first: FormQuestion | null = null;
  for (const s of doc.sections) {
    for (const q of s.questions) {
      if (!isWhereItHurtsQuestion(q)) continue;
      if (q.id === 'pain') return q;
      first ??= q;
    }
  }
  return first;
}

/**
 * Where the "Show us where" step goes in a section: after the pain question's last shown follow-up (its "Where?"), or
 * right after the question itself. Null when the form has no pain question, it is in another section, or the answer
 * is not Yes.
 */
export function whereItHurtsAfter(doc: FormDoc, section: FormSection, answers: FormAnswers): string | null {
  const q = whereItHurtsQuestion(doc);
  if (!q || !section.questions.some((x) => x.id === q.id)) return null;
  if (answers[q.id]?.yes !== true || !isShown(doc, q, answers)) return null;
  let after = q.id;
  for (const x of section.questions) {
    if (x.showIf?.questionId === q.id && isShown(doc, x, answers)) after = x.id;
  }
  return after;
}
