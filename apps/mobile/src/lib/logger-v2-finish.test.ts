import { describe, expect, it } from 'vitest';
import { finishPrompt } from './logger-v2-finish';

describe('Finish workout with sets not ticked', () => {
  it('asks with the count, "Finish workout" and "Keep going"', () => {
    expect(finishPrompt(3)).toEqual({ title: 'Finish with 3 sets not ticked?', body: 'Unticked sets won’t be saved as done.', confirm: 'Finish workout', cancel: 'Keep going' });
    expect(finishPrompt(1)?.title).toBe('Finish with 1 set not ticked?');
  });
  it('everything ticked: no box', () => {
    expect(finishPrompt(0)).toBeNull();
  });
});
