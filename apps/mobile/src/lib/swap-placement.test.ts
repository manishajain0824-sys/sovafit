import { describe, expect, it, vi } from 'vitest';
import type { WorkoutStatus } from './active-log-logic';
import { placeRedoneLogs, plannedLogs, type PlannedLog } from './swap-placement';
import { plannedPreviewAction, SWAP_READ_WAIT_MS, swapReadSettled, type SwapLog } from './workout-swap-logic';
import { weekStrip } from './workouts-plan';

// #68 as the head coach saw it: Mon 7 planned Leg Day, done as LPHC (a swap); Tue 8 planned Push Day; on Tue the client
// started Mon's Leg Day from its preview, so that log's planned workout is Mon's.
const MON = 'mon-leg';
const TUE = 'tue-push';
const week = [
  { id: MON, scheduledOn: '2026-12-07' },
  { id: TUE, scheduledOn: '2026-12-08' },
];
const lphc: SwapLog = { logId: 'log-lphc', name: 'LPHC + Conditioning', kind: 'past', status: 'completed' };
const legLog: PlannedLog = {
  id: 'log-leg',
  workoutId: MON,
  status: 'completed',
  name: 'Leg Day',
  startedAt: '2026-12-08T10:00:00Z',
  finishedAt: '2026-12-08T11:10:00Z',
  lastActivityAt: '2026-12-08T11:10:00Z',
};
const WEEK = { from: '2026-12-07', to: '2026-12-13' };
const legDone: WorkoutStatus = { kind: 'done', logId: 'log-leg', durationS: 4200 };

describe('placeRedoneLogs (#68)', () => {
  it('moves a swapped workout’s own log to the day it was done, as that day’s swap', () => {
    const out = placeRedoneLogs({ week, statuses: { [MON]: legDone }, swaps: { [MON]: lphc }, logs: [legLog], timeZone: 'UTC', ...WEEK });
    // Mon: Swapped for LPHC only, no Done of the other day's log.
    expect(out.statuses[MON]).toBeUndefined();
    expect(out.swaps[MON]).toEqual(lphc);
    // Tue: Push Day says it was swapped for Leg Day (no Start), and nothing is left over as an extra.
    expect(out.swaps[TUE]).toEqual({ logId: 'log-leg', name: 'Leg Day', kind: 'past', status: 'completed' });
    expect(out.extras).toEqual([]);
  });

  it('shows it as an extra workout when that day has no free planned workout', () => {
    const tueDone: WorkoutStatus = { kind: 'done', logId: 'log-push', durationS: 3000 };
    const out = placeRedoneLogs({ week, statuses: { [MON]: legDone, [TUE]: tueDone }, swaps: { [MON]: lphc }, logs: [legLog], timeZone: 'UTC', ...WEEK });
    expect(out.statuses[TUE]).toEqual(tueDone);
    expect(out.swaps[TUE]).toBeUndefined();
    expect(out.extras.map((x) => x.id)).toEqual(['log-leg']);
  });

  it('places it on a rest day as an extra', () => {
    const late = { ...legLog, startedAt: '2026-12-09T10:00:00Z', finishedAt: '2026-12-09T11:00:00Z' };
    const out = placeRedoneLogs({ week, statuses: { [MON]: legDone }, swaps: { [MON]: lphc }, logs: [late], timeZone: 'UTC', ...WEEK });
    expect(out.swaps[TUE]).toBeUndefined();
    expect(out.extras.map((x) => x.id)).toEqual(['log-leg']);
  });

  it('keeps a late catch-up of an unswapped workout on its own day', () => {
    const out = placeRedoneLogs({ week, statuses: { [MON]: legDone }, swaps: {}, logs: [legLog], timeZone: 'UTC', ...WEEK });
    expect(out.statuses[MON]).toEqual(legDone);
    expect(out.swaps).toEqual({});
    expect(out.extras).toEqual([]);
  });

  it('leaves a log it cannot place where it was', () => {
    const out = placeRedoneLogs({ week, statuses: { [MON]: legDone }, swaps: { [MON]: lphc }, logs: [], timeZone: 'UTC', ...WEEK });
    expect(out.statuses[MON]).toEqual(legDone);
  });

  it('uses the phone’s zone for the day it was done', () => {
    // 01:00 UTC on Tue is still Mon evening in New York: the Mon swap already holds Mon, so it shows as an extra there.
    const early = { ...legLog, startedAt: '2026-12-08T00:00:00Z', finishedAt: '2026-12-08T01:00:00Z' };
    const out = placeRedoneLogs({ week, statuses: { [MON]: legDone }, swaps: { [MON]: lphc }, logs: [early], timeZone: 'America/New_York', ...WEEK });
    expect(out.swaps[TUE]).toBeUndefined();
    expect(out.extras.map((x) => x.id)).toEqual(['log-leg']);
  });

  it('moves nothing off a workout whose swap is still in progress (as the coach web counts it)', () => {
    const going: SwapLog = { ...lphc, status: 'in_progress' };
    const out = placeRedoneLogs({ week, statuses: { [MON]: legDone }, swaps: { [MON]: going }, logs: [legLog], timeZone: 'UTC', ...WEEK });
    expect(out.statuses[MON]).toEqual(legDone);
    expect(out.swaps[TUE]).toBeUndefined();
    expect(out.extras).toEqual([]);
  });

  it('keeps a log done in another week on its own card (no week would show it)', () => {
    const nextWeek = { ...legLog, startedAt: '2026-12-14T10:00:00Z', finishedAt: '2026-12-14T11:00:00Z' };
    const out = placeRedoneLogs({ week, statuses: { [MON]: legDone }, swaps: { [MON]: lphc }, logs: [nextWeek], timeZone: 'UTC', ...WEEK });
    expect(out.statuses[MON]).toEqual(legDone);
    expect(out.extras).toEqual([]);
  });

  it('carries an in-progress log as Continue on its day', () => {
    const going = { ...legLog, status: 'in_progress', finishedAt: null };
    const out = placeRedoneLogs({ week, statuses: { [MON]: { kind: 'in_progress', logId: 'log-leg' } }, swaps: { [MON]: lphc }, logs: [going], timeZone: 'UTC', ...WEEK });
    expect(out.swaps[TUE]?.status).toBe('in_progress');
  });
});

describe('plannedLogs', () => {
  it('puts the phone’s copies over the server’s and drops discarded and unplanned ones', () => {
    const server = [legLog, { ...legLog, id: 'gone', status: 'discarded' }];
    const local = [{ ...legLog, name: 'Leg Day (phone)' }, { ...legLog, id: 'extra', workoutId: null }, null];
    expect(plannedLogs(server, local).map((l) => [l.id, l.name])).toEqual([['log-leg', 'Leg Day (phone)']]);
  });
});

describe('weekStrip with swaps', () => {
  it('ticks a day whose planned workout was done as a finished swap', () => {
    const strip = weekStrip('2026-12-07', '2026-12-10', null, week, {}, [], { [MON]: lphc, [TUE]: { ...lphc, status: 'in_progress' } });
    expect(strip[0].done).toBe(true);
    expect(strip[1].done).toBe(false);
  });
});

describe('plannedPreviewAction (#68)', () => {
  it('never offers Start on a workout already done as a swap', () => {
    expect(plannedPreviewAction({ status: null, swapLog: lphc, canStart: true, swapLogsRead: true })).toEqual({ kind: 'summary', logId: 'log-lphc' });
    expect(plannedPreviewAction({ status: null, swapLog: { ...lphc, status: 'in_progress' }, canStart: true, swapLogsRead: true })).toEqual({ kind: 'continue', logId: 'log-lphc' });
  });
  it('holds Start while its swap logs are still being read (or offline)', () => {
    expect(plannedPreviewAction({ status: null, swapLog: null, canStart: true, swapLogsRead: false })).toEqual({ kind: 'checking' });
    expect(plannedPreviewAction({ status: null, swapLog: null, canStart: false, swapLogsRead: false })).toEqual({ kind: 'later' });
    expect(plannedPreviewAction({ status: legDone, swapLog: null, canStart: true, swapLogsRead: false })).toEqual({ kind: 'summary', logId: 'log-leg' });
  });
  it('keeps its own log first, then Start or later', () => {
    expect(plannedPreviewAction({ status: legDone, swapLog: lphc, canStart: true, swapLogsRead: true })).toEqual({ kind: 'summary', logId: 'log-leg' });
    expect(plannedPreviewAction({ status: { kind: 'in_progress', logId: 'x' }, swapLog: null, canStart: true, swapLogsRead: true })).toEqual({ kind: 'continue', logId: 'x' });
    expect(plannedPreviewAction({ status: null, swapLog: null, canStart: true, swapLogsRead: true })).toEqual({ kind: 'start' });
    expect(plannedPreviewAction({ status: null, swapLog: null, canStart: false, swapLogsRead: true })).toEqual({ kind: 'later' });
  });
});

describe('swapReadSettled (#68 preview Start)', () => {
  it('settles when the read answers', async () => {
    await expect(swapReadSettled(Promise.resolve([]))).resolves.toBeUndefined();
  });
  it('settles when the read fails (offline): Start comes back', async () => {
    await expect(swapReadSettled(Promise.reject(new Error('offline')))).resolves.toBeUndefined();
  });
  it('settles after the wait when the read hangs', async () => {
    vi.useFakeTimers();
    try {
      let done = false;
      void swapReadSettled(new Promise(() => undefined)).then(() => (done = true));
      await vi.advanceTimersByTimeAsync(SWAP_READ_WAIT_MS - 1);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(done).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
