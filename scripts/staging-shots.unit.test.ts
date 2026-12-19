import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = __dirname;
const run = (env: Record<string, string>) => {
  try {
    execFileSync('bash', [join(dir, 'staging-shots.sh')], { env: { PATH: process.env.PATH ?? '', ...env }, stdio: 'pipe' });
    return { code: 0, err: '' };
  } catch (e) {
    const x = e as { status: number; stderr: Buffer };
    return { code: x.status, err: x.stderr.toString() };
  }
};

describe('staging-shots.sh refuses before sending anything', () => {
  it('refuses the production project', () => {
    const r = run({ STAGING_SUPABASE_PROJECT_REF: 'vfjnnofocxbpnhwpvkva', STAGING_SUPABASE_ACCESS_TOKEN: 't', STAGING_SHOTS_PASSWORD: 'longenough1' });
    expect(r.code).toBe(1);
  });
  it('refuses any other project', () => {
    const r = run({ STAGING_SUPABASE_PROJECT_REF: 'someotherprojectref00', STAGING_SUPABASE_ACCESS_TOKEN: 't', STAGING_SHOTS_PASSWORD: 'longenough1' });
    expect(r.code).toBe(1);
  });
  it('needs the token and a password of 8+ characters', () => {
    expect(run({ STAGING_SHOTS_PASSWORD: 'longenough1' }).err).toMatch(/ACCESS_TOKEN/);
    expect(run({ STAGING_SUPABASE_ACCESS_TOKEN: 't' }).err).toMatch(/STAGING_SHOTS_PASSWORD is not set/);
    expect(run({ STAGING_SUPABASE_ACCESS_TOKEN: 't', STAGING_SHOTS_PASSWORD: 'short' }).err).toMatch(/at least 8/);
  });
});

describe('staging-shots.sql', () => {
  const sql = readFileSync(join(dir, 'staging-shots.sql'), 'utf8');
  it('only names the shot-* accounts, never demo-*, the test client or the smoke coach', () => {
    const emails = [...new Set(sql.match(/[a-z-]+@sovafit\.app/g))].sort();
    expect(emails).toEqual(['shot-coach@sovafit.app', 'shot-marco@sovafit.app', 'shot-priya@sovafit.app', 'shotcoach@sovafit.app']);
    expect(sql).not.toMatch(/demo-|test-client|smoke@/);
  });
  it('keeps the password out of the file (placeholder only)', () => {
    expect(sql).toContain('__SHOTS_PASSWORD__');
    expect(sql).not.toMatch(/crypt\('[^_]/);
  });
});
