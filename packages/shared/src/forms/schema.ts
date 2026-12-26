import { z } from 'zod';

/**
 * Questionnaires ("Forms", boards QN1–QN8). A form is a document of sections, each holding questions. The coach's
 * template and the frozen copy sent to a client (client_forms.snapshot) have this same shape, stored as jsonb.
 *
 * Mirrors supabase/migrations/20261121011000_forms.sql, which checks only the outline (sizes, ids); the full shape is
 * checked here, on every save from the website and every read on the phone.
 */

export const FORM_QUESTION_TYPES = ['single', 'multi', 'yesno', 'rating', 'slider', 'text', 'number'] as const;
export type FormQuestionType = (typeof FORM_QUESTION_TYPES)[number];

/** The chip labels in the builder's type row (QN3). */
export const FORM_TYPE_LABELS: Record<FormQuestionType, string> = {
  single: 'Single choice',
  multi: 'Multiple choice',
  yesno: 'Yes / No',
  rating: '0–10',
  slider: 'Slider',
  text: 'Short text',
  number: 'Number',
};

export const FORM_NAME_MAX = 80;
export const FORM_SECTION_TITLE_MAX = 80;
export const FORM_QUESTION_TITLE_MAX = 200;
/** The optional grey help line under a question ("Tell us what's driving you to get support right now."). */
export const FORM_QUESTION_HELP_MAX = 200;
/** The optional help line under a section title ("Help us understand what you want to achieve and what drives you."). */
export const FORM_SECTION_HELP_MAX = 200;
export const FORM_OPTION_MAX = 60;
export const FORM_MAX_SECTIONS = 12;
export const FORM_MAX_QUESTIONS = 80;
export const FORM_MAX_OPTIONS = 20;
export const FORM_NOTE_MAX = 500;
/** Longest typed answer (short text, or an "Other" box). */
export const FORM_TEXT_ANSWER_MAX = 500;

const Id = z.string().regex(/^[a-z0-9_-]{1,40}$/i);
const Label = (max: number) => z.string().trim().min(1).max(max);
/**
 * An optional help line: trimmed, empty means none. A bad one (too long, not text) is dropped instead of refusing the
 * whole form, so one odd line never stops a client from opening it.
 */
const HelpLine = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => (s === '' ? undefined : s))
    .optional()
    .catch(undefined);

export const FormOptionSchema = z.object({ id: Id, label: Label(FORM_OPTION_MAX) });
export type FormOption = z.infer<typeof FormOptionSchema>;

/**
 * Show this question only when an earlier one has a certain answer: a Yes / No question's 'yes' or 'no', or one of a
 * choice question's option ids (picked).
 */
export const FormShowIfSchema = z.object({ questionId: Id, equals: z.string().min(1).max(40) });
export type FormShowIf = z.infer<typeof FormShowIfSchema>;

export const FormQuestionSchema = z.object({
  id: Id,
  title: Label(FORM_QUESTION_TITLE_MAX),
  /** Shorter name on the coach's answers page ("Medication" for "Taking any medication?"). Cleared on rename. */
  short: z.string().trim().min(1).max(40).optional(),
  /** A help line under the question on the client's screen. Trimmed; empty means none. */
  help: HelpLine(FORM_QUESTION_HELP_MAX),
  type: z.enum(FORM_QUESTION_TYPES),
  required: z.boolean(),
  /** single / multi: the answer chips. */
  options: z.array(FormOptionSchema).max(FORM_MAX_OPTIONS).optional(),
  /** single / multi: an "Other" chip that opens a short text box. */
  other: z.boolean().optional(),
  /** yesno: a Yes is flagged for the coach to follow up (QN8). */
  flag: z.boolean().optional(),
  showIf: FormShowIfSchema.optional(),
  /** slider / number: range and unit ("h"); rating is always 0–10. */
  min: z.number().finite().optional(),
  max: z.number().finite().optional(),
  step: z.number().positive().finite().optional(),
  unit: z.string().trim().max(12).optional(),
  /** rating / slider: what the two ends mean ("Not at all", "Very"). */
  minLabel: z.string().trim().max(30).optional(),
  maxLabel: z.string().trim().max(30).optional(),
});
export type FormQuestion = z.infer<typeof FormQuestionSchema>;

export const FormSectionSchema = z.object({
  id: Id,
  title: Label(FORM_SECTION_TITLE_MAX),
  /** Short chip name in the builder ("Goals"); falls back to the first word of the title. */
  short: z.string().trim().min(1).max(20).optional(),
  /** A help line under the section title on the client's screen. Trimmed; empty means none. */
  help: HelpLine(FORM_SECTION_HELP_MAX),
  questions: z.array(FormQuestionSchema).max(FORM_MAX_QUESTIONS),
});
export type FormSection = z.infer<typeof FormSectionSchema>;

export const FormDocSchema = z
  .object({ v: z.literal(1), sections: z.array(FormSectionSchema).max(FORM_MAX_SECTIONS) })
  .superRefine((doc, ctx) => {
    const ids = new Set<string>();
    const types = new Map<string, FormQuestion>();
    let total = 0;
    for (const s of doc.sections) {
      if (ids.has(s.id)) ctx.addIssue({ code: 'custom', message: `duplicate id ${s.id}` });
      ids.add(s.id);
      for (const q of s.questions) {
        total += 1;
        if (ids.has(q.id)) ctx.addIssue({ code: 'custom', message: `duplicate id ${q.id}` });
        ids.add(q.id);
        if (q.showIf) {
          const parent = types.get(q.showIf.questionId);
          if (!parent) ctx.addIssue({ code: 'custom', message: `${q.id} follows a question that is not before it` });
        }
        types.set(q.id, q);
      }
    }
    if (total > FORM_MAX_QUESTIONS) ctx.addIssue({ code: 'custom', message: 'too many questions' });
  });
export type FormDoc = z.infer<typeof FormDocSchema>;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const helpLost = (o: unknown, max: number): boolean =>
  isRecord(o) && 'help' in o && o.help !== undefined && (typeof o.help !== 'string' || o.help.trim().length > max);

/**
 * True when a document has a help line that parseFormDoc would drop (too long once trimmed, or not text). Reading stays
 * lenient so one odd line never stops a client opening a form; a save checks this and refuses instead of quietly
 * losing what the coach typed. Blank help is fine (it means none). Other shapes are left to the schema.
 */
export function helpLinesLost(value: unknown): boolean {
  if (!isRecord(value) || !Array.isArray(value.sections)) return false;
  return value.sections.some(
    (s) =>
      helpLost(s, FORM_SECTION_HELP_MAX) ||
      (isRecord(s) && Array.isArray(s.questions) && s.questions.some((q) => helpLost(q, FORM_QUESTION_HELP_MAX))),
  );
}

/** A stored form document, or null when it is not one (an older or damaged row: the screen says so, nothing crashes). */
export function parseFormDoc(value: unknown): FormDoc | null {
  const r = FormDocSchema.safeParse(value);
  return r.success ? r.data : null;
}

/**
 * One question's answer. One shape for every type, so the phone's queue and the database never need to know the
 * type: choices (single: at most one) with the "Other" text, yes, a number, or text.
 */
export const FormAnswerSchema = z.object({
  choices: z.array(Id).max(FORM_MAX_OPTIONS + 1).optional(),
  other: z.string().max(FORM_TEXT_ANSWER_MAX).optional(),
  yes: z.boolean().optional(),
  n: z.number().finite().optional(),
  text: z.string().max(FORM_TEXT_ANSWER_MAX).optional(),
});
export type FormAnswer = z.infer<typeof FormAnswerSchema>;
export type FormAnswers = Record<string, FormAnswer>;

/** The "Other" chip's id in an answer's choices. */
export const OTHER_CHOICE = 'other';

export function parseFormAnswer(value: unknown): FormAnswer | null {
  const r = FormAnswerSchema.safeParse(value);
  return r.success ? r.data : null;
}

export const CLIENT_FORM_STATUSES = ['sent', 'in_progress', 'submitted'] as const;
export type ClientFormStatus = (typeof CLIENT_FORM_STATUSES)[number];
