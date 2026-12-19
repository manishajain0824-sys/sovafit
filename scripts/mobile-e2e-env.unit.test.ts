import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readLocalStatus, statusValue, localPublicKey } from '../apps/mobile/scripts/local-status';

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
