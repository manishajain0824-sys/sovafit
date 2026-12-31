import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readLocalStatus, statusValue, localPublicKey, localMailboxUrl, pushTarget } from '../apps/mobile/scripts/local-status';

// apps/mobile/scripts/local-supabase-env.sh: reads `supabase status -o env` once, under `set -euo pipefail`, even
// when status exits non-zero because optional services (studio, imgproxy, …) are stopped (later.md 2026-12-19).
const script = resolve(__dirname, '../apps/mobile/scripts/local-supabase-env.sh');
let dir = '';
afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));

function fakeSupabase(stdout: string, exit: number): string {
  dir = mkdtempSync(join(tmpdir(), 'sb-env-'));
  const bin = join(dir, 'supabase');
  writeFileSync(bin, `#!/usr/bin/env bash\n[ "$1 $2 $3" = "status -o env" ] || exit 9\ncat <<'OUT'\n${stdout}OUT\necho "Stopped services: [supabase_studio supabase_imgproxy]" >&2\nexit ${exit}\n`);
  chmodSync(bin, 0o755);
  return bin;
}
const run = (bin: string) => spawnSync('bash', ['-c', `set -euo pipefail; eval "$(bash '${script}')"; echo "url=$API_URL anon=$ANON_KEY pub=\${PUBLISHABLE_KEY:-}"`], { env: { ...process.env, SUPABASE_BIN: bin }, encoding: 'utf8' });

const ENV = 'ANON_KEY="anon-local"\nAPI_URL="http://127.0.0.1:54321"\nDB_URL="postgresql://postgres:postgres@127.0.0.1:54322/postgres"\nPUBLISHABLE_KEY="sb_publishable_local"\nSERVICE_ROLE_KEY="service-local"\n';

describe('local-supabase-env.sh', () => {
  it('reads the URL and keys when status exits non-zero because optional services are stopped', () => {
    const r = run(fakeSupabase(ENV, 1));
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe('url=http://127.0.0.1:54321 anon=anon-local pub=sb_publishable_local');
  });
  it('prints only API_URL, ANON_KEY and PUBLISHABLE_KEY (never the service role key or DB URL)', () => {
    const r = spawnSync('bash', [script], { env: { ...process.env, SUPABASE_BIN: fakeSupabase(ENV, 0) }, encoding: 'utf8' });
    expect(r.status).toBe(0);
    expect(r.stdout).not.toMatch(/SERVICE_ROLE|DB_URL/);
    expect(r.stdout.trim().split('\n').map((l) => l.split('=')[0]).sort()).toEqual(['ANON_KEY', 'API_URL', 'PUBLISHABLE_KEY']);
  });
  // A check that stops reading at the first match (`printf … | grep -q`) kills the writer with SIGPIPE when lines
  // are still to come, and pipefail then reads a running stack as down: mobile-e2e.sh took the database lock and ran
  // `supabase start` (flaky on a busy machine). A value bigger than the pipe makes that happen every time.
  it('finds the stack however much output follows API_URL', () => {
    const big = `API_URL="http://127.0.0.1:54321"\nANON_KEY="${'a'.repeat(1_000_000)}"\n`;
    const r = spawnSync('bash', [script], { env: { ...process.env, SUPABASE_BIN: fakeSupabase(big, 0) }, encoding: 'utf8', maxBuffer: 4_000_000 });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toBe(big);
  });
  it('exits 3 (stack not running) when status has no API_URL', () => {
    const r = spawnSync('bash', [script], { env: { ...process.env, SUPABASE_BIN: fakeSupabase('', 1) }, encoding: 'utf8' });
    expect(r.status).toBe(3);
    expect(r.stdout).toBe('');
  });
  it('works on a newer CLI that prints PUBLISHABLE_KEY and no ANON_KEY', () => {
    const r = spawnSync('bash', ['-c', `set -euo pipefail; eval "$(bash '${script}')"; echo "anon=\${ANON_KEY:-} pub=\${PUBLISHABLE_KEY:-}"`], {
      env: { ...process.env, SUPABASE_BIN: fakeSupabase('API_URL="http://127.0.0.1:54321"\nPUBLISHABLE_KEY="sb_publishable_local"\n', 1) },
      encoding: 'utf8',
    });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe('anon= pub=sb_publishable_local');
  });
});

// apps/mobile/scripts/local-status.ts: the same tolerant read for e2e-helper.ts, which also needs the service role key
// (so it reads status itself instead of through the shell helper, which never prints that key).
describe('local-status.ts', () => {
  it('keeps the output when status exits non-zero because optional services are stopped', () => {
    const env = readLocalStatus(fakeSupabase(ENV, 1));
    expect(statusValue(env, 'API_URL')).toBe('http://127.0.0.1:54321');
    expect(statusValue(env, 'SERVICE_ROLE_KEY')).toBe('service-local');
    expect(statusValue(env, 'NOPE')).toBeUndefined();
  });
  it('returns empty output when the CLI is missing or the stack is down', () => {
    expect(readLocalStatus(join(tmpdir(), 'no-such-supabase-bin'))).toBe('');
    expect(statusValue(readLocalStatus(fakeSupabase('', 1)), 'API_URL')).toBeUndefined();
  });
  it('takes ANON_KEY, else PUBLISHABLE_KEY (a newer CLI prints no ANON_KEY)', () => {
    expect(localPublicKey((n) => ({ ANON_KEY: 'anon', PUBLISHABLE_KEY: 'pub' })[n])).toBe('anon');
    expect(localPublicKey((n) => ({ PUBLISHABLE_KEY: 'pub' } as Record<string, string>)[n])).toBe('pub');
    expect(localPublicKey(() => undefined)).toBeUndefined();
  });
});

// Two local stacks on one Mac: the helper must read mail and push only where its own run is.
describe('local-status.ts: the mailbox and the simulator of the run', () => {
  const none = () => undefined;
  it('reads the mailbox the stack itself names, MAILPIT_URL first', () => {
    expect(localMailboxUrl((n) => ({ MAILPIT_URL: 'http://127.0.0.1:55324' })[n], 'http://127.0.0.1:55321', undefined)).toBe('http://127.0.0.1:55324');
    expect(localMailboxUrl((n) => ({ INBUCKET_URL: 'http://127.0.0.1:55324' })[n], 'http://127.0.0.1:55321', undefined)).toBe('http://127.0.0.1:55324');
    expect(localMailboxUrl((n) => ({ MAILPIT_URL: 'http://127.0.0.1:55324' })[n], 'http://127.0.0.1:55321', 'http://127.0.0.1:9000')).toBe('http://127.0.0.1:9000');
  });
  it('keeps the usual mailbox for the default stack when status names none', () => {
    expect(localMailboxUrl(none, 'http://127.0.0.1:54321', undefined)).toBe('http://127.0.0.1:54324');
    expect(localMailboxUrl(none, 'http://127.0.0.1:54321', '')).toBe('http://127.0.0.1:54324');
  });
  it("never falls back to the default stack's mailbox for another stack", () => {
    expect(() => localMailboxUrl(none, 'http://127.0.0.1:55321', undefined)).toThrow(/names no mailbox/);
  });
  it("pushes to the run's simulator when it is named, else to the booted one as before", () => {
    expect(pushTarget(undefined)).toBe('booted');
    expect(pushTarget('')).toBe('booted');
    expect(pushTarget('5E7B2B4B-8F58-4D38-81A6-AD2631F6CAB9')).toBe('5E7B2B4B-8F58-4D38-81A6-AD2631F6CAB9');
    expect(() => pushTarget('booted; rm -rf ~')).toThrow(/not a simulator id/);
  });
});
