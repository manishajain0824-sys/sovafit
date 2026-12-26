// Gives coach-made exercises our red-muscle drawings, only where the coach has no picture of their own.
// The list of exercises and the drawings live outside the repo (the repo is public): this file holds no exercise id,
// name or drawing name, and it prints counts only (also in errors).
//
//   SUPABASE_URL=... SUPABASE_SECRET_KEY=... pnpm --filter @caltracker/scripts exec tsx coach-exercise-pictures.ts \
//     --target local|staging|production --project-ref <ref> [--confirm-production <ref>] \
//     --coach-json <list file> --expect-exercises <n> [--dry-run] [--drawings <folder>] \
//     [--aliases <json file: exercise name -> drawing file name without -start/-end/-hold.png>] [--plan-file <file outside the repo>]
//   ... --target <same> --project-ref <same> --undo [--plan-file <same file>]      (needs no list and no count)
//
// How it works (no migration, no policy change; the same secret key as the picture upload, over the REST API):
//  0. The list and its length (--expect-exercises) are required and checked before any network call, so a real run can
//     not silently use a different list than the dry run.
//  1. Reads the listed exercises (read only) and keeps those that are still the coach's own custom exercise with the same
//     name and workspace and no picture, and that an earlier run has not settled.
//  2. Uploads each drawing (webp, at most 1600 px, like the coach's own upload) to the public exercise-images bucket at
//     custom/<workspace>/<exercise>/<uuid>.webp (upsert false), then downloads every file and compares sha256. Every
//     upload finishes and verifies before the first update; any failure stops with NO database change. The uuid comes
//     from exercise, slot and file hash, so a retry targets the same path (same hash = fine, other file = stop).
//  3. One conditional update per exercise: id, source custom, workspace, creator, exact name AND image_paths still empty.
//     Success is counted only when exactly one row comes back. Zero rows = the coach changed it meanwhile: skipped.
//     An unclear answer (timeout, lost connection) = failed/unknown; the next run reads the row, settles it if our paths
//     are there, and otherwise tries again. One failed item does not stop the others; the run then exits non-zero.
//  Undo: the same kind of update, where image_paths must equal exactly our paths. Only items it really cleared are
//  reopened; one the coach cleared or replaced stays settled forever. Files in the bucket stay.
//  The plan file (outside the repo, mode 600, replaced atomically) records every item: done, skipped, failed, undone.
import { createHash } from 'node:crypto';
import { access, chmod, mkdir, readFile, rename, writeFile, constants as fsc } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { secretSupabaseKey } from '@caltracker/shared';
import { processExerciseImage } from './exercise-images';
import { checkTarget, sha256Of, supabaseBucket, uploadAndVerify, type Bucket, type Prepared } from './exercise-pictures-red-upload';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(here, '..');
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const UUID_RE = new RegExp(`^${UUID}$`);
const PATH_RE = new RegExp(`^custom/${UUID}/${UUID}/${UUID}\\.webp$`);
const BUCKET_MAX_BYTES = 5 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 30_000;

/** An error whose message is safe to print (counts only). Anything else is hidden by main(). */
export class SafeError extends Error {}

export type Status = 'planned' | 'done' | 'skipped' | 'failed' | 'undone';
/** done and skipped are final: later runs leave the exercise alone, whatever the coach does with the picture. */
export const isSettled = (s: Status | undefined): boolean => s === 'done' || s === 'skipped';

export interface DbRow {
  id: string;
  name: string;
  workspace_id: string | null;
  created_by: string | null;
  source: string;
  image_paths: string[];
}
export interface PlanItem {
  id: string;
  name: string;
  workspace: string;
  createdBy: string | null;
  paths: string[];
  status?: Status;
}
export type ApplyOutcome = 'done' | 'skipped' | 'unknown';
export type UndoOutcome = 'cleared' | 'skipped' | 'unknown';
export interface Db {
  fetchExercises(ids: readonly string[]): Promise<DbRow[]>;
  /** One conditional update. 'done' only when exactly one row came back; 'skipped' when none matched; else 'unknown'. */
  apply(item: PlanItem): Promise<ApplyOutcome>;
  undo(item: PlanItem): Promise<UndoOutcome>;
}

export interface Slot {
  slot: 'start' | 'end' | 'hold';
  file: string;
}
export interface InputItem {
  id: string;
  name: string;
  slots: Slot[];
}
export const slugOf = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/** A stable v4-shaped uuid from exercise, slot and file hash: a retry uses the same path, a redrawn picture a new one. */
export function pictureUuid(exerciseId: string, slot: string, fileSha256: string): string {
  const h = createHash('sha256').update(`${exerciseId}|${slot}|${fileSha256}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Reads the list and finds each exercise's drawings (start+end, or the single hold drawing). Errors give counts only. */
export async function loadInput(coachJson: string, drawingsDir: string, aliases: Readonly<Record<string, string>> = {}): Promise<InputItem[]> {
  let list: unknown;
  try {
    list = JSON.parse(await readFile(coachJson, 'utf8'));
  } catch {
    throw new SafeError('cannot read the coach list');
  }
  if (!Array.isArray(list) || list.length === 0) throw new SafeError('the coach list is empty or not a list');
  const items: InputItem[] = [];
  let bad = 0;
  for (const e of list as { id?: unknown; name?: unknown }[]) {
    if (typeof e.id !== 'string' || !UUID_RE.test(e.id) || typeof e.name !== 'string' || e.name.trim() === '') {
      bad++;
      continue;
    }
    const base = aliases[e.name] ?? `coach-${slugOf(e.name)}`;
    const f = (s: string) => path.join(drawingsDir, `${base}-${s}.png`);
    const slots: Slot[] = existsSync(f('hold')) ? [{ slot: 'hold', file: f('hold') }] : existsSync(f('start')) && existsSync(f('end')) ? [{ slot: 'start', file: f('start') }, { slot: 'end', file: f('end') }] : [];
    if (slots.length === 0) {
      bad++;
      continue;
    }
    items.push({ id: e.id, name: e.name, slots });
  }
  if (bad > 0) throw new SafeError(`${bad} of ${list.length} exercises have no valid id, name or drawing`);
  if (new Set(items.map((i) => i.id)).size !== items.length) throw new SafeError('the coach list has a repeated id');
  return items;
}


// ---------- REST access ----------

const fetchWithTimeout: typeof fetch = (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });

/** The exercises table through the REST API with the secret key. Errors are never printed (they could hold values). */
export function restDb(url: string, key: string): Db {
  const api = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: fetchWithTimeout } });
  const okPaths = (paths: readonly string[]) => {
    if (paths.length === 0 || !paths.every((p) => PATH_RE.test(p))) throw new SafeError('a picture path in the plan is not an exercise picture path');
  };
  /** Rows changed by a conditional update: exactly one = ok, none = skipped, anything else (or any error) = unknown. */
  const settle = (res: { data: unknown; error: unknown }, ok: 'done' | 'cleared'): 'done' | 'cleared' | 'skipped' | 'unknown' => {
    if (res.error || !Array.isArray(res.data)) return 'unknown';
    if (res.data.length === 1) return ok;
    return res.data.length === 0 ? 'skipped' : 'unknown';
  };
  return {
    async fetchExercises(ids) {
      if (!ids.every((i) => UUID_RE.test(i))) throw new SafeError('an id is not a uuid');
      const { data, error } = await api.from('exercises').select('id, name, workspace_id, created_by, source, image_paths').in('id', [...ids]);
      if (error || !data) throw new SafeError('cannot read the exercises');
      return data;
    },
    async apply(item) {
      okPaths(item.paths);
      try {
        let q = api.from('exercises').update({ image_paths: item.paths }).eq('id', item.id).eq('source', 'custom').eq('workspace_id', item.workspace).eq('name', item.name).filter('image_paths', 'eq', '{}');
        q = item.createdBy === null ? q.is('created_by', null) : q.eq('created_by', item.createdBy);
        return settle(await q.select('id'), 'done') as ApplyOutcome;
      } catch {
        return 'unknown';
      }
    },
    async undo(item) {
      okPaths(item.paths);
      try {
        const q = api.from('exercises').update({ image_paths: [] }).eq('id', item.id).eq('source', 'custom').eq('workspace_id', item.workspace).filter('image_paths', 'eq', `{${item.paths.join(',')}}`);
        return settle(await q.select('id'), 'cleared') as UndoOutcome;
      } catch {
        return 'unknown';
      }
    },
  };
}

/** A bucket where "already there" after a failed upload is fine when it is exactly our file (two runs at once). */
export function tolerantBucket(b: Bucket): Bucket {
  return {
    download: (p) => b.download(p),
    async upload(p, bytes, opts) {
      try {
        await b.upload(p, bytes, opts);
      } catch (e) {
        const there = await b.download(p).catch(() => null);
        if (!there || sha256Of(there) !== sha256Of(bytes)) throw e;
      }
    },
  };
}

// ---------- Plan file ----------

interface PlanFile {
  items: PlanItem[];
}

function assertOutsideRepo(file: string): void {
  const abs = path.resolve(file);
  if (abs === REPO_ROOT || abs.startsWith(REPO_ROOT + path.sep)) throw new SafeError('the plan file must be outside the repo');
}

/** The plan path is outside the repo and its folder can be written (checked before any upload). */
export async function checkPlanPath(file: string, create: boolean): Promise<void> {
  assertOutsideRepo(file);
  if (!create) return;
  try {
    await mkdir(path.dirname(file), { recursive: true });
    await access(path.dirname(file), fsc.W_OK);
    if (existsSync(file)) await access(file, fsc.W_OK | fsc.R_OK);
  } catch {
    throw new SafeError('the plan file cannot be written');
  }
}

export async function readPlan(file: string): Promise<PlanItem[]> {
  if (!existsSync(file)) return [];
  try {
    return (JSON.parse(await readFile(file, 'utf8')) as PlanFile).items;
  } catch {
    throw new SafeError('the plan file cannot be read');
  }
}

/** Writes a temporary file beside the plan (mode 600), then renames it over the plan: a crash never loses the old one. */
async function savePlan(file: string, items: readonly PlanItem[]): Promise<void> {
  assertOutsideRepo(file);
  const tmp = `${file}.tmp-${process.pid}`;
  await writeFile(tmp, JSON.stringify({ items }, null, 1), { mode: 0o600 });
  await chmod(tmp, 0o600);
  await rename(tmp, file);
}

/** Merges items by id (an id already in the plan keeps its final status unless the new item says otherwise). */
export async function writePlan(file: string, items: readonly PlanItem[]): Promise<void> {
  assertOutsideRepo(file);
  await mkdir(path.dirname(file), { recursive: true });
  const merged = new Map((await readPlan(file)).map((i) => [i.id, i]));
  for (const i of items) merged.set(i.id, { ...i, status: i.status ?? 'planned' });
  await savePlan(file, [...merged.values()]);
}

async function setStatus(file: string, id: string, status: Status): Promise<void> {
  await savePlan(file, (await readPlan(file)).map((i) => (i.id === id ? { ...i, status } : i)));
}

// ---------- Apply and undo ----------

export interface ApplyResult {
  candidates: number;
  skipped: number;
  uploaded: number;
  applied: number;
  failed: number;
}

export interface ApplyOptions {
  coachJson: string;
  /** How many exercises the list must have; a different length stops the run before any network call. */
  expectExercises: number;
  drawingsDir: string;
  aliases?: Record<string, string>;
  planFile: string;
  db: Db;
  bucket: Bucket;
  dryRun?: boolean;
  log?: (m: string) => void;
}

export async function runApply(o: ApplyOptions): Promise<ApplyResult> {
  const log = o.log ?? (() => undefined);
  if (!Number.isInteger(o.expectExercises) || o.expectExercises < 1) throw new SafeError('--expect-exercises <n> is required');
  const input = await loadInput(o.coachJson, o.drawingsDir, o.aliases);
  if (input.length !== o.expectExercises) throw new SafeError(`the list has ${input.length} exercises, but --expect-exercises is ${o.expectExercises}; nothing was done`);
  await checkPlanPath(o.planFile, o.dryRun !== true);
  const rows = new Map((await o.db.fetchExercises(input.map((i) => i.id))).map((r) => [r.id, r]));
  const known = new Map((await readPlan(o.planFile)).map((k) => [k.id, k]));
  // An earlier run whose answer was lost: our paths are on the row, so it is done.
  for (const k of known.values()) {
    if (!isSettled(k.status) && k.status !== 'undone' && rows.get(k.id)?.image_paths.join('\n') === k.paths.join('\n')) {
      if (!o.dryRun) await setStatus(o.planFile, k.id, 'done');
      known.set(k.id, { ...k, status: 'done' });
    }
  }
  const candidates = input.filter((i) => {
    const r = rows.get(i.id);
    return !isSettled(known.get(i.id)?.status) && r !== undefined && r.source === 'custom' && r.workspace_id !== null && r.name === i.name && r.image_paths.length === 0;
  });
  const skippedBefore = input.length - candidates.length;
  log(`${input.length} exercises listed, ${candidates.length} to do, ${skippedBefore} skipped (changed, deleted, settled or already have a picture)`);
  const result: ApplyResult = { candidates: candidates.length, skipped: skippedBefore, uploaded: 0, applied: 0, failed: 0 };
  if (candidates.length === 0) return result;

  const plan: PlanItem[] = [];
  const files: Prepared[] = [];
  for (const c of candidates) {
    const r = rows.get(c.id)!;
    const paths: string[] = [];
    for (const s of c.slots) {
      let full: Buffer;
      try {
        full = (await processExerciseImage(await readFile(s.file))).full;
      } catch {
        throw new SafeError('a drawing could not be converted to webp; no database change');
      }
      if (full.length > BUCKET_MAX_BYTES) throw new SafeError('a drawing is over the 5 MB bucket limit; no database change');
      const sha = sha256Of(full);
      const objectPath = `custom/${r.workspace_id}/${c.id}/${pictureUuid(c.id, s.slot, sha)}.webp`;
      paths.push(objectPath);
      files.push({ row: { externalId: c.id, objectPath, bytes: full.length, sha256: sha }, bytes: full });
    }
    plan.push({ id: c.id, name: c.name, workspace: r.workspace_id!, createdBy: r.created_by, paths, status: 'planned' });
  }
  if (o.dryRun) {
    log(`dry run: would upload up to ${files.length} files and set pictures on ${plan.length} exercises`);
    return result;
  }
  try {
    const up = await uploadAndVerify(files, o.bucket, { log });
    result.uploaded = up.uploaded.length;
  } catch {
    throw new SafeError('an upload or its sha256 check failed; no database change was made');
  }
  await writePlan(o.planFile, plan);
  for (const item of plan) {
    const out = await o.db.apply(item);
    const status: Status = out === 'done' ? 'done' : out === 'skipped' ? 'skipped' : 'failed';
    await setStatus(o.planFile, item.id, status);
    if (out === 'done') result.applied++;
    else if (out === 'skipped') result.skipped++;
    else result.failed++;
  }
  log(`database: ${result.applied} exercises got pictures, ${result.skipped - skippedBefore} no longer matched and were skipped, ${result.failed} unclear (rerun to settle)`);
  return result;
}

export async function runUndo(o: { planFile: string; db: Db; log?: (m: string) => void }): Promise<{ cleared: number; skipped: number; failed: number }> {
  if (!existsSync(o.planFile)) throw new SafeError('no plan file; nothing to undo');
  assertOutsideRepo(o.planFile);
  const r = { cleared: 0, skipped: 0, failed: 0 };
  for (const item of await readPlan(o.planFile)) {
    if (item.status === 'skipped' || item.status === 'undone') {
      r.skipped++;
      continue;
    }
    const out = await o.db.undo(item);
    if (out === 'cleared') {
      r.cleared++;
      await setStatus(o.planFile, item.id, 'undone'); // only what undo really cleared is reopened
    } else if (out === 'skipped') r.skipped++;
    else r.failed++;
  }
  (o.log ?? (() => undefined))(`undo: ${r.cleared} cleared, ${r.skipped} left alone (changed since or already cleared), ${r.failed} unclear`);
  return r;
}

// ---------- CLI ----------

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      target: { type: 'string' },
      'project-ref': { type: 'string' },
      'confirm-production': { type: 'string' },
      'coach-json': { type: 'string' },
      'expect-exercises': { type: 'string' },
      drawings: { type: 'string' },
      aliases: { type: 'string' },
      'plan-file': { type: 'string' },
      'dry-run': { type: 'boolean' },
      undo: { type: 'boolean' },
    },
  });
  // Required arguments first: nothing below touches the network before they are all there.
  if (!values.undo) {
    if (!values['coach-json']) throw new SafeError('--coach-json <list file> is required');
    if (!/^[1-9][0-9]*$/.test(values['expect-exercises'] ?? '')) throw new SafeError('--expect-exercises <n> is required');
  }
  const productionRef = (await readFile(path.join(here, 'guard', 'production-ref.txt'), 'utf8')).trim();
  const url = process.env.SUPABASE_URL;
  const safe = <T>(f: () => T): T => {
    try {
      return f();
    } catch (e) {
      throw new SafeError(e instanceof Error ? e.message : 'invalid arguments'); // target and key checks print no secrets
    }
  };
  const target = safe(() => checkTarget({ target: values.target, projectRef: values['project-ref'], confirmProduction: values['confirm-production'], url, productionRef }));
  const planFile = values['plan-file'] ?? path.join(os.homedir(), 'sovafit-ops/coach-pictures-plans', `${target}.json`);
  const log = (m: string) => console.log(m);
  const db = (): Db => restDb(url!, safe(() => secretSupabaseKey(process.env.SUPABASE_SECRET_KEY, process.env.SUPABASE_SERVICE_ROLE_KEY)));
  if (values.undo) {
    const r = await runUndo({ planFile, db: db(), log });
    if (r.failed > 0) process.exit(1);
    return;
  }
  const key = safe(() => secretSupabaseKey(process.env.SUPABASE_SECRET_KEY, process.env.SUPABASE_SERVICE_ROLE_KEY));
  const lib = path.join(os.homedir(), 'sovafit-ops/exercise-drawings/library-2026-12-24');
  const aliases = values.aliases ? (JSON.parse(await readFile(values.aliases, 'utf8')) as Record<string, string>) : {};
  const r = await runApply({
    coachJson: values['coach-json']!,
    expectExercises: Number(values['expect-exercises']),
    drawingsDir: values.drawings ?? path.join(lib, 'out'),
    aliases,
    planFile,
    db: restDb(url!, key),
    bucket: tolerantBucket(supabaseBucket(url!, key)),
    dryRun: values['dry-run'] === true,
    log,
  });
  log(`done: ${r.candidates} to do, ${r.uploaded} files uploaded, ${r.applied} exercises changed, ${r.skipped} skipped, ${r.failed} failed`);
  if (r.failed > 0) process.exit(1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e: unknown) => {
    console.error(e instanceof SafeError ? e.message : 'unexpected error (details hidden: logs hold counts only)');
    process.exit(1);
  });
}
