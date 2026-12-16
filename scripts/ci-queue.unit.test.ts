import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// Tests scripts/ci-queue.sh with a fake `gh` (no network).
const script = join(__dirname, 'ci-queue.sh');
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ci-queue-'));
  writeFileSync(
    join(dir, 'gh'),
    `#!/usr/bin/env bash
[ -n "\${FAKE_FAIL:-}" ] && { echo "gh: error" >&2; exit 1; }
case "$*" in
  *queued*) echo "\${Q:-0}" ;;
  *in_progress*) echo "\${P:-0}" ;;
  "pr list"*) [ -n "\${PR_FAIL:-}" ] && exit 1; echo 4 ;;
esac
`,
  );
  chmodSync(join(dir, 'gh'), 0o755);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const run = (env: Record<string, string> = {}) =>
  spawnSync('bash', [script], { encoding: 'utf8', env: { PATH: `${dir}:${process.env.PATH ?? ''}`, ...env } });

describe('ci-queue.sh', () => {
  it('prints GREEN, AMBER and RED by active runs', () => {
    expect(run({ Q: '0', P: '2' }).stdout).toBe('GREEN: 2 CI runs active (0 queued, 2 running); 4 open non-draft PRs (cap 10)\n');
    expect(run({ Q: '1', P: '2' }).stdout).toMatch(/^AMBER: 3 /);
    expect(run({ Q: '4', P: '2' }).stdout).toMatch(/^RED: 6 /);
  });

  it('prints UNKNOWN and exits 0 when gh fails', () => {
    const r = run({ FAKE_FAIL: '1' });
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/^UNKNOWN \(treat as AMBER\)/);
    expect(r.stderr).toBe('');
  });

  it('still reports the queue when only the PR count fails', () => {
    const r = run({ PR_FAIL: '1' });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('GREEN: 0 CI runs active');
    expect(r.stdout).toContain('? open non-draft PRs');
  });
});
