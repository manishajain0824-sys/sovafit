import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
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
    const r = run({ STAGING_SUPABASE_PROJECT_REF: 'vfjnnofocxbpnhwpvkva', STAGING_SUPABASE_ACCESS_TOKEN: 't', STAGING_SHOTS_FIXTURE: '/nonexistent/x.json' });
    expect(r.code).toBe(1);
  });
  it('refuses any other project', () => {
    const r = run({ STAGING_SUPABASE_PROJECT_REF: 'someotherprojectref00', STAGING_SUPABASE_ACCESS_TOKEN: 't', STAGING_SHOTS_FIXTURE: '/nonexistent/x.json' });
    expect(r.code).toBe(1);
  });
  it('needs the access token, and sends nothing without it', () => {
    expect(run({}).err).toMatch(/ACCESS_TOKEN/);
  });
  it('makes no password file when it refuses', () => {
    const f = join(mkdtempSync(join(tmpdir(), 'shots-')), 'p.json');
    run({ STAGING_SUPABASE_PROJECT_REF: 'vfjnnofocxbpnhwpvkva', STAGING_SUPABASE_ACCESS_TOKEN: 't', STAGING_SHOTS_FIXTURE: f });
    expect(existsSync(f)).toBe(false);
  });
  it('never takes the API address from the environment', () => {
    expect(readFileSync(join(dir, 'staging-shots.sh'), 'utf8')).toMatch(/^API=https:\/\/api\.supabase\.com/m);
  });
  it('uses the shots placeholder mode (the password reaches the SQL)', () => {
    const sh = readFileSync(join(dir, 'staging-shots.sh'), 'utf8');
    expect(sh).toContain('run_sql shots <');
    expect(sh).toContain('$mode == "shots"');
  });
});

describe('staging-shots.sh keeps the password private', () => {
  const sh = readFileSync(join(dir, 'staging-shots.sh'), 'utf8');
  it('never puts the password in a command argument (visible in ps)', () => {
    expect(sh).not.toMatch(/--arg\w*\s+\w+\s+"?\$STAGING_SHOTS_PASSWORD/);
    expect(sh).toContain('password: env.STAGING_SHOTS_PASSWORD');
  });
  it('sets the file to owner-only whether it made the file or found one', () => {
    const afterIf = sh.slice(sh.indexOf('\nfi\n', sh.indexOf('FIXTURE=')));
    expect(afterIf.indexOf('chmod 600 "$FIXTURE"')).toBeGreaterThanOrEqual(0);
    expect(afterIf.indexOf('chmod 600 "$FIXTURE"')).toBeLessThan(afterIf.indexOf('-ge 8'));
  });
});

describe('staging-shots.sql', () => {
  const sql = readFileSync(join(dir, 'staging-shots.sql'), 'utf8');
  it('only names the shot-* accounts, never demo-*, the test client or the smoke coach', () => {
    const emails = [...new Set(sql.match(/[a-z-]+@sovafit\.app/g))].sort();
    expect(emails).toEqual(['shot-coach@sovafit.app', 'shot-marco@sovafit.app', 'shot-priya@sovafit.app', 'shotcoach@sovafit.app']);
    expect(sql).not.toMatch(/demo-|test-client|smoke@/);
  });
  it('resets the shot-* passwords on a re-run', () => {
    expect(sql).toMatch(/update auth\.users u set encrypted_password[\s\S]*?where u\.email = v_who\.email/);
  });
  it('keeps the password out of the file (placeholder only)', () => {
    expect(sql).toContain('__SHOTS_PASSWORD__');
    expect(sql).not.toMatch(/crypt\('[^_]/);
  });
});
