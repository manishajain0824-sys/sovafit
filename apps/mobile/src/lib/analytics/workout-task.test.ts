import { describe, expect, it } from 'vitest';
import { TaskTracker, type AnalyticsProps, type EventName } from '@caltracker/shared';
import { WorkoutTaskWatch, endedBehindScreen, gateWorkoutState } from './workout-task';

const setup = () => {
  let t = 0;
  const sent: Array<[EventName, AnalyticsProps]> = [];
  const tracker = new TaskTracker((e, p) => sent.push([e, p]), () => t, { keepThroughBackground: ['log_workout'] });
  const watch = new WorkoutTaskWatch(tracker);
  const events = () => sent.filter(([, p]) => p.task === 'log_workout').map(([e]) => e);
  return { tracker, watch, sent, events, at: (ms: number) => (t = ms) };
};

describe('WorkoutTaskWatch (log_workout from start to every kind of end)', () => {
  it('a started workout that is finished completes with its sets', () => {
    const { watch, sent, at } = setup();
    watch.started('blank');
    watch.attached('A');
    at(60_000);
    watch.finishing('A');
    watch.ended('A', 'other'); // end() reports the finish as an end too: it must not count as giving up
    watch.ended('A', 'finished', 12);
    expect(sent.at(-1)).toEqual(['task_completed', expect.objectContaining({ task: 'log_workout', duration_ms: 60_000, sets_logged: 12, variant: 'blank' })]);
  });

  it('discarding gives up', () => {
    const { watch, events } = setup();
    watch.started();
    watch.attached('A');
    watch.ended('A', 'discarded');
    expect(events()).toEqual(['task_started', 'task_abandoned']);
  });

  it('an auto-finished forgotten workout, a dropped log or the coach taking over gives up', () => {
    for (const how of ['auto-finished', 'dropped by the sync', 'coach took over']) {
      const { watch, events } = setup();
      watch.started();
      watch.attached('A');
      watch.ended('A', 'other');
      expect(events(), how).toEqual(['task_started', 'task_abandoned']);
    }
  });

  it('after an auto-finish the next workout gets a fresh start and its own duration and variant', () => {
    const { watch, sent, at } = setup();
    watch.started('past');
    watch.attached('A');
    at(5 * 3_600_000);
    watch.ended('A', 'other'); // forgotten, finished on open
    at(5 * 3_600_000 + 1000);
    watch.started('blank');
    watch.attached('B');
    at(5 * 3_600_000 + 61_000);
    watch.ended('B', 'finished', 3);
    expect(sent.at(-1)).toEqual(['task_completed', expect.objectContaining({ duration_ms: 60_000, variant: 'blank' })]);
  });

  it('a start that fails gives up the task it opened', () => {
    const { watch, events } = setup();
    watch.started('blank');
    watch.failed();
    watch.started();
    watch.attached('B');
    expect(events()).toEqual(['task_started', 'task_abandoned', 'task_started']);
  });

  it('a failed start leaves a workout already being logged open', () => {
    const { watch, events } = setup();
    watch.started();
    watch.attached('A');
    watch.started(); // tapped Start on another plan while A is going
    watch.failed();
    expect(events()).toEqual(['task_started']);
    watch.ended('A', 'finished', 1);
    expect(events()).toEqual(['task_started', 'task_completed']);
  });

  it('resuming the same workout keeps its task and start time', () => {
    const { watch, sent, at } = setup();
    watch.started();
    watch.attached('A');
    at(10_000);
    watch.started();
    watch.attached('A');
    at(20_000);
    watch.ended('A', 'finished', 1);
    expect(sent.filter(([e]) => e === 'task_started')).toHaveLength(1);
    expect(sent.at(-1)?.[1]).toMatchObject({ duration_ms: 20_000 });
  });

  it('a start for a different workout replaces a stale open one (safety net)', () => {
    const { watch, sent, at } = setup();
    watch.started('past');
    watch.attached('A'); // A ended somewhere nobody reported
    at(3_600_000);
    watch.started('blank');
    watch.attached('B');
    at(3_660_000);
    watch.ended('B', 'finished', 2);
    expect(sent.map(([e]) => e)).toEqual(['task_started', 'task_abandoned', 'task_started', 'task_completed']);
    expect(sent.at(-1)?.[1]).toMatchObject({ duration_ms: 60_000, variant: 'blank' });
  });

  it('the end of another workout (an old one finished while starting) leaves the new one open', () => {
    const { watch, events } = setup();
    watch.started();
    watch.ended('OLD', 'other'); // begin() finishes the forgotten one before the new log exists
    watch.attached('B');
    expect(events()).toEqual(['task_started']);
  });

  it('a workout resumed after a restart (never started here) reports nothing when it ends', () => {
    const { watch, events } = setup();
    watch.ended('A', 'finished', 3);
    watch.ended('A', 'other');
    expect(events()).toEqual([]);
  });
});

describe('endedBehindScreen', () => {
  const log = (id: string, status: 'in_progress' | 'completed' | 'discarded') => ({ id, status });
  it('names the workout that stopped being in progress: dropped, replaced, or finished elsewhere', () => {
    expect(endedBehindScreen(log('A', 'in_progress'), null)).toBe('A');
    expect(endedBehindScreen(log('A', 'in_progress'), log('B', 'in_progress'))).toBe('A');
    expect(endedBehindScreen(log('A', 'in_progress'), log('A', 'completed'))).toBe('A');
  });
  it('is null when nothing in progress ended', () => {
    expect(endedBehindScreen(log('A', 'in_progress'), log('A', 'in_progress'))).toBeNull();
    expect(endedBehindScreen(log('A', 'completed'), null)).toBeNull();
    expect(endedBehindScreen(null, log('A', 'in_progress'))).toBeNull();
  });
});

describe('gateWorkoutState (what ActiveLogProvider tells FindTodayGate)', () => {
  it('is null until the saved workout is read, then whether one is in progress', () => {
    expect(gateWorkoutState(false, null)).toBeNull();
    expect(gateWorkoutState(false, { status: 'in_progress' })).toBeNull();
    expect(gateWorkoutState(true, null)).toBe(false);
    expect(gateWorkoutState(true, { status: 'completed' })).toBe(false);
    expect(gateWorkoutState(true, { status: 'in_progress' })).toBe(true);
  });
});
