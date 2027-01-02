import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  EXERCISE_OTHER_NAMES, NOTES_AI_MAX_CHARS, NOTES_SEVERAL, NOTES_SHORTHAND, ReadNoteLinesArgs, clientsSaid, draftFromNotes, draftRows, exerciseLibrary, isInstruction, looksLikeNotes, matchNoteName,
  noteLinesToSend, noteMisfit, noteNameKey, noteQuestions, noteSetsLine, noteSpecOf, noteSpecWords, noteWorkoutLabel, readExerciseLine, readNotes, swapInDraft, withReadLines, withoutClientNames, type ExerciseIndexRow,
} from '../../src';

const TIMED = new Set(['Plank', 'Side Bridge', 'Bicycling, Stationary']);
const ROWS: ExerciseIndexRow[] = readFileSync(new URL('../exercises/fixtures/library-names.txt', import.meta.url), 'utf8').trim().split('\n').filter((l) => !l.startsWith('#')).map((l, i) => {
  const [name, equipment, , category] = l.split('|');
  return {
    id: `0e000000-0000-4000-8000-${String(i).padStart(12, '0')}`, name: name!, equipment: equipment || null, category: category || null, primaryMuscles: [], secondaryMuscles: [],
    trackingType: TIMED.has(name!) ? 'time' : equipment === 'body only' ? 'reps' : 'weight_reps', source: 'builtin', imagePath: null,
  };
});
const lib = exerciseLibrary(ROWS);
const row = (name: string) => ROWS.find((r) => r.name === name)!;
const ids = () => { let n = 0; return () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`; };
const JORDAN = { id: '1', name: 'Jordan Park' };
const SAM = { id: '2', name: 'Sam Lee' };
const WILL = { id: '3', name: 'Will Press' };

const PUSH = `Push day for Jordan
Bench 4x8 @ 60kg
Incline DB press 3x10 @ 20kg each
Lateral raise 3x15
Rope pushdown 3x12, 60s rest
last set of pushdowns to failure
Keep the shoulders down`;
const only = (text: string, people = [JORDAN, SAM]) => { const r = readNotes(text, people); expect(r.weeks).toHaveLength(1); expect(r.weeks[0]!.workouts).toHaveLength(1); return r.weeks[0]!.workouts[0]!; };
const words = (line: string) => { const r = readExerciseLine(line); return r && `${r.name} | ${noteSpecWords(r.spec)}${r.spec.restS === null ? '' : ` | ${r.spec.restS}`}${r.note ? ` | ${r.note}` : ''}`; };

describe('one line', () => {
  it.each([
    ['Bench 4x8 @ 60kg', 'Bench | 4 × 8 · 60 kg'],
    ['- Bench: 4 × 8 @ 60 kg', 'Bench | 4 × 8 · 60 kg'],
    ['4x8 Bench @ 60kg', 'Bench | 4 × 8 · 60 kg'],
    ['Bench 60kg 4x8', 'Bench | 4 × 8 · 60 kg'],
    ['1. Row 3x10-12', 'Row | 3 × 10–12'],
    ['Incline DB press 3x10 @ 20kg each', 'Incline DB press | 3 × 10 · 20 kg each'],
    ['Lunges 3x10 each leg @ 12.5 kg', 'Lunges | 3 × 10 each · 12.5 kg'],
    ['Lunges 3x10/side', 'Lunges | 3 × 10 each'],
    ['Squat 4 sets of 6 reps with 185 lbs', 'Squat | 4 × 6 · 185 lb'],
    ['Copenhagens 3x20s', 'Copenhagens | 3 × 20 s'],
    ['Plank 3 x 1 min, rest 30s', 'Plank | 3 × 60 s | 30'],
    ['Plank 3x1:30', 'Plank | 3 × 90 s'],
    ['Rope pushdown 3x12, 60s rest', 'Rope pushdown | 3 × 12 | 60'],
    ['Rope pushdown 3x12, 2 min rest between sets', 'Rope pushdown | 3 × 12 | 120'],
    ['Dips 3xAMRAP', 'Dips | 3 × max'],
    ['Dips 3 sets to failure', 'Dips | 3 × max'],
    ['Curl 3x12, last set to failure', 'Curl | 3 × 12 · last set to max'],
    ['Bike 5 min', 'Bike | 5 min'],
    ['Sled 4x20m', 'Sled | 4 × 20 m'],
    ['Bench 3x8, pause at the bottom', 'Bench | 3 × 8 | pause at the bottom'],
  ])('reads %s', (line, want) => expect(words(line)).toBe(want));

  it.each(['Bench 5x60kg', 'Bench 4x8 @ 75%', 'Bench 4x8 @ 8', 'Bench 4x8 RPE 8', 'Bench 4x8 then 2x12', 'Squat or leg press 3x10', 'Bench 3x8/8/6', 'same as last week 3x10', 'Bench 60x5', 'Bench 3x8, his shoulder hurts', 'then the usual finisher', 'Bench 2.5x8', 'Bench 4x8 @ 60kg 50kg', '3x10', 'Bench 4x8 3-1-1', 'Bench 3x12-10'])(
    'never half reads %s', (line) => expect(words(line)).toBeNull(),
  );
});

describe('a whole paste', () => {
  it('reads the drawn push day: four exercises, a note, one line left, and the name without the client', () => {
    const r = readNotes(PUSH, [JORDAN, SAM]);
    expect(r.lines).toBe(7);
    const w = only(PUSH);
    expect(w.title).toBe('Push day');
    expect(w.rows.map((x) => x.name)).toEqual(['Bench', 'Incline DB press', 'Lateral raise', 'Rope pushdown']);
    expect(w.notes).toEqual(['Keep the shoulders down']);
    expect(w.left.map((l) => l.text)).toEqual(['last set of pushdowns to failure']);
  });
  it('splits weeks and days, keeps optional days apart and reads a weekday but never "Day 1" as one', () => {
    const r = readNotes(`Week 1\nDay 1 Push\nBench 4x8\nDay 2 - Pull (Wednesday)\nPulldowns 3x10\nDay 3 Legs\nBack squat 4x6 @ 80kg\nDay 4 Optional cardio\nBike 20 min\nWeek 2\nDay 1 Push\nBench 4x10`);
    expect(r.weeks.map((w) => w.label)).toEqual(['Week 1', 'Week 2']);
    expect(r.weeks[0]!.workouts.map((w) => [noteWorkoutLabel(w), w.weekday, w.optional])).toEqual([['Day 1 · Push', null, false], ['Day 2 · Pull', 3, false], ['Day 3 · Legs', null, false], ['Day 4 · Cardio', null, true]]);
  });
  it('reads weekday headings, an exercise on the heading line, and plain split words', () => {
    expect(readNotes('Monday: Bench 4x8\nRow 3x10\nThu - Legs\nSquat 3x5').weeks[0]!.workouts.map((w) => [noteWorkoutLabel(w), w.weekday, w.rows.length])).toEqual([['Monday', 1, 2], ['Thursday · Legs', 4, 1]]);
    expect(readNotes('Push\nBench 4x8\n\nPull\nRow 3x10').weeks[0]!.workouts.map((w) => w.title)).toEqual(['Push', 'Pull']);
  });
  it('keeps sections, supersets with equal sets, and a rest for every set', () => {
    const w = only('Day 1\nWarm-up:\nBike 5 min\nMain\nRest 90s between sets\nA1. Bench 3x8\nA2. Row 3x8\nB1 Curl 3x8\nB2 Dips 2x8');
    expect(w.rows.map((r) => [r.name, r.section, r.superset, r.spec.restS])).toEqual([['Bike', 'Warm-up', null, null], ['Bench', 'Main', 'A', 90], ['Row', 'Main', 'A', 90], ['Curl', 'Main', null, 90], ['Dips', 'Main', null, 90]]);
  });
  it('keeps at most 40 rows, and says which were over', () => {
    const w = only(Array.from({ length: 42 }, () => 'Bench 3x8').join('\n'));
    expect([w.rows.length, w.left.map((l) => l.why)]).toEqual([40, ['limit', 'limit']]);
  });
  it('finds nothing in plain talk', () => {
    expect(readNotes('How is Jordan doing?\nThanks').weeks[0]!.workouts.flatMap((w) => w.rows)).toEqual([]);
    expect([looksLikeNotes('Bench 4x8\nRow 3x10'), looksLikeNotes('Bench 4x8 for Jordan?'), looksLikeNotes('hello\nthere')]).toEqual([true, false, false]);
  });
  it('makes a line a client note only when sure, never a remark about the client', () => {
    expect(['Keep the shoulders down', 'Focus on the stretch', "Don't lock the elbows"].map(isInstruction)).toEqual([true, true, true]);
    expect(['Keep an eye on his knee', 'Keep it easy, he hurt his back', 'Ask about the invoice', 'Jordan is tired', 'Slow progress', 'Keep the weight at 60'].map(isInstruction)).toEqual([false, false, false, false, false, false]);
  });
});

describe('headings, as they were read before the patterns were rewritten', () => {
  const day = (line: string) => { const w = readNotes(`${line}\nBench 3x10`, [JORDAN, SAM]).weeks[0]!.workouts[0]!; return [w.day, w.weekday, w.title, w.optional]; };
  it.each<[string, (string | number | boolean | null)[]]>([
    ['Day 1 :- "Push"', ['Day 1', null, 'Push', false]],
    ['Day 2 - Pull (on Monday): heavy', ['Day 2', 1, 'Pull heavy', false]],
    ['Day 2 Carbon Friday', ['Day 2', 5, 'Carb', false]],
    ['Day 3 (Optional): Legs', ['Day 3', null, 'Legs', true]],
    ['Day 3 Legs (optional) - core', ['Day 3', null, 'Legs core', true]],
    ['Day 1 Push (Jordan)', ['Day 1', null, 'Push', false]],
    ["Day 1 Jordan Park's push with Sam", ['Day 1', null, 'Push', false]],
    ['session b... Arms --', ['Session B', null, 'Arms', false]],
    ['Tues: -', [null, 2, null, false]],
  ])('reads %s', (line, want) => expect(day(line)).toEqual(want));
  it('reads week ranges and lines that only say who it is for', () => {
    expect(readNotes('Weeks 2 to 3: base\nBench 3x8\nWeek 4-5\nBench 3x8\nWeek 6\nBench 3x8').weeks.map((w) => w.label)).toEqual(['Weeks 2–3', 'Weeks 4–5', 'Week 6']);
    for (const line of ['Client: Jordan Park', 'for Jordan', 'Name - Sam Lee', 'Jordan:']) expect(readNotes(`${line}\nBench 3x8`, [JORDAN, SAM]).weeks[0]!.workouts[0]).toMatchObject({ title: null, left: [] });
    expect(readNotes('Athlete\nBench 3x8', [{ id: '9', name: 'Athlete' }]).weeks[0]!.workouts[0]!.left).toEqual([]);
  });
  it('reads loose spacing and signs around the sets', () => {
    expect(words('Bench (  3  sets   of  10   reps   each   side  ) @ 20 kg')).toBe('Bench | 3 × 10 each · 20 kg');
    expect(words('.. Row -- 3 sets, 8 - 10 | keep the back flat')).toBe('Row | 3 × 8–10 | keep the back flat');
    expect(words('Bench 1x5    %')).toBeNull();
  });
});

describe('the longest paste, made to be slow', () => {
  // Far longer than a real paste (NOTES_MAX_CHARS), so the limit does not depend on how busy the machine is: one read
  // takes a few ms, while a pattern that grows with the square of the text takes many seconds.
  const N = 200_000;
  const fill = (start: string, unit: string, end: string) => start + unit.repeat(Math.floor((N - start.length - end.length) / unit.length)) + end;
  /** The fastest of up to three reads, so one pause (garbage collection, a busy runner) does not fail the test. */
  const ms = (read: () => unknown) => {
    let best = Infinity;
    for (let i = 0; i < 3 && best >= 1000; i += 1) { const t = performance.now(); read(); best = Math.min(best, performance.now() - t); }
    return best;
  };
  it.each([
    ['brackets after sets', fill('3x10 a', '(', 'a')],
    ['dots', fill('a', '.', 'a')],
    ['dots and spaces', fill('a', '. ', 'a')],
    ['quotes', fill('a', '"', 'a')],
    ['closing brackets', fill('a', ')', 'a')],
    ['colons after a day', fill('day 1', ':', 'a')],
  ])('reads a paste of %s at once', (_, text) => expect(ms(() => readNotes(text, [JORDAN]))).toBeLessThan(1000));
  it.each([
    ['sets', fill('1 sets', ' ', 'a')],
    ['reps', fill('1x5', ' ', '%')],
    ['each', fill('1x5 each', ' ', '%')],
  ])('reads a line of spaces after %s at once', (_, text) => expect(ms(() => readExerciseLine(text))).toBeLessThan(1000));
});

describe('clients', () => {
  it('finds who the notes name, and takes every known name out', () => {
    expect(clientsSaid('Push day for Jordan', [JORDAN, SAM])).toEqual([JORDAN]);
    expect(clientsSaid('Leg press, I will add', [WILL])).toEqual([]);
    expect(clientsSaid('Jordan', [JORDAN, { id: '9', name: 'Jordan Lee' }])).toHaveLength(2);
    expect(withoutClientNames('jordan park and Sam do 3 sets, Jordan’s knee', [JORDAN, SAM])).toBe('the client and the client do 3 sets, the client’s knee');
    expect(withoutClientNames('leg press, will do', [WILL])).toBe('leg press, will do');
  });
});

describe('names', () => {
  it('lists only real library names, each shorthand once and never on a name the library already has', () => {
    for (const real of Object.values(NOTES_SHORTHAND)) expect(ROWS.some((r) => r.name === real), real).toBe(true);
    for (const real of Object.values(NOTES_SEVERAL).flat()) expect(ROWS.some((r) => r.name === real), real).toBe(true);
    for (const [said, real] of Object.entries(NOTES_SHORTHAND)) {
      expect(matchNoteName(said, lib), said).toMatchObject({ kind: 'one', row: { name: real } });
      expect(ROWS.filter((r) => noteNameKey(r.name) === noteNameKey(said) && r.name !== real), said).toEqual([]);
    }
    for (const said of Object.keys(NOTES_SEVERAL)) if (!ROWS.some((r) => r.name.toLowerCase() === said)) expect(matchNoteName(said, lib).kind, said).toBe('several');
  });
  // Every library name and other name: a few seconds of work, more than the usual 5 s on a busy CI runner.
  it('never turns a library name or a listed other name into another exercise', () => {
    for (const r of ROWS) expect(matchNoteName(r.name, lib), r.name).toMatchObject({ kind: 'one', listed: false });
    for (const [real, names] of Object.entries(EXERCISE_OTHER_NAMES)) for (const n of names) {
      const m = matchNoteName(n, lib);
      if (m.kind === 'one') expect(m.row.name === real || m.row.name === n, `${n} → ${m.row.name}`).toBe(true);
      else expect(m.kind, n).toBe('several');
    }
  }, 30_000);
  it.each([
    ['Bench', 'Barbell Bench Press - Medium Grip'], ['Incline DB press', 'Incline Dumbbell Press'], ['Lateral raise', 'Side Lateral Raise'], ['Rope pushdown', 'Triceps Pushdown - Rope Attachment'],
    ['Barbell row', 'Bent Over Barbell Row'], ['Back squat', 'Barbell Squat'], ['RDL', 'Romanian Deadlift'], ['Face pull', 'Face Pull'], ['calf raise', 'Standing Calf Raises'],
  ])('reads %s as %s', (said, real) => expect(matchNoteName(said, lib)).toMatchObject({ kind: 'one', row: { name: real } }));
  it('asks about two meanings, typos and unknown names', () => {
    expect(matchNoteName('Pulldowns', lib)).toMatchObject({ kind: 'several', rows: [{ name: 'Wide-Grip Lat Pulldown' }, { name: 'Straight-Arm Pulldown' }] });
    expect(matchNoteName('Bemch', lib).kind).toBe('none');
    expect(matchNoteName('Copenhagens', lib).kind).toBe('none');
  });
  it('a coach’s own exercise by that name wins', () => {
    const mine = { ...row('Plank'), id: 'mine', name: 'Bench', source: 'custom' as const };
    expect(matchNoteName('bench', exerciseLibrary([...ROWS, mine]))).toMatchObject({ kind: 'one', row: { id: 'mine' } });
  });
});

const ai = (rows: unknown[]) => ReadNoteLinesArgs.parse({ rows });
describe('the lines sent to the model', () => {
  it('sends only left-over lines, numbered, without names, at most 2,000 characters', () => {
    const w = only(`${PUSH}\nJordan does two rounds of burpees`);
    expect(noteLinesToSend([w], [JORDAN, SAM]).body).toBe('1. last set of pushdowns to failure\n2. the client does two rounds of burpees');
    const long = only(`Bench 3x8\n${Array.from({ length: 60 }, (_, i) => `something odd ${i} ${'x'.repeat(60)}`).join('\n')}`);
    const sent = noteLinesToSend([long], []);
    expect(sent.body.length).toBeLessThanOrEqual(NOTES_AI_MAX_CHARS);
    expect(sent.lines.length).toBeLessThan(60);
  });
  const read = (line: string, rows: object[]) => { const w = only(`Curl 3x10\nRope pushdown 3x12\n${line}`); const sent = noteLinesToSend([w], []); return withReadLines([w], sent, ai(rows.map((r) => ({ line: 1, reading: 'exercise', ...r }))))[0]!; };
  it('takes a last set to max on the one exercise it names', () => {
    const w = read('last set of pushdowns to failure', [{ reading: 'last_set_max', exercise: 'pushdowns' }]);
    expect(w.left).toEqual([]);
    expect(w.rows[1]).toMatchObject({ name: 'Rope pushdown', ai: true, spec: { sets: 3, reps: { min: 12, max: 12 }, lastMax: true } });
    expect(read('last set of both to failure', [{ reading: 'last_set_max', exercise: 'both' }]).left).toHaveLength(1);
  });
  it('takes a row whose every number and name is in the line, in its place', () => {
    const w = read('four sets of eight on the hack squat at 60 kg, 2 minutes between', [{ exercise: 'hack squat', sets: 4, reps_min: 8, weight: 60, weight_unit: 'kg', rest_s: 120 }]);
    expect(w.rows.map((r) => r.name)).toEqual(['Curl', 'Rope pushdown', 'hack squat']);
    expect(w.rows[2]).toMatchObject({ ai: true, spec: { sets: 4, reps: { min: 8, max: 8 }, restS: 120 } });
  });
  it.each([
    ['a number the coach never wrote', 'heavy rows 4 by 8', { exercise: 'rows', sets: 4, reps_min: 10 }],
    ['a name that is not in the line', 'heavy rows 4 by 8', { exercise: 'Bent Over Barbell Row', sets: 4, reps_min: 8 }],
    ['a number left unused', 'heavy rows 4 by 8 RPE 9', { exercise: 'rows', sets: 4, reps_min: 8 }],
    ['a unit the coach never wrote', 'heavy rows 4 by 8 at 60', { exercise: 'rows', sets: 4, reps_min: 8, weight: 60, weight_unit: 'kg' }],
    ['a line it calls unclear', 'then the usual finisher', { reading: 'unclear' }],
  ])('leaves the line when there is %s', (_, line, r) => expect(read(line, [r])).toMatchObject({ left: [{ text: line }], rows: [{ ai: false }, { ai: false }] }));
  it('refuses anything outside the typed rows', () => {
    expect(ReadNoteLinesArgs.safeParse({ rows: [{ line: 1, reading: 'exercise', note: 'hi' }] }).success).toBe(false);
  });
});

describe('the draft', () => {
  const make = (text: string, choices = {}) => draftFromNotes(only(text), choices, lib, 'kg', ids());
  it('keeps the coach’s sets, weights, rest and words', () => {
    const w = only(PUSH);
    const done = withReadLines([w], noteLinesToSend([w], [JORDAN]), ai([{ line: 1, reading: 'last_set_max', exercise: 'pushdowns' }]))[0]!;
    const { draft, out } = draftFromNotes(done, {}, lib, 'kg', ids());
    expect(out).toEqual([]);
    expect(draftRows(draft!.doc).map(({ ex }) => [ex.exerciseName, noteSetsLine(ex, 'kg', draft!.said[ex.id]!.rest), draft!.said[ex.id]!.wrote])).toEqual([
      ['Barbell Bench Press - Medium Grip', '4 × 8 · 60 kg', 'Bench'], ['Incline Dumbbell Press', '3 × 10 · 20 kg each', 'Incline DB press'], ['Side Lateral Raise', '3 × 15', 'Lateral raise'],
      ['Triceps Pushdown - Rope Attachment', '3 × 12, last set to max · 60 s rest', 'Rope pushdown'],
    ]);
    const last = draftRows(draft!.doc).at(-1)!.ex;
    expect(last.sets.map((s) => s.toFailure)).toEqual([false, false, true]);
    expect(draft!.said[last.id]).toMatchObject({ check: ['last set of pushdowns to failure'], lastMax: 3 });
    expect([draft!.doc.name, draft!.doc.notes, last.note]).toEqual(['Push day', 'Keep the shoulders down', null]);
  });
  it('asks once per name, and lists what was skipped or not read', () => {
    const text = 'Pulldowns 3x10\nCurls for the girls\nCopenhagens 3x20s\nPulldowns 3x12\nPlank 3x10';
    const q = noteQuestions([only(text)], lib);
    expect(q.map((x) => [x.name, x.why, x.times])).toEqual([['Pulldowns', 'several', 2], ['Copenhagens', 'none', 1], ['Plank', 'measure', 1]]);
    const { draft, out } = make(text, { [q[0]!.key]: row('Wide-Grip Lat Pulldown'), [q[1]!.key]: 'skip' });
    expect(draftRows(draft!.doc).map(({ ex }) => [ex.exerciseName, noteSetsLine(ex, 'kg', false)])).toEqual([['Wide-Grip Lat Pulldown', '3 × 10, 3 × 12']]);
    expect(Object.values(draft!.said)[0]!.picked).toBe(true);
    expect(out.map((o) => [o.text, o.why])).toEqual([['Copenhagens, 3 × 20 s', 'skipped'], ['Plank, 3 × 10', 'skipped'], ['“Curls for the girls”', 'unread']]);
  });
  it('says when an exercise is measured another way, and never drops a weight in silence', () => {
    const spec = (l: string) => readExerciseLine(l)!.spec;
    expect(noteMisfit(row('Barbell Curl'), spec('x 3x20s'))).toBe('Counted in reps, your notes say 20 s');
    expect(noteMisfit(row('Plank'), spec('x 3x10'))).toBe('Timed, your notes say 10 reps');
    expect(noteMisfit(row('Pushups'), spec('x 3x10 @ 20kg'))).toBe('Counted in reps only, your notes say 20 kg');
    expect(noteMisfit(row('Side Bridge'), spec('x 3x20s'))).toBeNull();
  });
  it('makes no draft when nothing is left', () => expect(make('Copenhagens 3x20s\nFrobnicate 3x10', {}).draft).toBeNull());
});

describe('the coach swaps an exercise by hand', () => {
  it('the sets, weight, rest and id stay, and only the exercise changes', () => {
    const made = draftFromNotes(only('Dumbbell Bench Press 4x8 @ 60kg, 90s rest'), {}, lib, 'kg', ids()).draft!;
    const ex = made.doc.blocks[0]!.exercises[0]!;
    const other = { ...ROWS[1]!, id: '9', name: 'Something else', equipment: null, trackingType: 'weight_reps' as const };
    const after = swapInDraft(made.doc, ex.id, other).blocks[0]!.exercises[0]!;
    expect(after).toMatchObject({ id: ex.id, exerciseId: '9', exerciseName: 'Something else', sets: ex.sets });
    expect(noteMisfit({ ...other, trackingType: 'time' }, noteSpecOf(ex))).toMatch(/your notes say/);
  });
});
