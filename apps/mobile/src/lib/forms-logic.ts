// The client's questionnaires on the phone (boards QN6, QN7): the Today tile's words, where the form opens, the progress
// bar and how each question is laid out. What counts as answered, shown or missing comes from the shared form rules
// (@caltracker/shared forms); this file only decides what the phone shows.
import {
  answeredCount,
  formMinutes,
  parseFormAnswer,
  parseFormDoc,
  resumeSection,
  sectionShort,
  shownQuestions,
  typedNumberText,
  type ClientFormStatus,
  type FormAnswer,
  type FormAnswers,
  type FormDoc,
  type FormQuestion,
} from '@caltracker/shared';

/** A form row as the phone reads it (client_forms). The snapshot stays unparsed until it is shown. */
export type FormRow = {
  id: string;
  name: string;
  snapshot: unknown;
  note: string;
  status: ClientFormStatus;
  progress: number;
  filledBy: 'client' | 'coach';
  createdAt: string;
};

/** What the phone has queued but the server may not have yet, for one form. */
export type LocalForm = { answered: boolean; progress: number; submitted: boolean };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const sectionsLabel = (n: number) => plural(n, 'section', 'sections');
export const questionsLabel = (n: number) => plural(n, 'question', 'questions');
export const answeredLabel = (n: number) => `${n} answered`;

/** "New form from Luca" before she starts, "Form from Luca" after. */
export function tileFromLine(coach: string | null, started: boolean): string {
  const who = coach ?? 'your coach';
  return started ? `Form from ${who}` : `New form from ${who}`;
}

/** "About 10 min". */
export const formMinutesLabel = (doc: FormDoc) => `About ${formMinutes(doc)} min`;

/** "About 10 min · 4 sections". */
export const aboutLine = (doc: FormDoc) => `${formMinutesLabel(doc)} · ${sectionsLabel(doc.sections.length)}`;

/** "2 of 4 sections done". */
export const doneLine = (progress: number, total: number) => `${Math.min(progress, total)} of ${total} sections done`;

export const sendLabel = (coach: string | null) => (coach ? `Send to ${coach}` : 'Send to your coach');
export const reviewIntro = (coach: string | null) => `Check anything you like, then send it to ${coach ?? 'your coach'}.`;
export const allDoneTitle = (first: string | null) => (first ? `All done, ${first}` : 'All done');
export const afterSendText = (coach: string | null) =>
  coach ? `${coach} sees your answers. To change them later, just message him.` : 'Your coach sees your answers. To change them later, just message them.';

/** The tile's model: the oldest form sent to the client that is not sent back yet, or null (no tile). */
export type FormTile = { id: string; name: string; doc: FormDoc; started: boolean; progress: number };

/**
 * The form the Today tile shows: only forms the client fills in, not submitted (on the server or in the phone's queue),
 * with a snapshot the phone can read. The oldest first, so the coach's first form is done first.
 */
export function formTile(rows: readonly FormRow[], local: (id: string) => LocalForm | null): FormTile | null {
  const open = rows
    .filter((r) => r.filledBy === 'client' && r.status !== 'submitted' && !local(r.id)?.submitted)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const r of open) {
    const doc = parseFormDoc(r.snapshot);
    if (!doc || doc.sections.length === 0) continue;
    const l = local(r.id);
    const progress = Math.min(Math.max(r.progress, l?.progress ?? 0), doc.sections.length);
    const started = r.status === 'in_progress' || progress > 0 || Boolean(l?.answered);
    return { id: r.id, name: r.name, doc, started, progress };
  }
  return null;
}

/** Where the form opens: the start screen before any answer, else the first section not done, or the review. */
export type FormStep = { kind: 'intro' } | { kind: 'section'; index: number } | { kind: 'review' };

export function openingStep(doc: FormDoc, started: boolean, progress: number): FormStep {
  if (!started) return { kind: 'intro' };
  if (progress >= doc.sections.length) return { kind: 'review' };
  return { kind: 'section', index: resumeSection(doc, progress) };
}

/** Sections done after Next on section `index` (never goes down: editing an early section keeps the rest done). */
export const progressAfter = (current: number, index: number) => Math.max(current, index + 1);

/** "Next: Exercise", or "Review" on the last section. */
export function nextLabel(doc: FormDoc, index: number): string {
  const next = doc.sections[index + 1];
  return next ? `Next: ${sectionShort(next)}` : 'Review';
}

/** The header's second line. */
export function headerSub(doc: FormDoc, step: FormStep): string {
  if (step.kind === 'intro') return sectionsLabel(doc.sections.length);
  if (step.kind === 'review') return 'Ready to send';
  return `Section ${step.index + 1} of ${doc.sections.length}`;
}

/**
 * How full each segment of the progress bar is (0–1): sections before the current one are full, the current one fills
 * as its shown questions are answered, later ones are empty; all full on the review.
 */
export function barFill(doc: FormDoc, step: FormStep, answers: FormAnswers): number[] {
  return doc.sections.map((s, i) => {
    if (step.kind === 'review') return 1;
    if (step.kind !== 'section' || i > step.index) return 0;
    if (i < step.index) return 1;
    const shown = shownQuestions(doc, s, answers);
    return shown.length === 0 ? 1 : answeredCount(doc, s, answers) / shown.length;
  });
}

/** The server's answers with the phone's newer ones on top (an answer still in the queue wins). Bad rows are skipped. */
export function mergeAnswers(server: ReadonlyArray<{ questionId: string; value: unknown }>, local: FormAnswers): FormAnswers {
  const out: FormAnswers = {};
  for (const row of server) {
    const a = parseFormAnswer(row.value);
    if (a) out[row.questionId] = a;
  }
  return { ...out, ...local };
}

/**
 * How a question is drawn. Choices whose labels are all short numbers ("Days a week": 1–7) are a row of square
 * buttons like 0–10; other choices are chips. Unknown types never reach here (the shared schema refuses them).
 */
export type QuestionLayout = 'chips' | 'squares' | 'rating' | 'slider' | 'yesno' | 'text' | 'number';

export function questionLayout(q: FormQuestion): QuestionLayout {
  switch (q.type) {
    case 'single':
    case 'multi': {
      const opts = q.options ?? [];
      const numeric = opts.length > 0 && opts.length <= 12 && !q.other && opts.every((o) => /^\d{1,2}$/.test(o.label));
      return numeric ? 'squares' : 'chips';
    }
    case 'rating':
      return 'rating';
    case 'slider':
      return 'slider';
    case 'yesno':
      return 'yesno';
    case 'text':
      return 'text';
    case 'number':
      return 'number';
  }
}

export const RATING_VALUES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

/** "0 · Not at all" / "10 · Very" under a 0–10 row (just the number when the coach gave no words). */
export function ratingEnds(q: FormQuestion): [string, string] {
  return [q.minLabel ? `0 · ${q.minLabel}` : '0', q.maxLabel ? `10 · ${q.maxLabel}` : '10'];
}

const UNIT_WORDS: Record<string, [string, string]> = {
  h: ['hour', 'hours'],
  hr: ['hour', 'hours'],
  min: ['minute', 'minutes'],
};

/** The slider's range: the coach's min, max and step, or 0–10 in steps of 1. */
export function sliderRange(q: FormQuestion): { min: number; max: number; step: number } {
  const min = q.min ?? 0;
  const max = q.max !== undefined && q.max > min ? q.max : min + 10;
  const step = q.step && q.step > 0 ? q.step : 1;
  return { min, max, step };
}

/** A position on the slider (0–1) as a value on its steps, inside the range. */
export function sliderValue(q: FormQuestion, fraction: number): number {
  const { min, max, step } = sliderRange(q);
  const f = Math.min(1, Math.max(0, fraction));
  const raw = min + f * (max - min);
  const stepped = Math.round((raw - min) / step) * step + min;
  return Math.round(Math.min(max, Math.max(min, stepped)) * 1000) / 1000;
}

export function sliderFraction(q: FormQuestion, value: number): number {
  const { min, max } = sliderRange(q);
  return Math.min(1, Math.max(0, (value - min) / (max - min)));
}

const num = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

/** The big value above a slider: "6.5" and "hours" (the unit spelled out when it is a short one we know). */
export function sliderDisplay(q: FormQuestion, value: number): { value: string; unit: string } {
  const words = q.unit ? UNIT_WORDS[q.unit.toLowerCase()] : undefined;
  const unit = words ? (value === 1 ? words[0] : words[1]) : (q.unit ?? '');
  return { value: num(value), unit };
}

/** "4 h" / "12 h" under the slider (the coach's words win when he gave them). */
export function sliderEnds(q: FormQuestion): [string, string] {
  const { min, max } = sliderRange(q);
  const u = q.unit ? ` ${q.unit}` : '';
  return [q.minLabel || `${num(min)}${u}`, q.maxLabel || `${num(max)}${u}`];
}

/**
 * A typed number as an answer: empty clears it, anything unreadable is not saved. Plain decimals only ("72.5", "72,5",
 * "1,500"): never "1e3" or "0x10", which Number() would read (the iPad's numbers keyboard can type them), and a minus
 * only when the question allows values below zero.
 */
export function numberAnswer(text: string, allowNegative = false): FormAnswer | null {
  const t = typedNumberText(text);
  if (t === '') return {};
  const number = allowNegative ? /^-?(?:\d+(?:\.\d*)?|\.\d+)$/ : /^(?:\d+(?:\.\d*)?|\.\d+)$/;
  if (!number.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? { n } : null;
}

/** Today's toast after Send (b11 review): "Sent to Luca", or with no signal, that it goes once back online. */
export function sentNotice(coachName: string | null, offline: boolean): string {
  const to = coachName ?? 'your coach';
  return offline ? `Will send to ${to} when you're back online` : `Sent to ${to}`;
}
