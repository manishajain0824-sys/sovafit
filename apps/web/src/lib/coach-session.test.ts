import { describe, expect, it } from 'vitest';
import { coachSessionState } from '@caltracker/shared';
import { sessionLogsFor } from './coach-session';

const ITEM = 'item-1';
const row = (over: Partial<Parameters<typeof sessionLogsFor>[0][number]>) => ({ id: 'l', workout_id: null, any_time_workout_id: null, status: 'completed', logged_by: 'client', name: 'W', ...over });
const state = (rows: Parameters<typeof sessionLogsFor>[0]) => coachSessionState({ workoutId: ITEM, coachId: 'coach', clientId: 'client', logs: sessionLogsFor(rows, ITEM) });

describe('sessionLogsFor (a workout shared without a day)', () => {
  it('a session going from the list is the item\'s: the coach\'s own is resumed', () => {
    expect(state([row({ id: 'a', any_time_workout_id: ITEM, status: 'in_progress', logged_by: 'coach' })])).toEqual({ kind: 'mine', logId: 'a' });
  });
  it('the client doing it from the list is the client logging', () => {
    expect(state([row({ id: 'a', any_time_workout_id: ITEM, status: 'in_progress' })])).toEqual({ kind: 'client_logging', logId: 'a' });
  });
  it('a finished session does not stop a new one: it can be done again', () => {
    expect(state([row({ id: 'a', any_time_workout_id: ITEM })])).toEqual({ kind: 'start' });
  });
  it('a session of a planned copy that day (it also names the item) still counts as going', () => {
    expect(state([row({ id: 'a', workout_id: 'copy', any_time_workout_id: ITEM, status: 'in_progress', logged_by: 'coach' })])).toEqual({ kind: 'mine', logId: 'a' });
  });
  it('another workout in progress blocks a new start, as for a planned workout', () => {
    expect(state([row({ id: 'z', workout_id: 'other', status: 'in_progress' })])).toMatchObject({ kind: 'other_workout', logId: 'z' });
  });
  it('a planned workout\'s own logs are read as before', () => {
    const planned = coachSessionState({ workoutId: 'p', coachId: 'coach', clientId: 'client', logs: sessionLogsFor([row({ id: 'd', workout_id: 'p' })], 'p') });
    expect(planned).toEqual({ kind: 'done', logId: 'd' });
  });
});
