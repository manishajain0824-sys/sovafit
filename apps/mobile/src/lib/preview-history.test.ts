import { describe, expect, it } from 'vitest';
import { sampleLog } from './log-fixtures';
import { buildPreviewHistory, HISTORY_SESSIONS, linePoints, NO_LOAD_NOTE } from './preview-history';

const EX = '00000000-0000-4000-8000-000000000004';
const ex = [{ exerciseId: EX, name: 'Bench press' }];
const session = (day: number, kg: number) => {
  const log = sampleLog({ status: 'completed', finishedAt: `2026-11-${String(day).padStart(2, '0')}T09:00:00.000Z` });
  log.blocks[0].exercises[0].sets[0].actualWeightKg = kg;
  return { finishedAt: log.finishedAt!, doc: log };
};

describe('buildPreviewHistory with AMRAP sessions', () => {
  const amrap = (day: number, rounds: number, reps: number) => {
    const s = session(day, 0);
    const block = s.doc.blocks[0];
    block.amrap = { seconds: 1200, name: null, rounds, state: null };
    block.exercises[0].sets[0].actualReps = reps;
    block.exercises[0].sets[0].actualWeightKg = null;
    return s;
  };

  it('shows the latest rounds and reps, never a "best set" of all the reps, and asks for no second session', () => {
    const [line] = buildPreviewHistory([amrap(9, 14, 70), amrap(8, 13, 65)], ex, 'kg', 'UTC').lines;
    expect(line.topText).toBe('14 rounds · 70 reps');
    expect(line.sets).toEqual([null, null]);
    expect(line).toMatchObject({ needsMore: false, amrap: true });
  });

  it('an exercise also done in normal sets keeps its top set', () => {
    const [line] = buildPreviewHistory([amrap(9, 14, 70), session(8, 60)], ex, 'kg', 'UTC').lines;
    expect(line.topText).toBe('Top set 60 kg');
    expect(line.amrap).toBeUndefined();
  });

  it('without AMRAP a line is as before', () => {
    const [line] = buildPreviewHistory([session(9, 60)], ex, 'kg', 'UTC').lines;
    expect(Object.keys(line)).toEqual(['exerciseId', 'name', 'sets', 'topText', 'needsMore']);
  });
});

describe('buildPreviewHistory', () => {
  it('is empty with no session of these exercises', () => {
    const h = buildPreviewHistory([], ex, 'kg', 'UTC');
    expect(h.empty).toBe(true);
    expect(h.bars).toEqual([]);
  });

  it('draws the last six sessions oldest first, with one top-set line per exercise', () => {
    const sessions = [9, 8, 7, 6, 5, 4, 3].map((d) => session(d, 50 + d)); // newest first
    const h = buildPreviewHistory(sessions, ex, 'kg', 'UTC');
    expect(h.bars).toHaveLength(HISTORY_SESSIONS);
    expect(h.bars.map((b) => b.date)).toEqual(['2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08', '2026-11-09']);
    expect(h.lines[0].sets.map((t) => t?.weightKg)).toEqual([54, 55, 56, 57, 58, 59]);
    expect(h.lines[0].topText).toBe('Top set 59 kg');
    expect(h.lines[0].needsMore).toBe(false);
  });

  it('needs two sessions before a line', () => {
    const h = buildPreviewHistory([session(9, 60)], ex, 'kg', 'UTC');
    expect(h.lines[0].needsMore).toBe(true);
    expect(h.lines[0].topText).toBe('Top set 60 kg');
  });

  it('ignores sessions that did none of these exercises', () => {
    const other = [{ exerciseId: '00000000-0000-4000-8000-0000000000ff', name: 'Squat' }];
    expect(buildPreviewHistory([session(9, 60)], other, 'kg', 'UTC').empty).toBe(true);
  });

  describe('bodyweight and cardio exercises (no weight)', () => {
    const ID = '00000000-0000-4000-8000-0000000000a1';
    const with1 = (day: number, trackingType: string, set: Record<string, number | null>) => {
      const log = sampleLog({ status: 'completed', finishedAt: `2026-11-${String(day).padStart(2, '0')}T09:00:00.000Z` });
      const e = log.blocks[0].exercises[0];
      e.exerciseId = ID;
      e.trackingType = trackingType as typeof e.trackingType;
      Object.assign(e.sets[0], { actualWeightKg: null, actualReps: null, actualDurationS: null, actualDistanceM: null, ...set });
      return { finishedAt: log.finishedAt!, doc: log };
    };
    const one = [{ exerciseId: ID, name: 'Bodyweight Squat' }];

    it('a bodyweight exercise with no weight gets a line from its best reps, not "Needs 2 sessions"', () => {
      const h = buildPreviewHistory([with1(9, 'weight_reps', { actualReps: 12 }), with1(8, 'weight_reps', { actualReps: 8 })], one, 'kg', 'UTC');
      expect(h.lines[0].sets.map((t) => t?.value)).toEqual([8, 12]);
      expect(h.lines[0].topText).toBe('Best set 12 reps');
      expect(h.lines[0].needsMore).toBe(false);
    });

    it('takes the most reps of the session as the best', () => {
      const log = with1(9, 'reps', { actualReps: 10 });
      log.doc.blocks[0].exercises[0].sets.push({ ...log.doc.blocks[0].exercises[0].sets[0], id: '00000000-0000-4000-8000-0000000000b2', actualReps: 15 });
      expect(buildPreviewHistory([log], one, 'kg', 'UTC').lines[0].topText).toBe('Best set 15 reps');
    });

    it('a cardio exercise reads its longest distance, else its longest time', () => {
      const km = buildPreviewHistory([with1(9, 'cardio', { actualDistanceM: 5000, actualDurationS: 1800 }), with1(8, 'cardio', { actualDistanceM: 3000, actualDurationS: 1500 })], [{ exerciseId: ID, name: 'Treadmill' }], 'kg', 'UTC');
      expect(km.lines[0].sets.map((t) => t?.value)).toEqual([3000, 5000]);
      expect(km.lines[0].topText).toContain('Best');
      expect(km.lines[0].needsMore).toBe(false);
      const mins = buildPreviewHistory([with1(9, 'time', { actualDurationS: 60 }), with1(8, 'time', { actualDurationS: 45 })], [{ exerciseId: ID, name: 'Plank' }], 'kg', 'UTC');
      expect(mins.lines[0].sets.map((t) => t?.value)).toEqual([45, 60]);
      expect(mins.lines[0].topText).toBe('Best 1:00');
    });

    it('still needs two sessions when only one was done', () => {
      const h = buildPreviewHistory([with1(9, 'weight_reps', { actualReps: 12 })], one, 'kg', 'UTC');
      expect(h.lines[0].needsMore).toBe(true);
      expect(h.lines[0].topText).toBe('Best set 12 reps');
    });

    it('hides the load bars when nothing in this workout is lifted, and keeps them when something is', () => {
      expect(buildPreviewHistory([with1(9, 'weight_reps', { actualReps: 12 })], one, 'kg', 'UTC').noLoad).toBe(true);
      expect(buildPreviewHistory([session(9, 60)], ex, 'kg', 'UTC').noLoad).toBe(false);
    });

    it('weighted exercises keep the heaviest set even when other sets have more reps', () => {
      const h = buildPreviewHistory([session(9, 60)], ex, 'kg', 'UTC');
      expect(h.lines[0].topText).toBe('Top set 60 kg');
    });

    it('needs two sessions of the latest kind: weighted then reps-only is one session of reps', () => {
      const weighted = with1(8, 'weight_reps', { actualWeightKg: 40, actualReps: 8 });
      const h = buildPreviewHistory([with1(9, 'weight_reps', { actualReps: 12 }), weighted], one, 'kg', 'UTC');
      expect(h.lines[0].sets.map((t) => t?.kind)).toEqual(['weight', 'reps']);
      expect(linePoints(h.lines[0].sets)).toEqual([{ i: 1, value: 12 }]);
      expect(h.lines[0].needsMore).toBe(true);
      expect(h.lines[0].topText).toBe('Best set 12 reps');
    });

    it('a workout with a lifted exercise and a bodyweight one keeps its bars', () => {
      const log = sampleLog({ status: 'completed', finishedAt: '2026-11-09T09:00:00.000Z' });
      const bw = structuredClone(log.blocks[0].exercises[0]);
      bw.id = '00000000-0000-4000-8000-0000000000c3';
      bw.exerciseId = ID;
      bw.sets[0].id = '00000000-0000-4000-8000-0000000000c5';
      Object.assign(bw.sets[0], { actualWeightKg: null, actualReps: 12 });
      log.blocks[0].exercises.push(bw);
      const h = buildPreviewHistory([{ finishedAt: log.finishedAt!, doc: log }], [...ex, ...one], 'kg', 'UTC');
      expect(h.noLoad).toBe(false);
      expect(h.bars[0].volumeKg).toBeGreaterThan(0);
    });

    it('a flat line (same best every session) still draws: two points, equal values', () => {
      const h = buildPreviewHistory([with1(9, 'weight_reps', { actualReps: 10 }), with1(8, 'weight_reps', { actualReps: 10 })], one, 'kg', 'UTC');
      expect(linePoints(h.lines[0].sets)).toEqual([{ i: 0, value: 10 }, { i: 1, value: 10 }]);
      expect(h.lines[0].needsMore).toBe(false);
    });

    it('says why there are no load bars when nothing is lifted', () => {
      expect(NO_LOAD_NOTE).toBe('No weight lifted in this workout, so there is no total load.');
      expect(buildPreviewHistory([with1(9, 'cardio', { actualDurationS: 600 })], one, 'kg', 'UTC').noLoad).toBe(true);
    });
  });
});

describe('a set done on another exercise before a swap', () => {
  it('is never the top set, but stays in the load; without a mark it counts as before', () => {
    const s = session(9, 100);
    const e = s.doc.blocks[0].exercises[0];
    const first = { ...e.sets[0], completedAt: '2026-11-09T08:30:00.000Z' };
    e.sets = [first, { ...first, id: '00000000-0000-4000-8000-0000000000d1', actualWeightKg: 60, completedAt: '2026-11-09T08:40:00.000Z' }];
    const from = '00000000-0000-4000-8000-0000000000d2';
    const before = buildPreviewHistory([s], ex, 'kg', 'UTC');
    expect(before.lines[0].topText).toBe('Top set 100 kg');
    e.swappedFrom = { exerciseId: from, exerciseName: 'Squat', trackingType: 'weight_reps', swappedFromExerciseId: null, substituteId: null, substituteOptions: [], sets: [], done: [{ setId: first.id, exerciseId: from, completedAt: first.completedAt }] };
    const after = buildPreviewHistory([s], ex, 'kg', 'UTC');
    expect(after.lines[0].topText).toBe('Top set 60 kg');
    expect(after.bars).toEqual(before.bars);
  });
});

describe('an assisted exercise (the weight is help): the top set is the least help, as in Last time', () => {
  type S = { kg: number | null; reps?: number; type?: 'normal' | 'drop' | 'warmup' };
  const pull = [{ exerciseId: EX, name: 'Assisted Pull-Up' }];
  const day = (d: number, name: string, sets: S[]) => {
    const s = session(d, 0);
    const e = s.doc.blocks[0].exercises[0];
    e.exerciseName = name;
    e.sets = sets.map((x, i) => ({ ...e.sets[0], id: `00000000-0000-4000-8000-0000000001${String(i).padStart(2, '0')}`, setType: x.type ?? 'normal', actualWeightKg: x.kg, actualReps: x.reps ?? 8, completedAt: '2026-11-09T08:30:00.000Z' }));
    return s;
  };
  const line = (...sessions: ReturnType<typeof day>[]) => buildPreviewHistory(sessions, pull, 'kg', 'UTC').lines[0];
  const A = 'Assisted Pull-Up';

  it('the least help of each session, and the word assist', () => {
    const l = line(day(9, A, [{ kg: 20 }, { kg: 15 }, { kg: 25 }]), day(8, A, [{ kg: 25 }, { kg: 30 }]));
    expect(l.topText).toBe('Top set 15 kg assist');
    expect(linePoints(l.sets).map((p) => p.value)).toEqual([25, 15]);
  });

  it('0 help beats any help; a set with no weight written never does', () => {
    expect(line(day(9, A, [{ kg: 10 }, { kg: 0 }])).topText).toBe('Top set 0 kg assist');
    expect(line(day(9, A, [{ kg: null, reps: 12 }, { kg: 10 }])).topText).toBe('Top set 10 kg assist');
    expect(line(day(9, A, [{ kg: null, reps: 12 }])).topText).toBe('Best set 12 reps');
  });

  it('a drop set can be the top set, a warm-up can’t', () => {
    expect(line(day(9, A, [{ kg: 5, type: 'warmup' }, { kg: 20 }, { kg: 10, type: 'drop' }])).topText).toBe('Top set 10 kg assist');
  });

  it('every other exercise keeps the heaviest', () => {
    expect(line(day(9, 'Bench press', [{ kg: 60 }, { kg: 50, type: 'drop' }, { kg: 0 }])).topText).toBe('Top set 60 kg');
  });
});
