import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// Tests scripts/board.sh with a fake `gh` that prints a fixed PR list (no network).
const script = join(__dirname, 'board.sh');
const head = 'a'.repeat(40);
const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString().replace(/\.\d+Z$/, 'Z');
const prs = [
  {
    number: 1,
    isDraft: false,
    labels: [{ name: 'owner:b1' }, { name: 'ready-to-ship' }],
    mergeStateStatus: 'BEHIND',
    headRefOid: head,
    updatedAt: hoursAgo(30),
    statusCheckRollup: [
      { name: 'unit', conclusion: 'FAILURE' },
      { name: 'review-record', conclusion: 'FAILURE' },
      { context: 'ext', state: 'ERROR' },
      { name: 'lint', conclusion: 'SUCCESS' },
    ],
    comments: [{ body: `Review-Record: sha=${head} reviewer=x scope=full verdict=approve\nok` }],
  },
  {
    number: 2,
    isDraft: true,
    labels: [],
    mergeStateStatus: 'DIRTY',
    headRefOid: 'b'.repeat(40),
    updatedAt: hoursAgo(1),
    statusCheckRollup: [],
    comments: [{ body: `Review-Record: sha=${head} reviewer=x scope=full verdict=approve` }],
  },
  {
    number: 3,
    isDraft: false,
    labels: [{ name: 'owner:luis' }, { name: 'hold' }],
    mergeStateStatus: 'CLEAN',
    headRefOid: head,
    updatedAt: hoursAgo(2),
    statusCheckRollup: null,
    comments: [{ body: `Review-Record: sha=${head} reviewer=x scope=full verdict=fix-first` }],
  },
];

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'board-'));
  writeFileSync(join(dir, 'prs.json'), JSON.stringify(prs));
  writeFileSync(join(dir, 'gh'), `#!/usr/bin/env bash\n[ -n "\${FAKE_FAIL:-}" ] && exit 1\ncat "${dir}/prs.json"\n`);
  chmodSync(join(dir, 'gh'), 0o755);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const run = (args: string[] = [], env: Record<string, string> = {}) =>
  spawnSync('bash', [script, ...args], {
    encoding: 'utf8',
    env: { PATH: `${dir}:${process.env.PATH ?? ''}`, HOME: dir, ...env },
  });
const lines = (args: string[] = []) => run(args).stdout.trim().split('\n');

describe('board.sh', () => {
  it('prints one line per PR and a caps line', () => {
    const out = lines();
    expect(out).toHaveLength(4);
    expect(out[0]).toBe('#1 owner:b1 ready-to-ship behind fail=2 record=yes 30h');
    expect(out[1]).toBe('#2 - draft conflicts fail=0 record=no 1h');
    expect(out[2]).toBe('#3 owner:luis hold clean fail=0 record=fix-first 2h');
    expect(out[3]).toMatch(/^caps: open 2\/12 \(no hold\), non-draft 1\/10, ready-to-ship 1\/6, hold 1; worktrees 0;/);
  });

  it('filters by owner, ready, unowned and stale', () => {
    expect(lines(['--owner', 'luis'])[0]).toMatch(/^#3 /);
    expect(lines(['--owner', 'owner:b1'])[0]).toMatch(/^#1 /);
    expect(lines(['--ready'])).toHaveLength(2);
    expect(lines(['--unowned'])[0]).toMatch(/^#2 /);
    const s = lines(['--stale', '24']);
    expect(s).toHaveLength(2);
    expect(s[0]).toMatch(/^#1 /);
  });

  it('rejects bad options and reports a gh failure', () => {
    expect(run(['--stale', 'x']).status).toBe(2);
    expect(run(['--nope']).status).toBe(2);
    for (const flag of ['--owner', '--stale']) {
      const r = run([flag]);
      expect(r.status).toBe(2);
      expect(r.stderr).toContain('Usage: board.sh');
      expect(r.stderr).not.toContain('unbound');
    }
    expect(run([], { FAKE_FAIL: '1' }).status).toBe(2);
  });
});
