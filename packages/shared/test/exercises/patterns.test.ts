import { describe, expect, it } from 'vitest';
import { jointLoads, movementPattern } from '../../src/exercises/patterns';
import { COMMON_EXERCISES } from '../../src/exercises/popular';
import { LIBRARY } from './fixtures/library';

// name | pattern | joint loads (muscles come from the library). For the coach's spot-check: one line per exercise.
const GOLDEN = `
Barbell Bench Press - Medium Grip|horizontal_push|
Barbell Squat|squat|knee_flexion,lumbar_axial,ankle
Barbell Deadlift|hinge|lumbar_axial
Standing Military Press|vertical_push|lumbar_axial,shoulder_overhead
Bent Over Barbell Row|horizontal_pull|lumbar_axial
Pullups|vertical_pull|shoulder_overhead
Wide-Grip Lat Pulldown|vertical_pull|shoulder_overhead
Dumbbell Bench Press|horizontal_push|
Incline Dumbbell Press|horizontal_push|
Romanian Deadlift|hinge|lumbar_axial
Leg Press|squat|knee_flexion,ankle
Dumbbell Bicep Curl|isolation|elbow
Barbell Curl|isolation|elbow
Triceps Pushdown|isolation|elbow
Dips - Triceps Version|horizontal_push|shoulder_end_range,elbow
Dips - Chest Version|horizontal_push|shoulder_end_range,elbow
Seated Cable Rows|horizontal_pull|
One-Arm Dumbbell Row|horizontal_pull|
Side Lateral Raise|isolation|
Dumbbell Shoulder Press|vertical_push|shoulder_overhead
Barbell Hip Thrust|hinge|
Leg Extensions|isolation|knee_flexion
Lying Leg Curls|isolation|knee_flexion
Seated Leg Curl|isolation|knee_flexion
Standing Calf Raises|isolation|ankle
Hammer Curls|isolation|elbow
Chin-Up|vertical_pull|shoulder_overhead
Pushups|horizontal_push|wrist
Plank|core|
Face Pull|horizontal_pull|
Dumbbell Lunges|lunge|knee_flexion,ankle
Barbell Lunge|lunge|knee_flexion,lumbar_axial,ankle
Goblet Squat|squat|knee_flexion,ankle
Front Barbell Squat|squat|knee_flexion,lumbar_axial,wrist,ankle
Barbell Incline Bench Press - Medium Grip|horizontal_push|
Dumbbell Flyes|isolation|shoulder_end_range
Cable Crossover|isolation|
EZ-Bar Curl|isolation|elbow
Preacher Curl|isolation|elbow
Triceps Pushdown - Rope Attachment|isolation|elbow
EZ-Bar Skullcrusher|isolation|elbow
Barbell Shrug|isolation|neck
Dumbbell Shrug|isolation|neck
Hanging Leg Raise|core|lumbar_flexion
Crunches|core|lumbar_flexion
Cable Crunch|core|lumbar_flexion
Trap Bar Deadlift|hinge|lumbar_axial
Sumo Deadlift|hinge|lumbar_axial
Hack Squat|squat|knee_flexion,lumbar_axial,ankle
Close-Grip Barbell Bench Press|horizontal_push|elbow
Butterfly|isolation|shoulder_end_range
Standing Biceps Cable Curl|isolation|elbow
Dumbbell Romanian Deadlift|hinge|lumbar_axial
Tricep Dumbbell Kickback|isolation|elbow
Upright Barbell Row|vertical_pull|shoulder_end_range
Farmer's Walk|carry|lumbar_axial
`.trim().split('\n').map((l) => l.split('|') as [string, string, string]);

const BY_NAME = new Map(LIBRARY.map((r) => [r.name, r]));

describe('movement pattern and joint loads', () => {
  it('has a golden line for every common exercise, all real library names', () => {
    expect(GOLDEN.map((g) => g[0])).toEqual([...COMMON_EXERCISES]);
    for (const [name] of GOLDEN) expect(BY_NAME.has(name), name).toBe(true);
  });

  it.each(GOLDEN)('%s', (name, pattern, loads) => {
    const input = { name, primaryMuscles: BY_NAME.get(name)!.primaryMuscles };
    expect(movementPattern(input)).toBe(pattern);
    expect(jointLoads(input)!.join(',')).toBe(loads);
  });

  it('reads muscle words and names whatever their case or spacing', () => {
    expect(movementPattern({ name: '  BARBELL   SQUAT ' })).toBe('squat');
    expect(jointLoads({ name: ' Leg   Press ' })).toEqual(['knee_flexion', 'ankle']);
    expect(movementPattern({ name: 'Svend Press', primaryMuscles: [' Chest '] })).toBe('horizontal_push');
    expect(jointLoads({ name: 'Zottman Curl', primaryMuscles: ['Biceps'] })).toEqual(['elbow']);
  });

  it('says unknown, not "no load", when there is no pattern', () => {
    expect(jointLoads({ name: 'Something New' })).toBeNull();
    expect(jointLoads({ name: 'Hamstring Stretch' })).toBeNull();
  });

  it('gives no pattern to stretches and cardio, and falls back on muscles', () => {
    expect(movementPattern({ name: 'Hamstring Stretch', primaryMuscles: ['hamstrings'] })).toBeNull();
    expect(movementPattern({ name: 'Rowing, Stationary', category: 'cardio' })).toBeNull();
    expect(movementPattern({ name: 'Svend Press', primaryMuscles: ['chest'] })).toBe('horizontal_push');
    expect(movementPattern({ name: 'Something New', mechanic: 'isolation' })).toBe('isolation');
    expect(movementPattern({ name: 'Something New' })).toBeNull();
  });
});
