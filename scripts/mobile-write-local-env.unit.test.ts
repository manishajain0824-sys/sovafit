import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// Tests apps/mobile/scripts/write-local-env.sh on a copy (it writes ../.env.local next to its own folder), with a fake
// `supabase` whose `status -o env` prints FAKE_STATUS and exits with FAKE_EXIT (the real CLI exits non-zero when
// optional services are stopped, yet still prints the running stack's values).
const source = join(__dirname, '..', 'apps', 'mobile', 'scripts', 'write-local-env.sh');
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mobile-env-'));
  mkdirSync(join(dir, 'scripts'));
  mkdirSync(join(dir, 'bin'));
  copyFileSync(source, join(dir, 'scripts', 'write-local-env.sh'));
  writeFileSync(join(dir, 'bin', 'supabase'), '#!/usr/bin/env bash\nprintf "%b" "${FAKE_STATUS:-}"\nexit "${FAKE_EXIT:-0}"\n');
  chmodSync(join(dir, 'bin', 'supabase'), 0o755);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const run = (status: string, exit = 0, args: string[] = []) =>
  spawnSync('bash', [join(dir, 'scripts', 'write-local-env.sh'), ...args], {
    encoding: 'utf8',
    env: { PATH: `${join(dir, 'bin')}:${process.env.PATH ?? ''}`, HOME: dir, FAKE_STATUS: status, FAKE_EXIT: String(exit) },
  });
const envFile = () => join(dir, '.env.local');
const written = () => readFileSync(envFile(), 'utf8');

const URL = 'API_URL="http://127.0.0.1:54321"\\n';
const ANON = 'ANON_KEY="anon-test"\\n';
const PUB = 'PUBLISHABLE_KEY="sb_publishable_test"\\n';

describe('apps/mobile write-local-env.sh', () => {
  it('writes the URL and both keys', () => {
    const r = run(URL + ANON + PUB);
    expect(r.status).toBe(0);
    expect(written()).toBe(
      'EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321\n' +
        'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_test\n' +
        'EXPO_PUBLIC_SUPABASE_ANON_KEY=anon-test\n',
    );
  });

  it('still writes when status exits non-zero because optional services are stopped', () => {
    const r = run(URL + ANON + PUB + 'Stopped services: [supabase_studio]\\n', 1);
    expect(r.status).toBe(0);
    expect(written()).toContain('EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321\n');
  });

  it('works with only the publishable key (no legacy anon key)', () => {
    const r = run(URL + PUB);
    expect(r.status).toBe(0);
    expect(written()).toContain('EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_test\n');
    expect(written()).toContain('EXPO_PUBLIC_SUPABASE_ANON_KEY=\n');
  });

  it('puts a phone-reachable host in the URL when one is passed', () => {
    const r = run(URL + ANON, 0, ['192.168.1.20']);
    expect(r.status).toBe(0);
    expect(written()).toContain('EXPO_PUBLIC_SUPABASE_URL=http://192.168.1.20:54321\n');
  });

  it('refuses, writing nothing, when the local stack is not running', () => {
    const r = run('', 1);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('pnpm db:start');
    expect(existsSync(envFile())).toBe(false);
  });

  it('refuses, writing nothing, when the stack prints no public key', () => {
    const r = run(URL);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('no publishable or anon key');
    expect(existsSync(envFile())).toBe(false);
  });
});
