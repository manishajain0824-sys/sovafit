import { describe, expect, it } from 'vitest';
import { checks, problemWith } from './check-worker-routes.mjs';

const base = 'http://127.0.0.1:8799';
const by = (name) => checks(base).find((c) => c.name === name);
const worker = (status, body = '', extra = {}) => ({ status, body, location: null, build: 's:1', router: 'worker', ...extra });

describe('check-worker-routes', () => {
  it('passes worker.ts\'s own answers, whether or not the Worker has its secrets (CI\'s wrangler dev has none)', () => {
    const vouch = by('POST /api/vouch (signed out)');
    expect(problemWith(vouch, worker(401, '{"ok":false,"error":"signed_out"}'), 's:1')).toBeNull();
    expect(problemWith(vouch, worker(503, '{"ok":false,"error":"unavailable"}'), 's:1')).toBeNull();
    expect(problemWith(vouch, worker(403, '{"ok":false,"error":"forbidden"}'), 's:1')).toBeNull();
    expect(problemWith(by('shell /activity (no cookie)'), worker(307, '', { location: 'http://127.0.0.1:8799/sign-in' }), 's:1')).toBeNull();
    expect(problemWith(by('shell /activity (session cookie)'), worker(200, '<!DOCTYPE html><html>'), 's:1')).toBeNull();
  });
  it('fails anything Next.js answers (staging run 46767582496: /api/vouch got the proxy\'s 307 to /sign-in)', () => {
    const vouch = by('POST /api/vouch (signed out)');
    expect(problemWith(vouch, { status: 307, body: '', location: '/sign-in', build: 's:1', router: null }, 's:1')).toMatch(/not answered by worker\.ts/);
    // Next.js's portable /api/vouch route answers the same JSON, but without the router marker.
    expect(problemWith(vouch, { status: 401, body: '{"ok":false,"error":"signed_out"}', location: null, build: 's:1', router: null }, 's:1')).toMatch(/not answered by worker\.ts/);
  });
  it('fails a wrong status, body, page or build', () => {
    expect(problemWith(by('POST /api/vouch (signed out)'), worker(500, '{}'), 's:1')).toMatch(/answered 500/);
    expect(problemWith(by('POST /api/vouch (signed out)'), worker(401, '{"ok":true}'), 's:1')).toMatch(/body/);
    expect(problemWith(by('POST /api/vouch (signed out)'), worker(401, '{"ok":false,"error":"signed_out"}', { build: 's:0' }), 's:1')).toMatch(/X-Sovafit-Build/);
    expect(problemWith(by('shell /activity (session cookie)'), worker(200, 'Not found'), 's:1')).toMatch(/built HTML/);
    expect(problemWith(by('GET /api/vouch'), worker(405, '<html>'), 's:1')).toBe('not JSON');
  });
});
