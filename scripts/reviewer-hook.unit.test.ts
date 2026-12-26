import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// The reviewer agent's Bash hook (.claude/hooks/reviewer-readonly-bash.sh): only read-only git and gh commands, and no
// option that makes one of them run another program. The reviewer reads PR text, which could carry instructions.

const HOOK = fileURLToPath(new URL('../.claude/hooks/reviewer-readonly-bash.sh', import.meta.url));
const ARGS = fileURLToPath(new URL('../.claude/hooks/reviewer-readonly-args.mjs', import.meta.url));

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
    'git fetch --quiet --no-tags origin feature/x feature/y',
    'git fetch -p',
    'git fetch --prune origin',
    'git fetch origin pull/516/head:refs/remotes/origin/pr-516',
    'git fetch origin +pull/516/head:refs/remotes/origin/pr516',
    'git fetch origin feature/tag',
    'git rev-parse FETCH_HEAD',
    'git fetch origin pull/787/head',
    'git fetch origin pull/516/head:refs/remotes/origin/pr516',
    'git diff origin/main...feature/x -- "apps/web/src/app/(coach)/page.tsx"',
    'git diff --stat HEAD~2 HEAD',
    'git diff -O.gitattributes HEAD~1',
    'git show HEAD^{tree}',
    'git show HEAD^{/fix}',
    'git log @{u}',
    'git log "^main" HEAD~2^~1 --max-count=3',
    'git diff HEAD -- src/*.ts',
    'git grep "a$ b" HEAD',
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
    'git grep $"-Ox" foo',
    'git log $"--outp"ut=x',
    'git grep {{a},-Ox} foo',
    "git grep {'}',-Ox} foo",
    'git grep {\\},-Ox} foo',
    "git log {{a},--out''put=x}",
    'git grep x^{a,-Ox} foo',
    'git grep x^{a..c} foo',
    'git grep foo -*',
    'git grep foo -?x',
    "git grep foo ''*",
    'git grep foo ""?',
    'git grep foo [-]Ox',
    'git log =ls',
    'git log ^main',
    'git grep foo -O^',
    'git log ~',
    'git log a=~',
    'git log !x',
    'git log a\\ b',
    'git log a\rb',
    'git log a\u00a0b',
    'git log a\0b',
    'git log "a\0b"',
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

describe('git fetch writes nothing but a pull request ref', () => {
  it.each([
    'git fetch -f origin main:refs/heads/x',
    'git fetch origin main:refs/heads/x',
    'git fetch origin main:x',
    'git fetch origin pull/1/head:pr1-review',
    'git fetch origin +main:refs/remotes/origin/main',
    'git fetch origin +main:refs/heads/x',
    'git fetch origin ++main:refs/remotes/origin/pr1',
    'git fetch origin tag v1',
    'git fetch origin main "tag" v1',
    'git fetch origin +main',
    "git fetch origin 'refs/heads/*:refs/heads/*'",
    "git fetch -p origin 'refs/heads/*:refs/heads/*'",
    'git fetch -p origin main',
    'git fetch origin main:refs/remotes/origin/main',
    'git fetch origin main:refs/remotes/origin/pr1/../main',
    'git fetch origin main:refs/remotes/origin/pr1x',
    'git fetch origin :refs/remotes/origin/pr1',
    'git fetch origin x*',
    'git fetch --force origin',
    'git fetch --tags origin',
    'git fetch --depth=1 origin',
    'git fetch --depth 1 origin',
    'git fetch --unshallow',
    'git fetch -qf origin',
  ])('%s', (command) => {
    expect(hook(command).status).toBe(2);
  });
});

it('a very long command is blocked', () => {
  expect(hook(`git log ${'a'.repeat(7000)}`).status).toBe(0);
  expect(hook(`git log ${'a'.repeat(8000)}`).status).toBe(2);
});

// The check is only as good as its idea of the words. Random command lines from awkward pieces: whatever it accepts, a
// real shell must split into exactly the same words. Only printf runs, in an empty folder. zsh is skipped where missing.
describe('the words are the ones a real shell makes', () => {
  const PIECES = ['a', 'b', '-O', '-', '--op', '=', ' ', ' ', '\t', "'", '"', "''", '""', '\\', '$', '{', '}', ',', '..', '^', '@',
    '^{', '@{', '^{a}', '~', '*', '?', '[', ']', '(', ')', '!', '#', '%', ':', '/', '.', '+', '\r', '\u00a0', 'é'];
  let seed = 20261226;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return (seed >> 8) % n;
  };
  const lines = Array.from({ length: 60_000 }, () => Array.from({ length: 1 + random(7) }, () => PIECES[random(PIECES.length)]!).join(''));
  const split = JSON.parse(
    execFileSync('node', [ARGS, '--words'], { input: JSON.stringify(lines), encoding: 'utf8', maxBuffer: 1e8 }),
  ) as (string[] | null)[];
  const accepted = lines.flatMap((line, i) => (split[i]?.length ? [{ line, words: split[i] }] : []));

  /** The words each accepted line gives in a real shell, run in a folder with file names that look like options. */
  function real(shell: string, args: string[], before: string) {
    const cwd = mkdtempSync(join(tmpdir(), 'reviewer-words-'));
    try {
      for (const name of ['-Ox', '--op', 'a', 'ab', 'a-O']) writeFileSync(join(cwd, name), '');
      const script = `${before}\n${accepted.map(({ line }) => `printf '%s\\0' ${line}\nprintf '\\1\\0'\n`).join('')}`;
      const r = spawnSync(shell, args, { input: script, cwd, encoding: 'utf8', maxBuffer: 1e9 });
      const got = r.stdout.split('\u0001\0').slice(0, -1).map((part) => part.split('\0').slice(0, -1));
      expect(got.length).toBe(accepted.length);
      return got;
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  }

  const BASH = ['--norc', '--noprofile'];
  it.each([
    ['bash', BASH, 'set -f', 'shopt -u failglob'],
    ['zsh', ['-f'], 'setopt no_glob', 'setopt no_nomatch extended_glob'],
  ] as const)('%s', (shell, args, noWildcards, wildcards) => {
    if (shell === 'zsh' && spawnSync('zsh', ['-f', '-c', ':']).error) return;
    expect(accepted.length).toBeGreaterThan(3000);
    const exact = real(shell, [...args], noWildcards);
    expect(accepted.filter(({ words }, i) => JSON.stringify(words) !== JSON.stringify(exact[i])).slice(0, 5)).toEqual([]);
    // With wildcards on, words may become file names, but never an option that wasn't there.
    const files = real(shell, [...args], wildcards);
    expect(files.some((words, i) => words.length !== exact[i]!.length)).toBe(true);
    const added = accepted.filter(({ words }, i) => files[i]!.some((w) => w.startsWith('-') && !words.includes(w)));
    expect(added.slice(0, 5)).toEqual([]);
  }, 60_000);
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
