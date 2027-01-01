import { z } from 'zod';
import { stripInvisible } from './text';

// The arguments of Sova's workout tools (design spec, section 2 item 20). Written for a small, cheap model: short
// typed fields, one flat row per exercise, no ids for exercises (the library's exact name instead), no sums and no
// date maths. Everything is re-read here: an empty field counts as not given, unknown fields are refused, and every
// refusal is one plain sentence the model can act on (workoutProblems). Nothing here knows any AI provider.

export const WORKOUT_ROWS_MAX = 40;
const NOTE_MAX = 500;
const SET_KINDS = ['normal', 'warmup', 'drop'] as const;
const EDIT_ACTIONS = ['change', 'replace', 'add', 'remove'] as const;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Small models fill unused fields with null or "": those count as not given. */
export const blankless = (v: unknown): unknown => (isRecord(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null && x !== '')) : v);

export const num = (min: number, max: number, whole: boolean) => {
  const n = z.number('must be a number').min(min, `must be ${min} or more`).max(max, `must be ${max} or less`);
  return z.preprocess((v) => (typeof v === 'string' && /^\s*\d+(\.\d+)?\s*$/.test(v) ? Number(v) : v), whole ? n.int('must be a whole number') : n);
};
export const words = (max: number) =>
  z
    .string('must be text')
    .transform((s) => stripInvisible(s).trim())
    .pipe(z.string().min(1, 'is empty').max(max, `must be ${max} characters or fewer`));
const asText = (v: unknown) => (typeof v === 'number' ? String(v) : v);

export type RepsTarget = { min: number | null; max: number | null; toFailure: boolean };
const Reps = z.preprocess(
  asText,
  z.string('must be text').transform((raw, ctx): RepsTarget => {
    const s = raw.trim().toLowerCase().replace(/\s*(reps?|each|per (side|leg|arm)|\/\s*side)\b.*$/, '');
    if (/^(max|failure|to failure|amrap)$/.test(s)) return { min: null, max: null, toFailure: true };
    const m = /^(\d{1,4})(?:\s*(?:-|–|to)\s*(\d{1,4}))?$/.exec(s);
    const lo = m ? Number(m[1]) : 0;
    const hi = m?.[2] ? Number(m[2]) : lo;
    if (!m || lo < 1 || hi < lo || hi > 1000) {
      ctx.addIssue({ code: 'custom', message: 'must look like 8, 8-10 or max' });
      return z.NEVER;
    }
    return { min: lo, max: hi, toFailure: false };
  }),
);

/** A weight as the coach said it. `unit` null: the coach's own unit. */
export type WeightTarget = { value: number; unit: 'kg' | 'lb' | null } | 'none';
const Weight = z.preprocess(
  asText,
  z.string('must be text').transform((raw, ctx): WeightTarget => {
    const s = raw.trim().toLowerCase();
    if (/^(0|none|body ?weight|bw)$/.test(s)) return 'none';
    const m = /^(\d{1,4}(?:\.\d{1,3})?)\s*(kg|kgs|kilos?|lb|lbs|pounds?)?(\s+each)?$/.exec(s);
    const unit = m?.[2] ? (m[2].startsWith('k') ? 'kg' : 'lb') : null;
    // 1000 kg is the app's own limit for one weight.
    if (!m || Number(m[1]) > (unit === 'lb' ? 2200 : 1000)) {
      ctx.addIssue({ code: 'custom', message: 'must look like 40 kg or 95 lb' });
      return z.NEVER;
    }
    return { value: Number(m[1]), unit };
  }),
);

const targets = {
  sets: num(1, 20, true).optional(),
  reps: Reps.optional(),
  weight: Weight.optional(),
  seconds: num(1, 86_400, true).optional(),
  distance_m: num(1, 1_000_000, false).optional(),
  rest_s: num(0, 3600, true).optional(),
  type: z.enum(SET_KINDS, 'must be normal, warmup or drop').optional(),
  note: words(NOTE_MAX).optional(),
  set_note: words(NOTE_MAX).optional(),
};
const Name = words(200);
const Section = words(40);

const RowShape = z.strictObject({ exercise: Name, section: Section.optional(), superset: words(10).optional(), ...targets });
export type WorkoutRowArgs = z.infer<typeof RowShape>;

const ChangeShape = z
  .strictObject({ action: z.enum(EDIT_ACTIONS, 'must be change, replace, add or remove'), row: num(1, WORKOUT_ROWS_MAX, true).optional(), exercise: Name.optional(), section: Section.optional(), ...targets })
  .superRefine((c, ctx) => {
    if (c.action !== 'add' && c.row === undefined) ctx.addIssue({ code: 'custom', message: 'give the row number from the draft', path: ['row'] });
    if ((c.action === 'replace' || c.action === 'add') && !c.exercise) ctx.addIssue({ code: 'custom', message: 'give the exercise name', path: ['exercise'] });
  });
export type WorkoutChangeArgs = z.infer<typeof ChangeShape>;

export const WEEKDAY_WORDS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;
export const Day = z
  .string('must be text')
  .transform((s) => s.trim().toLowerCase())
  .refine((s) => /^\d{4}-\d{2}-\d{2}$/.test(s) || ['any_day', 'today', 'tomorrow', ...WEEKDAY_WORDS].includes(s), 'must be today, tomorrow, a weekday, YYYY-MM-DD or any_day');

export const ClientIds = z
  .array(z.string().uuid('must be an id from find_client'), 'must be a list of ids from find_client')
  .min(1, 'give at least one client id')
  .max(20, 'at most 20 clients')
  .transform((ids) => [...new Set(ids.map((id) => id.toLowerCase()))]);

export const BuildWorkoutArgs = z.preprocess(
  blankless,
  z.strictObject({
    name: words(100),
    client_ids: ClientIds,
    exercises: z.array(z.preprocess(blankless, RowShape), 'must be a list of rows').min(1, 'give at least one exercise').max(WORKOUT_ROWS_MAX, `at most ${WORKOUT_ROWS_MAX} rows`),
    notes: words(2000).optional(),
    day: Day.optional(),
  }),
);
export type BuildWorkoutArgs = z.infer<typeof BuildWorkoutArgs>;

export const EditWorkoutArgs = z.preprocess(
  blankless,
  z
    .strictObject({
      changes: z.array(z.preprocess(blankless, ChangeShape), 'must be a list of changes').max(WORKOUT_ROWS_MAX, `at most ${WORKOUT_ROWS_MAX} changes`).optional(),
      name: words(100).optional(),
      notes: words(2000).optional(),
      client_ids: ClientIds.optional(),
      day: Day.optional(),
    })
    .refine((a) => (a.changes?.length ?? 0) > 0 || a.name || a.notes || a.client_ids || a.day, 'give at least one change'),
);
export type EditWorkoutArgs = z.infer<typeof EditWorkoutArgs>;

const Choices = z.array(words(30), 'must be a list of short answers').min(2, 'give 2 to 4 choices').max(4, 'give 2 to 4 choices');
export const AskCoachArgs = z.preprocess(blankless, z.strictObject({ question: words(300), choices: Choices.optional(), more_choices: Choices.optional() }));
export type AskCoachArgs = z.infer<typeof AskCoachArgs>;

export const FindExercisesArgs = z.strictObject({ names: z.array(words(80), 'must be a list of names').min(1, 'give at least one name').max(12, 'at most 12 names at once') });
export const FindClientArgs = z.strictObject({ name: words(80) });

/** What is wrong with a call, in sentences a small model can fix: "exercises row 3, reps must look like 8, 8-10 or max". */
export function workoutProblems(error: z.ZodError): string[] {
  return error.issues.slice(0, 6).map((i) => {
    const where = i.path.map((p) => (typeof p === 'number' ? `row ${p + 1},` : String(p))).join(' ');
    const what = i.code === 'unrecognized_keys' ? `has unknown field ${i.keys.join(', ')}` : i.message.startsWith('Invalid') ? 'is missing or not valid' : i.message;
    return `${where} ${what}`.trim();
  });
}

// "Build … workout", "Assign Jordan squats 3x10": the coach's own clear words, so the workout tools are open from the
// question's first call. A wrong yes only adds the tools; a wrong no costs a call, and the whole prompt is sent afresh.
const MAKE = /\b(build|create|make|write|draft|plan|design|prepare|put together|turn|give|assign|set|schedule)\b/i;
const THING = /\b(workout|work-out|session|leg day|push day|pull day|upper body|lower body|full[- ]body|circuit|routine)s?\b|\b(training|exercises)\b|\b\d+\s*[x×]\s*\d+/i;
const NOT_A_BUILD = /^\s*(how|where|when|why|what|who|did|does|do|is|are|has|have|can i)\b|\b(message|reply|write to|check-?in|summar\w+)\b/i;
export function wantsWorkout(question: string): boolean {
  const make = MAKE.exec(question);
  return make !== null && THING.test(question.slice(make.index)) && !NOT_A_BUILD.test(question);
}
