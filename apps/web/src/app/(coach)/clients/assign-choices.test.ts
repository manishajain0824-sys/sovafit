import { describe, expect, it } from 'vitest';
import { assignChoices } from './assign-choices';

describe('assignChoices', () => {
  it('offers a program first, then a single workout, each opening its pop-up on Training', () => {
    expect(assignChoices('c1')).toEqual([
      { kind: 'program', label: 'Program', hint: 'Several weeks of workouts at once', href: '/clients/c1/training?add=program' },
      { kind: 'workout', label: 'Workout', hint: 'One workout on a day you pick', href: '/clients/c1/training?add=workout' },
    ]);
  });
});
