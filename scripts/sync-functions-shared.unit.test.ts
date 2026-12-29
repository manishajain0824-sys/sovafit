import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const script = path.join(__dirname, 'sync-functions-shared.sh');

/** A pretend checkout with the real script: two source files, one test file, and a symlink that leads to it. */
function checkout() {
  const real = realpathSync(mkdtempSync(path.join(tmpdir(), 'sync-')));
  const repo = path.join(real, 'repo');
  mkdirSync(path.join(repo, 'scripts'), { recursive: true });
  mkdirSync(path.join(repo, 'packages/shared/src/units'), { recursive: true });
  copyFileSync(script, path.join(repo, 'scripts/sync-functions-shared.sh'));
  writeFileSync(path.join(repo, 'packages/shared/src/index.ts'), "export { kg } from './units/kg';\n");
  writeFileSync(path.join(repo, 'packages/shared/src/units/kg.ts'), 'export const kg = 1;\n');
  writeFileSync(path.join(repo, 'packages/shared/src/units/kg.test.ts'), "import { kg } from './kg';\n");
  const link = path.join(real, 'link');
  symlinkSync(repo, link);
  const copy = path.join(repo, 'supabase/functions/_shared/caltracker');
  return { repo, link, copy, real };
}
const run = (root: string, env: NodeJS.ProcessEnv = process.env) =>
  spawnSync('bash', [path.join(root, 'scripts/sync-functions-shared.sh')], { env, encoding: 'utf8' });

describe('sync-functions-shared.sh', () => {
  it('copies the source without tests and adds ".ts" to relative imports', () => {
    const c = checkout();
    const r = run(c.repo);
    expect(r.status).toBe(0);
    expect(readFileSync(path.join(c.copy, 'index.ts'), 'utf8')).toBe("export { kg } from './units/kg.ts';\n");
    expect(existsSync(path.join(c.copy, 'units/kg.ts'))).toBe(true);
    expect(existsSync(path.join(c.copy, 'units/kg.test.ts'))).toBe(false);
    expect(r.stdout).toContain('Synced 2 files');
  });

  it('copies just the same when the checkout is reached through a symlink', () => {
    // macOS cpio refuses to write through a symlink and still exits 0: the copy used to be empty, with "Synced".
    const c = checkout();
    const r = run(c.link);
    expect(r.status).toBe(0);
    expect(readFileSync(path.join(c.copy, 'index.ts'), 'utf8')).toBe("export { kg } from './units/kg.ts';\n");
    expect(existsSync(path.join(c.copy, 'units/kg.ts'))).toBe(true);
  });

  it('fails loudly when the copy is not complete, whatever the copy tool says', () => {
    const c = checkout();
    const bin = path.join(c.real, 'bin');
    mkdirSync(bin);
    // A copy tool that copies nothing and says all is well.
    writeFileSync(path.join(bin, 'cpio'), '#!/bin/sh\ncat > /dev/null\nexit 0\n');
    chmodSync(path.join(bin, 'cpio'), 0o755);
    const r = run(c.repo, { ...process.env, PATH: `${bin}:${process.env.PATH ?? ''}` });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('copied 0 of 2 files');
    expect(r.stdout).not.toContain('Synced');
  });

  it('fails when there is nothing to copy', () => {
    const c = checkout();
    const empty = path.join(c.real, 'empty');
    mkdirSync(path.join(empty, 'scripts'), { recursive: true });
    mkdirSync(path.join(empty, 'packages/shared/src'), { recursive: true });
    copyFileSync(script, path.join(empty, 'scripts/sync-functions-shared.sh'));
    const r = run(empty);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('no source files');
  });
});
