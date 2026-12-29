import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { WorkoutBlockDoc, WorkoutDoc, WorkoutExerciseDoc, WorkoutSetDoc } from '@caltracker/shared';
import { toKg } from '@caltracker/shared';
import type { ExerciseDetail } from './exercise-detail';
import {
  coachFirstName,
  doneLast,
  keepTailTogether,
  swapCalendarDays,
  firstSelectedDay,
  lastTimeLine,
  cardEyebrow,
  eyebrowOnPhoto,
  lastTimeText,
  planRowLabel,
  muscleTags,
  planLineParts,
  weightUnitNote,
  planLineSpoken,
  planMeta,
  supersetPlanInfo,
  exerciseRest,
  usualRest,
  planTotals,
  previewSubtitle,
  previewMetaLine,
  compactPlanExtras,
  shortLastLine,
  programDayOf,
  selectedHeading,
  weekStrip,
  weekTitle,
  previewGroup,
} from './workouts-plan';

let n = 0;
const uid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

const set = (over: Partial<WorkoutSetDoc> = {}): WorkoutSetDoc => ({
  id: uid(),
  setType: 'normal',
  targetRepsMin: 6,
  targetRepsMax: 8,
  targetWeightKg: 84,
  targetDurationS: null,
  targetDistanceM: null,
  toFailure: false,
  restSeconds: 90,
  note: null,
  ...over,
});

const ex = (sets: WorkoutSetDoc[], over: Partial<WorkoutExerciseDoc> = {}): WorkoutExerciseDoc => ({
  id: uid(),
  exerciseId: uid(),
  exerciseName: 'Back Squat',
  trackingType: 'weight_reps',
  note: null,
  sets,
  substitutes: [],
  ...over,
});

const block = (kind: WorkoutBlockDoc['kind'], exercises: WorkoutExerciseDoc[]): WorkoutBlockDoc => ({
  id: uid(),
  sectionId: null,
  kind,
  exercises,
});

const doc = (blocks: WorkoutBlockDoc[]): WorkoutDoc =>
  ({ id: uid(), name: 'Upper A', notes: null, sections: [], blocks });

describe('programDayOf', () => {
  it('counts weeks and days from the assignment start', () => {
    expect(programDayOf('2026-11-02', '2026-11-02')).toEqual({ week: 1, day: 1 });
    expect(programDayOf('2026-11-02', '2026-11-09')).toEqual({ week: 2, day: 1 });
    expect(programDayOf('2026-11-02', '2026-11-11')).toEqual({ week: 2, day: 3 });
  });

  it('is null without a program or before it starts', () => {
    expect(programDayOf(null, '2026-11-09')).toBeNull();
    expect(programDayOf('2026-11-02', null)).toBeNull();
    expect(programDayOf('2026-11-09', '2026-11-02')).toBeNull();
  });
});

describe('planTotals', () => {
  it('counts exercises and every set, drops and warm-ups too (the shared rule)', () => {
    const d = doc([block('straight', [ex([set({ setType: 'warmup' }), set(), set({ setType: 'drop', restSeconds: 0 })])]), block('straight', [ex([set()])])]);
    const t = planTotals(d);
    expect(t.exercises).toBe(2);
    expect(t.sets).toEqual({ min: 4, max: 4 });
  });

  it('counts a pick-one group as one exercise and its sets as a range', () => {
    const d = doc([block('choice', [ex([set(), set()]), ex([set(), set(), set(), set()])])]);
    expect(planTotals(d)).toMatchObject({ exercises: 1, sets: { min: 2, max: 4 } });
  });

  it('has no time estimate (build 13: the PO dropped it)', () => {
    expect(planTotals(doc([block('straight', [ex([set()])])]))).not.toHaveProperty('minutes');
  });
});

describe('planMeta', () => {
  it('words the card line and the coming-up line', () => {
    expect(planMeta({ exercises: 6, sets: { min: 18, max: 18 } }, true)).toBe('6 exercises · 18 sets');
    expect(planMeta({ exercises: 5, sets: { min: 18, max: 19 } }, true)).toBe('5 exercises · 18–19 sets');
    expect(planMeta({ exercises: 1, sets: { min: 1, max: 1 } }, false)).toBe('1 exercise');
  });
});

const detail = (id: string, primaryMuscles: string[]): ExerciseDetail => ({
  id,
  name: id,
  imagePaths: [],
  primaryMuscles,
  secondaryMuscles: [],
  equipment: null,
  instructions: [],
  videoUrl: null,
});

describe('muscleTags', () => {
  it('lists the chips of every exercise’s primary muscles once, in picker order', () => {
    const details = { a: detail('a', ['triceps']), b: detail('b', ['chest']), c: detail('c', ['biceps', 'lats']) };
    expect(muscleTags(['a', 'b', 'c', 'missing'], details)).toEqual(['Chest', 'Back', 'Arms']);
  });
});

describe('weekStrip', () => {
  const workouts = [
    { id: 'w1', scheduledOn: '2026-11-09' },
    { id: 'w2', scheduledOn: '2026-11-11' },
  ];

  it('marks today, workout days, done days and the selected day', () => {
    const days = weekStrip('2026-11-09', '2026-11-10', '2026-11-11', workouts, { w1: { kind: 'done', logId: 'l', durationS: 60 } });
    expect(days).toHaveLength(7);
    expect(days[0]).toMatchObject({ date: '2026-11-09', dow: 'Mon', num: 9, hasWorkout: true, done: true, isToday: false });
    expect(days[1]).toMatchObject({ isToday: true, hasWorkout: false, done: false });
    expect(days[2]).toMatchObject({ selected: true, hasWorkout: true, done: false });
    expect(days[0]?.label).toBe('Mon 9 Nov, workout, done');
    expect(days[1]?.label).toBe('Tue 10 Nov, rest day, today');
  });

  it('is done only when every workout that day is done', () => {
    const two = [...workouts, { id: 'w3', scheduledOn: '2026-11-09' }];
    const days = weekStrip('2026-11-09', '2026-11-10', null, two, { w1: { kind: 'done', logId: 'l', durationS: 60 } });
    expect(days[0]?.done).toBe(false);
  });
});

describe('firstSelectedDay', () => {
  it('picks today in this week, else the first workout day, else Monday', () => {
    expect(firstSelectedDay('2026-11-09', '2026-11-12', [])).toBe('2026-11-12');
    expect(firstSelectedDay('2026-11-16', '2026-11-12', [{ scheduledOn: '2026-11-18' }])).toBe('2026-11-18');
    expect(firstSelectedDay('2026-11-16', '2026-11-12', [])).toBe('2026-11-16');
  });
});

describe('weekTitle', () => {
  it('names this, last and next week, with the date range', () => {
    expect(weekTitle('2026-11-09', '2026-11-11')).toBe('This week · Nov 9–15');
    expect(weekTitle('2026-11-02', '2026-11-11')).toBe('Last week · Nov 2–8');
    expect(weekTitle('2026-11-30', '2026-11-25')).toBe('Next week · Nov 30 – Dec 6');
    expect(weekTitle('2026-12-14', '2026-11-11')).toBe('Dec 14–20');
  });
});

describe('selectedHeading', () => {
  it('says Today for today', () => {
    expect(selectedHeading('2026-11-09', '2026-11-09')).toBe('Today · Mon 9');
    expect(selectedHeading('2026-11-11', '2026-11-09')).toBe('Wed 11 Nov');
  });
});

describe('previewSubtitle', () => {
  it('joins date, program and week/day, skipping what is missing', () => {
    expect(previewSubtitle('2026-11-11', 'Strength Block', { week: 2, day: 2 })).toBe('Wed 11 Nov · Strength Block · Week 2 · Day 2');
    expect(previewSubtitle('2026-11-11', null, null)).toBe('Wed 11 Nov');
  });
});

describe('previewMetaLine', () => {
  it('puts the date and the totals on one line, the totals unbreakable', () => {
    const nb = (s: string) => s.replace(/ /g, '\u00A0');
    expect(previewMetaLine('2026-12-08', null, null, { exercises: 10, sets: { min: 24, max: 24 } })).toBe(`Tue 8 Dec · ${nb('10 exercises · 24 sets')}`);
    expect(previewMetaLine('2026-11-11', 'Strength Block', { week: 2, day: 2 }, { exercises: 1, sets: { min: 3, max: 3 } })).toBe(
      `Wed 11 Nov · Strength Block · Week 2 · Day 2 · ${nb('1 exercise · 3 sets')}`,
    );
  });
});

describe('compactPlanExtras', () => {
  it('turns the badges into lower-case words after the plan line, then the own rest', () => {
    expect(compactPlanExtras(['Each side'], null)).toEqual(['each side']);
    expect(compactPlanExtras(['Each side', 'Tempo 3-1-1-0'], 'Rest 1:30')).toEqual(['each side', 'tempo 3-1-1-0', 'rest 1:30']);
    expect(compactPlanExtras([], null)).toEqual([]);
  });
});

describe('shortLastLine', () => {
  it('shortens "Last time:" to "Last:"', () => {
    expect(shortLastLine('Last time: 10 reps')).toBe('Last: 10 reps');
    expect(shortLastLine(null)).toBeNull();
  });
});

describe('planLineParts', () => {
  it('shows warm-ups, then the shared working target, then drops', () => {
    const e = ex([
      set({ setType: 'warmup', targetWeightKg: 20, targetRepsMin: 10, targetRepsMax: 10 }),
      set({ targetWeightKg: 60, targetRepsMin: 8, targetRepsMax: 8 }),
      set({ targetWeightKg: 60, targetRepsMin: 8, targetRepsMax: 8 }),
      set({ targetWeightKg: 60, targetRepsMin: 8, targetRepsMax: 8 }),
      set({ setType: 'drop', targetWeightKg: 25, toFailure: true, targetRepsMin: null, targetRepsMax: null }),
    ]);
    const parts = planLineParts(e, 'kg');
    expect(parts).toEqual([
      { kind: 'warmup', text: '20 kg × 10' },
      { kind: 'work', text: 'then 3 × 8 at 60 kg' },
      { kind: 'drop', text: '25 kg to failure' },
    ]);
    expect(planLineSpoken(parts)).toBe('warm-up 20 kg × 10, then 3 × 8 at 60 kg, drop 25 kg to failure');
  });

  it('lists each working set when they differ', () => {
    const e = ex([set({ targetWeightKg: 80 }), set({ targetWeightKg: 84 })]);
    expect(planLineParts(e, 'kg')).toEqual([{ kind: 'work', text: '80 kg × 6–8, 84 kg × 6–8' }]);
  });
});

describe('planLineParts groups repeated sets (head coach feedback, 8 Dec)', () => {
  const lb = (n: number) => toKg(n, 'lb');
  const fail = (w: number) => set({ targetWeightKg: lb(w), toFailure: true, targetRepsMin: null, targetRepsMax: null });

  it('reads "65 lb × 5, then 4 × 65 lb to failure", keeping the weight', () => {
    const e = ex([set({ targetWeightKg: lb(65), targetRepsMin: 5, targetRepsMax: 5 }), fail(65), fail(65), fail(65), fail(65)]);
    expect(planLineParts(e, 'lb')).toEqual([{ kind: 'work', text: '65 lb × 5, then 4 × 65 lb to failure' }]);
  });

  it('says a changed weight too: "32.5 lb × 8, then 2 × 40 lb to failure"', () => {
    const e = ex([set({ targetWeightKg: lb(32.5), targetRepsMin: 8, targetRepsMax: 8 }), fail(40), fail(40)]);
    expect(planLineParts(e, 'lb')).toEqual([{ kind: 'work', text: '32.5 lb × 8, then 2 × 40 lb to failure' }]);
  });

  it('groups a run of equal sets in the middle: "60 kg × 10, then 2 × 8 at 70 kg, 80 kg × 6"', () => {
    const e = ex([
      set({ targetWeightKg: 60, targetRepsMin: 10, targetRepsMax: 10 }),
      set({ targetWeightKg: 70, targetRepsMin: 8, targetRepsMax: 8 }),
      set({ targetWeightKg: 70, targetRepsMin: 8, targetRepsMax: 8 }),
      set({ targetWeightKg: 80, targetRepsMin: 6, targetRepsMax: 6 }),
    ]);
    expect(planLineParts(e, 'kg')).toEqual([{ kind: 'work', text: '60 kg × 10, then 2 × 8 at 70 kg, 80 kg × 6' }]);
  });
});

describe('planLineParts weight and time', () => {
  it('reads "3 × 30 s at 12 lb" when the sets share a weight and a time', () => {
    const s = () => set({ targetWeightKg: 5.443, targetDurationS: 30, targetRepsMin: null, targetRepsMax: null });
    expect(planLineParts({ ...ex([s(), s(), s()]), trackingType: 'weight_time' }, 'lb')).toEqual([{ kind: 'work', text: '3 × 30 s at 12 lb' }]);
  });

  it('keeps "90 lb to failure" with no × for a weighted set to failure', () => {
    const e = ex([
      set({ targetWeightKg: 31.751, targetRepsMin: 12, targetRepsMax: 12 }),
      set({ targetWeightKg: 40.823, toFailure: true, targetRepsMin: null, targetRepsMax: null }),
    ]);
    expect(planLineParts(e, 'lb')).toEqual([{ kind: 'work', text: '70 lb × 12, 90 lb to failure' }]);
  });
});

describe('"lb" on every set, "each" once beside the name (next build)', () => {
  it('is "each" for a dumbbell (weight_per_side) exercise, none otherwise', () => {
    expect(weightUnitNote({ trackingType: 'weight_reps', exerciseName: 'Dumbbell Bench Press', weightPerSide: true })).toBe('each');
    expect(weightUnitNote({ trackingType: 'weight_reps', exerciseName: 'Bench Press', weightPerSide: false })).toBeNull();
    expect(weightUnitNote({ trackingType: 'reps', exerciseName: 'Push-Up', weightPerSide: true })).toBeNull();
    expect(weightUnitNote({ trackingType: 'time', exerciseName: 'Plank', weightPerSide: false })).toBeNull();
  });

  it('follows the shared rule: a goblet squat saved "each" before B5 reads plain, a dumbbell pair "each" (B5)', () => {
    expect(weightUnitNote({ trackingType: 'weight_reps', exerciseName: 'Goblet Squat', equipment: 'kettlebells', weightPerSide: true })).toBeNull();
    expect(weightUnitNote({ trackingType: 'weight_reps', exerciseName: 'Goblet Squat', weightPerSide: true })).toBeNull();
    expect(weightUnitNote({ trackingType: 'weight_reps', exerciseName: 'Dumbbell Bench Press', equipment: 'dumbbell', weightPerSide: false })).toBe('each');
  });

  it('reads a dumbbell superset row like the approved board: "35 lb × 12, 45 lb × 12, 60 lb to failure", drop "35 lb × 6"', () => {
    const lb = (n: number) => toKg(n, 'lb');
    const e = {
      ...ex([
        set({ targetWeightKg: lb(35), targetRepsMin: 12, targetRepsMax: 12 }),
        set({ targetWeightKg: lb(45), targetRepsMin: 12, targetRepsMax: 12 }),
        set({ targetWeightKg: lb(60), toFailure: true, targetRepsMin: null, targetRepsMax: null }),
        set({ setType: 'drop', targetWeightKg: lb(35), targetRepsMin: 6, targetRepsMax: 6 }),
      ]),
      weightPerSide: true,
    };
    expect(planLineParts(e, 'lb')).toEqual([
      { kind: 'work', text: '35 lb × 12, 45 lb × 12, 60 lb to failure' },
      { kind: 'drop', text: '35 lb × 6' },
    ]);
    const last = { [e.exerciseId]: { finishedAt: '2026-11-02T10:00:00Z', sets: [{ setType: 'normal' as const, actualReps: 12, actualWeightKg: lb(35), actualDurationS: null, actualDistanceM: null }] } };
    expect(lastTimeLine(e, last, 'lb')).toBe('Last time: 35 lb × 12');
  });

  it('rounds a plan in lb viewed in kg to the nearest 0.5 kg: 35 lb → 16 kg, 60 lb → 27 kg', () => {
    const lb = (n: number) => toKg(n, 'lb');
    const e = ex([set({ targetWeightKg: lb(35), targetRepsMin: 12, targetRepsMax: 12 }), set({ targetWeightKg: lb(60), toFailure: true, targetRepsMin: null, targetRepsMax: null })]);
    expect(planLineParts(e, 'kg')).toEqual([{ kind: 'work', text: '16 kg × 12, 27 kg to failure' }]);
  });

  it('reads "3 × 12 at 8 lb" for a shared target (Toe Touchers)', () => {
    const s = () => set({ targetWeightKg: toKg(8, 'lb'), targetRepsMin: 12, targetRepsMax: 12 });
    expect(planLineParts(ex([s(), s(), s()]), 'lb')).toEqual([{ kind: 'work', text: '3 × 12 at 8 lb' }]);
  });
});

describe('lastTimeLine', () => {
  const e = ex([set()]);
  it('shows the last result, and nothing with no history or when unknown', () => {
    const last = {
      [e.exerciseId]: {
        finishedAt: '2026-11-02T10:00:00Z',
        sets: [{ setType: 'normal' as const, actualReps: 8, actualWeightKg: 80, actualDurationS: null, actualDistanceM: null }],
      },
    };
    expect(lastTimeLine(e, last, 'kg')).toBe('Last time: 80 kg × 8');
    expect(lastTimeLine(e, {}, 'kg')).toBeNull();
    expect(lastTimeLine(e, null, 'kg')).toBeNull();
  });
});

describe('coachFirstName', () => {
  it('takes the first word', () => {
    expect(coachFirstName('  Luca  Moreno ')).toBe('Luca');
    expect(coachFirstName('')).toBeNull();
    expect(coachFirstName(null)).toBeNull();
  });
});

describe('supersetPlanInfo and exerciseRest', () => {
  it('counts rounds and says the rest after each round', () => {
    const a = ex([set(), set(), set({ setType: 'drop', restSeconds: 0 }), set()]);
    const b = ex([set({ restSeconds: 60 }), set({ restSeconds: 60 }), set({ restSeconds: 60 })]);
    expect(supersetPlanInfo([a, b])).toEqual({ heading: 'Superset · 3 rounds', rest: 'Back to back, then rest 1:00' });
    expect(exerciseRest(a)).toBe('Rest 1:30');
    expect(exerciseRest(ex([set({ restSeconds: 0 })]))).toBeNull();
  });
});

describe('usualRest (head coach review, 8 Dec: "Rest 1:30" under every row)', () => {
  it('is the rest most straight exercises share, said once for the page', () => {
    const r90 = () => block('straight', [ex([set(), set()])]);
    const r60 = block('straight', [ex([set({ restSeconds: 60 })])]);
    const ss = block('superset', [ex([set({ restSeconds: 120 })]), ex([set({ restSeconds: 120 })])]);
    expect(usualRest([r90(), r60, r90(), ss])).toBe('Rest 1:30');
  });

  it('is null with no straight exercise that rests', () => {
    expect(usualRest([block('straight', [ex([set({ restSeconds: 0 })])])])).toBeNull();
    expect(usualRest([])).toBeNull();
  });
});

describe('planRowLabel', () => {
  it('keeps the superset tag and the help line the row no longer shows', () => {
    expect(
      planRowLabel({ tag: 'A1', name: 'Bench Press', badges: ['Each side'], spokenLine: '3 × 8 at 60 kg', help: 'Do every set on each side', sub: null }),
    ).toBe('A1, Bench Press, Each side, 3 × 8 at 60 kg, Do every set on each side');
    expect(planRowLabel({ tag: null, name: 'Squat', badges: [], spokenLine: '3 × 5', help: null, sub: 'Rest 2:00' })).toBe('Squat, 3 × 5, Rest 2:00');
  });
});

describe('board WB3: "your pick"', () => {
  const blank = { targetRepsMin: null, targetRepsMax: null, targetWeightKg: null };
  it('an exercise the coach left open reads "3 sets · your pick"', () => {
    expect(planLineParts(ex([set(blank), set(blank), set(blank)]), 'lb')).toEqual([{ kind: 'work', text: '3 sets · your pick' }]);
  });
  it('reps with no weight read "weight your pick"', () => {
    const reps = { targetRepsMin: 12, targetRepsMax: 12, targetWeightKg: null };
    expect(planLineParts(ex([set(reps), set(reps)]), 'lb')[0].text).toMatch(/· weight your pick$/);
  });
});

describe('doneLast (Luis #55)', () => {
  const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
  it('puts finished workouts below the open ones, each group in its own order', () => {
    expect(doneLast(items, (i) => i.id === 'a' || i.id === 'c').map((i) => i.id)).toEqual(['b', 'd', 'a', 'c']);
  });
  it('leaves the order alone when nothing or everything is done', () => {
    expect(doneLast(items, () => false)).toEqual(items);
    expect(doneLast(items, () => true)).toEqual(items);
  });
});

describe('keepTailTogether (Luis #69)', () => {
  it('joins the last two words so a lone number never wraps on its own line', () => {
    expect(keepTailTogether('Ece - Leg Day 2')).toBe('Ece - Leg Day\u00a02');
  });
  it('leaves single words and empty names alone', () => {
    expect(keepTailTogether('Legs')).toBe('Legs');
    expect(keepTailTogether('')).toBe('');
  });
});

describe('swapCalendarDays (Luis #49)', () => {
  const dow = (d: string) => `dow-${d.slice(8)}`;
  const week = [
    { id: 'w1', name: 'Chest day', scheduledOn: '2026-12-11' },
    { id: 'w2', name: 'Leg day', scheduledOn: '2026-12-14' },
    { id: 'w3', name: 'Pull', scheduledOn: '2026-12-14' },
    { id: 'w4', name: 'Later', scheduledOn: '2026-12-30' },
  ];
  it('lists the 7 days from today, marking the day being swapped and rest days', () => {
    const days = swapCalendarDays('2026-12-11', week, 'w1', dow);
    expect(days).toHaveLength(7);
    expect(days[0]).toEqual({ date: '2026-12-11', label: 'Today', names: ['Chest day'], swapping: true });
    expect(days[1]).toEqual({ date: '2026-12-12', label: 'dow-12', names: [], swapping: false });
    expect(days[3].names).toEqual(['Leg day', 'Pull']);
    expect(days[3].swapping).toBe(false);
  });
  it('marks no day when nothing is being swapped', () => {
    expect(swapCalendarDays('2026-12-11', week, null, dow).some((d) => d.swapping)).toBe(false);
  });
});

describe('cardEyebrow', () => {
  it("reads \"Today's workout\" for today and the day for others, with the program week and day", () => {
    expect(cardEyebrow('2026-12-14', '2026-12-14', { week: 2, day: 1 })).toBe("Today's workout · Week 2 · Day 1");
    expect(cardEyebrow('2026-12-17', '2026-12-14', { week: 2, day: 3 })).toMatch(/^Thu 17 Dec · Week 2 · Day 3$/);
    expect(cardEyebrow('2026-12-14', '2026-12-14', null)).toBe("Today's workout");
  });
});

describe('eyebrowOnPhoto', () => {
  it('breaks after the first part, with no dot at the break, and is read as one sentence', () => {
    expect(eyebrowOnPhoto("Today's workout · Week 2 · Day 4")).toEqual({ shown: "Today's workout\nWeek 2 · Day 4", spoken: "Today's workout, Week 2, Day 4" });
    expect(eyebrowOnPhoto(cardEyebrow('2026-12-17', '2026-12-14', { week: 12, day: 3 }))).toEqual({ shown: 'Thu 17 Dec\nWeek 12 · Day 3', spoken: 'Thu 17 Dec, Week 12, Day 3' });
  });

  it('stays one line without a week and day', () => {
    expect(eyebrowOnPhoto("Today's workout")).toEqual({ shown: "Today's workout", spoken: "Today's workout" });
  });
});

describe('lastTimeText', () => {
  it('words the preview line: Last time, First time once history was read, nothing before', () => {
    expect(lastTimeText('Last time: 70 lb × 8', true)).toBe('Last time 70 lb × 8');
    expect(lastTimeText(null, true)).toBe('First time');
    expect(lastTimeText(null, false)).toBeNull();
  });
});

describe('Preview of a shared Any time workout (no day)', () => {
  it('never shows "undefined": no date, no leading dot', () => {
    for (const out of [previewSubtitle('', null, null), previewMetaLine('', null, null, planTotals({ blocks: [] }))]) {
      expect(String(out)).not.toMatch(/undefined|Invalid/);
      expect(String(out)).not.toMatch(/^\s*·/);
    }
  });
});

describe('previewGroup (the preview\'s group of rows)', () => {
  const block = (kind: 'straight' | 'superset' | 'choice', amrap?: boolean) => ({ kind, ...(amrap ? { amrap: { seconds: 1200, name: 'Cindy' } } : {}) });
  it('an AMRAP is one group under its time, whatever its kind', () => {
    expect(previewGroup(block('superset', true))).toEqual({ kind: 'amrap', heading: 'AMRAP · 20 min' });
    expect(previewGroup(block('straight', true))).toEqual({ kind: 'amrap', heading: 'AMRAP · 20 min' });
  });
  it('other blocks are drawn as before', () => {
    for (const kind of ['straight', 'superset', 'choice'] as const) expect(previewGroup(block(kind))).toEqual({ kind, heading: null });
  });
  it('the preview draws the group with no rest and no last time', () => {
    const screen = readFileSync(new URL('../app/(app)/plan/[id].tsx', import.meta.url), 'utf8');
    expect(screen).toContain('const group = previewGroup(block);');
    expect(screen).toContain("last={group.kind === 'amrap' ? null : last}");
  });
});
