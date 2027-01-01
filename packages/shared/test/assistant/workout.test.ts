import { describe, expect, it } from 'vitest';
import {
  AskCoachArgs, BuildWorkoutArgs, EditWorkoutArgs, WorkoutDoc, clientsNamed, draftClientNotes, draftDayName, draftForModel, draftFromArgs, draftMinutes,
  draftRows, draftSetsLine, draftSteps, draftWeek, editDraft, exerciseLibrary, noteDraft, removeFromDraft, resolveDay, sameFirstName, stepDraft, typeDraft,
  wantsWorkout, workoutProblems, type ExerciseIndexRow,
} from '../../src';

const ex = (n: number, name: string, equipment: string | null, trackingType: ExerciseIndexRow['trackingType'], extra: Partial<ExerciseIndexRow> = {}): ExerciseIndexRow => ({
  id: `0e000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`, name, equipment, trackingType, primaryMuscles: [], secondaryMuscles: [], category: null, source: 'builtin', imagePath: null, ...extra,
});
const ROWS = [
  ex(1, 'Bike, easy', 'Bike', 'time'), ex(2, 'Glute bridge', null, 'reps'), ex(3, 'Romanian deadlift', 'Barbell', 'weight_reps'),
  ex(4, 'Reverse lunge', 'Dumbbell', 'weight_reps', { perSide: 'leg' }), ex(5, 'Step-up', 'Dumbbell', 'weight_reps', { perSide: 'leg' }), ex(6, 'Leg press', 'Machine', 'weight_reps'),
  ex(7, 'Plank', null, 'time'), ex(8, 'Leg press', 'Machine', 'weight_reps', { source: 'custom' }),
];
const lib = exerciseLibrary(ROWS);
const JORDAN = '1b000000-0000-4000-8000-000000000002';
const ids = () => { let n = 0; return () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`; };
const build = (exercises: unknown[], extra: object = {}) => {
  const a = BuildWorkoutArgs.parse({ name: 'Lower body', client_ids: [JORDAN], exercises, ...extra });
  return draftFromArgs(a, lib, 'kg', ids());
};
const doc = (exercises: unknown[], extra: object = {}): WorkoutDoc => {
  const r = build(exercises, extra);
  if (!r.ok) throw new Error(r.problems.join('\n'));
  return r.doc;
};
const LOWER = [
  { section: 'Warm-up', exercise: 'Bike, easy', seconds: 300 },
  { section: 'Warm-up', exercise: 'Glute bridge', sets: 2, reps: '12' },
  { section: 'Strength', exercise: 'romanian  DEADLIFT', sets: 3, reps: 8, weight: '40 kg' },
  { section: 'Strength', exercise: 'Reverse lunge', sets: 3, reps: '10', weight: '8 kg', note: 'Slow down' },
  { section: 'Strength', exercise: 'Plank', sets: 3, seconds: 30 },
];
const lines = (d: WorkoutDoc) => draftRows(d).map((p) => `${p.ex.exerciseName}: ${draftSetsLine(p.ex, 'kg')}`);
const edit = (d: WorkoutDoc, a: object) => {
  let n = 500;
  return editDraft(d, EditWorkoutArgs.parse(a), lib, 'kg', () => `00000000-0000-4000-9000-${String(++n).padStart(12, '0')}`);
};
const edited = (d: WorkoutDoc, a: object) => {
  const r = edit(d, a);
  if (!r.ok) throw new Error(r.problems.join('\n'));
  return r;
};

describe('reading a small model’s workout arguments', () => {
  it('takes numbers as text, drops blanks and reads ranges, max and units', () => {
    const a = BuildWorkoutArgs.parse({ name: ' Legs ', client_ids: [JORDAN, JORDAN], notes: '', day: null, exercises: [{ exercise: 'Plank', sets: '3', reps: '8-10 reps', weight: '95 lbs', rest_s: '60', note: null }] });
    expect(a).toEqual({ name: 'Legs', client_ids: [JORDAN], exercises: [{ exercise: 'Plank', sets: 3, reps: { min: 8, max: 10, toFailure: false }, weight: { value: 95, unit: 'lb' }, rest_s: 60 }] });
  });
  it('says what is wrong, where, in words it can act on', () => {
    const r = BuildWorkoutArgs.safeParse({ name: 'x', client_ids: ['Jordan'], exercises: [{ exercise: 'Plank', reps: 'lots', sets: 99, exercise_id: 'x' }] });
    expect(workoutProblems(r.error!)).toEqual(expect.arrayContaining([
      'client_ids row 1, must be an id from find_client',
      'exercises row 1, reps must look like 8, 8-10 or max',
      'exercises row 1, sets must be 20 or less',
      'exercises row 1, has unknown field exercise_id',
    ]));
    expect(workoutProblems(EditWorkoutArgs.safeParse({ changes: [{ action: 'replace', row: 2 }] }).error!)).toEqual(['changes row 1, exercise give the exercise name']);
  });
  it('takes one question with two rows of choices', () => {
    expect(AskCoachArgs.safeParse({ question: 'How long?', choices: ['30 min', '45 min'], more_choices: ['Full gym', 'No equipment'] }).success).toBe(true);
    expect(AskCoachArgs.safeParse({ question: 'How long?', choices: ['30 min'] }).success).toBe(false);
  });
});

describe('a draft from the coach’s library only', () => {
  it('builds a document the app accepts, with sections, lines and the exercise’s own id', () => {
    const d = doc(LOWER, { notes: 'Easy on the left knee.' });
    expect(WorkoutDoc.safeParse(d).success).toBe(true);
    expect(d.sections.map((s) => s.name)).toEqual(['Warm-up', 'Strength']);
    expect(lines(d)).toEqual(['Bike, easy: 5 min', 'Glute bridge: 2 × 12', 'Romanian deadlift: 3 × 8 · 40 kg', 'Reverse lunge: 3 × 10 each · 8 kg each', 'Plank: 3 × 30 s']);
    expect(draftRows(d)[2]!.ex.exerciseId).toBe(ROWS[2]!.id);
  });
  it('never invents an exercise: an unknown name is refused with the closest ones', () => {
    const r = build([{ exercise: 'Nordic curl', sets: 3, reps: 5 }, { exercise: 'Leg pres', sets: 3, reps: 5 }]);
    expect(r).toMatchObject({ ok: false, missing: ['Nordic curl', 'Leg pres'] });
    if (!r.ok) expect(r.problems[1]).toMatch(/row 2: "Leg pres" is not in the coach's library\. Closest: Leg press/);
  });
  it('takes the coach’s own exercise before a built-in of the same name', () => {
    expect(draftRows(doc([{ exercise: 'Leg press', sets: 1, reps: 5 }]))[0]!.ex.exerciseId).toBe(ROWS[7]!.id);
  });
  it('refuses sets that say nothing to do, by what the exercise measures', () => {
    const r = build([{ exercise: 'Plank', sets: 3, reps: 10 }, { exercise: 'Leg press', sets: 3, weight: '40' }]);
    expect(r).toMatchObject({ ok: false, problems: ['Plank is measured by time: give seconds', 'Leg press is measured by weight and reps: give reps'] });
  });
  it('joins rows of one exercise: warm-up, working and drop sets', () => {
    const d = doc([{ exercise: 'Leg press', type: 'warmup', reps: 10, weight: 20 }, { exercise: 'Leg press', sets: 2, reps: 8, weight: '95 lb' }, { exercise: 'Leg press', type: 'drop', reps: 'max' }]);
    expect(draftRows(d)).toHaveLength(1);
    const s = draftRows(d)[0]!.ex.sets;
    expect(s.map((x) => x.setType)).toEqual(['warmup', 'normal', 'normal', 'drop']);
    expect(s[1]!.targetWeightKg).toBeCloseTo(43.091, 2);
    expect(s[3]).toMatchObject({ toFailure: true, restSeconds: 0 });
  });
  it('makes a superset with one rest per round, and refuses uneven ones', () => {
    const pair = (n: number) => [{ exercise: 'Leg press', superset: 'A', sets: 3, reps: 8, rest_s: 60 }, { exercise: 'Glute bridge', superset: 'a', sets: n, reps: 12, rest_s: 60 }];
    const d = doc(pair(3));
    expect(d.blocks).toHaveLength(1);
    expect(d.blocks[0]!.kind).toBe('superset');
    expect(d.blocks[0]!.exercises.map((e) => e.sets[0]!.restSeconds)).toEqual([0, 60]);
    expect(build(pair(2))).toMatchObject({ ok: false, problems: ['superset A: give every exercise the same number of sets'] });
  });
  it('puts rows without a section first and a split section back together', () => {
    const d = doc([{ section: 'Main', exercise: 'Leg press', sets: 1, reps: 5 }, { section: 'Core', exercise: 'Plank', seconds: 30 }, { exercise: 'Bike, easy', seconds: 300 }, { section: 'main', exercise: 'Step-up', sets: 1, reps: 5 }]);
    expect(draftRows(d).map((p) => p.ex.exerciseName)).toEqual(['Bike, easy', 'Leg press', 'Step-up', 'Plank']);
  });
  it('estimates the length, and lists every note the client will see', () => {
    const d = doc(LOWER, { notes: 'Easy on the left knee.' });
    expect(draftMinutes(d)).toBeGreaterThanOrEqual(20);
    expect(draftMinutes(d) % 5).toBe(0);
    expect(draftClientNotes(d)).toEqual(['Easy on the left knee.', 'Reverse lunge: Slow down']);
  });
  it('gives the model numbered rows without ids', () => {
    const t = JSON.stringify(draftForModel(doc(LOWER), 'kg'));
    expect(t).toContain('"row":4,"section":"Strength","exercise":"Reverse lunge"');
    expect(t).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
  });
});

describe('Sova’s changes', () => {
  const d = doc(LOWER);
  it('swaps, changes and marks exactly what was asked; the rest is the same object', () => {
    const r = edited(d, { changes: [{ action: 'replace', row: 4, exercise: 'Step-up', note: 'Right leg first' }, { action: 'change', row: 3, sets: 4 }] });
    expect(lines(r.doc).slice(2, 4)).toEqual(['Romanian deadlift: 4 × 8 · 40 kg', 'Step-up: 3 × 10 each']);
    expect(Object.values(r.marks.exercises).sort()).toEqual(['Changed', 'Replaces Reverse lunge']);
    expect(draftRows(r.doc)[3]!.ex.note).toBe('Right leg first');
    for (const i of [0, 1, 4]) expect(draftRows(r.doc)[i]!.ex).toEqual(draftRows(d)[i]!.ex);
  });
  it('keeps the draft’s row numbers through removes and adds', () => {
    const r = edited(d, { changes: [{ action: 'remove', row: 1 }, { action: 'add', row: 2, exercise: 'Leg press', sets: 2, reps: 10 }, { action: 'change', row: 5, seconds: 45 }] });
    expect(lines(r.doc)).toEqual(['Glute bridge: 2 × 12', 'Leg press: 2 × 10', 'Romanian deadlift: 3 × 8 · 40 kg', 'Reverse lunge: 3 × 10 each · 8 kg each', 'Plank: 3 × 45 s']);
    expect(r.marks.removed.map((x) => x.name)).toEqual(['Bike, easy']);
  });
  it('adds to a new section, renames, and removes an empty section', () => {
    const r = edited(d, { name: 'Legs', notes: 'New note', changes: [{ action: 'add', section: 'Finisher', exercise: 'Bike, easy', seconds: 600 }, { action: 'remove', row: 1 }, { action: 'remove', row: 2 }] });
    expect(r.doc.sections.map((s) => s.name)).toEqual(['Strength', 'Finisher']);
    expect(r.marks).toMatchObject({ name: true, notes: true });
    expect(r.doc.id).toBe(d.id);
  });
  it('refuses a row that is not there, an unknown exercise, and an empty workout', () => {
    expect(edit(d, { changes: [{ action: 'change', row: 9, sets: 2 }] })).toMatchObject({ ok: false, problems: ['change 1: there is no row 9; the draft has rows 1 to 5'] });
    expect(edit(d, { changes: [{ action: 'replace', row: 1, exercise: 'Nordic curl' }] })).toMatchObject({ ok: false, missing: ['Nordic curl'] });
    expect(edit(d, { changes: [1, 2, 3, 4, 5].map((row) => ({ action: 'remove', row })) })).toMatchObject({ ok: false, problems: ['a workout needs at least one exercise'] });
  });
  it('keeps the rounds of a superset even', () => {
    const s = doc([{ exercise: 'Leg press', superset: 'A', sets: 3, reps: 8 }, { exercise: 'Glute bridge', superset: 'A', sets: 3, reps: 12 }]);
    expect(lines(edited(s, { changes: [{ action: 'change', row: 1, sets: 4 }] }).doc)).toEqual(['Leg press: 4 × 8', 'Glute bridge: 4 × 12']);
  });
});

describe('the coach’s own edits on the card', () => {
  const d = doc([{ exercise: 'Step-up', sets: 3, reps: '8-10', weight: '8 kg', rest_s: 60 }, { exercise: 'Bike, easy', seconds: 300 }]);
  const [a, b] = draftRows(d).map((p) => p.ex.id) as [string, string];
  const steps = (x: WorkoutDoc, i = 0) => Object.fromEntries(draftSteps(x, draftRows(x)[i]!.ex.id, 'kg').map((s) => [s.field, s.text]));
  it('shows the steppers the exercise uses', () => {
    expect(steps(d)).toEqual({ sets: '3', reps: '8–10', weight: '8 kg', rest: '60 s' });
    expect(Object.keys(steps(d, 1))).toEqual(['sets', 'time', 'rest']);
  });
  it('steps and types, never past the app’s limits', () => {
    const step = (f: Parameters<typeof stepDraft>[2], dir: 1 | -1, from = d, id = a) => stepDraft(from, id, f, dir, 'kg', ids());
    expect(steps(step('reps', 1)).reps).toBe('9–11');
    expect(steps(step('weight', 1)).weight).toBe('9 kg');
    expect(steps(step('rest', -1)).rest).toBe('45 s');
    expect(steps(step('sets', 1)).sets).toBe('4');
    expect(steps(step('time', 1, d, b), 1).time).toBe('6 min');
    const one = typeDraft(d, a, 'sets', 1, 'kg', ids());
    expect(steps(step('sets', -1, one)).sets).toBe('1');
    expect(steps(typeDraft(d, a, 'weight', 22.5, 'kg', ids())).weight).toBe('22.5 kg');
    expect(steps(typeDraft(d, a, 'sets', 99, 'kg', ids())).sets).toBe('20');
    expect(typeDraft(d, a, 'reps', Number.NaN, 'kg', ids())).toBe(d);
    expect(WorkoutDoc.safeParse(step('sets', 1)).success).toBe(true);
  });
  it('edits the note and removes an exercise, never the last one', () => {
    expect(draftRows(noteDraft(d, a, 'Hi'))[0]!.ex.note).toBe('Hi');
    expect(draftRows(noteDraft(d, a, '  '))[0]!.ex.note).toBeNull();
    const one = removeFromDraft(d, a);
    expect(draftRows(one)).toHaveLength(1);
    expect(removeFromDraft(one, b)).toBe(one);
  });
});

describe('days and people', () => {
  it('resolves days in code', () => {
    // 2027-01-05 is a Tuesday.
    expect(resolveDay('thursday', '2027-01-05')).toEqual({ ok: true, date: '2027-01-07' });
    expect(resolveDay('tuesday', '2027-01-05')).toEqual({ ok: true, date: '2027-01-05' });
    expect(resolveDay('tomorrow', '2027-01-05')).toEqual({ ok: true, date: '2027-01-06' });
    expect(resolveDay('any_day', '2027-01-05')).toEqual({ ok: true, date: null });
    expect(resolveDay('2027-01-04', '2027-01-05').ok).toBe(false);
    expect(resolveDay('2027-02-30', '2027-01-05').ok).toBe(false);
  });
  it('draws the week, past days marked, never before this week', () => {
    const w = draftWeek('2027-01-05', -2);
    expect(w.map((x) => `${x.weekday} ${x.day}${x.past ? ' past' : ''}`)).toEqual(['Mon 4 past', 'Tue 5', 'Wed 6', 'Thu 7', 'Fri 8', 'Sat 9', 'Sun 10']);
    expect(draftWeek('2027-01-05', 1)[0]!.date).toBe('2027-01-11');
    expect(draftDayName('2027-01-07')).toBe('Thursday 7 January');
  });
  it('finds clients by name and asks when two share a first name', () => {
    const all = [{ id: 'id-1', name: 'Jordan Park' }, { id: 'id-2', name: 'Jordan Ellis' }, { id: 'id-3', name: 'Sam Lee' }];
    expect(clientsNamed('jordan', all).map((c) => c.id)).toEqual(['id-1', 'id-2']);
    expect(clientsNamed('Jordan Park', all).map((c) => c.id)).toEqual(['id-1']);
    expect(clientsNamed('Jordy', all)).toEqual([]);
    expect(sameFirstName(all[0]!, all, 'a plan for Jordan').map((c) => c.id)).toEqual(['id-2']);
    expect(sameFirstName(all[0]!, all, 'a plan for jordan park')).toEqual([]);
    expect(sameFirstName(all[2]!, all, 'a plan for Sam')).toEqual([]);
  });
  it('knows when the coach wants a workout, from the coach’s words', () => {
    for (const q of ['Build a lower body workout for Jordan', 'write me a 30 min session for Sam', 'Turn my notes into a workout', 'Make Alex a leg day', 'plan a workout',
      'Assign a workout to Alex and Sam, any day: push-up 3x12', 'Give Sam the leg session on Friday', 'Set Alex a push day', 'Set up a full body routine for Jordan', 'Plan Jordan’s training for Thursday',
      'Create some exercises for Sam’s shoulders', 'Assign Jordan squats 3x10 at 40 kg', 'Can you put together a circuit for Alex?', 'Schedule a workout for Sam tomorrow',
    ]) expect(wantsWorkout(q), q).toBe(true);
    for (const q of ['Who needs me today?', 'How do I add an exercise?', 'Did Jordan do the workout?', 'Where are my workouts?', 'Draft a message about the workout', 'How do I build a workout?',
      'Give me a summary of Sam’s workouts', 'Summarise the workouts I set', 'Set my units to kg', 'Which workout did I give Sam?', 'Give Sam’s week a look',
    ]) expect(wantsWorkout(q), q).toBe(false);
  });
});
