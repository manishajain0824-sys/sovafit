import { describe, expect, it } from 'vitest';
import { loadClientOverview } from './client-overview';
import { roundsDb } from './test-rounds-db';

const ID = '00000000-0000-4000-8000-0000000000c2';
const client = { id: ID, name: 'Cleo Client', firstName: 'Cleo', removedAt: null };
const details = { timeZone: 'Europe/Madrid', joinedAt: '2026-11-01T00:00:00Z', pastEmail: null };
/** Resolves after a tick, like the client check's own trip to the database. */
const later = <T,>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 0));

describe('loadClientOverview', () => {
  it('sends its reads alongside the client check, one round, and takes profile details from the check', async () => {
    const { db, asked } = roundsDb({
      workouts: [
        { id: 'w-today', name: 'Legs', scheduled_on: '2026-11-11', workout_logs: [], program_assignments: { program_name: 'Strength' } },
        { id: 'w-later', name: 'Arms', scheduled_on: '2026-11-20', workout_logs: [], program_assignments: null },
      ],
      sticker_awards: [{ sticker_key: 'first_workout', first_earned_at: '2026-11-10T10:00:00Z' }],
      metric_entries: [],
      program_assignments: [{ program_name: 'Lower', start_date: '2026-11-09', end_date: '2027-01-31', weeks: 12, cancelled_on: null }],
    });
    const data = await loadClientOverview(db, 'ws', ID, later({ client, details }), '2026-11-11');
    expect(data?.profile).toEqual({ email: null, timeZone: 'Europe/Madrid', joinedAt: '2026-11-01T00:00:00Z', dateOfBirth: null });
    // Today's programs come from the same workouts read (± a day only); the sticker count from the recent-stickers read.
    expect(data?.todayPrograms).toEqual({ 'w-today': 'Strength' });
    expect(data?.highlights.stickers).toBe(1);
    expect(data?.programRuns).toEqual([{ programName: 'Lower', startDate: '2026-11-09', endDate: '2027-01-31', weeks: 12, cancelledOn: null }]);
    // Every read went out in round 0, and none of the client check's rows were read again.
    for (const rounds of Object.values(asked)) expect(rounds.every((r) => r === 0)).toBe(true);
    expect(asked.profiles).toBeUndefined();
    expect(asked.past_clients).toBeUndefined();
    expect(asked.workspace_members).toBeUndefined();
    expect(asked.sticker_awards).toEqual([0]);
    expect(asked.workouts).toEqual([0]);
    // The metric pages stop at the first answer when its count says that's all.
    expect(asked.metric_entries).toEqual([0]);
  });

  it('keeps every reading of a day for the chart to average, while the tiles keep one value', async () => {
    const entry = (id: string, value: number, source: string, at: string) => ({ id, metric_key: 'weight_kg', value, measured_on: '2026-11-10', measured_at: null, source, created_at: at, origin: 'body_metrics', entered_by_role: 'coach', external_id: null });
    const { db } = roundsDb({ metric_entries: [entry('a', 80, 'manual', '2026-11-10T08:00:00Z'), entry('b', 82, 'apple_health', '2026-11-10T09:00:00Z')] });
    const data = await loadClientOverview(db, 'ws', ID, later({ client, details }), '2026-11-11');
    expect(data?.readings.map((r) => r.value).sort()).toEqual([80, 82]);
    expect(data?.scans.map((s) => s.values.weight_kg)).toEqual([80]);
  });

  it('is null for a non-client even when a read failed (the page then shows "not found", not an error)', async () => {
    const { db } = roundsDb({}, { workouts: 'boom', metric_entries: 'boom' });
    expect(await loadClientOverview(db, 'ws', ID, later(null), '2026-11-11')).toBeNull();
  });

  it('throws a failed read for a real client', async () => {
    const { db } = roundsDb({}, { workouts: 'boom' });
    await expect(loadClientOverview(db, 'ws', ID, later({ client, details }), '2026-11-11')).rejects.toThrow('Could not load workouts: boom');
  });

  it('asks nothing for a non-uuid', async () => {
    const { db, asked } = roundsDb();
    expect(await loadClientOverview(db, 'ws', 'nope', later(null), '2026-11-11')).toBeNull();
    expect(asked).toEqual({});
  });
});
