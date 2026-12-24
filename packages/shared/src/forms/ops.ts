import { FORM_QUESTION_HELP_MAX, FORM_SECTION_HELP_MAX } from './schema';
import type { FormDoc, FormOption, FormQuestion, FormQuestionType, FormSection } from './schema';

/**
 * The builder's edits (boards QN2–QN3), as pure functions returning a new document. The website autosaves the result;
 * sent forms are separate frozen copies, so nothing here can change one.
 */

function allIds(doc: FormDoc): Set<string> {
  const ids = new Set<string>();
  for (const s of doc.sections) {
    ids.add(s.id);
    for (const q of s.questions) {
      ids.add(q.id);
      for (const o of q.options ?? []) ids.add(`o:${o.id}`);
    }
  }
  return ids;
}

/** A short id not used in the form yet. `rand` is for tests. */
export function newFormId(taken: ReadonlySet<string>, prefix = '', rand: () => number = Math.random): string {
  for (;;) {
    const id = prefix + rand().toString(36).slice(2, 10).padEnd(8, '0');
    if (!taken.has(id) && !taken.has(`o:${id}`)) return id;
  }
}

export function emptyForm(rand?: () => number): FormDoc {
  return { v: 1, sections: [{ id: newFormId(new Set(), 's', rand), title: 'Section 1', questions: [] }] };
}

/** A copy without one key (no unused destructured names). */
function without<T extends object, K extends keyof T>(o: T, k: K): Omit<T, K> {
  const c = { ...o };
  delete c[k];
  return c;
}

const mapSection = (doc: FormDoc, sectionId: string, f: (s: FormSection) => FormSection): FormDoc => ({
  ...doc,
  sections: doc.sections.map((s) => (s.id === sectionId ? f(s) : s)),
});

function move<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  if (from < 0 || from >= out.length || to < 0 || to >= out.length) return out;
  const [x] = out.splice(from, 1);
  out.splice(to, 0, x!);
  return out;
}

/** Follow-ups must come after the question they follow; a move that breaks that drops the condition. */
function dropBrokenFollowUps(doc: FormDoc): FormDoc {
  const seen = new Set<string>();
  return {
    ...doc,
    sections: doc.sections.map((s) => ({
      ...s,
      questions: s.questions.map((q) => {
        const ok = !q.showIf || seen.has(q.showIf.questionId);
        seen.add(q.id);
        if (ok) return q;
        return without(q, 'showIf');
      }),
    })),
  };
}

export function addFormSection(doc: FormDoc, title: string, rand?: () => number): { doc: FormDoc; id: string } {
  const id = newFormId(allIds(doc), 's', rand);
  return { doc: { ...doc, sections: [...doc.sections, { id, title, questions: [] }] }, id };
}

export function renameFormSection(doc: FormDoc, sectionId: string, title: string): FormDoc {
  // The same title is no rename (Rename section saved with only its help line changed): the short name stays.
  return mapSection(doc, sectionId, (s) => (s.title === title ? s : { ...without(s, 'short'), title }));
}

export function moveFormSection(doc: FormDoc, sectionId: string, by: -1 | 1): FormDoc {
  const i = doc.sections.findIndex((s) => s.id === sectionId);
  return dropBrokenFollowUps({ ...doc, sections: move(doc.sections, i, i + by) });
}

export function deleteFormSection(doc: FormDoc, sectionId: string): FormDoc {
  return dropBrokenFollowUps({ ...doc, sections: doc.sections.filter((s) => s.id !== sectionId) });
}

/** A copy of a section right after it ("… copy"), with new ids; its follow-ups point at the copied questions. */
export function duplicateFormSection(doc: FormDoc, sectionId: string, rand?: () => number): { doc: FormDoc; id: string } {
  const i = doc.sections.findIndex((s) => s.id === sectionId);
  const src = doc.sections[i];
  if (!src) return { doc, id: sectionId };
  const taken = allIds(doc);
  const fresh = (p: string) => {
    const id = newFormId(taken, p, rand);
    taken.add(id);
    return id;
  };
  const map = new Map<string, string>();
  for (const q of src.questions) map.set(q.id, fresh('q'));
  const copy: FormSection = {
    id: fresh('s'),
    title: `${src.title} copy`.slice(0, 80),
    ...(src.help ? { help: src.help } : {}),
    questions: src.questions.map((q) => ({
      ...q,
      id: map.get(q.id)!,
      ...(q.showIf ? { showIf: { ...q.showIf, questionId: map.get(q.showIf.questionId) ?? q.showIf.questionId } } : {}),
    })),
  };
  const sections = [...doc.sections];
  sections.splice(i + 1, 0, copy);
  return { doc: { ...doc, sections }, id: copy.id };
}

/** A new question of a type with sensible defaults (two answer chips for choices, 0–10 labels, a 0–10 slider). */
export function newQuestion(doc: FormDoc, type: FormQuestionType, rand?: () => number): FormQuestion {
  const taken = allIds(doc);
  const base: FormQuestion = { id: newFormId(taken, 'q', rand), title: 'New question', type, required: false };
  return withQuestionType(base, type, taken, rand);
}

/** Change a question's type, keeping what still applies (choices keep their chips; a flag only on Yes / No). */
export function withQuestionType(q: FormQuestion, type: FormQuestionType, taken: Set<string> = new Set(), rand?: () => number): FormQuestion {
  const { options, other, flag, min, max, step, unit, minLabel, maxLabel, ...rest } = q;
  const out: FormQuestion = { ...rest, type };
  if (type === 'single' || type === 'multi') {
    out.options =
      options && options.length > 0
        ? options
        : [1, 2].map((n) => {
            const id = newFormId(taken, 'o', rand);
            taken.add(`o:${id}`);
            return { id, label: `Answer ${n}` };
          });
    if (other) out.other = other;
  }
  if (type === 'yesno' && flag) out.flag = flag;
  if (type === 'rating') {
    out.minLabel = minLabel ?? 'Not at all';
    out.maxLabel = maxLabel ?? 'Very';
  }
  if (type === 'slider') {
    out.min = min ?? 0;
    out.max = max ?? 10;
    out.step = step ?? 1;
    if (unit) out.unit = unit;
  }
  if (type === 'number') {
    if (min !== undefined) out.min = min;
    if (max !== undefined) out.max = max;
    if (unit) out.unit = unit;
  }
  return out;
}

/** Characters as people see them (an emoji with skin tone or a family is one), where the runtime can tell. */
function characters(text: string): string[] {
  const Seg = (Intl as { Segmenter?: typeof Intl.Segmenter }).Segmenter;
  return Seg ? Array.from(new Seg(undefined, { granularity: 'grapheme' }).segment(text), (x) => x.segment) : Array.from(text);
}

/** What the coach typed as a help line: trimmed and cut to `max` UTF-16 units (the schema's count) between characters. */
export function cleanHelpLine(typed: string, max: number): string {
  let out = '';
  for (const c of characters(typed.trim())) {
    if (out.length + c.length > max) break;
    out += c;
  }
  return out.trim();
}

/** Set a question's help line from what the coach typed: trimmed, capped at the limit, and removed when empty. */
export function withQuestionHelp(q: FormQuestion, typed: string): FormQuestion {
  const help = cleanHelpLine(typed, FORM_QUESTION_HELP_MAX);
  return help === '' ? without(q, 'help') : { ...q, help };
}

/** Set a section's help line (under its title): trimmed, capped at the limit, and removed when empty. */
export function withSectionHelp(doc: FormDoc, sectionId: string, typed: string): FormDoc {
  const help = cleanHelpLine(typed, FORM_SECTION_HELP_MAX);
  return mapSection(doc, sectionId, (s) => (help === '' ? without(s, 'help') : { ...s, help }));
}

/** A new answer chip for a choice question. */
export function newOption(doc: FormDoc, label: string, rand?: () => number): FormOption {
  return { id: newFormId(allIds(doc), 'o', rand), label };
}

export function addQuestion(doc: FormDoc, sectionId: string, q: FormQuestion): FormDoc {
  return mapSection(doc, sectionId, (s) => ({ ...s, questions: [...s.questions, q] }));
}

/** Replace a question (from the Edit question dialog). A changed title drops the short coach-side name. */
export function updateQuestion(doc: FormDoc, q: FormQuestion): FormDoc {
  let out: FormDoc = {
    ...doc,
    sections: doc.sections.map((s) => ({
      ...s,
      questions: s.questions.map((old) => {
        if (old.id !== q.id) return old;
        if (old.title !== q.title && q.short === old.short) {
          return without(q, 'short');
        }
        return q;
      }),
    })),
  };
  // Follow-ups on this question that no longer fit (type changed, or the option they wait for was removed).
  out = {
    ...out,
    sections: out.sections.map((s) => ({
      ...s,
      questions: s.questions.map((f) => {
        if (f.showIf?.questionId !== q.id) return f;
        const fits =
          q.type === 'yesno'
            ? ['yes', 'no'].includes(f.showIf.equals)
            : (q.type === 'single' || q.type === 'multi') && (q.options ?? []).some((o) => o.id === f.showIf!.equals);
        if (fits) return f;
        return without(f, 'showIf');
      }),
    })),
  };
  return out;
}

export function deleteQuestion(doc: FormDoc, questionId: string): FormDoc {
  return dropBrokenFollowUps({
    ...doc,
    sections: doc.sections.map((s) => ({ ...s, questions: s.questions.filter((q) => q.id !== questionId) })),
  });
}

export function duplicateQuestion(doc: FormDoc, questionId: string, rand?: () => number): { doc: FormDoc; id: string } {
  const taken = allIds(doc);
  const id = newFormId(taken, 'q', rand);
  return {
    doc: {
      ...doc,
      sections: doc.sections.map((s) => {
        const i = s.questions.findIndex((q) => q.id === questionId);
        if (i < 0) return s;
        const questions = [...s.questions];
        const rest = without(s.questions[i]!, 'short');
        questions.splice(i + 1, 0, { ...rest, id, title: `${rest.title} (copy)`.slice(0, 200) });
        return { ...s, questions };
      }),
    },
    id,
  };
}

/** Move a question up or down within its section. */
export function moveQuestion(doc: FormDoc, questionId: string, by: -1 | 1): FormDoc {
  return dropBrokenFollowUps({
    ...doc,
    sections: doc.sections.map((s) => {
      const i = s.questions.findIndex((q) => q.id === questionId);
      return i < 0 ? s : { ...s, questions: move(s.questions, i, i + by) };
    }),
  });
}

/** Reorder by drag: put the question at index `to` of its section. */
export function placeQuestion(doc: FormDoc, questionId: string, to: number): FormDoc {
  return dropBrokenFollowUps({
    ...doc,
    sections: doc.sections.map((s) => {
      const i = s.questions.findIndex((q) => q.id === questionId);
      return i < 0 ? s : { ...s, questions: move(s.questions, i, Math.max(0, Math.min(to, s.questions.length - 1))) };
    }),
  });
}

export function moveQuestionToSection(doc: FormDoc, questionId: string, sectionId: string): FormDoc {
  const q = doc.sections.flatMap((s) => s.questions).find((x) => x.id === questionId);
  if (!q) return doc;
  return dropBrokenFollowUps({
    ...doc,
    sections: doc.sections.map((s) => {
      const rest = s.questions.filter((x) => x.id !== questionId);
      return s.id === sectionId ? { ...s, questions: [...rest, q] } : { ...s, questions: rest };
    }),
  });
}

/** Earlier Yes / No and choice questions a question may follow (the "Show if" picker). */
export function followUpParents(doc: FormDoc, questionId: string): FormQuestion[] {
  const out: FormQuestion[] = [];
  for (const s of doc.sections) {
    for (const q of s.questions) {
      if (q.id === questionId) return out;
      if (q.type === 'yesno' || q.type === 'single' || q.type === 'multi') out.push(q);
    }
  }
  return out;
}

/** "Initial client interview copy" for Duplicate (QN1). */
export function formCopyName(name: string): string {
  return `${name} copy`.slice(0, 80);
}
