import { describe, expect, it } from 'vitest';
import { CASES, runSet, scripted } from './score';

// CI runs the scored set with fixed answers only: no model and no network.

describe('the workout skill’s scored set', () => {
  it('gives full marks to good answers, within the calls one question may use', async () => {
    const out = await runSet((c) => scripted(c.good));
    expect(out.results.filter((r) => r.score < 1 || r.calls > 5)).toEqual([]);
    expect(out.score).toBe(100);
  });

  it('gives low marks to a model that only talks', async () => {
    const out = await runSet(() => scripted(['Sure, done!']));
    expect(out.score).toBeLessThan(40);
  });

  it('takes marks off for a silent change to another exercise', async () => {
    const swap = CASES.find((c) => c.id === 'swaps-one-exercise')!;
    const out = await runSet(() => scripted([['edit_workout', { changes: [{ action: 'replace', row: 4, exercise: 'Step-up', note: 'right leg first' }, { action: 'change', row: 3, weight: '50 kg' }] }]]), [swap]);
    expect(out.results[0]!.missed).toEqual(['the rest untouched']);
  });
});
