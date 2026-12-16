import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// Tests .claude/hooks/ci-queue-guard.sh in a throwaway git repo with a fake `gh` (no network).
const hook = join(__dirname, '..', '.claude', 'hooks', 'ci-queue-guard.sh');

let dir: string;
let repo: string;
let bin: string;
const git = (...args: string[]) =>
  spawnSync('git', args, { cwd: repo, encoding: 'utf8' }).stdout.trim();

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ci-guard-'));
  repo = join(dir, 'repo');
  bin = join(dir, 'bin');
  mkdirSync(repo);
  mkdirSync(bin);
  // Fake gh: run list with --branch prints FAKE_INPROG, other run list prints FAKE_QUEUED, pr view prints FAKE_PR.
  writeFileSync(
    join(bin, 'gh'),
    `#!/usr/bin/env bash
[ "\${FAKE_FAIL:-}" = 1 ] && { echo "gh: network down" >&2; exit 1; }
case "$1 $2 $*" in
  "run list"*--branch*) echo "\${FAKE_INPROG:-0}" ;;
  "run list"*) echo "\${FAKE_QUEUED:-0}" ;;
  "pr view"*) printf '%s\\n' "\${FAKE_PR:-}" ;;
esac
`,
  );
  chmodSync(join(bin, 'gh'), 0o755);
  spawnSync('git', ['init', '-q', '-b', 'feature/x'], { cwd: repo });
  spawnSync(
    'git',
    [
      'remote',
      'add',
      'origin',
      'https://github.com/manishajain0824-sys/sovafit.git',
    ],
    { cwd: repo },
  );
  spawnSync(
    'git',
    [
      '-c',
      'user.email=t@t',
      '-c',
      'user.name=t',
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'x',
    ],
    {
      cwd: repo,
    },
  );
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const stamp = () =>
  writeFileSync(
    join(repo, '.git', 'check-ok'),
    `${git('rev-parse', 'HEAD^{tree}')}\n`,
  );
const run = (
  command: string,
  env: Record<string, string> = {},
  input?: string,
  cwd = repo,
) =>
  spawnSync('/bin/bash', [hook], {
    cwd,
    encoding: 'utf8',
    input:
      input ?? JSON.stringify({ tool_name: 'Bash', tool_input: { command } }),
    env: { PATH: `${bin}:${process.env.PATH ?? ''}`, HOME: dir, ...env },
  });

describe('ci-queue-guard.sh', () => {
  it('allows unrelated commands', () => {
    expect(run('ls -la').status).toBe(0);
    expect(run('grep -rn update-branch docs/').status).toBe(0);
    expect(run('echo "git push"').status).toBe(0);
    expect(run('echo "gh pr update-branch 12"').status).toBe(0);
  });

  it('blocks updating a branch from main', () => {
    const r = run('gh pr update-branch 12');
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('only the merge session');
    expect(run('gh api -X PUT repos/o/r/pulls/12/update-branch').status).toBe(
      2,
    );
    expect(run('gh api -X PUT "repos/o/r/pulls/12/update-branch"').status).toBe(
      2,
    );
    expect(run('git status && gh pr update-branch 12').status).toBe(2);
  });

  describe('checks the repo the push runs in, not the session cwd', () => {
    let other: string;
    beforeEach(() => {
      // `other` is an unstamped repo; `repo` is stamped.
      other = join(dir, 'other');
      mkdirSync(other);
      spawnSync('git', ['init', '-q', '-b', 'feature/y'], { cwd: other });
      spawnSync(
        'git',
        [
          'remote',
          'add',
          'origin',
          'https://github.com/manishajain0824-sys/sovafit.git',
        ],
        { cwd: other },
      );
      spawnSync(
        'git',
        [
          '-c',
          'user.email=t@t',
          '-c',
          'user.name=t',
          'commit',
          '-q',
          '--allow-empty',
          '-m',
          'o',
        ],
        {
          cwd: other,
        },
      );
      stamp();
    });

    it('follows a leading cd', () => {
      expect(run(`cd ${repo} && git push`, {}, undefined, other).status).toBe(
        0,
      );
      expect(run(`cd ${other} && git push`).status).toBe(2);
      expect(run(`cd "${other}"; git push -u origin HEAD`).status).toBe(2);
      expect(run('cd ~/other && git push').status).toBe(2);
    });

    it('follows git -C', () => {
      expect(run(`git -C ${repo} push`, {}, undefined, other).status).toBe(0);
      expect(run(`git -C ${other} push`).status).toBe(2);
      expect(run(`cd ${dir} && git -C other push`).status).toBe(2);
    });

    it('fails open when the directory cannot be resolved', () => {
      expect(run('git -C "$WT" push', {}, undefined, other).status).toBe(0);
      expect(
        run('cd $(mktemp -d) && git push', {}, undefined, other).status,
      ).toBe(0);
      expect(
        run(`cd ${dir}/missing && git push`, {}, undefined, other).status,
      ).toBe(0);
      expect(
        run(`pnpm check && cd ${repo} && git push`, {}, undefined, other)
          .status,
      ).toBe(0);
    });
  });

  it('lets the merge session through', () => {
    expect(
      run('gh pr update-branch 12', { SOVAFIT_MERGE_SESSION: '1' }).status,
    ).toBe(0);
    expect(run('git push', { SOVAFIT_MERGE_SESSION: '1' }).status).toBe(0);
  });

  it('blocks a push with no local pass stamp, also when chained', () => {
    const r = run('git push -u origin feature/x');
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('pnpm check:stamp');
    expect(run('pnpm check && git push').status).toBe(2);
  });

  it('allows a stamped push when the queue is quiet', () => {
    stamp();
    expect(run('git push').status).toBe(0);
  });

  it('blocks a stamp for an older tree', () => {
    stamp();
    writeFileSync(join(repo, 'f'), 'x');
    git('add', 'f');
    spawnSync(
      'git',
      ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'y'],
      { cwd: repo },
    );
    expect(run('git push').status).toBe(2);
  });

  it('blocks while CI is still running on the branch', () => {
    stamp();
    const r = run('git push', { FAKE_INPROG: '1' });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('still running on feature/x');
  });

  it('on a RED queue, blocks normal PRs and allows drafts and ready-to-ship', () => {
    stamp();
    const r = run('git push', { FAKE_QUEUED: '7', FAKE_PR: 'owner:b1' });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('RED');
    expect(run('git push', { FAKE_QUEUED: '7', FAKE_PR: 'ok' }).status).toBe(0);
    expect(
      run('git push', { FAKE_QUEUED: '7', FAKE_PR: 'owner:b1\nready-to-ship' })
        .status,
    ).toBe(0);
    expect(
      run('git push', { FAKE_QUEUED: '5', FAKE_PR: 'owner:b1' }).status,
    ).toBe(0);
  });

  it('fails open when gh errors', () => {
    stamp();
    expect(run('git push', { FAKE_FAIL: '1' }).status).toBe(0);
  });

  it('allows pushes in a repo whose origin is not this one', () => {
    spawnSync(
      'git',
      ['remote', 'set-url', 'origin', 'https://github.com/someone/other.git'],
      { cwd: repo },
    );
    expect(run('git push').status).toBe(0);
    spawnSync('git', ['remote', 'remove', 'origin'], { cwd: repo });
    expect(run('git push').status).toBe(0);
  });

  it("matches only this repo's origin (ssh, https, any case), not the sibling sovafit-ops", () => {
    for (const u of [
      'git@github.com:manishajain0824-sys/sovafit.git',
      'https://github.com/manishajain0824-sys/sovafit.git',
      'https://github.com/manishajain0824-sys/sovafit',
      'https://github.com/ManishaJain0824-SYS/Sovafit.git',
    ]) {
      spawnSync('git', ['remote', 'set-url', 'origin', u], { cwd: repo });
      expect(run('git push').status, u).toBe(2);
    }
    for (const u of [
      'git@github.com:manishajain0824-sys/sovafit-ops.git',
      'https://github.com/manishajain0824-sys/sovafit-ops',
    ]) {
      spawnSync('git', ['remote', 'set-url', 'origin', u], { cwd: repo });
      expect(run('git push').status, u).toBe(0);
    }
  });

  it('fails open on bad input, outside a repo, or without jq', () => {
    expect(run('', {}, 'not json').status).toBe(0);
    expect(run('git push', {}, undefined, dir).status).toBe(0);
    const nojq = join(dir, 'nojq');
    mkdirSync(nojq);
    for (const t of ['git', 'grep']) {
      const p = spawnSync('bash', ['-c', `command -v ${t}`], {
        encoding: 'utf8',
      }).stdout.trim();
      symlinkSync(p, join(nojq, t));
    }
    expect(run('git push', { PATH: nojq }).status).toBe(0);
  });
});
