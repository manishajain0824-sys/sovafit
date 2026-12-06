import { describe, expect, it } from 'vitest';
import { filterPicker, noMatchLine, planExerciseNames, searchWords, workoutMatches, workoutSearchVisible } from './workout-picker-search';

describe('workoutSearchVisible', () => {
  it('shows the field whenever there is any workout', () => {
    expect(workoutSearchVisible(0)).toBe(false);
    expect(workoutSearchVisible(1)).toBe(true);
    expect(workoutSearchVisible(9)).toBe(true);
  });
});

describe('searchWords', () => {
  it('splits, lower-cases and drops accents and punctuation', () => {
    expect(searchWords('  Parv -  LOWER ')).toEqual(['parv', 'lower']);
    expect(searchWords('Crème')).toEqual(['creme']);
    expect(searchWords('   ')).toEqual([]);
  });
});

describe('workoutMatches', () => {
  it('matches everything on a blank query', () => {
    expect(workoutMatches('', 'Anything')).toBe(true);
    expect(workoutMatches('  ', 'Anything')).toBe(true);
  });

  it('matches the name in any word order', () => {
    expect(workoutMatches('lower parv', 'Parv - Lower')).toBe(true);
    expect(workoutMatches('lower parv', 'Lower - Parv')).toBe(true);
    expect(workoutMatches('parv upper', 'Parv - Lower')).toBe(false);
  });

  it('ignores case and accents both ways', () => {
    expect(workoutMatches('jose', 'José Full Body')).toBe(true);
    expect(workoutMatches('JOSÉ', 'jose full body')).toBe(true);
  });

  it('finds a workout by an exercise inside it', () => {
    expect(workoutMatches('squat', 'Leg day', ['Leg Press', 'Back Squat'])).toBe(true);
    expect(workoutMatches('squat', 'Push day', ['Bench Press'])).toBe(false);
  });

  it('lets words come from the name and the exercises together', () => {
    expect(workoutMatches('lower squat', 'Parv - Lower', ['Goblet Squat'])).toBe(true);
    expect(workoutMatches('upper squat', 'Parv - Lower', ['Goblet Squat'])).toBe(false);
  });

  it('matches the start of a word, not the middle (short words)', () => {
    expect(workoutMatches('up', 'Upper A')).toBe(true);
    expect(workoutMatches('per', 'Upper A')).toBe(false);
  });

  it('finds a plural as its singular', () => {
    expect(workoutMatches('squats', 'Legs', ['Squat'])).toBe(true);
    expect(workoutMatches('press', 'Push', ['Bench Press'])).toBe(true);
  });

  it('finds hyphenated exercises however the words are typed', () => {
    expect(workoutMatches('push ups', 'Chest', ['Push-Up'])).toBe(true);
    expect(workoutMatches('pull-ups', 'Back', ['Pull-Up'])).toBe(true);
    expect(workoutMatches('sit ups', 'Core', ['Sit-up'])).toBe(true);
    expect(workoutMatches('push ups', 'Chest', ['Pushup'])).toBe(true);
    expect(workoutMatches('sit ups', 'Core', ['Situp'])).toBe(true);
    expect(workoutMatches('pull ups', 'Back', ['Pullups'])).toBe(true);
    expect(workoutMatches('push ups', 'Chest', ['Bench Press'])).toBe(false);
  });

  it('finds endings and plurals through the shared stemmer', () => {
    expect(workoutMatches('bench presses', 'Push', ['Bench Press'])).toBe(true);
    expect(workoutMatches('flies', 'Chest', ['Cable Fly'])).toBe(true);
    expect(workoutMatches('squatting', 'Legs', ['Back Squat'])).toBe(true);
  });

  it('matches numbers only as whole numbers', () => {
    expect(workoutMatches('1', 'Day 10')).toBe(false);
    expect(workoutMatches('1', 'Day 1')).toBe(true);
    expect(workoutMatches('10', 'Day 10')).toBe(true);
    expect(workoutMatches('day 1', 'Day 10')).toBe(false);
  });

  it('treats a punctuation-only query as empty', () => {
    expect(searchWords(' - , . ')).toEqual([]);
    expect(workoutMatches(' - , ', 'Anything')).toBe(true);
  });

  it('finds a hyphenated name written as one word', () => {
    expect(workoutMatches('pushup', 'Chest', ['Push-Up'])).toBe(true);
    expect(workoutMatches('pullups', 'Back', ['Pull-Up'])).toBe(true);
  });
});

describe('planExerciseNames', () => {
  it('lists every block’s exercises', () => {
    expect(planExerciseNames({ blocks: [{ exercises: [{ exerciseName: 'A' }, { exerciseName: 'B' }] }, { exercises: [{ exerciseName: 'C' }] }] })).toEqual([
      'A',
      'B',
      'C',
    ]);
  });
});

describe('filterPicker', () => {
  const coach = [
    { name: 'Parv - Lower', ex: ['Back Squat', 'RDL'] },
    { name: 'Parv - Upper', ex: ['Bench Press'] },
  ];
  const repeat = [
    { name: 'Lower - Parv', ex: ['Goblet Squat'] },
    { name: 'Run', ex: [] as string[] },
  ];
  const of = (r: { name: string; ex: string[] }) => ({ name: r.name, exercises: r.ex });

  it('filters both groups, keeping their order', () => {
    const out = filterPicker({ coach, repeat }, 'squat', of, of);
    expect(out.coach.map((c) => c.name)).toEqual(['Parv - Lower']);
    expect(out.repeat.map((r) => r.name)).toEqual(['Lower - Parv']);
  });

  it('can empty one group and not the other', () => {
    const out = filterPicker({ coach, repeat }, 'run', of, of);
    expect(out.coach).toEqual([]);
    expect(out.repeat.map((r) => r.name)).toEqual(['Run']);
  });

  it('keeps everything on a blank query', () => {
    const out = filterPicker({ coach, repeat }, '', of, of);
    expect(out.coach).toHaveLength(2);
    expect(out.repeat).toHaveLength(2);
  });
});

describe('noMatchLine', () => {
  it('quotes the trimmed query', () => {
    expect(noMatchLine('  deadlift ')).toBe('No workouts match ‘deadlift’');
  });
});
