import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const script = path.join(__dirname, 'ci-functions-serve.sh');
/** A pretend server: notes each start in starts.log, then runs `body` with $n = which start this is. */
function fake(body: string) {
  const dir = mkdtempSync(path.join(tmpdir(), 'serve-'));
  const starts = path.join(dir, 'starts.log');
  const summary = path.join(dir, 'summary.md');
  const args = [script, 'bash', '-c', `echo start >> "${starts}"; n=$(wc -l < "${starts}"); ${body}`];
  const env = { ...process.env, RESTART_PAUSE: '0', GITHUB_STEP_SUMMARY: summary };
  const read = (f: string) => (existsSync(f) ? readFileSync(f, 'utf8').trim().split('\n') : []);
  return { args, env, starts: () => read(starts).length, summary: () => read(summary) };
}

describe('ci-functions-serve.sh', () => {
  it('starts a crashed server again and warns each time', async () => {
    const s = fake('echo "Serving functions on http://x"; [ "$n" -ge 3 ] && exec sleep 30; exit 135');
    const p = spawn('bash', s.args, { env: s.env });
    let err = '';
    p.stderr.on('data', (d: Buffer) => { err += d.toString(); });
    await expect.poll(() => s.starts(), { timeout: 4000 }).toBe(3);
    p.kill('SIGTERM');
    await new Promise((r) => p.on('exit', r));
    expect(err.match(/::warning::The Edge Functions server stopped \(exit 135\)/g)).toHaveLength(2);
    expect(s.summary()).toHaveLength(2);
    expect(s.starts()).toBe(3); // stopped from outside: not started again
  });

  it('a server that never starts fails, after 3 restarts, with its own exit code', () => {
    const s = fake('exit 7');
    const r = spawnSync('bash', s.args, { env: s.env, encoding: 'utf8' });
    expect(r.status).toBe(7);
    expect(s.starts()).toBe(4);
    expect(r.stderr).toContain('::error::');
  });

  it('a server that keeps ending without an error is a failure too', () => {
    const s = fake('exit 0');
    expect(spawnSync('bash', s.args, { env: s.env }).status).toBe(1);
  });
});
