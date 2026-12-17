import { describe, expect, it } from 'vitest';
import { recentActivity, timeAgo } from './activity';

const NOW = Date.parse('2026-12-03T15:00:00Z');
const clients = [
  { id: 'cora', firstName: 'Cora', lastName: 'Lane' },
  { id: 'leo', firstName: 'Leo', lastName: 'Park' },
];

describe('timeAgo', () => {
  it('reads like the mockup', () => {
    expect(timeAgo('2026-12-03T14:59:40Z', NOW, 'UTC')).toBe('Just now');
    expect(timeAgo('2026-12-03T14:35:00Z', NOW, 'UTC')).toBe('25 minutes ago');
    expect(timeAgo('2026-12-03T13:00:00Z', NOW, 'UTC')).toBe('2 hours ago');
    expect(timeAgo('2026-12-02T09:00:00Z', NOW, 'UTC')).toBe('Yesterday');
    expect(timeAgo('2026-11-28T09:00:00Z', NOW, 'UTC')).toBe('28 Nov');
  });
  it('Yesterday is the calendar day before, also on the night the clocks go back (a 25-hour day)', () => {
    // Europe/London, 26 Oct 2026 00:30 local (clocks went back on the 25th): 24 hours earlier is still the 25th…
    const now = Date.parse('2026-10-26T00:30:00Z');
    expect(timeAgo('2026-10-25T01:30:00Z', now, 'Europe/London')).toBe('Yesterday');
    // …and the 24th is two days back, never Yesterday.
    expect(timeAgo('2026-10-24T22:30:00Z', now, 'Europe/London')).toBe('24 Oct');
  });
});

describe('recentActivity', () => {
  const items = recentActivity({
    clients,
    units: 'lb',
    workouts: [
      { logId: 'l1', clientId: 'cora', name: 'Knee strengthening', finishedAt: '2026-12-03T13:00:00Z' },
      { logId: 'l0', clientId: 'gone', name: 'Old', finishedAt: '2026-12-03T14:00:00Z' },
    ],
    prs: [
      { clientId: 'cora', logId: 'l1', exerciseId: 'e1', kind: 'e1rm', valueKg: 25, reps: null, achievedAt: '2026-12-03T12:59:00Z' },
      { clientId: 'cora', logId: 'l1', exerciseId: 'e1', kind: 'heaviest', valueKg: 18.144, reps: 8, achievedAt: '2026-12-03T12:59:00Z' },
    ],
    exerciseNames: new Map([['e1', 'Step-up']]),
    assessments: [{ clientId: 'leo', slot: 'initial', finishedAt: '2026-12-02T10:00:00Z' }],
    forms: [{ clientId: 'leo', name: 'Initial client questionnaire', submittedAt: '2026-12-02T09:00:00Z' }],
    nowMs: NOW,
    timeZone: 'UTC',
  });

  it('merges the four kinds newest first, current clients only', () => {
    expect(items.map((i) => i.text)).toEqual([
      'Cora Lane finished Knee strengthening',
      'Cora Lane set a PR: Step-up 40 lb',
      'Leo Park’s Initial assessment saved',
      'Leo Park returned Initial client questionnaire',
    ]);
    expect(items.map((i) => i.kind)).toEqual(['workout', 'pr', 'assessment', 'form']);
    expect(items[0]!.when).toBe('2 hours ago');
    expect(items[2]!.when).toBe('Yesterday');
    expect(items[0]!.href).toBe('/clients/cora/logs/l1');
  });

  it('shows one PR line per lift (the heaviest weight when there is one) and at most `limit` items', () => {
    expect(items.filter((i) => i.kind === 'pr')).toHaveLength(1);
    const two = recentActivity({ ...{ clients, units: 'kg' as const, workouts: [], prs: [{ clientId: 'cora', logId: 'l1', exerciseId: 'e9', kind: 'e1rm' as const, valueKg: 100, reps: null, achievedAt: '2026-12-03T12:00:00Z' }], exerciseNames: new Map(), assessments: [], forms: [], nowMs: NOW, timeZone: 'UTC' }, limit: 1 });
    expect(two.map((i) => i.text)).toEqual(['Cora Lane set a PR: Exercise est. 1RM 100 kg']);
  });
});
