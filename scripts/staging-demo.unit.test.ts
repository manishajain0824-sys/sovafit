import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The staging demo seed (scripts/staging-demo.sh): refuses before anything is sent, and the token and the demo password
// can only ever go to the Supabase Management API.
const dir = __dirname;
const run = (env: Record<string, string>) => {
  try {
    execFileSync('bash', [join(dir, 'staging-demo.sh')], { env: { PATH: process.env.PATH ?? '', ...env }, stdio: 'pipe' });
    return { code: 0, err: '' };
  } catch (e) {
    const x = e as { status: number; stderr: Buffer };
    return { code: x.status, err: x.stderr.toString() };
  }
};
const ok = { STAGING_SUPABASE_ACCESS_TOKEN: 't', STAGING_DEMO_PASSWORD: 'long-enough-pw' };

describe('staging-demo.sh refuses before sending anything', () => {
  it('refuses the production project', () => {
    const r = run({ ...ok, STAGING_SUPABASE_PROJECT_REF: 'vfjnnofocxbpnhwpvkva' });
    expect(r.code).toBe(1);
  });
  it('refuses any other project', () => {
    const r = run({ ...ok, STAGING_SUPABASE_PROJECT_REF: 'someotherprojectref00' });
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/not the staging project/);
  });
  it('needs the access token', () => {
    expect(run({ STAGING_DEMO_PASSWORD: 'long-enough-pw' }).err).toMatch(/ACCESS_TOKEN/);
  });
  it('needs a password of 8+ characters, and never prints it', () => {
    expect(run({ STAGING_SUPABASE_ACCESS_TOKEN: 't' }).err).toMatch(/STAGING_DEMO_PASSWORD is not set/);
    const r = run({ STAGING_SUPABASE_ACCESS_TOKEN: 't', STAGING_DEMO_PASSWORD: 'short7x' });
    expect(r.err).toMatch(/at least 8/);
    expect(r.err).not.toContain('short7x');
  });
  it('never takes the API address from the environment', () => {
    const sh = readFileSync(join(dir, 'staging-demo.sh'), 'utf8');
    expect(sh).toMatch(/^API=https:\/\/api\.supabase\.com$/m);
    expect(sh).not.toMatch(/SUPABASE_MANAGEMENT_API/);
  });
  it('scrubs the password from errors through the environment, not a command-line argument', () => {
    const sh = readFileSync(join(dir, 'staging-demo.sh'), 'utf8');
    expect(sh).toContain('split(env.STAGING_DEMO_PASSWORD)');
    expect(sh).not.toMatch(/--arg pw/);
  });
});

describe('staging-demo.sql', () => {
  const sql = readFileSync(join(dir, 'staging-demo.sql'), 'utf8');
  it('only names the demo-* accounts (and the coach normalised trial-claim email)', () => {
    expect([...new Set(sql.match(/[a-z-]+@sovafit\.app/g))].sort()).toEqual(['demo-coach@sovafit.app', 'demo-marco@sovafit.app', 'demo-priya@sovafit.app', 'democoach@sovafit.app']);
  });
  it('sets the demo passwords again on a re-run', () => {
    expect(sql).toMatch(/update auth\.users u set encrypted_password[\s\S]*?where u\.email = v_who\.email/);
  });
  it('keeps the password out of the file (placeholder only)', () => {
    expect(sql).toContain('__DEMO_PASSWORD__');
    expect(sql).not.toMatch(/crypt\('[^_]/);
  });
});
