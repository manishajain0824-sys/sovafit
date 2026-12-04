import { describe, expect, it } from 'vitest';
import type { HomeWorkout } from '@caltracker/shared';
import { dayLabel, lastMinutesByWorkout, scheduleDays, scheduleHeading, upcomingRows } from './upcoming';

const TODAY = '2026-12-03'; // a Thursday
const clients = [
  { id: 'cora', firstName: 'Cora', lastName: 'Lane' },
  { id: 'maya', firstName: 'Maya', lastName: 'Reyes' },
  { id: 'leo', firstName: 'Leo', lastName: 'Park' },
];
const w = (id: string, clientId: string, scheduledOn: string, name = 'Upper Body', done = false): HomeWorkout => ({
  id,
  clientId,
  name,
  scheduledOn,
  logs: done ? [{ id: `l-${id}`, status: 'completed', startedAt: '2026-12-03T08:00:00Z', finishedAt: '2026-12-03T08:40:00Z', lastActivityAt: '2026-12-03T08:40:00Z' }] : [],
});

describe('dayLabel', () => {
  it('says Today, Tomorrow, then the weekday for this week, then a short date', () => {
    expect(dayLabel('2026-12-03', TODAY)).toBe('Today');
    expect(dayLabel('2026-12-04', TODAY)).toBe('Tomorrow');
    expect(dayLabel('2026-12-05', TODAY)).toBe('Saturday');
    expect(dayLabel('2026-12-09', TODAY)).toBe('Wednesday');
    expect(dayLabel('2026-12-10', TODAY)).toBe('Thu 10 Dec');
    expect(dayLabel('2026-12-02', TODAY)).toBe('Yesterday');
  });
});

describe('lastMinutesByWorkout', () => {
  it('keeps the newest finished log per client and workout name (case and spaces ignored), in whole minutes', () => {
    const m = lastMinutesByWorkout([
      { clientId: 'cora', name: 'Knee strengthening', startedAt: '2026-11-20T10:00:00Z', finishedAt: '2026-11-20T10:50:00Z' },
      { clientId: 'cora', name: ' knee Strengthening ', startedAt: '2026-11-27T10:00:00Z', finishedAt: '2026-11-27T10:38:20Z' },
      { clientId: 'maya', name: 'Upper Body', startedAt: '2026-11-27T10:00:00Z', finishedAt: '2026-11-27T10:00:20Z' },
      { clientId: 'leo', name: 'Upper Body', startedAt: '2026-11-27T10:00:00Z', finishedAt: null },
    ]);
    expect(m.get('cora|knee strengthening')).toBe(38);
    // Under a minute or not finished: nothing to show.
    expect(m.has('maya|upper body')).toBe(false);
    expect(m.has('leo|upper body')).toBe(false);
  });
});

describe('upcomingRows', () => {
  const workouts = [
    w('w-fri', 'cora', '2026-12-05', 'Knee strengthening'),
    w('w-today-done', 'leo', TODAY, 'Lower Strength', true),
    w('w-today', 'maya', TODAY, 'Upper Body'),
    w('w-tomorrow', 'leo', '2026-12-04', 'Lower Strength'),
    w('w-past', 'cora', '2026-12-02'),
    w('w-far', 'cora', '2026-12-10'),
    w('w-gone', 'someone-removed', '2026-12-04'),
  ];
  const rows = upcomingRows({
    workouts,
    clients,
    lastMinutes: new Map([['cora|knee strengthening', 38]]),
    exerciseCounts: new Map([['w-today', 6], ['w-fri', 6]]),
    today: TODAY,
  });

  it('lists the not-done workouts from today to 6 days ahead, soonest first, for current clients', () => {
    expect(rows.map((r) => r.workoutId)).toEqual(['w-today', 'w-tomorrow', 'w-fri']);
    expect(rows.map((r) => r.dayLabel)).toEqual(['Today', 'Tomorrow', 'Saturday']);
  });

  it('marks only the first one Next and carries the counts', () => {
    expect(rows.map((r) => r.next)).toEqual([true, false, false]);
    expect(rows[0]).toMatchObject({ clientName: 'Maya Reyes', name: 'Upper Body', exercises: 6, lastMinutes: null });
    expect(rows[2]).toMatchObject({ exercises: 6, lastMinutes: 38 });
    expect(rows[1]!.exercises).toBeNull();
  });
});

describe('a swap chosen but not done', () => {
  it('shows the workout the client swapped to, with the planned one named', () => {
    const swapped = { ...w('w-sw', 'cora', TODAY, 'Upper Body'), swap: { name: 'Pull Day', logId: null } };
    const [row] = upcomingRows({ workouts: [swapped], clients, lastMinutes: new Map([['cora|pull day', 41]]), exerciseCounts: new Map([['w-sw', 6]]), today: TODAY });
    expect(row).toMatchObject({ name: 'Pull Day', swappedFrom: 'Upper Body', exercises: null, lastMinutes: 41, done: false });
  });
});

describe('scheduleDays', () => {
  it('gives 7 days from today, each with its workouts (done ones too), empty days kept', () => {
    const days = scheduleDays({
      workouts: [w('a', 'cora', TODAY), w('b', 'leo', TODAY, 'Lower Strength', true), w('c', 'maya', '2026-12-06')],
      clients,
      lastMinutes: new Map(),
      exerciseCounts: new Map(),
      today: TODAY,
    });
    expect(days).toHaveLength(7);
    expect(days[0]!.label).toBe('Today');
    expect(days[0]!.rows.map((r) => [r.clientName, r.done])).toEqual([
      ['Cora Lane', false],
      ['Leo Park', true],
    ]);
    expect(days[1]!.rows).toEqual([]);
    expect(days[3]!.rows.map((r) => r.workoutId)).toEqual(['c']);
  });
});

describe('scheduleHeading', () => {
  it('names the day with its date, and the count as workouts', () => {
    expect(scheduleHeading('2026-12-04', '2026-12-04', 3)).toEqual({ day: 'Today', count: '3 workouts' });
    expect(scheduleHeading('2026-12-05', '2026-12-04', 1)).toEqual({ day: 'Tomorrow', count: '1 workout' });
    expect(scheduleHeading('2026-12-06', '2026-12-04', 4)).toEqual({ day: 'Sunday 6 Dec', count: '4 workouts' });
    expect(scheduleHeading('2026-12-08', '2026-12-04', 0)).toEqual({ day: 'Tuesday 8 Dec', count: null });
  });
});
