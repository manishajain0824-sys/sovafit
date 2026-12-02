import { describe, expect, it } from 'vitest';
import { PROBES, invocations, parseArgs, servedBy, verdict } from './cpu-gate.mjs';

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
  it('fails above the 8 ms budget, passes at or under it', () => {
    expect(verdict([{ path: '/activity', method: 'GET', cpuMs: 8 }]).ok).toBe(true);
    expect(verdict([{ path: '/activity', method: 'GET', cpuMs: 8.5 }, { path: '/api/vouch', method: 'POST', cpuMs: 2 }])).toEqual({
      ok: false,
      over: [{ path: '/activity', method: 'GET', cpuMs: 8.5 }],
    });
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
