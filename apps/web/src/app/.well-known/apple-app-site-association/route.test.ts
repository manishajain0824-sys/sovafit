import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route';

afterEach(() => vi.unstubAllEnvs());

describe('GET /.well-known/apple-app-site-association', () => {
  it('serves the invite paths for this app as JSON, straight (no redirect), with the Team ID from the environment', async () => {
    vi.stubEnv('APPLE_TEAM_ID', 'ABCDE12345');
    const res = GET();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/json');
    expect(res.headers.get('location')).toBeNull();
    const body = (await res.json()) as { applinks: { details: { appIDs: string[]; components: { '/': string }[] }[] } };
    expect(body.applinks.details[0]?.appIDs).toEqual(['ABCDE12345.app.caltracker.client']);
    expect(body.applinks.details[0]?.components.map((c) => c['/'])).toEqual(['/invite/*']);
  });

  it('is not found while the Team ID is missing or malformed (never a wrong file iOS would cache)', () => {
    vi.stubEnv('APPLE_TEAM_ID', '');
    expect(GET().status).toBe(404);
    vi.stubEnv('APPLE_TEAM_ID', 'not-a-team');
    expect(GET().status).toBe(404);
  });
});
