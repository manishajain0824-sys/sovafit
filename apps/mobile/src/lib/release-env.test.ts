import { describe, expect, it } from 'vitest';
// CommonJS, run by Xcode for Release builds (plugins/with-release-guards.js).
import {
  PRODUCTION_SUPABASE_URL,
  STAGING_SUPABASE_PUBLISHABLE_KEY,
  STAGING_SUPABASE_URL,
  channelFromExpoPlist,
  classifyDatabase,
  releaseEnvProblems,
  releaseTargetProblems,
  updateTargetProblems,
} from '../../plugins/release-env.js';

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

describe('the staging project', () => {
  it('is a separate https project with a publishable (never secret) key', () => {
    expect(STAGING_SUPABASE_URL).toMatch(/^https:\/\/[a-z]{20}\.supabase\.co$/);
    expect(STAGING_SUPABASE_URL).not.toBe(PRODUCTION_SUPABASE_URL);
    expect(releaseEnvProblems({ EXPO_PUBLIC_SUPABASE_URL: STAGING_SUPABASE_URL, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: STAGING_SUPABASE_PUBLISHABLE_KEY })).toEqual([]);
    expect(STAGING_SUPABASE_PUBLISHABLE_KEY.startsWith('sb_publishable_')).toBe(true);
  });
});

describe('updateTargetProblems (scripts/publish-update.sh: the update branch matches the database)', () => {
  it('production updates use exactly the production project', () => {
    expect(updateTargetProblems('production', PRODUCTION_SUPABASE_URL)).toEqual({ errors: [], database: 'production' });
    expect(updateTargetProblems('production', `${PRODUCTION_SUPABASE_URL}/`).errors).toEqual([]);
    expect(updateTargetProblems('production', STAGING_SUPABASE_URL).errors[0]).toMatch(/production update must use the production database \(this one bundles the staging database\)/);
    expect(updateTargetProblems('production', undefined).errors).toHaveLength(1);
  });

  it('staging updates use exactly the staging project, never production', () => {
    expect(updateTargetProblems('staging', STAGING_SUPABASE_URL)).toEqual({ errors: [], database: 'staging' });
    expect(updateTargetProblems('staging', PRODUCTION_SUPABASE_URL).errors[0]).toMatch(/staging update must use the staging database \(this one bundles the production database\)/);
    expect(updateTargetProblems('staging', 'http://127.0.0.1:54321').errors).toHaveLength(1);
    expect(updateTargetProblems('staging', 'https://other.supabase.co').errors).toHaveLength(1);
  });

  it('refuses an unknown branch', () => {
    expect(updateTargetProblems('main', PRODUCTION_SUPABASE_URL).errors).toHaveLength(1);
  });

  it('names the database, never the URL from the env', () => {
    expect(classifyDatabase(PRODUCTION_SUPABASE_URL)).toBe('production');
    expect(classifyDatabase(STAGING_SUPABASE_URL)).toBe('staging');
    expect(classifyDatabase('https://secret-host.example.com')).toBe('unknown');
    const all = [updateTargetProblems('production', 'https://secret-host.example.com'), updateTargetProblems('staging', 'https://secret-host.example.com')].flatMap((r) => r.errors);
    expect(all.join(' ')).toMatch(/an unrecognised database/);
    expect(all.join(' ')).not.toMatch(/secret-host|supabase\.co/);
    expect(releaseEnvProblems({ EXPO_PUBLIC_SUPABASE_URL: 'http://secret-host.local', EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_x' }).join(' ')).not.toMatch(/secret-host/);
  });
});

describe('releaseTargetProblems (a Release build talks to the database of its update channel)', () => {
  const prod = { EXPO_PUBLIC_SUPABASE_URL: PRODUCTION_SUPABASE_URL };
  const staging = { EXPO_PUBLIC_SUPABASE_URL: STAGING_SUPABASE_URL };

  it('with no channel or target, a build is production', () => {
    expect(releaseTargetProblems(prod).errors).toEqual([]);
    expect(releaseTargetProblems(staging).errors.join(' ')).toMatch(/production build must use the production database/);
  });

  it('follows the channel in the built Expo.plist', () => {
    expect(releaseTargetProblems(prod, undefined, 'production').errors).toEqual([]);
    expect(releaseTargetProblems(staging, undefined, 'staging').errors).toEqual([]);
    expect(releaseTargetProblems(prod, undefined, 'staging').errors.join(' ')).toMatch(/staging build must use the staging database/);
    expect(releaseTargetProblems(staging, undefined, 'production').errors).toHaveLength(1);
  });

  it('follows SOVAFIT_RELEASE_TARGET (eas.json) and refuses one that disagrees with the channel', () => {
    expect(releaseTargetProblems(staging, 'staging').errors).toEqual([]);
    expect(releaseTargetProblems(staging, 'staging', 'staging').errors).toEqual([]);
    expect(releaseTargetProblems(prod, 'production', 'staging').errors.join(' ')).toMatch(/must match/);
  });

  it('refuses an unknown target or channel', () => {
    expect(releaseTargetProblems(prod, 'prod').errors.join(' ')).toMatch(/production or staging/);
    expect(releaseTargetProblems(prod, undefined, 'main').errors.join(' ')).toMatch(/production or staging/);
  });

  it('reads the channel from an Expo.plist', () => {
    const plist = (c: string) =>
      `<dict><key>EXUpdatesRequestHeaders</key><dict>\n  <key>expo-channel-name</key>\n  <string>${c}</string>\n</dict></dict>`;
    expect(channelFromExpoPlist(plist('production'))).toBe('production');
    expect(channelFromExpoPlist(plist('staging'))).toBe('staging');
    expect(channelFromExpoPlist('<dict><key>EXUpdatesEnabled</key><false/></dict>')).toBeNull();
  });
});
