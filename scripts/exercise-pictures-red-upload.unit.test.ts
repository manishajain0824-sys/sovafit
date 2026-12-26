import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkTarget, prepare, sha256Of, uploadAndVerify, type Bucket } from './exercise-pictures-red-upload';
import type { ManifestRow } from './exercise-pictures-red';

const PROD = 'prodprodprodprodprod';
const STAG = 'stagstagstagstagstag';
const ok = { productionRef: PROD, confirmProduction: undefined };

describe('checkTarget', () => {
  it('needs a named target and a URL', () => {
    expect(() => checkTarget({ ...ok, target: undefined, projectRef: STAG, url: `https://${STAG}.supabase.co` })).toThrow(/--target/);
    expect(() => checkTarget({ ...ok, target: 'staging', projectRef: STAG, url: undefined })).toThrow(/SUPABASE_URL/);
  });
  it('local only accepts a local URL', () => {
    expect(checkTarget({ ...ok, target: 'local', projectRef: undefined, url: 'http://127.0.0.1:54321' })).toBe('local');
    expect(() => checkTarget({ ...ok, target: 'local', projectRef: undefined, url: `https://${PROD}.supabase.co` })).toThrow(/local/);
  });
  it('staging must be the named non-production project', () => {
    expect(checkTarget({ ...ok, target: 'staging', projectRef: STAG, url: `https://${STAG}.supabase.co` })).toBe('staging');
    expect(() => checkTarget({ ...ok, target: 'staging', projectRef: STAG, url: `https://${PROD}.supabase.co` })).toThrow(/project-ref/);
    expect(() => checkTarget({ ...ok, target: 'staging', projectRef: PROD, url: `https://${PROD}.supabase.co` })).toThrow(/is production/);
    expect(() => checkTarget({ ...ok, target: 'staging', projectRef: undefined, url: `https://${STAG}.supabase.co` })).toThrow(/project-ref/);
  });
  it('production is refused unless named on purpose, twice', () => {
    const base = { ...ok, target: 'production', projectRef: PROD, url: `https://${PROD}.supabase.co` };
    expect(() => checkTarget(base)).toThrow(/confirm-production/);
    expect(() => checkTarget({ ...base, confirmProduction: STAG })).toThrow(/confirm-production/);
    expect(checkTarget({ ...base, confirmProduction: PROD })).toBe('production');
    expect(() => checkTarget({ ...base, projectRef: STAG, url: `https://${STAG}.supabase.co`, confirmProduction: PROD })).toThrow(/not the production/);
  });
});

function fakeBucket(initial: Record<string, Uint8Array> = {}) {
  const store = new Map(Object.entries(initial));
  const calls: { upload: string[]; opts: unknown[] } = { upload: [], opts: [] };
  const bucket: Bucket = {
    download: (p) => Promise.resolve(store.get(p) ?? null),
    upload: (p, b, o) => {
      if (store.has(p)) return Promise.reject(new Error('exists'));
      calls.upload.push(p);
      calls.opts.push(o);
      store.set(p, b);
      return Promise.resolve();
    },
  };
  return { bucket, store, calls };
}

async function folder(files: Record<string, string>) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'red-up-'));
  const rows: ManifestRow[] = [];
  for (const [p, content] of Object.entries(files)) {
    const bytes = new TextEncoder().encode(content);
    await mkdir(path.dirname(path.join(dir, p)), { recursive: true });
    await writeFile(path.join(dir, p), bytes);
    rows.push({ externalId: 'A', objectPath: p, bytes: bytes.length, sha256: sha256Of(bytes) });
  }
  return { dir, rows };
}

describe('prepare', () => {
  it('stops before any upload when a local file differs from the manifest or a path is not allowed', async () => {
    const { dir, rows } = await folder({ 'caltracker/red/a/v1/0.webp': 'x' });
    await writeFile(path.join(dir, 'caltracker/red/a/v1/0.webp'), 'changed');
    await expect(prepare(rows, dir)).rejects.toThrow(/differs from the manifest/);
    for (const bad of ['caltracker/a/0.webp', 'caltracker/red/../x.webp', 'caltracker/red/a/0.png', 'custom/red/a.webp']) {
      await expect(prepare([{ ...rows[0]!, objectPath: bad }], dir)).rejects.toThrow(/not allowed/);
    }
    await expect(prepare([], dir)).rejects.toThrow(/empty/);
  });
});

describe('uploadAndVerify', () => {
  it('uploads missing files as image/webp without overwrite, then verifies all', async () => {
    const { dir, rows } = await folder({ 'caltracker/red/a/v1/0.webp': 'one', 'caltracker/red/a/v1/0-thumb.webp': 'two' });
    const { bucket, calls } = fakeBucket();
    const r = await uploadAndVerify(await prepare(rows, dir), bucket);
    expect(r).toMatchObject({ verified: 2 });
    expect(r.uploaded).toHaveLength(2);
    expect(calls.opts).toEqual([{ contentType: 'image/webp', upsert: false }, { contentType: 'image/webp', upsert: false }]);
  });
  it('skips a file already there with the same hash and never uploads over it (rerun is safe)', async () => {
    const { dir, rows } = await folder({ 'caltracker/red/a/v1/0.webp': 'one' });
    const { bucket, calls } = fakeBucket({ 'caltracker/red/a/v1/0.webp': new TextEncoder().encode('one') });
    const r = await uploadAndVerify(await prepare(rows, dir), bucket);
    expect(calls.upload).toEqual([]);
    expect(r.skipped).toHaveLength(1);
  });
  it('stops on a different file already there and uploads nothing more', async () => {
    const { dir, rows } = await folder({ 'caltracker/red/a/v1/0.webp': 'one', 'caltracker/red/a/v1/1.webp': 'two' });
    const { bucket, calls, store } = fakeBucket({ 'caltracker/red/a/v1/0.webp': new TextEncoder().encode('OTHER') });
    await expect(uploadAndVerify(await prepare(rows, dir), bucket)).rejects.toThrow(/DIFFERENT file/);
    expect(calls.upload).toEqual([]);
    expect(new TextDecoder().decode(store.get('caltracker/red/a/v1/0.webp'))).toBe('OTHER');
  });
  it('the verify pass fails when a file in the bucket differs or is gone', async () => {
    const { dir, rows } = await folder({ 'caltracker/red/a/v1/0.webp': 'one', 'caltracker/red/a/v1/1.webp': 'two' });
    const files = await prepare(rows, dir);
    const { bucket } = fakeBucket({ 'caltracker/red/a/v1/0.webp': new TextEncoder().encode('bad') });
    await expect(uploadAndVerify(files, bucket, { verifyOnly: true })).rejects.toThrow(/verify failed for 2 of 2/);
    const good = fakeBucket({ 'caltracker/red/a/v1/0.webp': new TextEncoder().encode('one'), 'caltracker/red/a/v1/1.webp': new TextEncoder().encode('two') });
    expect((await uploadAndVerify(files, good.bucket, { verifyOnly: true })).verified).toBe(2);
    expect(good.calls.upload).toEqual([]);
  });
});

describe('checkExpectedCount', () => {
  const rows = (n: number): ManifestRow[] => Array.from({ length: n }, (_, i) => ({ externalId: 'a', objectPath: `caltracker/red/a/v/${i}.webp`, bytes: 1, sha256: 'x' }));
  it('passes only when the manifest holds exactly the expected number of files', async () => {
    const { checkExpectedCount } = await import('./exercise-pictures-red-upload');
    expect(() => checkExpectedCount(rows(4), 4)).not.toThrow();
    expect(() => checkExpectedCount(rows(3), 4)).toThrow(/holds 3 files, expected 4/);
    expect(() => checkExpectedCount(rows(5), 4)).toThrow(/expected 4/);
    expect(() => checkExpectedCount([], 4)).toThrow(/expected 4/);
  });
  it('refuses to run without an expected number', async () => {
    const { checkExpectedCount } = await import('./exercise-pictures-red-upload');
    expect(() => checkExpectedCount(rows(4), undefined)).toThrow(/--expect-files/);
    expect(() => checkExpectedCount(rows(4), Number.NaN)).toThrow(/--expect-files/);
    expect(() => checkExpectedCount(rows(0), 0)).toThrow(/--expect-files/);
  });
});
