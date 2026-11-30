import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkRepo, parseWranglerConfig, stripJsonComments, targetProblems, type WranglerConfig } from './wrangler-targets';

const root = join(__dirname, '..');

const cfg = (name: string, hosts: string[]): WranglerConfig => ({
  name,
  routes: hosts.map((pattern) => ({ pattern, custom_domain: true, zone_name: 'sovafit.app' })),
  services: [{ binding: 'WORKER_SELF_REFERENCE', service: name }],
});
const prodWeb = cfg('caltracker-web-staging', ['staging.sovafit.app', 'coach.sovafit.app', 'sovafit.app']);

describe('wrangler targets', () => {
  it('the repo configs keep staging and production apart, with production routes unchanged', () => {
    expect(checkRepo(root)).toEqual([]);
  });

  it('strips comments but not // inside strings', () => {
    expect(JSON.parse(stripJsonComments('{ // a\n "u": "https://x" /* b */ }'))).toEqual({ u: 'https://x' });
    expect(parseWranglerConfig('{"name":"w" // c\n}').name).toBe('w');
  });

  it('refuses a staging config with a production name or host', () => {
    expect(targetProblems('web', prodWeb, cfg('caltracker-web-staging', ['test.sovafit.app'])).join(' ')).toMatch(/same Worker name/);
    expect(targetProblems('web', prodWeb, cfg('sovafit-web-staging', ['staging.sovafit.app'])).join(' ')).toMatch(/production host staging\.sovafit\.app/);
    expect(targetProblems('web', prodWeb, cfg('sovafit-web-staging', ['coach.sovafit.app'])).join(' ')).toMatch(/production host/);
    expect(targetProblems('web', prodWeb, cfg('sovafit-web-staging', []))).toContain('web: staging has no route.');
  });

  it('refuses a change to the production routes and a wrong self-reference', () => {
    expect(targetProblems('web', cfg('caltracker-web-staging', ['coach.sovafit.app']), cfg('sovafit-web-staging', ['test.sovafit.app'])).join(' ')).toMatch(/production routes changed/);
    const bad = { ...cfg('sovafit-web-staging', ['test.sovafit.app']), services: [{ binding: 'WORKER_SELF_REFERENCE', service: 'caltracker-web-staging' }] };
    expect(targetProblems('web', prodWeb, bad).join(' ')).toMatch(/self-reference/);
  });

  it('accepts the staging hosts', () => {
    expect(targetProblems('web', prodWeb, cfg('sovafit-web-staging', ['test.sovafit.app']))).toEqual([]);
    expect(targetProblems('admin', cfg('caltracker-admin', ['admin.sovafit.app']), cfg('sovafit-admin-staging', ['test-admin.sovafit.app']))).toEqual([]);
  });
});
