// Two simulator runs on one Mac must share nothing: each has its own simulator, local Supabase stack, Metro port and
// helper ports. scripts/e2e-own.sh holds the two rules that decide it (the lock per stack, one run per simulator),
// run here in real bash; the rest is how mobile-e2e.sh uses them, with today's values for a run that sets nothing.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const OWN = join(__dirname, 'e2e-own.sh');
const RUNNER = readFileSync(join(__dirname, 'mobile-e2e.sh'), 'utf8');
const REPO = join(__dirname, '..', '..', '..');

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

/** A run that has claimed a simulator and is still going. Resolves once the claim is made. The holder `exec`s its
 * sleep (same process id, so the claim stays live): killing it then leaves no child holding the pipes open. */
function runHolding(udid: string): Promise<ChildProcess> {
  const child = spawn('bash', ['-c', `source "${OWN}"; e2e_claim_sim ${udid} && echo claimed && exec sleep 60`], {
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

  it('of runs that start at the same moment exactly one gets the simulator', async () => {
    const tries = Array.from({ length: 8 }, () => {
      const child = spawn('bash', ['-c', `source "${OWN}"; e2e_claim_sim SIM-A && echo claimed && exec sleep 20`], {
        env: { ...process.env, E2E_CLAIM_DIR: dir },
        stdio: ['ignore', 'pipe', 'inherit'],
      });
      holders.push(child);
      return new Promise<boolean>((resolve) => {
        child.stdout.on('data', (d: Buffer) => String(d).includes('claimed') && resolve(true));
        child.on('exit', () => resolve(false));
      });
    });
    expect((await Promise.all(tries)).filter(Boolean)).toHaveLength(1);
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

describe('the booted simulators', () => {
  const list = (lines: string) => `xcrun() { printf '%s\\n' ${lines}; }; e2e_booted_udids`;
  it('are named by their ids, one a line; none gives nothing', () => {
    const two = bash(list(`'== Devices ==' '    Fake Phone (11111111-2222-3333-4444-555555555555) (Booted)' '    Phone (2) (AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE) (Booted)'`));
    expect(two.out.split('\n')).toEqual(['11111111-2222-3333-4444-555555555555', 'AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE']);
    expect(bash(list(`'== Devices =='`)).out).toBe('');
  });
});

describe("this run's own helper", () => {
  // A stand-in for curl: what answers /whoami on the port.
  const answer = (who: string) => `curl() { echo "${who}"; }`;
  it('is the one that answers with the name this run gave it', () => {
    expect(bash(`${answer('run-1')}; sleep 30 & E2E_HELPER_PID=$!; E2E_HELPER_RUN=run-1; e2e_wait_helper 54399 2; rc=$?; kill $E2E_HELPER_PID; exit $rc`).code).toBe(0);
  });
  it("another run's helper answering on the port is not it", () => {
    expect(bash(`${answer('run-2')}; sleep 30 & E2E_HELPER_PID=$!; E2E_HELPER_RUN=run-1; e2e_wait_helper 54399 1 2>/dev/null; rc=$?; kill $E2E_HELPER_PID; exit $rc`).code).toBe(1);
  });
  it('a helper that has ended is not it, even when its name is answered', () => {
    expect(bash(`${answer('run-1')}; true & E2E_HELPER_PID=$!; wait; E2E_HELPER_RUN=run-1; e2e_wait_helper 54399 1 2>/dev/null`).code).toBe(1);
  });
  it('a run with no name for its helper never matches an empty answer', () => {
    expect(bash(`${answer('')}; sleep 30 & E2E_HELPER_PID=$!; E2E_HELPER_RUN=; e2e_wait_helper 54399 1 2>/dev/null; rc=$?; kill $E2E_HELPER_PID; exit $rc`).code).toBe(1);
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

  it('sets the trap before it claims the simulator, so a run stopped right after the claim still gives it back', () => {
    expect(RUNNER.indexOf('trap cleanup EXIT')).toBeGreaterThan(-1);
    expect(RUNNER.indexOf('trap cleanup EXIT')).toBeLessThan(RUNNER.indexOf('e2e_claim_sim "$UDID" || fail'));
  });

  it('can wait on a heavy-work lock of its own, the shared one when nothing is set', () => {
    expect(RUNNER).toContain('HEAVY_LOCK="${E2E_HEAVY_LOCK:-/tmp/sovafit-heavy.lock}"');
  });

});

// The Debug app finds Metro by a saved setting (wiped by every clearState), then ip.txt inside the app, then
// localhost:8081. A run on another port therefore installs its own copy of the app with its port inside.
describe('the app a run installs', () => {
  let app = '';
  let bin = '';
  const withFakeCodesign = (exit: number) => {
    bin = join(dir, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'codesign'), `#!/usr/bin/env bash\necho "$*" >> "${join(dir, 'codesign.log')}"\nexit ${exit}\n`);
    chmodSync(join(bin, 'codesign'), 0o755);
  };
  const appFor = (port: number) => {
    try {
      const out = execFileSync('bash', ['-c', `source "${OWN}"; e2e_app_for_port "${app}" ${port} "${join(dir, 'copy')}"`], {
        env: { ...process.env, PATH: `${bin}:${process.env.PATH ?? ''}` },
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      return { code: 0, out: out.trim() };
    } catch (e) {
      const failed = e as { status?: number; stdout?: string };
      return { code: failed.status ?? -1, out: (failed.stdout ?? '').trim() };
    }
  };
  beforeEach(() => {
    app = join(dir, 'built', 'Sovafit.app');
    mkdirSync(app, { recursive: true });
    writeFileSync(join(app, 'Sovafit'), 'binary');
    withFakeCodesign(0);
  });

  it('is the built app itself on the usual port: nothing is copied or signed', () => {
    expect(appFor(8081)).toEqual({ code: 0, out: app });
    expect(existsSync(join(dir, 'copy'))).toBe(false);
    expect(existsSync(join(dir, 'codesign.log'))).toBe(false);
  });

  it('is a signed copy with its own Metro address inside on any other port; the built app is left as it was', () => {
    const copy = join(dir, 'copy', 'Sovafit.app');
    expect(appFor(8083)).toEqual({ code: 0, out: copy });
    expect(readFileSync(join(copy, 'ip.txt'), 'utf8')).toBe('127.0.0.1:8083\n');
    expect(readFileSync(join(copy, 'Sovafit'), 'utf8')).toBe('binary');
    expect(readdirSync(app)).toEqual(['Sovafit']);
    expect(readFileSync(join(dir, 'codesign.log'), 'utf8').trim()).toBe(`--force --sign - --preserve-metadata=entitlements ${copy}`);
  });

  it('a built app given as a link is copied as a real folder: the app behind the link is never written to', () => {
    const real = app;
    app = join(dir, 'Link.app');
    symlinkSync(real, app);
    const r = appFor(8083);
    expect(r.code).toBe(0);
    expect(lstatSync(r.out).isSymbolicLink()).toBe(false);
    expect(readFileSync(join(r.out, 'ip.txt'), 'utf8')).toBe('127.0.0.1:8083\n');
    expect(readdirSync(real)).toEqual(['Sovafit']);
    expect(readFileSync(join(dir, 'codesign.log'), 'utf8')).not.toContain(real);
  });

  it('gives no app when the built app is not there', () => {
    app = join(dir, 'nowhere', 'Sovafit.app');
    expect(appFor(8083)).toEqual({ code: 1, out: '' });
  });

  it('a second run on the same folder starts from the built app again, never from the old copy', () => {
    appFor(8083);
    writeFileSync(join(dir, 'copy', 'Sovafit.app', 'left-over'), 'x');
    expect(appFor(8085).code).toBe(0);
    expect(readdirSync(join(dir, 'copy', 'Sovafit.app')).sort()).toEqual(['Sovafit', 'ip.txt']);
    expect(readFileSync(join(dir, 'copy', 'Sovafit.app', 'ip.txt'), 'utf8')).toBe('127.0.0.1:8085\n');
  });

  it('gives no app at all when the copy cannot be signed (an unsigned app loses its keychain: sign-in would fail)', () => {
    rmSync(bin, { recursive: true });
    withFakeCodesign(1);
    expect(appFor(8083)).toEqual({ code: 1, out: '' });
  });
});

// mobile-e2e.sh from start to end, in a copy of the scripts, with stand-ins for the simulator, Maestro, Metro, the
// helper, the Supabase CLI and the locks: each one writes down how it was called.
// Each of these runs the real runner, one to three times, with every tool a bash stand-in: hundreds of processes, up to
// 1.5 s a test on an idle Mac and past the 5 s default on a busy CI runner.
describe('a whole run, with stand-in tools', { timeout: 30_000 }, () => {
  const UDID = '11111111-2222-3333-4444-555555555555';
  const OTHER = 'Other Phone (AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE) (Booted)';
  const FAKE = String.raw`#!/usr/bin/env bash
name=$(basename "$0"); log() { echo "$*" >> "$FAKE_LOG"; }
case $name in
  lockf) while [ $# -gt 0 ]; do case $1 in -k|-s|-n) shift ;; -t) shift 2 ;; *) break ;; esac; done; log "lockf $1"; shift; exec "$@" ;;
  df) printf 'Filesystem 1G-blocks Used Available
/dev/x 400 300 100
' ;;
  supabase) [ -n "$FAKE_API_PORT" ] || exit 1; [ "$1 $2 $3" = "status -o env" ] && printf 'API_URL="http://127.0.0.1:%s"
ANON_KEY="anon-local"
SERVICE_ROLE_KEY="service-local"
' "$FAKE_API_PORT" ;;
  xcrun)
    shift
    case "$1 $2 $3" in
      "list devices booted") [ -z "$FAKE_BOOTED" ] || printf '    %s
' "$FAKE_BOOTED"; exit 0 ;;
      "list devices available") printf '    Fake Phone (%s) (Shutdown)
' "$FAKE_UDID"; exit 0 ;;
    esac
    case $1 in
      install) log "install $3 ip=$(cat "$3/ip.txt" 2>/dev/null || echo none)" ;;
      spawn) log "spawn $*" ;;
      boot|shutdown) log "$1 $2" ;;
    esac ;;
  lsof) for a in "$@"; do for p in $FAKE_BUSY_PORTS; do [ "$a" = "-iTCP:$p" ] && exit 0; done; done; exit 1 ;;
  curl)
    for a in "$@"; do case $a in */whoami) if [ -n "$FAKE_FOREIGN_HELPER" ]; then echo another-run; else cat "$FAKE_LOG.helper" 2>/dev/null; fi ;; esac; done ;;
  codesign) log "codesign $*" ;;
  pnpm)
    key=$SUPABASE_SERVICE_ROLE_KEY; [ -n "$key" ] || key=unset
    mail=$MAILPIT_URL; [ -n "$mail" ] || mail=unset
    log "pnpm $* | url=$SUPABASE_URL sim=$E2E_SIM_UDID relay=$E2E_PROXY_PORT key=$key mail=$mail"
    # The helper stand-in: says which run it belongs to (what /whoami answers) and stays up until the run stops it.
    case "$*" in *"e2e-helper.ts serve"*)
      [ -z "$FAKE_HELPER_DIES" ] || exit 1
      echo "$E2E_HELPER_RUN" > "$FAKE_LOG.helper"; exec sleep 30 ;;
    esac ;;
  maestro) log "maestro $*" ;;
esac
exit 0
`;
  let repo = '';
  let log = '';
  let app = '';

  beforeEach(() => {
    repo = join(dir, 'repo');
    const scripts = join(repo, 'apps', 'mobile', 'scripts');
    mkdirSync(scripts, { recursive: true });
    mkdirSync(join(repo, 'apps', 'mobile', '.maestro'));
    for (const f of ['mobile-e2e.sh', 'run-e2e.sh', 'e2e-own.sh', 'local-supabase-env.sh']) cpSync(join(__dirname, f), join(scripts, f));
    cpSync(join(REPO, 'scripts', 'assert-not-production.sh'), join(repo, 'scripts', 'assert-not-production.sh'));
    cpSync(join(REPO, 'scripts', 'guard'), join(repo, 'scripts', 'guard'), { recursive: true });
    const bin = join(dir, 'fakes');
    mkdirSync(bin);
    for (const tool of ['lockf', 'df', 'supabase', 'xcrun', 'lsof', 'curl', 'codesign', 'pnpm', 'maestro']) {
      writeFileSync(join(bin, tool), FAKE);
      chmodSync(join(bin, tool), 0o755);
    }
    app = join(dir, 'built', 'Sovafit.app');
    mkdirSync(app, { recursive: true });
    log = join(dir, 'calls.log');
    writeFileSync(log, '');
  });

  /** Runs the copy of a runner; gives its exit code, what it said, and every call the stand-ins saw. */
  function run(env: Record<string, string>, script = 'mobile-e2e.sh'): { code: number; said: string; calls: string[] } {
    const home = join(dir, 'home');
    const base = {
      PATH: `${join(dir, 'fakes')}:/usr/bin:/bin`,
      HOME: home,
      JAVA_HOME: join(home, 'java'),
      TMPDIR: join(dir, 'tmp'),
      E2E_CLAIM_DIR: dir,
      FAKE_LOG: log,
      FAKE_UDID: UDID,
      FAKE_BOOTED: '',
      FAKE_API_PORT: '54321',
      MOBILE_E2E_APP: app,
      MOBILE_E2E_DEVICE: 'Fake Phone',
    };
    mkdirSync(join(dir, 'tmp'), { recursive: true });
    // Only what is listed: nothing of the shell the tests run in reaches the script.
    const all: Record<string, string> = { ...base, ...env };
    const done = (code: number, said: string) => ({ code, said, calls: readFileSync(log, 'utf8').trim().split('\n') });
    try {
      return done(
        0,
        execFileSync('bash', [join(repo, 'apps', 'mobile', 'scripts', script), 'smoke/one.yaml'], {
          env: all as NodeJS.ProcessEnv, // Expo's types make NODE_ENV a required key; the script needs none
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        }),
      );
    } catch (e) {
      const failed = e as { status?: number; stdout?: string; stderr?: string };
      return done(failed.status ?? -1, `${failed.stdout ?? ''}${failed.stderr ?? ''}`);
    }
  }
  const one = (calls: string[], start: string) => calls.filter((c) => c.startsWith(start));
  // the short lock a run holds while it looks at and writes its simulator claim
  const claimLock = () => join(dir, `sovafit-sim-${UDID}.claim.lock`);

  it('a run that sets nothing: the built app, port 8081, the shared locks, the usual helper ports', () => {
    const r = run({});
    expect(r.code, r.said).toBe(0);
    expect(one(r.calls, 'lockf')).toEqual(['lockf /tmp/sovafit-heavy.lock', `lockf ${claimLock()}`, 'lockf /tmp/sovafit-localdb.lock']);
    expect(one(r.calls, 'install')).toEqual([`install ${app} ip=none`]);
    expect(one(r.calls, 'codesign')).toEqual([]);
    expect(one(r.calls, 'pnpm exec expo')).toHaveLength(1);
    expect(one(r.calls, 'pnpm exec expo')[0]).toContain('expo start --port 8081 --localhost');
    expect(one(r.calls, 'maestro')[0]).toContain(`--device ${UDID} test -e HELPER_URL=http://127.0.0.1:54399`);
    expect(one(r.calls, 'pnpm exec tsx')[0]).toContain('e2e-helper.ts serve 54399');
  });

  it('a run with everything of its own: its app copy names its Metro, and nothing of the other run is touched', () => {
    const heavy = join(dir, 'heavy-2.lock');
    const r = run({
      E2E_METRO_PORT: '8083',
      E2E_HELPER_PORT: '54499',
      E2E_PROXY_PORT: '54498',
      E2E_HEAVY_LOCK: heavy,
      MOBILE_E2E_OWN_SIM: '1',
      FAKE_BOOTED: OTHER,
      FAKE_API_PORT: '55321',
      // what a shell that worked on the default stack could have left behind
      SUPABASE_URL: 'http://127.0.0.1:54321',
      SUPABASE_SERVICE_ROLE_KEY: 'key-of-the-other-stack',
      MAILPIT_URL: 'http://127.0.0.1:54324',
    });
    expect(r.code, r.said).toBe(0);
    expect(one(r.calls, 'lockf')).toEqual([`lockf ${heavy}`, `lockf ${claimLock()}`, 'lockf /tmp/sovafit-localdb-55321.lock']);
    const installed = one(r.calls, 'install');
    expect(installed).toHaveLength(1);
    expect(installed[0]).toMatch(/^install .*sovafit-e2e-app\.[^/]+\/Sovafit\.app ip=127\.0\.0\.1:8083$/);
    expect(installed[0]).not.toContain(app);
    expect(one(r.calls, 'codesign')).toHaveLength(1);
    // the saved setting is never relied on, and an old one is removed
    expect(r.calls.filter((c) => c.includes('defaults write'))).toEqual([]);
    expect(one(r.calls, `spawn spawn ${UDID} defaults delete app.sovafit.client RCT_jsLocation`)).toHaveLength(1);
    expect(one(r.calls, 'pnpm exec expo')[0]).toContain('expo start --port 8083 --localhost');
    expect(one(r.calls, 'maestro')[0]).toContain(`--device ${UDID} test -e HELPER_URL=http://127.0.0.1:54499`);
    // the helper: this run's stack and simulator, no inherited key or mailbox
    expect(one(r.calls, 'pnpm exec tsx')[0]).toContain(`serve 54499 | url=http://127.0.0.1:55321 sim=${UDID} relay=54498 key=unset mail=unset`);
    // the other run's simulator is never shut down; the copy and the claim are gone at the end
    expect(r.calls.filter((c) => c.startsWith('shutdown') && !c.includes(UDID))).toEqual([]);
    expect(readdirSync(join(dir, 'tmp'))).toEqual([]);
    expect(existsSync(join(dir, `sovafit-sim-${UDID}.claim`))).toBe(false);
    expect(readdirSync(app)).toEqual([]);
  });

  it('another booted simulator still stops a run that did not say it has its own', () => {
    const r = run({ FAKE_BOOTED: OTHER });
    expect(r.code).toBe(1);
    expect(r.said).toContain('another simulator is booted');
    expect(one(r.calls, 'install')).toEqual([]);
    expect(one(r.calls, 'maestro')).toEqual([]);
  });

  it("a simulator another live run has: it stops, names the claim, and leaves that run's claim and simulator alone", async () => {
    await runHolding(UDID);
    const claim = join(dir, `sovafit-sim-${UDID}.claim`);
    const holder = readFileSync(claim, 'utf8').trim();
    const r = run({ MOBILE_E2E_OWN_SIM: '1', E2E_METRO_PORT: '8083' });
    expect(r.code).toBe(1);
    expect(r.said).toContain('is in use by another run');
    expect(r.said).toContain(`${claim}, held by process ${holder}`);
    expect(readFileSync(claim, 'utf8').trim()).toBe(holder);
    expect(r.calls.filter((c) => /^(install|boot|shutdown|maestro)/.test(c))).toEqual([]);
  });
  // run-e2e.sh: the plain runner for an app that is already installed.
  const HELPER = 'pnpm exec tsx scripts/e2e-helper.ts serve';

  const BOOTED = `Fake Phone (${UDID}) (Booted)`;
  const dbLocks = (calls: string[]) => one(calls, 'lockf').filter((c) => c.includes('sovafit-localdb'));
  const claimOf = () => join(dir, `sovafit-sim-${UDID}.claim`);

  it('run-e2e.sh that sets nothing: the one booted simulator (claimed, then given back), the default stack and its lock', () => {
    const r = run({ FAKE_BOOTED: BOOTED }, 'run-e2e.sh');
    expect(r.code, r.said).toBe(0);
    expect(dbLocks(r.calls)).toEqual(['lockf /tmp/sovafit-localdb.lock']);
    expect(one(r.calls, HELPER)).toEqual([`${HELPER} 54399 | url=http://127.0.0.1:54321 sim=${UDID} relay= key=unset mail=unset`]);
    expect(one(r.calls, 'maestro')).toEqual([`maestro --device ${UDID} test -e HELPER_URL=http://127.0.0.1:54399 smoke/one.yaml`]);
    expect(one(r.calls, 'lockf')).toContain(`lockf ${claimLock()}`);
    expect(existsSync(claimOf())).toBe(false);
  });

  it('run-e2e.sh stops when no simulator is booted and none is named', () => {
    const r = run({}, 'run-e2e.sh');
    expect(r.code).toBe(1);
    expect(r.said).toContain('no simulator is booted');
    expect(r.calls.filter((c) => /^(pnpm|maestro)/.test(c))).toEqual([]);
  });

  it("run-e2e.sh: a simulator another live run has: it stops before the helper and the flows, and leaves that run's claim alone", async () => {
    await runHolding(UDID);
    const holder = readFileSync(claimOf(), 'utf8').trim();
    const cases: Record<string, string>[] = [{ FAKE_BOOTED: BOOTED }, { E2E_SIM_UDID: UDID, FAKE_BOOTED: `${BOOTED}\n    ${OTHER}` }];
    for (const env of cases) {
      const r = run(env, 'run-e2e.sh');
      expect(r.code).toBe(1);
      expect(r.said).toContain('is in use by another run');
      expect(r.said).toContain(`${claimOf()}, held by process ${holder}`);
      expect(r.calls.filter((c) => /^(pnpm|maestro)/.test(c))).toEqual([]);
      expect(dbLocks(r.calls)).toEqual([]);
    }
    expect(readFileSync(claimOf(), 'utf8').trim()).toBe(holder);
  });

  // The helper port. Without this a second run on another stack got its "healthy" from the first run's helper, and
  // its flows then reset the first run's database while holding the other stack's lock.
  for (const script of ['run-e2e.sh', 'mobile-e2e.sh']) {
    const env = { FAKE_BOOTED: BOOTED, E2E_HELPER_WAIT_S: '1' };

    it(`${script} stops when its helper port is taken: no helper of its own, no flows, no database lock`, () => {
      const r = run({ ...env, FAKE_BUSY_PORTS: '54399' }, script);
      expect(r.code).toBe(1);
      expect(r.said).toContain('port 54399 is in use');
      expect(one(r.calls, HELPER)).toEqual([]);
      expect(one(r.calls, 'maestro')).toEqual([]);
      expect(dbLocks(r.calls)).toEqual([]);
      expect(existsSync(claimOf())).toBe(false);
    });

    it(`${script} stops when its own helper has ended, whatever answers on the port`, () => {
      const r = run({ ...env, FAKE_HELPER_DIES: '1', FAKE_FOREIGN_HELPER: '1' }, script);
      expect(r.code).toBe(1);
      expect(r.said).toContain("this run's helper ended");
      expect(one(r.calls, 'maestro')).toEqual([]);
      expect(dbLocks(r.calls)).toEqual([]);
      expect(existsSync(claimOf())).toBe(false);
    });

    it(`${script} stops when the answer on its helper port is another run's helper`, () => {
      const r = run({ ...env, FAKE_FOREIGN_HELPER: '1' }, script);
      expect(r.code).toBe(1);
      expect(r.said).toContain("no answer from this run's own helper on port 54399");
      expect(one(r.calls, 'maestro')).toEqual([]);
      expect(dbLocks(r.calls)).toEqual([]);
      expect(existsSync(claimOf())).toBe(false);
    });
  }

  it("run-e2e.sh: the helper and the lock follow this checkout's stack, whatever the shell had from another one", () => {
    const r = run(
      {
        FAKE_API_PORT: '55321',
        E2E_SIM_UDID: UDID,
        E2E_HELPER_PORT: '54499',
        FAKE_BOOTED: `Fake Phone (${UDID}) (Booted)\n    ${OTHER}`,
        SUPABASE_URL: 'http://127.0.0.1:54321',
        SUPABASE_SERVICE_ROLE_KEY: 'key-of-the-other-stack',
        MAILPIT_URL: 'http://127.0.0.1:54324',
      },
      'run-e2e.sh',
    );
    expect(r.code, r.said).toBe(0);
    expect(dbLocks(r.calls)).toEqual(['lockf /tmp/sovafit-localdb-55321.lock']);
    expect(one(r.calls, HELPER)).toEqual([`${HELPER} 54499 | url=http://127.0.0.1:55321 sim=${UDID} relay= key=unset mail=unset`]);
    expect(one(r.calls, 'maestro')).toEqual([`maestro --device ${UDID} test -e HELPER_URL=http://127.0.0.1:54499 smoke/one.yaml`]);
  });

  it('run-e2e.sh stops when several simulators are booted and none is named', () => {
    const r = run({ FAKE_BOOTED: `Fake Phone (${UDID}) (Booted)\n    ${OTHER}` }, 'run-e2e.sh');
    expect(r.code).toBe(1);
    expect(r.said).toContain('more than one simulator is booted');
    expect(r.calls.filter((c) => /^(pnpm|maestro|lockf)/.test(c))).toEqual([]);
  });

  it('run-e2e.sh stops when the local stack is down, instead of using an address the shell had', () => {
    const r = run({ FAKE_API_PORT: '', SUPABASE_URL: 'http://127.0.0.1:54321' }, 'run-e2e.sh');
    expect(r.code).toBe(1);
    expect(r.said).toContain('local Supabase is not running here');
    expect(r.calls.filter((c) => /^(pnpm|maestro|lockf)/.test(c))).toEqual([]);
  });

  it('both runners start and check the helper with the same shared functions, and claim after the trap is set', () => {
    const plain = readFileSync(join(__dirname, 'run-e2e.sh'), 'utf8');
    for (const sh of [plain, RUNNER]) {
      expect(sh).toContain('e2e_port_busy "$');
      expect(sh).toContain('e2e_start_helper "$');
      expect(sh).toContain('e2e_wait_helper "$');
      expect(sh).not.toContain('e2e-helper.ts serve "$');
      expect(sh).not.toMatch(/lsof .*LISTEN/);
      expect(sh.indexOf('trap cleanup EXIT')).toBeGreaterThan(-1);
      expect(sh.indexOf('trap cleanup EXIT')).toBeLessThan(sh.indexOf('e2e_claim_sim "$UDID"'));
      expect(sh.indexOf('e2e_claim_sim "$UDID"')).toBeLessThan(sh.indexOf('e2e_start_helper "$'));
    }
  });

  it("run-e2e.sh skips the lock only for a caller that names this stack's own lock", () => {
    const mine = run({ FAKE_BOOTED: BOOTED, E2E_DB_LOCK_HELD: '/tmp/sovafit-localdb.lock' }, 'run-e2e.sh');
    expect(mine.code, mine.said).toBe(0);
    expect(dbLocks(mine.calls)).toEqual([]);
    expect(one(mine.calls, 'maestro')).toHaveLength(1);

    writeFileSync(log, '');
    for (const held of ['1', '/tmp/sovafit-localdb-55321.lock']) {
      const other = run({ FAKE_BOOTED: BOOTED, E2E_DB_LOCK_HELD: held }, 'run-e2e.sh');
      expect(other.code, other.said).toBe(0);
      expect(other.said).toContain('taking /tmp/sovafit-localdb.lock');
    }
    expect(dbLocks(readFileSync(log, 'utf8').split('\n'))).toEqual(['lockf /tmp/sovafit-localdb.lock', 'lockf /tmp/sovafit-localdb.lock']);
  });
});

describe('the other runners and the helper', () => {
  const read = (...parts: string[]) => readFileSync(join(REPO, ...parts), 'utf8');

  it("visual-tests.sh holds the lock of the stack it runs on, not always the default stack's", () => {
    const sh = read('scripts', 'visual-tests.sh');
    expect(sh).toContain('lockf -k "$(e2e_db_lock "${api_url##*:}")" bash "$0" "$@"');
    expect(sh).not.toContain('lockf -k /tmp/sovafit-localdb.lock');
  });

  it('the lock is the default one when the stack port is not known (stack down)', () => {
    expect(bash('e2e_db_lock ""').out).toBe('/tmp/sovafit-localdb.lock');
    expect(bash('e2e_db_lock').out).toBe('/tmp/sovafit-localdb.lock');
  });

  it("the helper pushes to the run's simulator and reads the mailbox of the run's stack", () => {
    const helper = read('apps', 'mobile', 'scripts', 'e2e-helper.ts');
    expect(helper).toContain("['simctl', 'push', pushTarget(process.env.E2E_SIM_UDID as string | undefined), 'app.sovafit.client', '-']");
    expect(helper).not.toContain('simctl push booted');
    expect(helper).toContain('localMailboxUrl(localStatus, localUrl(), process.env.MAILPIT_URL as string | undefined)');
    expect(helper).not.toContain("?? 'http://127.0.0.1:54324'");
  });

  it('the helper says which run started it, so a run can tell its own helper from another one on the port', () => {
    const helper = read('apps', 'mobile', 'scripts', 'e2e-helper.ts');
    expect(helper).toContain("if (action === 'whoami') return void res.writeHead(200).end(process.env.E2E_HELPER_RUN ?? '');");
  });
});
