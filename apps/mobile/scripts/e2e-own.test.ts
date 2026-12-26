// Two simulator runs on one Mac must share nothing: each has its own simulator, local Supabase stack, Metro port and
// helper ports. scripts/e2e-own.sh holds the two rules that decide it (the lock per stack, one run per simulator),
// run here in real bash; the rest is how mobile-e2e.sh uses them, with today's values for a run that sets nothing.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const OWN = join(__dirname, 'e2e-own.sh');
const RUNNER = readFileSync(join(__dirname, 'mobile-e2e.sh'), 'utf8');

let dir = '';
let holders: ChildProcess[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'e2e-own-'));
});
afterEach(() => {
  for (const h of holders) h.kill('SIGKILL');
  holders = [];
  rmSync(dir, { recursive: true, force: true });
});

/** Runs a line of bash with e2e-own.sh loaded; gives the exit code and what it printed. */
function bash(line: string): { code: number; out: string } {
  try {
    const out = execFileSync('bash', ['-c', `source "${OWN}"; ${line}`], { env: { ...process.env, E2E_CLAIM_DIR: dir }, encoding: 'utf8' });
    return { code: 0, out: out.trim() };
  } catch (e) {
    const failed = e as { status?: number; stdout?: string };
    return { code: failed.status ?? -1, out: (failed.stdout ?? '').trim() };
  }
}

/** A run that has claimed a simulator and is still going. Resolves once the claim is made. */
function runHolding(udid: string): Promise<ChildProcess> {
  const child = spawn('bash', ['-c', `source "${OWN}"; e2e_claim_sim ${udid} && echo claimed && sleep 60`], {
    env: { ...process.env, E2E_CLAIM_DIR: dir },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  holders.push(child);
  return new Promise((resolve, reject) => {
    child.stdout.on('data', (d: Buffer) => {
      if (String(d).includes('claimed')) resolve(child);
    });
    child.on('exit', () => reject(new Error('the holding run ended before it claimed the simulator')));
  });
}

const ended = (child: ChildProcess) =>
  new Promise<void>((resolve) => {
    child.on('exit', () => resolve());
    child.kill('SIGKILL');
  });

describe('the lock the flows hold', () => {
  it('is the one everyone uses today for the default local stack', () => {
    expect(bash('e2e_db_lock 54321').out).toBe('/tmp/sovafit-localdb.lock');
  });

  it("is a stack's own for any other stack, so a run on it never waits for the default stack's run", () => {
    expect(bash('e2e_db_lock 55321').out).toBe('/tmp/sovafit-localdb-55321.lock');
    expect(bash('e2e_db_lock 55399').out).not.toBe(bash('e2e_db_lock 55321').out);
  });
});

describe('one run per simulator', () => {
  it('a second run is refused the simulator a live run has, and gets another simulator', async () => {
    await runHolding('SIM-A');
    expect(bash('e2e_claim_sim SIM-A').code).toBe(1);
    expect(bash('e2e_claim_sim SIM-B').code).toBe(0);
  });

  it('a run that ended without tidying up (killed) does not keep its simulator', async () => {
    const first = await runHolding('SIM-A');
    await ended(first);
    expect(bash('e2e_claim_sim SIM-A').code).toBe(0);
  });

  it('a run may claim its own simulator twice, and gives it back when done', () => {
    expect(bash('e2e_claim_sim SIM-A && e2e_claim_sim SIM-A && e2e_release_sim SIM-A').code).toBe(0);
    expect(existsSync(join(dir, 'sovafit-sim-SIM-A.claim'))).toBe(false);
  });

  it("giving back never removes another run's claim", async () => {
    await runHolding('SIM-A');
    expect(bash('e2e_release_sim SIM-A').code).toBe(0);
    expect(bash('e2e_claim_sim SIM-A').code).toBe(1);
  });
});

describe('mobile-e2e.sh', () => {
  it('keeps the ports everyone uses today for a run that sets nothing', () => {
    expect(RUNNER).toContain('METRO_PORT="${E2E_METRO_PORT:-8081}"');
    expect(RUNNER).toContain('HELPER_PORT="${E2E_HELPER_PORT:-54399}"');
    expect(RUNNER).toContain('PROXY_PORT="${E2E_PROXY_PORT:-54398}"');
  });

  it('takes the lock of the stack it runs on for the flows', () => {
    expect(RUNNER).toMatch(/SUPABASE_PORT="\$\{API_URL##\*:\}"\nDB_LOCK="\$\(e2e_db_lock "\$SUPABASE_PORT"\)"/);
    expect(RUNNER).toContain('lockf -k "$DB_LOCK" maestro --device "$UDID" test');
  });

  it('still stops for another booted simulator unless the run says it has its own', () => {
    expect(RUNNER).toMatch(/\[ -z "\$BOOTED_OTHER" \] \|\| \[ -n "\$\{MOBILE_E2E_OWN_SIM:-\}" \] \|\| fail "another simulator is booted/);
  });

  it('always stops when its simulator is in use by another run, and gives it back at the end', () => {
    expect(RUNNER).toMatch(/e2e_claim_sim "\$UDID" \|\| fail/);
    expect(RUNNER).toMatch(/cleanup\(\) \{[\s\S]*?e2e_release_sim "\$UDID"[\s\S]*?\n\}/);
  });

  // The Debug app asks Metro on 8081 unless told otherwise. A simulator used once on another port must not go on
  // asking there: the next run on it would get another run's app.
  it('points the app at its own Metro port, and back at the usual one otherwise', () => {
    expect(RUNNER).toContain('defaults write "$BUNDLE_ID" RCT_jsLocation "127.0.0.1:$METRO_PORT"');
    expect(RUNNER).toContain('defaults delete "$BUNDLE_ID" RCT_jsLocation');
  });
});
