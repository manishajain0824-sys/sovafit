import { OTHER_CHOICE, type FormAnswer, type FormAnswers, type FormDoc, type FormQuestion, type FormSection } from './schema';

/**
 * What the client sees and what the coach reads (boards QN6–QN8). Pure functions over a form document and its
 * answers, used by the phone (one section per screen, Next blocked by an empty required question, review) and by the
 * website (answers, flags). The database stores answers as they come and counts flags on submit the same way
 * (client_forms_before_update in supabase/migrations/20261121011000_forms.sql).
 */

export function questionCount(doc: FormDoc): number {
  return doc.sections.reduce((n, s) => n + s.questions.length, 0);
}

/** About how long the client needs: 18 seconds a question, at least a minute (33 questions: about 10 min). */
export function formMinutes(doc: FormDoc): number {
  return Math.max(1, Math.round((questionCount(doc) * 18) / 60));
}

/** "4 sections · 33 questions" (no zeros hidden: an empty draft says "1 section · 0 questions"). */
export function formOutline(doc: FormDoc): string {
  const s = doc.sections.length;
  const q = questionCount(doc);
  return `${s} ${s === 1 ? 'section' : 'sections'} · ${q} ${q === 1 ? 'question' : 'questions'}`;
}

export function sectionShort(s: FormSection): string {
  return s.short ?? s.title.split(/[\s&]+/)[0] ?? s.title;
}

/** The question by id anywhere in the form. */
export function findQuestion(doc: FormDoc, id: string): FormQuestion | undefined {
  for (const s of doc.sections) for (const q of s.questions) if (q.id === id) return q;
  return undefined;
}

/** Whether an answer counts as answered for its question's type. */
export function isAnswered(q: FormQuestion, a: FormAnswer | undefined): boolean {
  if (!a) return false;
  switch (q.type) {
    case 'single':
    case 'multi':
      return (a.choices?.length ?? 0) > 0;
    case 'yesno':
      return typeof a.yes === 'boolean';
    case 'rating':
    case 'slider':
    case 'number':
      return typeof a.n === 'number';
    case 'text':
      return (a.text ?? '').trim().length > 0;
  }
}

/** Whether a question's follow-up condition holds (and its parent is itself shown). Questions without one: shown. */
export function isShown(doc: FormDoc, q: FormQuestion, answers: FormAnswers, depth = 0): boolean {
  if (!q.showIf) return true;
  if (depth > 20) return false;
  const parent = findQuestion(doc, q.showIf.questionId);
  if (!parent || !isShown(doc, parent, answers, depth + 1)) return false;
  const a = answers[parent.id];
  if (!a) return false;
  if (parent.type === 'yesno') return a.yes === (q.showIf.equals === 'yes');
  if (parent.type === 'single' || parent.type === 'multi') return (a.choices ?? []).includes(q.showIf.equals);
  return false;
}

export function shownQuestions(doc: FormDoc, section: FormSection, answers: FormAnswers): FormQuestion[] {
  return section.questions.filter((q) => isShown(doc, q, answers));
}

/** The first shown required question left empty in a section (Next scrolls there and says "Pick one"), or null. */
export function firstMissing(doc: FormDoc, section: FormSection, answers: FormAnswers): FormQuestion | null {
  return shownQuestions(doc, section, answers).find((q) => q.required && !isAnswered(q, answers[q.id])) ?? null;
}

/** How many shown questions in the section have an answer (review screen: "6 answered"). */
export function answeredCount(doc: FormDoc, section: FormSection, answers: FormAnswers): number {
  return shownQuestions(doc, section, answers).filter((q) => isAnswered(q, answers[q.id])).length;
}

/** Shown questions answered in the whole form, and how many are shown ("You've answered 3 of 12 questions"). */
export function formAnswered(doc: FormDoc, answers: FormAnswers): { answered: number; total: number } {
  let answered = 0;
  let total = 0;
  for (const s of doc.sections) {
    const shown = shownQuestions(doc, s, answers);
    total += shown.length;
    answered += shown.filter((q) => isAnswered(q, answers[q.id])).length;
  }
  return { answered, total };
}

/** Ready to send: no shown required question is empty, in any section. */
export function firstMissingInForm(doc: FormDoc, answers: FormAnswers): { section: number; question: FormQuestion } | null {
  for (let i = 0; i < doc.sections.length; i++) {
    const m = firstMissing(doc, doc.sections[i]!, answers);
    if (m) return { section: i, question: m };
  }
  return null;
}

/** "Pick one", "Pick at least one", "Type an answer"… the line under an empty required question. */
export function missingText(q: FormQuestion): string {
  switch (q.type) {
    case 'single':
    case 'yesno':
    case 'rating':
      return 'Pick one';
    case 'multi':
      return 'Pick at least one';
    case 'slider':
      return 'Move the slider';
    case 'number':
      return 'Enter a number';
    case 'text':
      return 'Type an answer';
  }
}

/** A tap on a chip: single replaces (tapping the picked one clears it), multi toggles. Keeps the "Other" text. */
export function toggleChoice(q: FormQuestion, a: FormAnswer | undefined, choice: string): FormAnswer {
  const now = a?.choices ?? [];
  const has = now.includes(choice);
  const choices = q.type === 'single' ? (has ? [] : [choice]) : has ? now.filter((c) => c !== choice) : [...now, choice];
  const out: FormAnswer = { choices };
  if (choices.includes(OTHER_CHOICE) && a?.other) out.other = a.other;
  return out;
}

function round(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
}

/** The answer as plain text for the coach ("Walking · Yoga · Other: climbing twice a month", "8 / 10"), or null. */
export function formatAnswer(q: FormQuestion, a: FormAnswer | undefined): string | null {
  if (!isAnswered(q, a) || !a) return null;
  switch (q.type) {
    case 'single':
    case 'multi': {
      const labels = (a.choices ?? []).map((c) => {
        if (c === OTHER_CHOICE) return a.other?.trim() ? `Other: “${a.other.trim()}”` : 'Other';
        return q.options?.find((o) => o.id === c)?.label ?? null;
      });
      return labels.filter((l): l is string => l !== null).join(' · ') || null;
    }
    case 'yesno':
      return a.yes ? 'Yes' : 'No';
    case 'rating':
      return `${round(a.n!)} / 10`;
    case 'slider':
    case 'number':
      return `${round(a.n!)}${q.unit ? ` ${q.unit}` : ''}`;
    case 'text':
      return `“${a.text!.trim()}”`;
  }
}

/** The coach's name for a question: its short name, else the question. */
export function questionLabel(q: FormQuestion): string {
  return q.short ?? q.title;
}

export type FormFlag = { questionId: string; label: string; detail: string };

/**
 * The Yes answers to flagged Yes / No questions, in form order, each with its follow-ups' answers as the detail
 * ("Medication · Ibuprofen some days"). QN8's "2 to follow up".
 */
export function formFlags(doc: FormDoc, answers: FormAnswers): FormFlag[] {
  const out: FormFlag[] = [];
  for (const s of doc.sections) {
    for (const q of s.questions) {
      if (q.type !== 'yesno' || !q.flag || answers[q.id]?.yes !== true) continue;
      const detail = s.questions
        .filter((f) => f.showIf?.questionId === q.id && isShown(doc, f, answers))
        .map((f) => formatAnswer(f, answers[f.id]))
        .filter((t): t is string => t !== null)
        .map((t) => t.replace(/^“(.*)”$/s, '$1'))
        .join(' · ');
      out.push({ questionId: q.id, label: questionLabel(q), detail });
    }
  }
  return out;
}

export type AnswerRow = {
  questionId: string;
  label: string;
  /** The answer text; for a flagged Yes it includes its follow-ups ("Yes · Knee · Other: “left, on stairs”"). */
  value: string;
  flagged: boolean;
};
export type AnswerSection = { id: string; title: string; rows: AnswerRow[] };

/**
 * The coach's read-only answers (QN8): each section's answered questions as label + plain text. Unanswered optional
 * questions are left out; a flagged Yes gathers its follow-ups into one highlighted row (they are not repeated).
 */
export function answerSections(doc: FormDoc, answers: FormAnswers): AnswerSection[] {
  return doc.sections
    .map((s) => {
      const merged = new Set<string>();
      const rows: AnswerRow[] = [];
      for (const q of s.questions) {
        if (merged.has(q.id) || !isShown(doc, q, answers)) continue;
        const text = formatAnswer(q, answers[q.id]);
        if (text === null) continue;
        const flagged = q.type === 'yesno' && q.flag === true && answers[q.id]?.yes === true;
        let value = text;
        if (flagged) {
          for (const f of s.questions) {
            if (f.showIf?.questionId !== q.id) continue;
            merged.add(f.id);
            const t = formatAnswer(f, answers[f.id]);
            if (t) value += ` · ${t}`;
          }
        }
        rows.push({ questionId: q.id, label: questionLabel(q), value, flagged });
      }
      return { id: s.id, title: s.title, rows };
    })
    .filter((s) => s.rows.length > 0);
}

/** Drop answers whose question is hidden now (a Yes changed to No hides "Where?"): what the coach sees and stores. */
export function visibleAnswers(doc: FormDoc, answers: FormAnswers): FormAnswers {
  const out: FormAnswers = {};
  for (const s of doc.sections) for (const q of s.questions) if (answers[q.id] && isShown(doc, q, answers)) out[q.id] = answers[q.id]!;
  return out;
}

/** The section to open on Continue: the first not yet done (progress = sections done), never past the last. */
export function resumeSection(doc: FormDoc, progress: number): number {
  return Math.max(0, Math.min(progress, doc.sections.length - 1));
}

/**
 * Saved (Not linked) forms whose person is the one being invited (board QN11): the same first + last name, ignoring
 * case, accents, punctuation and extra spaces. The coach confirms each with its tick, so an exact name is enough.
 */
/** One key for "Vera Kim", "vera  kim" and "Véra Kim": how a saved name matches a person (QN11, AS5). */
export const personNameKey = (s: string): string => s.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function formsForPerson<T extends { personName: string | null }>(forms: readonly T[], firstName: string, lastName: string): T[] {
  const key = personNameKey;
  const want = key(`${firstName} ${lastName}`);
  if (!key(firstName) || !key(lastName)) return [];
  return forms.filter((f) => f.personName !== null && key(f.personName) === want);
}

/** "Complete" or "2 of 4" for a form someone is filling in (Assessments › Forms › Filled, QN10). */
export function filledStatus(status: string, progress: number, sections: number): string {
  return status === 'submitted' ? 'Complete' : `${Math.min(progress, sections)} of ${sections}`;
}
