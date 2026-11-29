import { describe, expect, it } from 'vitest';
import { swapText } from './workout-swaps';

const PLANNED = '11111111-1111-4111-8111-111111111111';
const names = new Map([[PLANNED, 'Corrective – Luis']]);

describe('swapText', () => {
  it('a past workout swapped in for the planned one', () => {
    expect(swapText({ name: 'Monday Upper', replaces_workout_id: PLANNED, swap_kind: 'past' }, names)).toEqual({
      title: 'Swapped Corrective – Luis for Monday Upper',
      note: null,
    });
  });
  it('built their own instead', () => {
    expect(swapText({ name: 'Hotel gym workout', replaces_workout_id: PLANNED, swap_kind: 'own' }, names)).toEqual({
      title: 'Built their own: Hotel gym workout',
      note: 'Corrective – Luis was planned',
    });
  });
  it('not a swap', () => {
    expect(swapText({ name: 'Run', replaces_workout_id: null, swap_kind: null }, names)).toBeNull();
    expect(swapText({ name: 'Run', replaces_workout_id: PLANNED, swap_kind: 'teleport' }, names)).toBeNull();
  });
  it('the planned workout was deleted since', () => {
    expect(swapText({ name: 'Monday Upper', replaces_workout_id: PLANNED, swap_kind: 'past' }, new Map())?.title).toBe('Swapped in: Monday Upper');
  });
});
