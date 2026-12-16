import { describe, expect, it } from 'vitest';
import { balanceHints } from '../../src/workouts/balance';

describe('balance hints', () => {
  it('flags an uneven pair, not a close or tiny one', () => {
    expect(balanceHints(new Map([['horizontal_push', 8], ['vertical_push', 4], ['horizontal_pull', 6], ['squat', 3]]))).toEqual([
      { id: 'push_pull', labels: ['Push', 'Pull'], sets: [12, 6], uneven: true },
      { id: 'knee_hip', labels: ['Knee', 'Hip'], sets: [3, 0], uneven: false },
    ]);
    expect(balanceHints(new Map([['squat', 9], ['hinge', 6]]))[0]!.uneven).toBe(false);
    expect(balanceHints(new Map())).toEqual([]);
  });
});
