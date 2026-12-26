import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route';

afterEach(() => vi.unstubAllEnvs());

describe('GET /.well-known/apple-app-site-association', () => {
  it('serves the invite paths for this app as JSON, straight (no redirect), with the Team ID from the environment', async () => {
    vi.stubEnv('APPLE_TEAM_ID', 'ABCDE12345');
    vi.stubEnv('APPLE_TEAM_ID_NEW', '');
    const res = GET();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/json');
    expect(res.headers.get('location')).toBeNull();
    const body = (await res.json()) as { applinks: { details: { appIDs: string[]; components: { '/': string }[] }[] } };
    expect(body.applinks.details[0]?.appIDs).toEqual(['ABCDE12345.app.caltracker.client']);
    expect(body.applinks.details[0]?.components.map((c) => c['/'])).toEqual(['/invite/*', '/app/reset']);
  });

  it('lists the old and the new app while both teams are set, and only the new one once the old id is removed', async () => {
    vi.stubEnv('APPLE_TEAM_ID', 'ABCDE12345');
    vi.stubEnv('APPLE_TEAM_ID_NEW', '2FLKGUL793');
    type Body = { applinks: { details: { appIDs: string[] }[] } };
    expect(((await GET().json()) as Body).applinks.details[0]?.appIDs).toEqual([
      'ABCDE12345.app.caltracker.client',
      '2FLKGUL793.app.sovafit.client',
    ]);
    vi.stubEnv('APPLE_TEAM_ID', '');
    expect(((await GET().json()) as Body).applinks.details[0]?.appIDs).toEqual(['2FLKGUL793.app.sovafit.client']);
  });

  it('is not found while the Team ID is missing or malformed (never a wrong file iOS would cache)', () => {
    vi.stubEnv('APPLE_TEAM_ID', '');
    vi.stubEnv('APPLE_TEAM_ID_NEW', '');
    expect(GET().status).toBe(404);
    vi.stubEnv('APPLE_TEAM_ID', 'not-a-team');
    vi.stubEnv('APPLE_TEAM_ID_NEW', 'nope');
    expect(GET().status).toBe(404);
  });

  it('adds webcredentials for the new app only, and leaves applinks as they were', async () => {
    vi.stubEnv('APPLE_TEAM_ID', 'ABCDE12345');
    vi.stubEnv('APPLE_TEAM_ID_NEW', '2FLKGUL793');
    const res = GET();
    expect(res.headers.get('content-type')).toBe('application/json');
    const text = await res.text();
    const body = JSON.parse(text) as { webcredentials: unknown; applinks: { details: { appIDs: string[]; components: unknown[] }[] } };
    expect(body.webcredentials).toEqual({ apps: ['2FLKGUL793.app.sovafit.client'] });
    expect(JSON.stringify(body.webcredentials)).not.toContain('caltracker');
    expect(body.applinks.details[0]?.appIDs).toEqual(['ABCDE12345.app.caltracker.client', '2FLKGUL793.app.sovafit.client']);
    expect(body.applinks.details[0]?.components).toHaveLength(2);
  });
});
