import { Buffer } from 'node:buffer';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { findSecrets } from './check-bundle-secrets.mjs';

const jwt = (role) =>
  ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({ iss: 'supabase', role })).toString('base64url'), 'c2ln'].join('.');

let dir;
const bundle = (content) => {
  dir = mkdtempSync(join(tmpdir(), 'bundle-'));
  mkdirSync(join(dir, 'chunks'));
  writeFileSync(join(dir, 'chunks', 'a.js'), content);
  return dir;
};
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('the admin build holds no secret key', () => {
  it('passes a bundle with only public keys and the bare prefix', () => {
    expect(findSecrets(bundle(`k="sb_publishable_abcdefghijklmnop";p.startsWith("sb_secret_");t="${jwt('anon')}"`))).toEqual([]);
  });
  it('finds a secret key', () => {
    expect(findSecrets(bundle('const k="sb_secret_abcdefghijklmnop";'))).toEqual([join(dir, 'chunks', 'a.js')]);
  });
  it('finds a service_role token', () => {
    expect(findSecrets(bundle(`const k="${jwt('service_role')}";`))).toHaveLength(1);
  });
  it('throws on a missing folder, so a moved build output cannot pass', () => {
    bundle('');
    expect(() => findSecrets(join(dir, 'nope'))).toThrow();
  });
});
