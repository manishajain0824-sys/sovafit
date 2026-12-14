import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// Builds a throwaway repo with a bare "origin" (main plus refs/pull/7/head) and runs the script inside it.
const script = join(__dirname, 'review-needs-full.sh');
const evalScript = join(__dirname, 'review-record-eval.sh');
const env = {
  ...process.env,
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@example.com',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@example.com',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
};
let root: string;
let dir: string;
const git = (...a: string[]) => execFileSync('git', a, { cwd: dir, env, encoding: 'utf8' }).trim();
const write = (files: Record<string, string>) => {
  for (const [p, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), body);
  }
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'rnf-'));
  dir = join(root, 'work');
  execFileSync('git', ['init', '-q', '--bare', join(root, 'origin.git')], { env });
  execFileSync('git', ['init', '-q', '-b', 'main', dir], { env });
  git('remote', 'add', 'origin', join(root, 'origin.git'));
  mkdirSync(join(dir, 'scripts'));
  copyFileSync(evalScript, join(dir, 'scripts/review-record-eval.sh'));
  write({ 'scripts/old.sh': 'x', 'docs/a.md': 'a' });
  git('add', '-A');
  git('commit', '-q', '-m', 'main');
  git('push', '-q', 'origin', 'main');
  git('fetch', '-q', 'origin');
  git('checkout', '-q', '-b', 'pr');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const run = (change: () => void) => {
  change();
  git('add', '-A');
  git('commit', '-q', '-m', 'pr');
  git('push', '-q', 'origin', 'pr:refs/pull/7/head');
  return execFileSync('bash', [script, '7'], { cwd: dir, env, encoding: 'utf8' });
};

describe('review-needs-full.sh', () => {
  it('flags risky paths and lists only those files', () => {
    const out = run(() => write({ 'apps/web/page.tsx': 'p', 'supabase/migrations/1_a.sql': 's', 'pnpm-lock.yaml': 'l' }));
    expect(out).toContain('NEEDS a full review');
    expect(out).toContain('  supabase/migrations/1_a.sql');
    expect(out).toContain('  pnpm-lock.yaml');
    expect(out).not.toContain('page.tsx');
  });
  it('matches auth and billing anywhere in a path', () => {
    expect(run(() => write({ 'apps/mobile/billing/plan.ts': 'p' }))).toContain('NEEDS a full review');
  });
  it('counts a file renamed out of a risky path', () => {
    const out = run(() => git('mv', 'scripts/old.sh', 'docs/old.sh'));
    expect(out).toContain('NEEDS a full review');
    expect(out).toContain('  scripts/old.sh');
  });
  it('sees a risky file among more than 100 changed files', () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < 150; i++) files[`docs/f${String(i).padStart(3, '0')}.md`] = String(i);
    files['.github/x.yml'] = 'x';
    expect(run(() => write(files))).toContain('NEEDS a full review');
  });
  it('lists non-ASCII risky names unquoted', () => {
    expect(run(() => write({ 'scripts/é.sh': 'x' }))).toContain('  scripts/é.sh');
  });
  it('says no for ordinary files', () => {
    const out = run(() => write({ 'apps/web/page.tsx': 'p' }));
    expect(out).toContain('no risky path');
    expect(out).not.toContain('NEEDS');
  });
  it('rejects a non-numeric argument', () => {
    expect(() => execFileSync('bash', [script, 'abc'], { stdio: 'pipe' })).toThrow();
  });
});
