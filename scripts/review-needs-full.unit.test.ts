import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// Runs scripts/review-needs-full.sh with a fake `gh` that prints the given changed files.
const script = join(__dirname, 'review-needs-full.sh');
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'rnf-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const run = (files: string[]) => {
  const gh = join(dir, 'gh');
  writeFileSync(gh, `#!/usr/bin/env bash\ncat <<'X'\n${files.join('\n')}\nX\n`);
  chmodSync(gh, 0o755);
  return execFileSync('bash', [script, '7'], { env: { ...process.env, GH: gh }, encoding: 'utf8' });
};

describe('review-needs-full.sh', () => {
  it('flags risky paths and lists only those files', () => {
    const out = run(['apps/web/src/page.tsx', 'supabase/migrations/1_a.sql', 'scripts/x.sh', 'pnpm-lock.yaml']);
    expect(out).toContain('NEEDS a full review');
    expect(out).toContain('  supabase/migrations/1_a.sql');
    expect(out).toContain('  scripts/x.sh');
    expect(out).toContain('  pnpm-lock.yaml');
    expect(out).not.toContain('page.tsx');
  });
  it('matches auth and billing anywhere in a path', () => {
    expect(run(['apps/mobile/src/billing/plan.ts'])).toContain('NEEDS a full review');
  });
  it('says no for ordinary files', () => {
    const out = run(['apps/web/src/page.tsx', 'docs/readme.md']);
    expect(out).toContain('no risky path');
    expect(out).not.toContain('NEEDS');
  });
  it('rejects a non-numeric argument', () => {
    expect(() => execFileSync('bash', [script, 'abc'], { stdio: 'pipe' })).toThrow();
  });
});
