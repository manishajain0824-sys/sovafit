import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkRepo, deployLocalCheckProblems, parseWranglerConfig, stripJsonComments, targetProblems, type WranglerConfig } from './wrangler-targets';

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

  describe('the deploy workflow runs the local Worker check on the live host', () => {
    const configs = {
      web: { production: prodWeb, staging: cfg('sovafit-web-staging', ['test.sovafit.app']) },
      admin: { production: cfg('caltracker-admin', ['admin.sovafit.app']), staging: cfg('sovafit-admin-staging', ['test-admin.sovafit.app']) },
    };
    const urls = (site: string) =>
      `      SITE_URL: \${{ inputs.target == 'production' && 'https://${site}' || 'https://test.sovafit.app' }}\n` +
      "      ADMIN_URL: ${{ inputs.target == 'production' && 'https://admin.sovafit.app' || 'https://test-admin.sovafit.app' }}\n";
    const run = (flags: string) =>
      `pnpm exec wrangler dev --config "$config" --port "$port" --ip 127.0.0.1${flags} > log\n` +
      'check web 8799 "$WEB_WRANGLER_CONFIG" "$SITE_URL"\ncheck admin 8798 "$ADMIN_WRANGLER_CONFIG" "$ADMIN_URL"\n';

    it('accepts the live hosts with --local-upstream', () => {
      expect(deployLocalCheckProblems(urls('coach.sovafit.app') + run(' --local-upstream "$host"'), configs)).toEqual([]);
    });

    it('refuses wrangler dev without --local-upstream (run 46379780193: first route staging.sovafit.app, all 301s)', () => {
      expect(deployLocalCheckProblems(urls('coach.sovafit.app') + run(''), configs).join(' ')).toMatch(/--local-upstream/);
    });

    it('refuses a site URL that only redirects or is not a route of its config', () => {
      expect(deployLocalCheckProblems(urls('staging.sovafit.app') + run(' --local-upstream "$host"'), configs).join(' ')).toMatch(/only redirects/);
      expect(deployLocalCheckProblems(urls('other.sovafit.app') + run(' --local-upstream "$host"'), configs).join(' ')).toMatch(/not a route/);
    });
  });

  it('accepts the staging hosts', () => {
    expect(targetProblems('web', prodWeb, cfg('sovafit-web-staging', ['test.sovafit.app']))).toEqual([]);
    expect(targetProblems('admin', cfg('caltracker-admin', ['admin.sovafit.app']), cfg('sovafit-admin-staging', ['test-admin.sovafit.app']))).toEqual([]);
  });
});
