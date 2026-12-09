import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// Runs scripts/validate-claude-config.sh against a copy of this repo's .claude/ folder.
const script = join(__dirname, 'validate-claude-config.sh');
const repoClaude = join(__dirname, '..', '.claude');

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'claude-config-'));
  cpSync(repoClaude, join(root, '.claude'), {
    recursive: true,
    filter: (src) => !/^(worktrees|node_modules)([\\/]|$)|settings\.local\.json$/.test(relative(repoClaude, src)),
  });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const run = () => spawnSync('bash', [script, root], { encoding: 'utf8' });
const settingsPath = () => join(root, '.claude', 'settings.json');
interface Settings {
  permissions: { allow: string[]; deny: string[]; defaultMode?: string };
  env: Record<string, string>;
}
const edit = (fn: (s: Settings) => void) => {
  const s = JSON.parse(readFileSync(settingsPath(), 'utf8')) as Settings;
  fn(s);
  writeFileSync(settingsPath(), JSON.stringify(s));
};

describe('validate-claude-config.sh', () => {
  it('passes on the repo configuration', () => {
    const r = run();
    expect(r.stdout + r.stderr).toContain('Claude config OK');
    expect(r.status).toBe(0);
  });

  it('fails on invalid JSON', () => {
    writeFileSync(settingsPath(), '{ nope');
    expect(run().status).not.toBe(0);
  });

  it('fails when a required deny rule is removed', () => {
    edit((s) => {
      s.permissions.deny = s.permissions.deny.filter((r: string) => !r.includes('--admin'));
    });
    const r = run();
    expect(r.status).not.toBe(0);
    expect(r.stdout).toContain('deny rule missing');
  });

  it('fails when deploy is auto-allowed', () => {
    edit((s) => s.permissions.allow.push('Bash(gh workflow run deploy-production*)'));
    expect(run().status).not.toBe(0);
  });

  it('fails on a blanket allow or bypass mode', () => {
    edit((s) => s.permissions.allow.push('Bash(gh *)'));
    expect(run().status).not.toBe(0);
    edit((s) => (s.permissions.defaultMode = 'bypassPermissions'));
    expect(run().stdout).toContain('defaultMode');
  });

  it('fails when the compact window is above 250000', () => {
    edit((s) => (s.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW = '400000'));
    expect(run().status).not.toBe(0);
  });

  it('fails when an agent uses fable', () => {
    writeFileSync(join(root, '.claude', 'agents', 'x.md'), '---\nname: x\nmodel: fable\n---\nhi\n');
    expect(run().stdout).toContain('not allowed');
  });

  it('fails when a secret-like string is present', () => {
    writeFileSync(join(root, '.claude', 'note.md'), 'key ghp_' + 'a'.repeat(30));
    expect(run().status).not.toBe(0);
  });
});
