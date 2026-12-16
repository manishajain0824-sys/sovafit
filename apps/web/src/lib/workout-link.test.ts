import { describe, expect, it } from 'vitest';
import { nextCardActions, workoutLink } from './workout-link';

describe('workoutLink', () => {
  it('opens a done workout at its log', () => {
    expect(workoutLink('c1', { id: 'w1', logId: 'l1' })).toEqual({ label: 'View', href: '/clients/c1/logs/l1' });
  });

  it('opens a workout the client is doing right now at their live log, never a new coach session (#43)', () => {
    expect(workoutLink('c1', { id: 'w1', logId: null, inProgress: true, liveLog: { id: 'l2', mine: false } })).toEqual({
      label: 'Watch live',
      href: '/clients/c1/logs/l2',
    });
  });

  it("continues the coach's own session in progress in the logger", () => {
    expect(workoutLink('c1', { id: 'w1', logId: null, inProgress: true, liveLog: { id: 'l2', mine: true } })).toEqual({
      label: 'Continue',
      href: '/clients/c1/log/w1',
    });
  });

  it('opens any other workout in the editor', () => {
    expect(workoutLink('c1', { id: 'w1', logId: null })).toEqual({ label: 'Open', href: '/clients/c1/workouts/w1' });
    // An optimistic in-progress entry with no live log known yet still goes somewhere that works.
    expect(workoutLink('c1', { id: 'w1', logId: null, inProgress: true })).toEqual({ label: 'Open', href: '/clients/c1/workouts/w1' });
  });
});

describe('nextCardActions', () => {
  const today = '2026-12-08';
  it("splits today's workout into View (the plan) and Log (the session page)", () => {
    expect(nextCardActions('c1', { id: 'w1', logId: null, date: today }, today)).toEqual({
      view: '/clients/c1/workouts/w1',
      log: '/clients/c1/log/w1',
    });
  });

  it("Log opens the workout's session page while the client is mid-workout, View their live log (#43)", () => {
    // The session page finds the client's in-progress log for this workout and shows it live (coachSessionState):
    // watch or take over, never a second log.
    expect(nextCardActions('c1', { id: 'w1', logId: null, date: today, inProgress: true, liveLog: { id: 'l2', mine: false } }, today)).toEqual({
      view: '/clients/c1/logs/l2',
      log: '/clients/c1/log/w1',
    });
  });

  it('has no Log for a later day (it cannot be logged yet)', () => {
    expect(nextCardActions('c1', { id: 'w1', logId: null, date: '2026-12-09' }, today)).toEqual({ view: '/clients/c1/workouts/w1', log: null });
  });

  it('has no Log once done', () => {
    expect(nextCardActions('c1', { id: 'w1', logId: 'l1', date: today }, today)).toEqual({ view: '/clients/c1/logs/l1', log: null });
  });
});
