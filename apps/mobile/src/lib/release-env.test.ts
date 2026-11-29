import { describe, expect, it } from 'vitest';
// CommonJS, run by Xcode for Release builds (plugins/with-release-guards.js).
import { PRODUCTION_SUPABASE_URL, STAGING_SUPABASE_URL, classifyDatabase, releaseEnvProblems, releaseTargetProblems, updateTargetProblems } from '../../plugins/release-env.js';

const jwt = (role: string) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.sig`;

describe('releaseEnvProblems (fails a Release build)', () => {
  it('accepts the hosted project over https with the anon or publishable key', () => {
    expect(releaseEnvProblems({ EXPO_PUBLIC_SUPABASE_URL: 'https://abc.supabase.co', EXPO_PUBLIC_SUPABASE_ANON_KEY: jwt('anon') })).toEqual([]);
    expect(releaseEnvProblems({ EXPO_PUBLIC_SUPABASE_URL: 'https://abc.supabase.co', EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_x' })).toEqual([]);
  });

  it('refuses http, a local address and a missing or bad URL', () => {
    expect(releaseEnvProblems({ EXPO_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321', EXPO_PUBLIC_SUPABASE_ANON_KEY: jwt('anon') })[0]).toContain('must be https');
    expect(releaseEnvProblems({ EXPO_PUBLIC_SUPABASE_URL: 'https://192.168.1.5', EXPO_PUBLIC_SUPABASE_ANON_KEY: jwt('anon') })[0]).toContain('local address');
    expect(releaseEnvProblems({ EXPO_PUBLIC_SUPABASE_URL: 'nope', EXPO_PUBLIC_SUPABASE_ANON_KEY: jwt('anon') })[0]).toContain('missing or not a URL');
    expect(releaseEnvProblems({ EXPO_PUBLIC_SUPABASE_ANON_KEY: jwt('anon') })).toHaveLength(1);
  });

  it('refuses a service-role or secret key', () => {
    expect(releaseEnvProblems({ EXPO_PUBLIC_SUPABASE_URL: 'https://abc.supabase.co', EXPO_PUBLIC_SUPABASE_ANON_KEY: jwt('service_role') })).toHaveLength(1);
    expect(releaseEnvProblems({ EXPO_PUBLIC_SUPABASE_URL: 'https://abc.supabase.co', EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_secret_x' })[0]).toContain('secret key');
    expect(releaseEnvProblems({ EXPO_PUBLIC_SUPABASE_URL: 'https://abc.supabase.co' })[0]).toContain('missing');
  });
});


describe('releaseEnvProblems with the publishable key', () => {
  it('accepts EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY on its own', () => {
    expect(releaseEnvProblems({ EXPO_PUBLIC_SUPABASE_URL: 'https://x.supabase.co', EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_abc' })).toEqual([]);
  });
  it('refuses a secret key in the publishable slot', () => {
    expect(releaseEnvProblems({ EXPO_PUBLIC_SUPABASE_URL: 'https://x.supabase.co', EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_abc' }).join(' ')).toMatch(/secret key/);
  });
});

describe('updateTargetProblems (scripts/publish-update.sh: the update branch matches the database)', () => {
  const STAGING = 'https://newstaging.supabase.co';

  it('production updates use exactly the production project', () => {
    expect(updateTargetProblems('production', PRODUCTION_SUPABASE_URL)).toEqual({ errors: [], warnings: [], database: 'production' });
    expect(updateTargetProblems('production', `${PRODUCTION_SUPABASE_URL}/`).errors).toEqual([]);
    expect(updateTargetProblems('production', STAGING).errors).toHaveLength(1);
    expect(updateTargetProblems('production', undefined).errors).toHaveLength(1);
  });

  it('before a staging project exists, staging updates use production with a loud warning', () => {
    const r = updateTargetProblems('staging', PRODUCTION_SUPABASE_URL, null);
    expect(r.errors).toEqual([]);
    expect(r.warnings[0]).toMatch(/PRODUCTION DATABASE/);
    expect(updateTargetProblems('staging', 'http://127.0.0.1:54321', null).errors).toHaveLength(1);
  });

  it('once a staging project exists, staging updates refuse the production database', () => {
    expect(updateTargetProblems('staging', STAGING, STAGING)).toEqual({ errors: [], warnings: [], database: 'staging' });
    expect(updateTargetProblems('staging', PRODUCTION_SUPABASE_URL, STAGING).errors[0]).toMatch(/must not use the production/);
    expect(updateTargetProblems('staging', 'https://other.supabase.co', STAGING).errors).toHaveLength(1);
  });

  it('refuses an unknown branch', () => {
    expect(updateTargetProblems('main', PRODUCTION_SUPABASE_URL).errors).toHaveLength(1);
  });

  it('names the database, never the URL from the env', () => {
    expect(classifyDatabase(PRODUCTION_SUPABASE_URL, null)).toBe('production');
    expect(classifyDatabase(STAGING, STAGING)).toBe('staging');
    expect(classifyDatabase('https://secret-host.example.com', STAGING)).toBe('unknown');
    const all = [
      updateTargetProblems('production', 'https://secret-host.example.com'),
      updateTargetProblems('staging', 'https://secret-host.example.com', STAGING),
      updateTargetProblems('staging', 'https://secret-host.example.com', null),
      updateTargetProblems('staging', PRODUCTION_SUPABASE_URL, null),
    ].flatMap((r) => [...r.errors, ...r.warnings]);
    expect(all.join(' ')).toMatch(/an unrecognised database/);
    expect(all.join(' ')).not.toMatch(/secret-host|supabase\.co/);
    expect(releaseEnvProblems({ EXPO_PUBLIC_SUPABASE_URL: 'http://secret-host.local', EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_x' }).join(' ')).not.toMatch(/secret-host/);
  });

  it('has no staging project yet (set STAGING_SUPABASE_URL when it exists)', () => {
    expect(STAGING_SUPABASE_URL).toBeNull();
  });
});

describe('releaseTargetProblems (a Release build must talk to its target database)', () => {
  const staging = 'https://abcdefghijklmnopqrst.supabase.co';
  it('a production build (the default) accepts only the production project', () => {
    expect(releaseTargetProblems({ EXPO_PUBLIC_SUPABASE_URL: PRODUCTION_SUPABASE_URL }).errors).toEqual([]);
    expect(releaseTargetProblems({ EXPO_PUBLIC_SUPABASE_URL: staging }).errors.join(' ')).toMatch(/production build must use the production database/);
  });
  it('a staging build follows the update rule: production with a warning until a staging project exists', () => {
    const r = releaseTargetProblems({ EXPO_PUBLIC_SUPABASE_URL: PRODUCTION_SUPABASE_URL }, 'staging', null);
    expect(r.errors).toEqual([]);
    expect(r.warnings.join(' ')).toMatch(/STAGING BUILD USES THE PRODUCTION DATABASE/);
    expect(releaseTargetProblems({ EXPO_PUBLIC_SUPABASE_URL: staging }, 'staging', staging).errors).toEqual([]);
    expect(releaseTargetProblems({ EXPO_PUBLIC_SUPABASE_URL: PRODUCTION_SUPABASE_URL }, 'staging', staging).errors).toHaveLength(1);
  });
  it('refuses an unknown target', () => {
    expect(releaseTargetProblems({ EXPO_PUBLIC_SUPABASE_URL: PRODUCTION_SUPABASE_URL }, 'prod').errors.join(' ')).toMatch(/production or staging/);
  });
});
