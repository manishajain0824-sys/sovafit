import { z } from 'zod';
import { normalizeSearchText } from '../exercises/search';
import { withoutClientNames, type NamedClient } from './client-switch';
import { noteNameKey } from './notes-names';
import { sane, type LeftLine, type NoteRow, type NoteSpec, type NoteWorkout } from './notes-read';
import { blankless, num, words } from './workout-args';

// The lines code could not read, sent once to the model, and its answer checked here. Nothing it says is taken on
// trust: each row belongs to one line, its exercise is in that line's own words, every number is one the coach wrote
// for that exercise, and the name still has to match the coach's library by the fixed lists (notes-names.ts). A row that
// fails any of this is "couldn't read".

export const NOTES_AI_MAX_CHARS = 2000;
const READINGS = ['exercise', 'last_set_max', 'unclear'] as const;
const ROWS_MAX = 60;

const Row = z.strictObject({
  line: num(1, 200, true),
  reading: z.enum(READINGS, 'must be exercise, last_set_max or unclear'),
  exercise: words(200).optional(),
  sets: num(1, 20, true).optional(),
  reps_min: num(1, 1000, true).optional(),
  reps_max: num(1, 1000, true).optional(),
  to_failure: z.boolean().optional(),
  seconds: num(1, 86_400, true).optional(),
  distance_m: num(1, 1_000_000, false).optional(),
  weight: num(0.25, 2200, false).optional(),
  weight_unit: z.enum(['kg', 'lb']).optional(),
  rest_s: num(0, 3600, true).optional(),
  warmup: z.boolean().optional(),
});
export const ReadNoteLinesArgs = z.preprocess(blankless, z.strictObject({ rows: z.array(z.preprocess(blankless, Row), 'must be a list of rows').max(ROWS_MAX, `at most ${ROWS_MAX} rows`) }));
export type ReadNoteLinesArgs = z.infer<typeof ReadNoteLinesArgs>;

export type NoteLinesSent = { lines: { n: number; workoutId: string; line: LeftLine; text: string }[]; body: string };

/** The one call's lines: numbered, client names taken out, at most 2,000 characters. A line that doesn't fit stays home. */
export function noteLinesToSend(workouts: readonly NoteWorkout[], clients: readonly NamedClient[]): NoteLinesSent {
  const lines: NoteLinesSent['lines'] = [];
  let body = '';
  for (const w of workouts) {
    for (const line of w.left) {
      if (line.why !== 'unread') continue;
      const text = withoutClientNames(line.text, clients);
      const next = `${body ? '\n' : ''}${lines.length + 1}. ${text}`;
      if (body.length + next.length > NOTES_AI_MAX_CHARS || lines.length >= 200) continue;
      body += next;
      lines.push({ n: lines.length + 1, workoutId: w.id, line, text });
    }
  }
  return { lines, body };
}

const NUMBER_WORDS: Readonly<Record<string, number>> = { one: 1, a: 1, an: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty-five': 45, sixty: 60, ninety: 90 };

/** The numbers a line holds, by what they may be: plain ones, and times and distances in the app's own units. */
function numbersIn(text: string) {
  const s = text.toLowerCase().replace(/[\u2010-\u2015]/g, '-');
  const plain = new Set<number>();
  const seconds = new Set<number>();
  const metres = new Set<number>();
  for (const m of s.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)/g)) plain.add(Number(m[1]));
  for (const m of s.matchAll(/(?<![a-z-])(forty-five|[a-z]+)(?![a-z-])/g)) if (Object.hasOwn(NUMBER_WORDS, m[1]!)) {
    const n = NUMBER_WORDS[m[1]!]!;
    if (m[1] !== 'a' && m[1] !== 'an') plain.add(n);
    if (/^\s*(?:min|minute)/.test(s.slice(m.index + m[0].length))) seconds.add(n * 60);
  }
  for (const n of plain) seconds.add(n);
  for (const m of s.matchAll(/(?<!\d)(\d+(?:\.\d+)?)\s*(?:m|min|mins|minutes?)(?![a-z])/g)) seconds.add(Number(m[1]) * 60);
  for (const m of s.matchAll(/(\d{1,2}):([0-5]\d)/g)) seconds.add(Number(m[1]) * 60 + Number(m[2]));
  for (const n of plain) metres.add(n);
  for (const m of s.matchAll(/(?<!\d)(\d+(?:\.\d+)?)\s*k(?:m|ms)?(?![a-z])/g)) metres.add(Math.round(Number(m[1]) * 1000));
  return { plain, seconds, metres };
}

const says = (text: string, name: string) => ` ${noteNameKey(text)} `.includes(` ${noteNameKey(name)} `);
const unitSaid = (text: string, unit: 'kg' | 'lb') => (unit === 'kg' ? /\d\s*k(?:g|gs|ilos?)?(?![a-z])/i : /\d\s*(?:lbs?|pounds?|#)(?![a-z])/i).test(text);

function specOf(r: ReadNoteLinesArgs['rows'][number], text: string): NoteSpec | null {
  const has = numbersIn(text);
  const max = r.reps_max ?? r.reps_min;
  const min = r.reps_min ?? r.reps_max;
  const ok =
    (r.sets === undefined || r.sets === 1 || has.plain.has(r.sets)) &&
    (min === undefined || (has.plain.has(min) && has.plain.has(max!))) &&
    (r.seconds === undefined || has.seconds.has(r.seconds)) &&
    (r.rest_s === undefined || (has.seconds.has(r.rest_s) && /rest|between|break/i.test(text))) &&
    (r.distance_m === undefined || has.metres.has(r.distance_m)) &&
    (r.weight === undefined || (has.plain.has(r.weight) && r.weight_unit !== undefined && unitSaid(text, r.weight_unit))) &&
    (!r.to_failure || /failure|max|amrap|fail/i.test(text)) &&
    (!r.warmup || /warm/i.test(text));
  if (!ok || (min === undefined && !r.to_failure && r.seconds === undefined && r.distance_m === undefined)) return null;
  const spec: NoteSpec = {
    sets: r.sets ?? 1,
    reps: r.to_failure ? 'max' : min === undefined ? null : { min, max: max! },
    seconds: r.seconds ?? null,
    distanceM: r.distance_m ?? null,
    weight: r.weight === undefined ? null : { value: r.weight, unit: r.weight_unit! },
    weightEach: /\d\s*(?:kgs?|kilos?|lbs?|pounds?)\s*(?:each|ea|per|\/)/i.test(text),
    eachSide: /(?:each|per|\/)\s*(?:side|leg|arm)/i.test(text),
    restS: r.rest_s ?? null,
    lastMax: false,
  };
  return sane(spec) ? spec : null;
}

/** The model's numbers that are in the line but in none of its rows: then something was missed, and nothing is taken. */
function allNumbersUsed(text: string, rows: ReadNoteLinesArgs['rows']): boolean {
  const used = new Set<number>();
  for (const r of rows) {
    for (const n of [r.sets, r.reps_min, r.reps_max, r.seconds, r.rest_s, r.weight, r.distance_m]) if (n !== undefined) used.add(n);
    for (const t of [r.seconds, r.rest_s]) if (t !== undefined) { used.add(t / 60); used.add(Math.floor(t / 60)); used.add(t % 60); }
    if (r.distance_m !== undefined) used.add(r.distance_m / 1000);
  }
  return [...text.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)/g)].every((m) => used.has(Number(m[1])) || rows.some((r) => r.exercise?.includes(m[1]!)));
}

const ROWS_PER_WORKOUT = 40;
const at = (id: string) => Number(/^n(\d+)/.exec(id)?.[1] ?? 0);
/** The workouts with the checked rows in, each marked `ai`; every line the answer didn't settle stays left. */
export function withReadLines(workouts: readonly NoteWorkout[], sent: NoteLinesSent, args: ReadNoteLinesArgs): NoteWorkout[] {
  const out = workouts.map((w) => ({ ...w, rows: [...w.rows], left: [...w.left] }));
  for (const { n, workoutId, line, text } of sent.lines) {
    const w = out.find((x) => x.id === workoutId);
    const rows = args.rows.filter((r) => r.line === n);
    if (!w || rows.length === 0 || rows.some((r) => r.reading === 'unclear' || !r.exercise || !says(text, r.exercise))) continue;
    const done = () => { w.left = w.left.filter((l) => l.id !== line.id); };
    if (rows.length === 1 && rows[0]!.reading === 'last_set_max') {
      const r = rows[0]!;
      if (!/last\s+set/i.test(text) || !/failure|max|amrap|fail/i.test(text) || /\d/.test(text)) continue;
      const word = ` ${noteNameKey(r.exercise!)} `;
      const hits = w.rows.filter((x) => ` ${noteNameKey(x.name)} `.includes(word));
      const hit = hits[0];
      if (hits.length !== 1 || !hit || !hit.spec.reps || hit.spec.reps === 'max') continue;
      w.rows = w.rows.map((x) => (x === hit ? { ...x, ai: true, said: [...x.said, line.text], spec: { ...x.spec, lastMax: true } } : x));
      done();
      continue;
    }
    if (rows.some((r) => r.reading !== 'exercise') || !allNumbersUsed(text, rows) || w.rows.length + rows.length > ROWS_PER_WORKOUT) continue;
    const specs = rows.map((r) => specOf(r, text));
    if (specs.some((s) => s === null)) continue;
    // In the notes' own order, by where the line came: ids count up through the paste.
    const next = w.rows.findIndex((x) => at(x.id) > at(line.id));
    const to = next < 0 ? w.rows.length : next;
    const section = w.rows[to - 1]?.section ?? null;
    w.rows.splice(to, 0, ...rows.map((r, i): NoteRow => ({ id: `${line.id}r${i}`, said: [line.text], name: said(text, r.exercise!), spec: specs[i]!, section, superset: null, note: null, warmup: r.warmup ?? false, ai: true })));
    done();
  }
  return out;
}

/** The name as the coach typed it, when the model's copy differs only in capitals. */
function said(text: string, name: string): string {
  const at = text.toLowerCase().indexOf(name.toLowerCase());
  return at >= 0 ? text.slice(at, at + name.length) : normalizeSearchText(name);
}
