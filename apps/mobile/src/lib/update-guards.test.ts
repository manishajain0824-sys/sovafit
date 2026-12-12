import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { PRODUCTION_SUPABASE_URL, STAGING_SUPABASE_PUBLISHABLE_KEY, STAGING_SUPABASE_URL } from '../../plugins/release-env.js';
// CommonJS, run by scripts/publish-update.sh before an update is uploaded.
import { LIVE_FINGERPRINTS, bundleProblems, fingerprintProblems } from '../../scripts/update-guards.js';

const SCRIPT = path.join(__dirname, '../../scripts/update-guards.js');
const BUILD_19 = '63437534a88d47dcdc7e3e133463cf7ca74f26f9';
const OTHER = 'a'.repeat(40);
// Hermes keeps string literals back to back, with no separator.
const bundle = (...parts: string[]) => `\u0000hermes${parts.join('')}tail`;
const prodBundle = bundle(PRODUCTION_SUPABASE_URL, 'sb_publishable_prodkey', 'phc_abcdefghijklmnopqrstuvwx');
const stagingBundle = bundle(STAGING_SUPABASE_URL, STAGING_SUPABASE_PUBLISHABLE_KEY);

describe('fingerprintProblems (an update must match a live build on its channel)', () => {
  const live = { ios: { production: [{ fingerprint: BUILD_19 }], staging: [{ fingerprint: OTHER }] } };
  it('accepts a fingerprint listed for that branch', () => {
    expect(fingerprintProblems('production', BUILD_19, live)).toEqual([]);
    expect(fingerprintProblems('staging', OTHER, live)).toEqual([]);
  });
  it('refuses one listed only for the other branch, or not at all', () => {
    expect(fingerprintProblems('staging', BUILD_19, live)[0]).toMatch(/would reach nobody/);
    expect(fingerprintProblems('production', 'b'.repeat(40), live)).toHaveLength(1);
    expect(fingerprintProblems('production', BUILD_19, {})).toHaveLength(1);
  });
  it('checks Android fingerprints against the android list only (each platform has its own)', () => {
    const both = { ...live, android: { production: [{ fingerprint: OTHER }] } };
    expect(fingerprintProblems('production', OTHER, both, 'android')).toEqual([]);
    expect(fingerprintProblems('production', BUILD_19, both, 'android')[0]).toMatch(/No live android production build/);
    expect(fingerprintProblems('staging', OTHER, both, 'android')).toHaveLength(1);
    expect(fingerprintProblems('production', OTHER, both, 'ios')).toHaveLength(1);
    expect(fingerprintProblems('production', BUILD_19, both, 'web')[0]).toMatch(/Unknown platform/);
  });
  it('refuses a missing fingerprint or an unknown branch', () => {
    expect(fingerprintProblems('production', '', live)[0]).toMatch(/Could not compute/);
    expect(fingerprintProblems('production', 'undefined', live)).toHaveLength(1);
    expect(fingerprintProblems('main', BUILD_19, live)).toHaveLength(1);
  });
  it('the tracked file lists build 19 for both channels', () => {
    const tracked = JSON.parse(readFileSync(LIVE_FINGERPRINTS, 'utf8')) as Parameters<typeof fingerprintProblems>[2];
    expect(fingerprintProblems('production', BUILD_19, tracked)).toEqual([]);
    expect(fingerprintProblems('staging', BUILD_19, tracked)).toEqual([]);
  });
});

describe('bundleProblems (the exported JS talks only to its branch database)', () => {
  it('accepts each branch with its own values', () => {
    expect(bundleProblems('production', prodBundle)).toEqual([]);
    expect(bundleProblems('staging', stagingBundle)).toEqual([]);
  });
  it('refuses publishing staging with production values', () => {
    const p = bundleProblems('staging', prodBundle);
    expect(p.join(' ')).toMatch(/does not contain the staging Supabase URL/);
    expect(p.join(' ')).toMatch(/points at the production database/);
    expect(p.join(' ')).toMatch(/staging publishable key/);
    expect(p.join(' ')).toMatch(/PostHog/);
  });
  it('refuses publishing production with staging values', () => {
    const p = bundleProblems('production', stagingBundle);
    expect(p.join(' ')).toMatch(/does not contain the production Supabase URL/);
    expect(p.join(' ')).toMatch(/points at the staging database/);
    expect(p.join(' ')).toMatch(/contains the staging publishable key/);
  });
  it('refuses a bundle that mixes in another project', () => {
    expect(bundleProblems('production', bundle(PRODUCTION_SUPABASE_URL, STAGING_SUPABASE_URL))).toHaveLength(1);
    expect(bundleProblems('staging', bundle(stagingBundle, 'https://abcdefghijklmnopqrst.supabase.co'))[0]).toMatch(/unrecognised database/);
    expect(bundleProblems('production', 'no supabase here')).toHaveLength(1);
    expect(bundleProblems('main', prodBundle)).toHaveLength(1);
  });
});

describe('update-guards.js command line (what publish-update.sh runs)', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'update-guards-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const dist = (name: string, contents: string, platform = 'ios') => {
    const js = path.join(dir, name, '_expo', 'static', 'js', platform);
    mkdirSync(js, { recursive: true });
    writeFileSync(path.join(js, 'entry-abc.hbc'), contents, 'latin1');
    return path.join(dir, name);
  };
  const run = (...args: string[]) => {
    try {
      return { code: 0, out: execFileSync('node', [SCRIPT, ...args], { encoding: 'utf8', stdio: 'pipe' }) };
    } catch (e) {
      const err = e as { status: number; stderr: string };
      return { code: err.status, out: err.stderr };
    }
  };

  it('passes matching bundles and fingerprints', () => {
    expect(run('bundle', 'staging', dist('s', stagingBundle)).code).toBe(0);
    expect(run('bundle', 'production', dist('p', prodBundle)).code).toBe(0);
    expect(run('fingerprint', 'production', BUILD_19).code).toBe(0);
  });
  it('exits non-zero on a mismatch, so the script stops before uploading', () => {
    const refused = run('bundle', 'staging', dist('p2', prodBundle));
    expect(refused.code).toBe(1);
    expect(refused.out).toMatch(/production database/);
    expect(run('bundle', 'production', dist('s2', stagingBundle)).code).toBe(1);
    expect(run('bundle', 'production', path.join(dir, 'missing')).out).toMatch(/No iOS bundle/);
    expect(run('fingerprint', 'production', OTHER).code).toBe(1);
    expect(run('nonsense').code).toBe(1);
  });
  it('reads the Android bundle and the android fingerprints with the platform argument; iOS stays the default', () => {
    expect(run('bundle', 'staging', dist('a1', stagingBundle, 'android'), 'android').code).toBe(0);
    expect(run('bundle', 'staging', dist('a2', stagingBundle, 'android')).out).toMatch(/No iOS bundle/);
    expect(run('bundle', 'staging', dist('a3', stagingBundle), 'android').out).toMatch(/No Android bundle/);
    expect(run('bundle', 'staging', dist('a4', prodBundle, 'android'), 'android').code).toBe(1);
    // The iPhone build's fingerprint is never an Android one: an Android update needs its own listed build.
    expect(run('fingerprint', 'production', BUILD_19, 'android').code).toBe(1);
  });
});
