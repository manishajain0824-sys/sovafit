// Uploads the red-muscle pictures built by exercise-pictures-red.ts to the exercise-images bucket, then verifies them.
//
//   SUPABASE_URL=... SUPABASE_SECRET_KEY=... pnpm --filter @caltracker/scripts exec tsx exercise-pictures-red-upload.ts \
//     --target local|staging|production --project-ref <ref> [--confirm-production <ref>] [--dir <upload folder>] --expect-files <n> [--verify-only]
//
// Rules (security review, 24 Dec): the target is always named; the URL's project must be the named one; production only with
// --target production AND --confirm-production <the same ref>; reads the key from the environment and never prints it;
// --expect-files <n> is required: the manifest must hold exactly n files (wave 1: 372, wave 2: 1784), else it stops;
// uploads only manifest.tsv paths under caltracker/red/ (.webp, no ".."), checks every local sha256 BEFORE any network call;
// uploads with upsert false and contentType image/webp; a file already there with the same hash is skipped, with a different
// hash the script STOPS (never overwrites, never deletes). It ends by downloading ALL files and comparing sha256; any
// difference exits non-zero. THAT PASS IS THE GATE: the migration 20261224145000 may be deployed only after it exits 0.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { secretSupabaseKey } from '@caltracker/shared';
import { RED_PREFIX, parseManifest, type ManifestRow } from './exercise-pictures-red';

export const BUCKET = 'exercise-images';
export type Target = 'local' | 'staging' | 'production';

/** The few bucket calls the upload needs; a fake in tests. */
export interface Bucket {
  /** The file's bytes, or null when there is no such file. Any other failure throws. */
  download(objectPath: string): Promise<Uint8Array | null>;
  /** Uploads without overwriting (upsert false). Throws on any error, including "already exists". */
  upload(objectPath: string, bytes: Uint8Array, opts: { contentType: 'image/webp'; upsert: false }): Promise<void>;
}

export const sha256Of = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

/** Throws unless the URL belongs to the named target (and, for a hosted project, to the named project ref). Pure. */
export function checkTarget(input: { target: string | undefined; projectRef: string | undefined; confirmProduction: string | undefined; url: string | undefined; productionRef: string }): Target {
  const { target, projectRef, url, productionRef } = input;
  if (target !== 'local' && target !== 'staging' && target !== 'production') throw new Error('--target local|staging|production is required');
  if (!url) throw new Error('SUPABASE_URL is not set');
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    throw new Error('SUPABASE_URL is not a URL');
  }
  if (target === 'local') {
    if (host !== '127.0.0.1' && host !== 'localhost') throw new Error(`target local, but SUPABASE_URL points at ${host}`);
    return target;
  }
  const ref = (projectRef ?? '').toLowerCase();
  if (!/^[a-z0-9]{10,}$/.test(ref)) throw new Error('--project-ref <ref> is required for staging and production');
  if (host !== `${ref}.supabase.co`) throw new Error('SUPABASE_URL is not the project named by --project-ref');
  const prod = productionRef.toLowerCase();
  if (target === 'staging' && ref === prod) throw new Error('target staging, but that project is production');
  if (target === 'production') {
    if (ref !== prod) throw new Error('target production, but --project-ref is not the production project');
    if ((input.confirmProduction ?? '').toLowerCase() !== prod) throw new Error('production needs --confirm-production <the production ref>');
  }
  return target;
}

/** Throws unless the manifest holds exactly the number of files the wave needs (a short or padded manifest must never pass). Pure. */
export function checkExpectedCount(manifest: readonly ManifestRow[], expected: number | undefined): void {
  if (expected === undefined || !Number.isInteger(expected) || expected <= 0) throw new Error('--expect-files <number of files> is required');
  if (manifest.length !== expected) throw new Error(`manifest holds ${manifest.length} files, expected ${expected}; stopping`);
}

export interface Prepared {
  row: ManifestRow;
  bytes: Uint8Array;
}

/** Reads every manifest file and checks path, size and sha256. Throws on the first problem; no network. */
export async function prepare(manifest: readonly ManifestRow[], filesDir: string): Promise<Prepared[]> {
  if (manifest.length === 0) throw new Error('manifest is empty');
  const seen = new Set<string>();
  const out: Prepared[] = [];
  for (const row of manifest) {
    const p = row.objectPath;
    if (!p.startsWith(RED_PREFIX) || !p.endsWith('.webp') || p.includes('..') || p.includes('\\') || p.includes('//')) throw new Error(`manifest path not allowed: ${p}`);
    if (seen.has(p)) throw new Error(`manifest lists ${p} twice`);
    seen.add(p);
    const bytes = new Uint8Array(await readFile(path.join(filesDir, p)));
    if (bytes.length !== row.bytes || sha256Of(bytes) !== row.sha256) throw new Error(`local file differs from the manifest: ${p}`);
    out.push({ row, bytes });
  }
  return out;
}

export interface UploadResult {
  uploaded: string[];
  skipped: string[];
  verified: number;
}

/** Uploads what is missing (never overwriting), then downloads every file and compares sha256. Throws on any difference. */
export async function uploadAndVerify(files: readonly Prepared[], bucket: Bucket, opts: { verifyOnly?: boolean; log?: (m: string) => void } = {}): Promise<UploadResult> {
  const log = opts.log ?? (() => undefined);
  const uploaded: string[] = [];
  const skipped: string[] = [];
  if (!opts.verifyOnly) {
    for (const { row, bytes } of files) {
      const there = await bucket.download(row.objectPath);
      if (there) {
        if (sha256Of(there) !== row.sha256) throw new Error(`a DIFFERENT file is already at ${row.objectPath}; stopping (never overwrites)`);
        skipped.push(row.objectPath);
        continue;
      }
      await bucket.upload(row.objectPath, bytes, { contentType: 'image/webp', upsert: false });
      uploaded.push(row.objectPath);
    }
    log(`uploaded ${uploaded.length}, already there with the same hash ${skipped.length}`);
  }
  const bad: string[] = [];
  for (const { row } of files) {
    const got = await bucket.download(row.objectPath);
    if (!got) bad.push(`${row.objectPath} (missing)`);
    else if (sha256Of(got) !== row.sha256) bad.push(`${row.objectPath} (different)`);
  }
  if (bad.length > 0) throw new Error(`verify failed for ${bad.length} of ${files.length} files: ${bad.slice(0, 5).join(', ')}`);
  log(`verified ${files.length} of ${files.length} files by sha256`);
  return { uploaded, skipped, verified: files.length };
}

/** A Bucket on a real Supabase project. */
export function supabaseBucket(url: string, key: string): Bucket {
  const store = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }).storage.from(BUCKET);
  return {
    async download(p) {
      const { data, error } = await store.download(p);
      if (error) {
        const e = error as { message?: string; status?: number; statusCode?: string | number };
        if (/not.?found/i.test(e.message ?? '') || e.status === 404 || String(e.statusCode) === '404') return null;
        throw new Error(`download ${p}: ${e.message ?? 'failed'}`);
      }
      return new Uint8Array(await data.arrayBuffer());
    },
    async upload(p, bytes, o) {
      const { error } = await store.upload(p, bytes, { contentType: o.contentType, upsert: o.upsert });
      if (error) throw new Error(`upload ${p}: ${error.message}`);
    },
  };
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { target: { type: 'string' }, 'project-ref': { type: 'string' }, 'confirm-production': { type: 'string' }, dir: { type: 'string' }, 'expect-files': { type: 'string' }, 'verify-only': { type: 'boolean' } },
  });
  const here = path.dirname(fileURLToPath(import.meta.url));
  const productionRef = (await readFile(path.join(here, 'guard', 'production-ref.txt'), 'utf8')).trim();
  const url = process.env.SUPABASE_URL;
  checkTarget({ target: values.target, projectRef: values['project-ref'], confirmProduction: values['confirm-production'], url, productionRef });
  const dir = values.dir ?? path.join(os.homedir(), 'sovafit-ops/exercise-drawings/upload-red');
  const manifest = parseManifest(await readFile(path.join(dir, 'manifest.tsv'), 'utf8'));
  checkExpectedCount(manifest, values['expect-files'] === undefined ? undefined : Number(values['expect-files']));
  const files = await prepare(manifest, path.join(dir, 'files'));
  const key = secretSupabaseKey(process.env.SUPABASE_SECRET_KEY, process.env.SUPABASE_SERVICE_ROLE_KEY);
  await uploadAndVerify(files, supabaseBucket(url!, key), { verifyOnly: values['verify-only'] === true, log: (m) => console.log(m) });
  console.log('OK: every file is in the bucket with the manifest hash. The migration may be deployed.');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
