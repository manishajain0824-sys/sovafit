import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const script = join(__dirname, 'ci', 'check-head-counts.mjs');
let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'head-counts-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

function check(code: string, name = 'a.ts') {
  mkdirSync(join(dir, 'fn'), { recursive: true });
  writeFileSync(join(dir, 'fn', name), code);
  const r = spawnSync(process.execPath, [script, dir], { encoding: 'utf8' });
  return { ok: r.status === 0, out: r.stdout + r.stderr };
}

describe('no row counts by HEAD', () => {
  it.each([
    ["in the call", "await db.from('t').select('id', { count: 'exact', head: true });"],
    ['over several lines', "db.from('t').select('id', {\n  count: 'exact',\n  head: true,\n});"],
    ['an rpc', "db.rpc('f', {}, { head: true });"],
    ['options in a variable', "const opts = { count: 'exact', head: true } as const;\ndb.from('t').select('id', opts);"],
    ['the value in a variable', "const o = { count: 'exact', head: onlyCount };"],
    ['short names', 'const o = { count, head };'],
    ['quoted keys', `const o = { "count": "exact", "head": true };`],
    ['set afterwards', "const o: Opts = { count: 'exact' };\no.head = true;"],
    ['set afterwards by name', "o['head'] = true;"],
    ['after a file type like image/*', "const accept = 'image/*';\nconst o = { count: 'exact', head: true };\n/* end */"],
    ['after a comment sign in double quotes', 'const s = "a /* b";\ndb.rpc("f", {}, { head: true }); /* end */'],
    ['after a path in a template over two lines', 'const g = `a\n src/**/*.ts`;\ndb.rpc("f", {}, { head: true }); /* end */'],
    ['after // in a string', "log('a // b', { head: true });"],
  ])('finds it: %s', (_, code) => {
    expect(check(code).ok).toBe(false);
  });

  it('names the file and line', () => {
    expect(check("const a = 1;\nconst o = {\n  count: 'exact',\n  head: true,\n};").out).toContain(join('fn', 'a.ts:4'));
  });

  it.each([
    ['a count with GET', "db.from('t').select('id', { count: 'exact' }).limit(1);"],
    ['a comment', "// never { count: 'exact', head: true }\n/* head: true */ const a = 1;"],
    ["a file's own HEAD request", "fetch(url, { method: 'HEAD' });"],
    ['another head', "const pr = { head: 'abc', base: 'main' }; const x = { head: { sha: 'a' } };"],
    ['head turned off', "const o = { count: 'exact', head: false };"],
    ['a web address before it', "const u = 'https://a.test/x'; const n = 1;"],
  ])('leaves alone: %s', (_, code) => {
    expect(check(code)).toMatchObject({ ok: true });
  });

  it('still reads code after a web address on the same line', () => {
    expect(check("get('https://a.test/x', { head: true });").ok).toBe(false);
  });

  it('fails when it finds no code to read', () => {
    expect(check('nothing', 'a.txt').ok).toBe(false);
  });
});
