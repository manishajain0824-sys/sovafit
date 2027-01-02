import { describe, expect, it } from 'vitest';
import { workoutWord } from '../../src/assistant/meanings';
import { checkClients } from '../../src/coach-home/daily-check';
import type { HomeLog, HomeWorkout } from '../../src/coach-home/home';
import { addDays } from '../../src/dates/dates';
import { MISSED_CASES } from './missed-cases';

const TODAY = '2026-11-05';

const log = (status: HomeLog['status']): HomeLog => ({
  id: 'own',
  status,
  startedAt: '2026-11-03T10:00:00Z',
  finishedAt: status === 'completed' ? '2026-11-03T10:30:00Z' : null,
  lastActivityAt: '2026-11-03T10:30:00Z',
});

describe('Home and Sova call a planned workout the same', () => {
  it.each(MISSED_CASES)('$name: $word', (c) => {
    const joinedOn = addDays(TODAY, c.joined ?? -60);
    const scheduledOn = addDays(TODAY, c.day);
    const workout: HomeWorkout = {
      id: 'w', clientId: 'c1', name: 'Legs', scheduledOn, logs: c.own ? [log(c.own)] : [],
      swap: c.swap ? { name: 'Run', logId: c.swap === 'done' ? 'swap-log' : null } : null,
    };
    const client = { id: 'c1', firstName: 'Sam', lastName: 'Lee', joinedOn, lastFinishedOn: TODAY };
    const home = checkClients({ clients: [client], workouts: [workout], assignments: [], prs: [], today: TODAY, timeZone: 'UTC' })[0]!;
    expect(home.reasons.some((r) => r.kind === 'missed')).toBe(c.word === 'missed');
    expect(home.week.done).toBe(c.word === 'done' ? 1 : 0);

    expect(workoutWord({ scheduledOn, done: c.row.done, leftUndone: c.row.left_undone }, TODAY, joinedOn)).toBe(c.word);
  });
});
