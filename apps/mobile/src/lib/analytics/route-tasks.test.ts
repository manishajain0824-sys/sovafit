import { describe, expect, it } from 'vitest';
import { FindTodayGate, countDoneSets, routeTaskSteps } from './route-tasks';

describe('routeTaskSteps', () => {
  it('starts joining on the invite screen and finishes it on Today', () => {
    expect(routeTaskSteps('/invite/[token]')).toContainEqual({ action: 'start', task: 'join_from_invite' });
    expect(routeTaskSteps('/today')).toContainEqual({ action: 'complete', task: 'join_from_invite' });
  });
  it('finds the workout when a workout or log opens', () => {
    expect(routeTaskSteps('/workout/abc')).toContainEqual({ action: 'complete', task: 'find_todays_workout' });
    expect(routeTaskSteps('/log/abc')).toContainEqual({ action: 'complete', task: 'find_todays_workout' });
    expect(routeTaskSteps('/log/[id]')).toContainEqual({ action: 'complete', task: 'find_todays_workout' });
  });
  it('the reveal and summary after a workout neither find the workout nor give up on it', () => {
    for (const path of ['/log/[id]/reveal', '/log/[id]/summary']) {
      expect(routeTaskSteps(path).filter((s) => s.task === 'find_todays_workout'), path).toEqual([]);
    }
  });
  it('tracks progress viewing from Progress to the Zoo', () => {
    expect(routeTaskSteps('/progress')).toContainEqual({ action: 'start', task: 'view_progress' });
    expect(routeTaskSteps('/zoo')).toContainEqual({ action: 'complete', task: 'view_progress' });
    expect(routeTaskSteps('/food').filter((s) => s.action !== 'abandon')).toEqual([]);
  });
  it('counts opening a Progress section as viewing progress', () => {
    expect(routeTaskSteps('/progress-detail/strength')).toContainEqual({ action: 'complete', task: 'view_progress' });
    expect(routeTaskSteps('/progress-detail/body')).not.toContainEqual({ action: 'abandon', task: 'view_progress' });
  });
});

describe('routeTaskSteps leaving a task', () => {
  it('abandons finding the workout when the client goes elsewhere', () => {
    expect(routeTaskSteps('/coach')).toContainEqual({ action: 'abandon', task: 'find_todays_workout' });
    expect(routeTaskSteps('/today')).not.toContainEqual({ action: 'abandon', task: 'find_todays_workout' });
    expect(routeTaskSteps('/workouts')).not.toContainEqual({ action: 'abandon', task: 'find_todays_workout' });
  });
  it('abandons progress viewing when leaving Progress for anything but the Zoo', () => {
    expect(routeTaskSteps('/today')).toContainEqual({ action: 'abandon', task: 'view_progress' });
    expect(routeTaskSteps('/zoo')).not.toContainEqual({ action: 'abandon', task: 'view_progress' });
    expect(routeTaskSteps('/progress')).not.toContainEqual({ action: 'abandon', task: 'view_progress' });
  });
});

describe('FindTodayGate (when find_todays_workout starts)', () => {
  const make = () => {
    const starts: number[] = [];
    let n = 0;
    const gate = new FindTodayGate(() => starts.push(++n));
    return { gate, starts };
  };

  it('starts on a cold start that lands on Today with no workout in progress', () => {
    const { gate, starts } = make();
    gate.opened();
    gate.screen('/');
    gate.screen('/today');
    expect(starts).toHaveLength(0); // the workout state isn't known yet
    gate.workout(false);
    expect(starts).toHaveLength(1);
  });

  it('starts when the workout state is already known by the time Today shows', () => {
    const { gate, starts } = make();
    gate.workout(false);
    gate.opened();
    gate.screen('/today');
    expect(starts).toHaveLength(1);
  });

  it('starts once per open, not on every screen change', () => {
    const { gate, starts } = make();
    gate.workout(false);
    gate.opened();
    gate.screen('/today');
    gate.screen('/community');
    gate.screen('/today');
    expect(starts).toHaveLength(1);
  });

  it('never starts while a workout is in progress, even on Today', () => {
    const { gate, starts } = make();
    gate.opened();
    gate.screen('/today');
    gate.workout(true);
    gate.workout(false); // finished later in the same open: still no start
    expect(starts).toHaveLength(0);
  });

  it('never starts when the app resumes on a workout log or another deep screen', () => {
    const { gate, starts } = make();
    gate.workout(true);
    gate.screen('/log/[id]');
    gate.opened(); // foreground mid-workout (5 Dec: 10 abandoned + 13 completed from one workout)
    gate.workout(false);
    expect(starts).toHaveLength(0);
    gate.screen('/community');
    gate.opened();
    expect(starts).toHaveLength(0);
    gate.screen('/today'); // navigating to Today later is not an app open
    expect(starts).toHaveLength(0);
  });

  it('a foreground that lands on Today starts it again', () => {
    const { gate, starts } = make();
    gate.workout(false);
    gate.screen('/today');
    gate.opened();
    gate.opened();
    expect(starts).toHaveLength(2); // the tracker ignores a start while the task is still open
  });

  it('an open that lands on sign-in is used up: signing in and reaching Today does not start it', () => {
    const { gate, starts } = make();
    gate.opened();
    gate.screen('/sign-in');
    gate.workout(false);
    gate.screen('/today');
    expect(starts).toHaveLength(0);
  });
});

describe('countDoneSets', () => {
  it('counts only sets with a completion time', () => {
    const set = (done: boolean) => ({ completedAt: done ? '2026-11-07T10:00:00Z' : null });
    expect(countDoneSets({ blocks: [{ exercises: [{ sets: [set(true), set(false)] }, { sets: [set(true)] }] }] })).toBe(2);
  });
});
