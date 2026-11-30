import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { configuredFunctions, isExcluded, listFunctions } from './edge-functions';

const root = join(__dirname, '..');

function fixture(dirs: Record<string, string[]>): string {
  const dir = mkdtempSync(join(tmpdir(), 'fns-'));
  for (const [name, files] of Object.entries(dirs)) {
    mkdirSync(join(dir, name));
    for (const f of files) writeFileSync(join(dir, name, f), '');
  }
  return dir;
}

describe('edge functions list', () => {
  it('lists every function in the repo, with nothing undeployable', () => {
    const list = listFunctions(join(root, 'supabase', 'functions'), readFileSync(join(root, 'supabase', 'config.toml'), 'utf8'));
    expect(list.problems).toEqual([]);
    expect(list.names).toEqual(expect.arrayContaining(['accept-invite', 'admin-coach', 'award-workout', 'delete-account', 'send-invite', 'send-push']));
    expect(list.names).not.toContain('_shared');
  });

  it('skips shared and test-only directories', () => {
    expect(isExcluded('_shared')).toBe(true);
    expect(isExcluded('tests')).toBe(true);
    expect(isExcluded('send-push')).toBe(false);
    const dir = fixture({ _shared: ['keys.ts'], tests: ['a.test.ts'], 'send-push': ['index.ts'] });
    expect(listFunctions(dir, '[functions.send-push]\nverify_jwt = false\n')).toEqual({ names: ['send-push'], problems: [] });
  });

  it('fails for a function directory without index.ts or config, and for config without a directory', () => {
    const dir = fixture({ 'new-fn': ['handler.ts'], 'no-config': ['index.ts'] });
    const { names, problems } = listFunctions(dir, '[functions.new-fn]\n[functions.gone]\n');
    expect(names).toEqual([]);
    expect(problems.join('\n')).toMatch(/new-fn: has no index\.ts/);
    expect(problems.join('\n')).toMatch(/no-config: no \[functions\.no-config\]/);
    expect(problems.join('\n')).toMatch(/\[functions\.gone\] but supabase\/functions\/gone does not exist/);
  });

  it('reads the [functions.<name>] sections', () => {
    expect([...configuredFunctions('[functions.a]\nx = 1\n  [functions.b-c]\n[db]\n')]).toEqual(['a', 'b-c']);
  });
});
