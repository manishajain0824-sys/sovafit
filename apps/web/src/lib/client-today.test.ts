import { describe, expect, it } from 'vitest';
import type { HomeLog, HomeWorkout } from '@caltracker/shared';
import { canViewWorkout, clientToday, relativeDay } from './client-today';
import type { LiveLog } from './home-live';

const COACH = 'coach';
const CLIENT = 'c1';
const TODAY = '2026-11-13';
const NOW = Date.parse('2026-11-13T17:36:00Z');

const workout = (id: string, scheduledOn: string, logs: HomeLog[] = [], name = `Workout ${id}`): HomeWorkout => ({ id, clientId: CLIENT, name, scheduledOn, logs });
const done = (id: string, finishedAt: string): HomeLog => ({ id, status: 'completed', startedAt: finishedAt, finishedAt, lastActivityAt: finishedAt });
const running = (id: string, loggedBy: string): HomeLog => ({ id, status: 'in_progress', startedAt: '2026-11-13T17:12:00Z', finishedAt: null, lastActivityAt: '2026-11-13T17:30:00Z', loggedBy });
const live = (over: Partial<LiveLog> = {}): LiveLog => ({
  id: 'l1',
  clientId: CLIENT,
  name: 'Lower Body Power',
  startedAt: '2026-11-13T17:12:00Z',
  lastActivityAt: '2026-11-13T17:30:00Z',
  done: 11,
  total: 18,
  totalText: '18',
  loggedBy: CLIENT,
  workoutId: 'w1',
  ...over,
});
const input = (workouts: HomeWorkout[], logs: LiveLog[] = []) => ({ clientId: CLIENT, coachId: COACH, today: TODAY, nowMs: NOW, workouts, live: logs });

describe('clientToday', () => {
  it('shows today\'s workout with Log session when nobody has started', () => {
    const t = clientToday(input([workout('w0', '2026-11-12'), workout('w1', TODAY)]));
    expect(t).toMatchObject({ kind: 'planned', workout: { id: 'w1' }, action: { label: 'Log session', href: '/clients/c1/log/w1' }, moreToday: 0 });
  });

  it('shows the client training now with Watch live, ahead of the planned workout', () => {
    const t = clientToday(input([workout('w1', TODAY, [running('l1', CLIENT)])], [live()]));
    expect(t).toMatchObject({ kind: 'live', log: { id: 'l1', done: 11, total: 18 }, minutes: 24, action: { label: 'Watch live', href: '/clients/c1/logs/l1' } });
  });

  it('offers Continue (the logger) when the session in progress is the coach\'s own', () => {
    const t = clientToday(input([workout('w1', TODAY, [running('l1', COACH)])], [live({ loggedBy: COACH })]));
    expect(t).toMatchObject({ kind: 'live', action: { label: 'Continue', href: '/clients/c1/log/w1' } });
  });

  it('agrees with Home when a workout left open long ago blocks today\'s: the planned card offers Watch live', () => {
    // Idle for hours: not "training now", but still in progress, so Log session would be refused.
    const stale = live({ id: 'l9', workoutId: 'w9', lastActivityAt: '2026-11-12T08:00:00Z', startedAt: '2026-11-12T07:00:00Z' });
    const t = clientToday(input([workout('w1', TODAY)], [stale]));
    expect(t).toMatchObject({ kind: 'planned', action: { label: 'Watch live', href: '/clients/c1/logs/l9' } });
  });

  it('picks the first workout not done yet when there are several today, and counts the others', () => {
    const t = clientToday(input([workout('w1', TODAY, [done('d1', '2026-11-13T09:00:00Z')]), workout('w2', TODAY), workout('w3', TODAY)]));
    expect(t).toMatchObject({ kind: 'planned', workout: { id: 'w2' }, moreToday: 2 });
  });

  it('shows a workout already done today with View', () => {
    const t = clientToday(input([workout('w1', TODAY, [done('d1', '2026-11-13T09:00:00Z')])]));
    expect(t).toMatchObject({ kind: 'planned', status: { kind: 'done' }, action: { label: 'View', href: '/clients/c1/logs/d1' } });
  });

  it('says nothing today, with the last workout done and the next one planned', () => {
    const t = clientToday(
      input([
        workout('a', '2026-11-10', [done('d0', '2026-11-10T09:00:00Z')], 'Older'),
        workout('b', '2026-11-12', [done('d1', '2026-11-12T09:00:00Z')], 'Hypertrophy day 12'),
        workout('c', '2026-11-11', [], 'Missed one'),
        workout('d', '2026-11-15', [], 'Hypertrophy day 14'),
        workout('e', '2026-11-17', [], 'Later'),
      ]),
    );
    // Each line opens its workout (#4): the last one's log, the next one's page (view, edit; swap from its ⋯ on Training).
    expect(t).toEqual({
      kind: 'nothing',
      last: { name: 'Hypertrophy day 12', on: '2026-11-12', href: '/clients/c1/logs/d1' },
      next: { name: 'Hypertrophy day 14', on: '2026-11-15', href: '/clients/c1/workouts/d', previewHref: '/clients/c1/workouts/d/view' },
    });
  });

  it('offers only the log for a next workout already done or being trained: no preview', () => {
    const next = (logs: HomeLog[]) => {
      const t = clientToday(input([workout('f', '2026-11-15', logs)]));
      return t.kind === 'nothing' ? t.next : null;
    };
    expect(next([done('d5', '2026-11-13T09:00:00Z')])).toMatchObject({ href: '/clients/c1/logs/d5', previewHref: null });
    // Left open a day ago: not "training now", but still being trained.
    const idle: HomeLog = { ...running('l5', CLIENT), startedAt: '2026-11-12T07:00:00Z', lastActivityAt: '2026-11-12T08:00:00Z' };
    expect(next([idle])).toMatchObject({ href: '/clients/c1/logs/l5', previewHref: null });
  });

  it('says nothing today with no last or next when the calendar is empty', () => {
    expect(clientToday(input([]))).toEqual({ kind: 'nothing', last: null, next: null });
  });

  it('ignores another client\'s live workout', () => {
    expect(clientToday(input([], [live({ clientId: 'c2' })])).kind).toBe('nothing');
  });
});

describe('relativeDay', () => {
  it('says yesterday, today and tomorrow, else the short date', () => {
    expect(relativeDay('2026-11-12', TODAY)).toBe('yesterday');
    expect(relativeDay(TODAY, TODAY)).toBe('today');
    expect(relativeDay('2026-11-14', TODAY)).toBe('tomorrow');
    expect(relativeDay('2026-11-15', TODAY)).toBe('Sun 15 Nov');
  });
});

describe('clientToday: a swapped workout (Swap today\'s workout)', () => {
  const swapped = (id: string, logId: string | null): HomeWorkout => ({ ...workout(id, TODAY), swap: { name: 'Upper B', logId } });
  it('swapped and done: View the workout done instead, not Log session', () => {
    const t = clientToday(input([swapped('w1', 'l7')]));
    expect(t).toMatchObject({ kind: 'planned', workout: { id: 'w1', swap: { name: 'Upper B', logId: 'l7' } }, action: { label: 'View', href: '/clients/c1/logs/l7' } });
  });
  it('swapped, not done yet: Log session stays', () => {
    expect(clientToday(input([swapped('w1', null)]))).toMatchObject({ kind: 'planned', action: { label: 'Log session' } });
  });
  it('another workout still to do today comes first', () => {
    const t = clientToday(input([swapped('w1', 'l7'), workout('w2', TODAY)]));
    expect(t).toMatchObject({ kind: 'planned', workout: { id: 'w2' }, moreToday: 1 });
  });
});

describe('canViewWorkout', () => {
  it('is only for a workout not started and not swapped-done', () => {
    expect(canViewWorkout({ kind: 'not_started' }, false)).toBe(true);
    expect(canViewWorkout({ kind: 'not_started' }, true)).toBe(false);
    expect(canViewWorkout({ kind: 'training', logId: 'l' }, false)).toBe(false);
    expect(canViewWorkout({ kind: 'done', logId: 'l', durationS: 1 }, false)).toBe(false);
  });
});
