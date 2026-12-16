import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// Tests scripts/check-stamp.sh in a throwaway repo with a fake `pnpm` (FAKE_CHECK=fail makes `pnpm check` fail).
const script = join(__dirname, 'check-stamp.sh');
let dir: string;
let repo: string;
const git = (...a: string[]) =>
  spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: repo, encoding: 'utf8' }).stdout.trim();

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'stamp-'));
  repo = join(dir, 'repo');
  mkdirSync(repo);
  mkdirSync(join(dir, 'bin'));
  writeFileSync(join(dir, 'bin', 'pnpm'), '#!/usr/bin/env bash\n[ "${FAKE_CHECK:-}" = fail ] && exit 1\nexit 0\n');
  chmodSync(join(dir, 'bin', 'pnpm'), 0o755);
  git('init', '-q');
  writeFileSync(join(repo, '.gitignore'), 'ignored.txt\n');
  writeFileSync(join(repo, 'a.txt'), 'a');
  git('add', '.');
  git('commit', '-q', '-m', 'x');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const run = (env: Record<string, string> = {}) =>
  spawnSync('bash', [script], {
    cwd: repo,
    encoding: 'utf8',
    env: { PATH: `${join(dir, 'bin')}:${process.env.PATH ?? ''}`, HOME: dir, ...env },
  });
const stampFile = () => join(repo, '.git', 'check-ok');
const stamped = () => existsSync(stampFile()) && readFileSync(stampFile(), 'utf8').includes(git('rev-parse', 'HEAD^{tree}'));

describe('check-stamp.sh', () => {
  it('stamps a clean tree that passes, ignoring git-ignored files', () => {
    writeFileSync(join(repo, 'ignored.txt'), 'x');
    expect(run().status).toBe(0);
    expect(stamped()).toBe(true);
  });

  it('refuses untracked files', () => {
    writeFileSync(join(repo, 'new.test.ts'), 'x');
    const r = run();
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('untracked');
    expect(stamped()).toBe(false);
  });

  it('refuses uncommitted changes', () => {
    writeFileSync(join(repo, 'a.txt'), 'b');
    expect(run().status).toBe(1);
    expect(stamped()).toBe(false);
  });

  it('does not stamp when pnpm check fails', () => {
    expect(run({ FAKE_CHECK: 'fail' }).status).not.toBe(0);
    expect(stamped()).toBe(false);
  });
});
