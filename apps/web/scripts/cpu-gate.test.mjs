import { describe, expect, it } from 'vitest';
import { PROBES, ROUNDS, invocations, parseArgs, servedBy, verdict } from './cpu-gate.mjs';

describe('cpu-gate', () => {
  it('reads CPU time and path from Workers Observability events', () => {
    const body = {
      result: {
        events: {
          events: [
            { $workers: { cpuTimeMs: 1, event: { request: { url: 'https://test.sovafit.app/activity', method: 'GET' } }, scriptVersion: { id: 'v1' } } },
            { $workers: { cpuTimeMs: 3, event: { request: { url: 'https://test.sovafit.app/api/vouch', method: 'POST' } } } },
            { $workers: { event: { request: { url: 'https://test.sovafit.app/home' } } } },
          ],
        },
      },
    };
    expect(invocations(body)).toEqual([
      { path: '/activity', method: 'GET', cpuMs: 1, version: 'v1' },
      { path: '/api/vouch', method: 'POST', cpuMs: 3, version: null },
    ]);
    expect(invocations({})).toEqual([]);
  });
  it('fails above the 8 ms budget, passes at or under it (one sample per route: that sample)', () => {
    expect(verdict([{ path: '/activity', method: 'GET', cpuMs: 8 }]).ok).toBe(true);
    expect(verdict([{ path: '/activity', method: 'GET', cpuMs: 8.5 }, { path: '/api/vouch', method: 'POST', cpuMs: 2 }])).toEqual({
      ok: false,
      over: [{ path: '/activity', method: 'GET', cpuMs: 8.5, samples: [8.5] }],
    });
  });
  it('judges each route by the median of its requests: one slow request is noise, a slow route still fails', () => {
    const a = (...ms) => ms.map((cpuMs) => ({ path: '/activity', method: 'GET', cpuMs }));
    // The 19 Dec staging run: one warm /activity at 9 ms among fast ones.
    expect(verdict([...a(2, 9, 1, 2), { path: '/home', method: 'GET', cpuMs: 2 }]).ok).toBe(true);
    // Most requests over: fails, reported with the median and every sample.
    expect(verdict(a(9, 2, 9, 9))).toEqual({ ok: false, over: [{ path: '/activity', method: 'GET', cpuMs: 9, samples: [2, 9, 9, 9] }] });
    // An even count takes the upper middle (the stricter one): 2 and 9 is 9.
    expect(verdict(a(2, 9)).ok).toBe(false);
    // Same path, different method: judged apart.
    expect(verdict([...a(1, 1, 1), { path: '/activity', method: 'POST', cpuMs: 9 }]).over).toEqual([{ path: '/activity', method: 'POST', cpuMs: 9, samples: [9] }]);
  });
  it('asks each route once cold and three times warm', () => {
    expect(ROUNDS).toEqual(['cold', 'warm', 'warm', 'warm']);
  });
  it('measures the shell page and /api/vouch, and parses its flags', () => {
    expect(PROBES.map((p) => p.path)).toEqual(['/activity', '/home', '/clients/00000000-0000-4000-8000-000000000000/training', '/clients/00000000-0000-4000-8000-000000000000/logs/00000000-0000-4000-8000-000000000000', '/api/vouch']);
    expect(parseArgs(['--url', 'https://x', '--strict', '--worker', 'w'])).toEqual({ url: 'https://x', strict: true, worker: 'w' });
  });
  it('only counts answers from the build being checked (the previous version drains for a few seconds)', () => {
    expect(servedBy('staging:abc', 'staging:abc')).toBe(true);
    expect(servedBy('staging:old', 'staging:abc')).toBe(false);
    expect(servedBy(null, 'staging:abc')).toBe(false);
    expect(servedBy(null, undefined)).toBe(true);
  });
});
