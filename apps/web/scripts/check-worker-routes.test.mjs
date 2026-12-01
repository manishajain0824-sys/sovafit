import { describe, expect, it } from 'vitest';
import { checks, problemWith } from './check-worker-routes.mjs';

const base = 'http://127.0.0.1:8799';
const by = (name) => checks(base).find((c) => c.name === name);

describe('check-worker-routes', () => {
  it('passes worker.ts\'s own answers', () => {
    expect(problemWith(by('POST /api/vouch (signed out)'), { status: 401, body: '{"ok":false,"error":"signed_out"}', location: null, build: 's:1' }, 's:1')).toBeNull();
    expect(problemWith(by('shell /activity (no cookie)'), { status: 307, body: '', location: 'http://127.0.0.1:8799/sign-in', build: null }, undefined)).toBeNull();
    expect(problemWith(by('shell /activity (session cookie)'), { status: 200, body: '<!DOCTYPE html><html>', location: null, build: null }, undefined)).toBeNull();
  });
  it('fails what Next.js answers instead (staging run 46767582496: /api/vouch got the proxy\'s 307 to /sign-in)', () => {
    expect(problemWith(by('POST /api/vouch (signed out)'), { status: 307, body: '', location: '/sign-in', build: 's:1' }, 's:1')).toMatch(/answered 307, expected 401/);
    // An answer from another build (the previous version, still draining after a deploy) fails too.
    expect(problemWith(by('POST /api/vouch (signed out)'), { status: 401, body: '{"ok":false,"error":"signed_out"}', location: null, build: 's:0' }, 's:1')).toMatch(/X-Sovafit-Build/);
    expect(problemWith(by('shell /activity (session cookie)'), { status: 200, body: 'Not found', location: null, build: null }, undefined)).toMatch(/built HTML/);
    expect(problemWith(by('GET /api/vouch'), { status: 405, body: '<html>', location: null, build: null }, undefined)).toBe('not JSON');
  });
});
