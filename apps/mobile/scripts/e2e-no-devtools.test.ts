// mobile-e2e.sh loads scripts/e2e-no-devtools.js into Metro, so a tap on the app's "Open debugger" bar during a
// simulator run cannot open a React Native DevTools window on the Mac. Proved here on a plain Node server, which
// is what Metro is: the ask is answered without reaching the server, and everything else still gets through.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const PRELOAD = join(__dirname, 'e2e-no-devtools.js');
/** Stands in for Metro: counts every request that reaches it, and says which port it listens on. */
const SERVER = `
  let reached = 0;
  const server = require('node:http').createServer((req, res) => {
    reached += 1;
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end(req.url === '/reached' ? String(reached - 1) : 'metro');
  });
  server.listen(0, '127.0.0.1', () => console.log('PORT ' + server.address().port));
`;

let child: ChildProcess | null = null;
afterEach(() => {
  child?.kill();
  child = null;
});

async function metro(preload: boolean): Promise<{ url: string; log: () => string }> {
  let out = '';
  const proc = spawn(process.execPath, [...(preload ? ['--require', PRELOAD] : []), '-e', SERVER], { env: { ...process.env, NODE_OPTIONS: '' } });
  child = proc;
  proc.stderr?.on('data', (d: Buffer) => (out += d.toString()));
  const port = await new Promise<string>((resolve, reject) => {
    proc.stdout?.on('data', (d: Buffer) => {
      const m = /PORT (\d+)/.exec(d.toString());
      if (m) resolve(m[1]);
    });
    proc.once('exit', () => reject(new Error(`the server stopped: ${out}`)));
  });
  return { url: `http://127.0.0.1:${port}`, log: () => out };
}
const reached = async (url: string) => Number(await (await fetch(`${url}/reached`)).text());

describe('e2e-no-devtools.js', () => {
  it('answers "open the debugger" itself, so Metro never opens the window', async () => {
    const { url, log } = await metro(true);
    for (const path of ['/open-debugger', '/open-debugger?device=abc&launchId=1']) {
      const res = await fetch(url + path, { method: 'POST', headers: { 'user-agent': 'Sovafit/1 CFNetwork' } });
      expect(res.status).toBe(200);
      expect(await res.text()).toBe('');
    }
    expect(await reached(url)).toBe(0);
    // Who asked is in the Metro log, so the cause can be found.
    expect(log()).toContain('open-debugger');
    expect(log()).toContain('Sovafit/1 CFNetwork');
  });

  it('lets everything else through', async () => {
    const { url } = await metro(true);
    for (const path of ['/status', '/open-debugger-not', '/json/list', '/index.bundle?platform=ios']) {
      expect(await (await fetch(url + path)).text()).toBe('metro');
    }
    expect(await reached(url)).toBe(4);
  });

  it('without it the ask reaches Metro (what the check above guards against)', async () => {
    const { url } = await metro(false);
    expect(await (await fetch(`${url}/open-debugger`, { method: 'POST' })).text()).toBe('metro');
  });
});

describe('mobile-e2e.sh', () => {
  const script = readFileSync(join(__dirname, 'mobile-e2e.sh'), 'utf8');

  it('starts Metro with it', () => {
    expect(script).toMatch(/NODE_OPTIONS="--require \\"\$MOBILE\/scripts\/e2e-no-devtools\.js\\"[^\n]*\\\n(?:[^\n]*\\\n)*\s*pnpm exec expo start/);
  });

  it('Node still starts when the checkout path has a space in it (the path is quoted inside NODE_OPTIONS)', () => {
    const line = /^\s*(NODE_OPTIONS="--require [^\n]*") \\$/m.exec(script)?.[1];
    expect(line).toBeDefined();
    const dir = mkdtempSync(join(tmpdir(), 'e2e no devtools '));
    try {
      mkdirSync(join(dir, 'scripts'));
      cpSync(PRELOAD, join(dir, 'scripts', 'e2e-no-devtools.js'));
      // The script's own line, run by bash with MOBILE set to a folder whose name has spaces.
      const run = (earlier: string) =>
        execFileSync('bash', ['-c', `${line} "$NODE" -e "console.log(Object.keys(require.cache).some((k) => k.endsWith('e2e-no-devtools.js')) ? 'loaded' : 'missing', process.env.NODE_OPTIONS.endsWith('--no-warnings') ? 'kept' : 'alone')"`], {
          env: { ...process.env, MOBILE: dir, NODE: process.execPath, NODE_OPTIONS: earlier },
          encoding: 'utf8',
        }).trim();
      expect(run('')).toBe('loaded alone');
      expect(run('--no-warnings')).toBe('loaded kept'); // options already set stay, after ours
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('closes, when it ends, only a DevTools window started from its own checkout', () => {
    expect(script).toContain('pkill -f "$ROOT/node_modules/.*debugger-shell/bin/react-native-devtools"');
    expect(script).not.toMatch(/pkill[^\n]*-f "?[^"$\n]*react-native-devtools/); // never by the bare name: another chat's window is theirs
  });
});
