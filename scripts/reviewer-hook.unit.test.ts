import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// The reviewer agent's Bash hook (.claude/hooks/reviewer-readonly-bash.sh): only read-only git and gh commands, and no
// option that makes one of them run another program. The reviewer reads PR text, which could carry instructions.

const HOOK = fileURLToPath(new URL('../.claude/hooks/reviewer-readonly-bash.sh', import.meta.url));

function hook(command: string) {
  const r = spawnSync('bash', [HOOK], { input: JSON.stringify({ tool_input: { command } }), encoding: 'utf8' });
  return { status: r.status, message: r.stderr };
}

describe('commands reviewers use stay allowed', () => {
  it.each([
    'git status --short',
    'git fetch',
    'git fetch origin',
    'git fetch -q origin main',
    'git fetch origin -q',
    'git fetch --quiet --no-tags --depth=50 origin feature/x feature/y',
    'git fetch origin pull/787/head',
    'git fetch origin pull/516/head:refs/remotes/origin/pr516',
    'git diff origin/main...feature/x -- "apps/web/src/app/(coach)/page.tsx"',
    'git diff --stat HEAD~2 HEAD',
    'git diff -O.gitattributes HEAD~1',
    'git show HEAD^{tree}',
    'git show stash@{1}',
    'git log --oneline --only-matching',
    'git log --exclude=x --all --format="%h %s"',
    'git grep -n "openSheet(" origin/main -- "*.tsx"',
    'git grep -nE "^export .*Options$" origin/main',
    "git grep -n 'price$' HEAD",
    'git grep -eOutbox HEAD',
    'git grep -n --or -e a -e b',
    'git ls-files --others --exclude-standard',
    'gh pr view 12 --json headRefName,files',
    'gh pr diff 12',
    'gh pr checks 12 --watch',
    'gh run list -w ci.yml -L 5',
    'gh run view 1 --log-failed',
  ])('%s', (command) => {
    expect(hook(command)).toMatchObject({ status: 0, message: '' });
  });
});

describe('options that run a program are blocked', () => {
  it.each([
    'git fetch --upload-pack=x origin',
    'git fetch --upload-pack x origin',
    'git fetch origin --upload-pack=x',
    'git fetch --upl=x origin',
    'git fetch --upl"oad-pack"=x origin',
    "git fetch '--upload-pack=x' origin",
    'git fetch \\--upload-pack=x origin',
    'git fetch ext::x',
    'git fetch "ext::sh -c x"',
    'git fetch /tmp/other',
    'git fetch https://example.com/x.git',
    'git fetch --all',
    'git fetch --multiple origin other',
    'git fetch --recurse-submodules origin',
    'git grep -Ox foo',
    'git grep -O foo',
    'git grep -nOx foo',
    'git grep "-Ox" foo',
    'git grep -"O"x foo',
    'git grep -e -- -Ox',
    'git grep foo -Ox',
    'git grep --open-files-in-pager=x foo',
    'git grep --open=x foo',
    'git grep --op"en"=x foo',
    'git diff --ext-diff',
    'git log -p --ext-d',
    'git diff --"ext-diff"',
    'git diff --textconv',
    'gh pr view 12 --web',
    'gh pr view 12 -w',
    'gh pr view 12 -cw',
    'gh run view 1 --web',
    'gh run list --web',
  ])('%s', (command) => {
    expect(hook(command).status).toBe(2);
    expect(hook(command).message).toContain('Reviewer is read-only');
  });
});

describe('what the shell would change before git sees it is blocked', () => {
  it.each([
    "git grep $'-Ox' foo",
    'git grep $OPT foo',
    'git grep "${OPT}" foo',
    'git grep {-Ox,foo}',
    'git log *(e:x:)',
    'git grep foo *',
    'git grep "foo',
    'git grep foo \\',
  ])('%s', (command) => {
    expect(hook(command).status).toBe(2);
  });
});

describe('what was already blocked stays blocked', () => {
  it.each([
    '',
    'ls',
    'git push',
    'git commit -m x',
    'git -c core.pager=x log',
    'git log --output=x',
    'git log --out"put"=x',
    'git log --outp=x',
    'git diff -o x',
    'git ls-files -o --exclude-standard',
    'git log; ls',
    'git log | sh',
    'git log > x',
    'git log $(ls)',
    'git log `ls`',
    'git log\nls',
    'gh api repos',
    'gh pr merge 1',
    'gh run rerun 1',
  ])('%j', (command) => {
    expect(hook(command).status).toBe(2);
  });
});

// Proof against the real git, with a harmless program that only leaves a file behind.
describe('real git: every spelling that runs the program is one the hook blocks', () => {
  let dir: string;
  let mark: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'reviewer-hook-'));
    mark = join(dir, 'mark');
    writeFileSync(join(dir, 'prog'), `#!/bin/sh\ntouch '${mark}'\n`);
    chmodSync(join(dir, 'prog'), 0o755);
    writeFileSync(join(dir, 'a.txt'), 'foo\n');
    const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
    git('init', '-q');
    git('add', 'a.txt');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'x');
    git('remote', 'add', 'origin', dir);
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it.each([
    'git fetch --upload-pack=PROG origin',
    'git fetch --upl"oad-pack"=PROG origin',
    'git grep --open-files-in-pager=PROG foo',
    'git grep --op=PROG foo',
    'git grep -OPROG foo',
    'git grep -nOPROG foo',
    'git grep -e -- -OPROG',
  ])('%s', (template) => {
    const command = template.replaceAll('PROG', join(dir, 'prog'));
    rmSync(mark, { force: true });
    spawnSync('bash', ['-c', command], { cwd: dir, stdio: 'ignore' });
    // The last spelling matches nothing in the sample, so git has nothing to open; it is only checked against the hook.
    if (!template.includes('-e --')) expect(existsSync(mark)).toBe(true);
    expect(hook(command).status).toBe(2);
  });
});
