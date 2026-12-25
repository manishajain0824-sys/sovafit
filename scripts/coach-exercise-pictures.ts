// Gives coach-made exercises our red-muscle drawings, only where the coach has no picture of their own.
// The list of exercises and the drawings live outside the repo (the repo is public): this file holds no exercise id,
// name or drawing name, and it prints counts only (also in errors).
//
//   DATABASE_URL=... SUPABASE_URL=... SUPABASE_SECRET_KEY=... pnpm --filter @caltracker/scripts exec tsx coach-exercise-pictures.ts \
//     --target local|staging|production --project-ref <ref> [--confirm-production <ref>] [--dry-run | --undo] \
//     [--coach-json <file>] [--drawings <folder>] [--aliases <json file: exercise name -> drawing file name without -start/-end/-hold.png>] [--plan-file <file outside the repo>]
//
// How it works (no migration, no policy change):
//  1. Reads the named exercises from the database (read only) and keeps those that are still the coach's own custom
//     exercise with the same name and workspace and no picture.
//  2. Uploads each drawing (webp, at most 1600 px, same as the coach's own upload) to the public exercise-images bucket
//     at custom/<workspace>/<exercise>/<uuid>.webp, with upsert false, then downloads every file and compares sha256.
//     Any failure here stops with NO database change. The uuid comes from the exercise, slot and file hash, so a retry
//     targets the same path (same hash = skipped, a different file there = stop, never overwritten).
//  3. One transaction (a psql run of begin; ... commit;) locks each row, re-checks id, name, coach, workspace, custom,
//     no picture, and only then sets image_paths. A row that no longer matches is skipped and counted.
//  Undo clears a row's pictures only when they are still exactly the ones this script set. The plan file (outside the
//  repo, mode 600) records what was set. Files in the bucket stay (undo never deletes or overwrites a file).
//
// Why psql: scripts/ reaches Postgres only through Supabase's REST API (no transaction across rows) or psql, and the repo
// has no Postgres driver. A DO block run through psql is one real transaction without a new database function.
import { createHash, randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { secretSupabaseKey } from '@caltracker/shared';
import { processExerciseImage } from './exercise-images';
import { checkTarget, sha256Of, supabaseBucket, uploadAndVerify, type Bucket, type Prepared, type Target } from './exercise-pictures-red-upload';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(here, '..');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const BUCKET_MAX_BYTES = 5 * 1024 * 1024;

/** An error whose message is safe to print (counts only). Anything else is hidden by main(). */
export class SafeError extends Error {}

export interface Slot {
  slot: 'start' | 'end' | 'hold';
  file: string;
}
export interface InputItem {
  id: string;
  name: string;
  slots: Slot[];
}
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
  /** Set after a successful database step: later runs leave the exercise alone (a coach who removes our picture keeps it removed). Undo clears it. */
  settled?: boolean;
}
export interface Db {
  fetchExercises(ids: readonly string[]): Promise<DbRow[]>;
  apply(items: readonly PlanItem[]): Promise<{ applied: number; skipped: number }>;
  undo(items: readonly PlanItem[]): Promise<{ cleared: number; skipped: number }>;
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

/** Throws unless the database URL belongs to the named target (and project). Pure; never prints the URL. */
export function checkDbTarget(input: { target: string | undefined; projectRef: string | undefined; confirmProduction: string | undefined; dbUrl: string | undefined; productionRef: string }): Target {
  const { target, projectRef, dbUrl, productionRef } = input;
  if (target !== 'local' && target !== 'staging' && target !== 'production') throw new SafeError('--target local|staging|production is required');
  if (!dbUrl) throw new SafeError('the database URL (DATABASE_URL) is not set');
  let host: string;
  let user: string;
  try {
    const u = new URL(dbUrl);
    host = u.hostname.toLowerCase();
    user = decodeURIComponent(u.username).toLowerCase();
  } catch {
    throw new SafeError('the database URL is not a URL');
  }
  if (target === 'local') {
    if (host !== '127.0.0.1' && host !== 'localhost') throw new SafeError('target local, but the database URL is not local');
    return target;
  }
  const ref = (projectRef ?? '').toLowerCase();
  if (!/^[a-z0-9]{10,}$/.test(ref)) throw new SafeError('--project-ref <ref> is required for staging and production');
  if (host !== `db.${ref}.supabase.co` && user !== `postgres.${ref}`) throw new SafeError('the database URL is not the project named by --project-ref');
  const prod = productionRef.toLowerCase();
  if (target === 'staging' && ref === prod) throw new SafeError('target staging, but that project is production');
  if (target === 'production') {
    if (ref !== prod) throw new SafeError('target production, but --project-ref is not the production project');
    if ((input.confirmProduction ?? '').toLowerCase() !== prod) throw new SafeError('production needs --confirm-production <the production ref>');
  }
  return target;
}

// ---------- SQL (run through psql as one transaction) ----------

const tagFor = (payload: string): string => {
  for (;;) {
    const t = `j${randomBytes(6).toString('hex')}`;
    if (!payload.includes(`$${t}`)) return t;
  }
};

const toJson = (items: readonly PlanItem[]): string =>
  JSON.stringify([...items].sort((a, b) => (a.id < b.id ? -1 : 1)).map((i) => ({ id: i.id, name: i.name, workspace: i.workspace, created_by: i.createdBy, paths: i.paths })));

const COLS = 'x(id uuid, name text, workspace uuid, created_by uuid, paths text[])';

/** begin; one DO block that locks and re-checks each row; commit; Prints "COUNTS applied=N skipped=M". */
export function buildApplySql(items: readonly PlanItem[]): string {
  const json = toJson(items);
  const t = tagFor(json);
  return `begin;
set local lock_timeout = '15s';
do $d${t}$
declare r record; e record; n_applied int := 0; n_skipped int := 0;
begin
  for r in select * from jsonb_to_recordset($${t}$${json}$${t}$::jsonb) as ${COLS} loop
    select * into e from public.exercises where id = r.id for update;
    if found and e.source = 'custom' and e.name = r.name and e.workspace_id = r.workspace
       and e.created_by is not distinct from r.created_by and cardinality(e.image_paths) = 0 then
      update public.exercises set image_paths = r.paths where id = r.id;
      n_applied := n_applied + 1;
    else
      n_skipped := n_skipped + 1;
    end if;
  end loop;
  raise notice 'COUNTS applied=% skipped=%', n_applied, n_skipped;
end
$d${t}$;
commit;
`;
}

/** Same shape: clears a row's pictures only when they are exactly the ones this script set. */
export function buildUndoSql(items: readonly PlanItem[]): string {
  const json = toJson(items);
  const t = tagFor(json);
  return `begin;
set local lock_timeout = '15s';
do $d${t}$
declare r record; e record; n_cleared int := 0; n_skipped int := 0;
begin
  for r in select * from jsonb_to_recordset($${t}$${json}$${t}$::jsonb) as ${COLS} loop
    select * into e from public.exercises where id = r.id for update;
    if found and e.source = 'custom' and e.workspace_id = r.workspace and e.image_paths = r.paths then
      update public.exercises set image_paths = '{}' where id = r.id;
      n_cleared := n_cleared + 1;
    else
      n_skipped := n_skipped + 1;
    end if;
  end loop;
  raise notice 'COUNTS cleared=% skipped=%', n_cleared, n_skipped;
end
$d${t}$;
commit;
`;
}

export function buildFetchSql(ids: readonly string[]): string {
  if (!ids.every((i) => UUID_RE.test(i))) throw new SafeError('an id is not a uuid');
  const list = ids.map((i) => `'${i}'`).join(',');
  return `select coalesce(json_agg(json_build_object('id', id, 'name', name, 'workspace_id', workspace_id, 'created_by', created_by, 'source', source, 'image_paths', image_paths)), '[]'::json) from public.exercises where id = any (array[${list}]::uuid[]);`;
}

export function parseCounts<A extends string, B extends string>(output: string, a: A, b: B): Record<A | B, number> {
  const m = new RegExp(`COUNTS ${a}=(\\d+) ${b}=(\\d+)`).exec(output);
  if (!m) throw new SafeError('the database step gave no counts; check the database before trying again');
  return { [a]: Number(m[1]), [b]: Number(m[2]) } as Record<A | B, number>;
}

/** Runs SQL through psql (stdin), the connection in PG* variables so no password is in a process list. */
export function psqlRunner(dbUrl: string, psqlBin = process.env.PSQL ?? (existsSync('/opt/homebrew/opt/postgresql@17/bin/psql') ? '/opt/homebrew/opt/postgresql@17/bin/psql' : 'psql')): (sql: string) => Promise<string> {
  const u = new URL(dbUrl);
  const local = u.hostname === '127.0.0.1' || u.hostname === 'localhost';
  const env = {
    ...process.env,
    PGHOST: u.hostname,
    PGPORT: u.port || '5432',
    PGUSER: decodeURIComponent(u.username),
    PGPASSWORD: decodeURIComponent(u.password),
    PGDATABASE: decodeURIComponent(u.pathname.slice(1)) || 'postgres',
    PGSSLMODE: local ? 'prefer' : 'require',
  };
  return (sql) =>
    new Promise((resolve, reject) => {
      const p = spawn(psqlBin, ['-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-f', '-'], { env, stdio: ['pipe', 'pipe', 'pipe'] });
      let out = '';
      p.stdout.on('data', (d: Buffer) => (out += d.toString()));
      p.stderr.on('data', (d: Buffer) => (out += d.toString()));
      p.on('error', () => reject(new SafeError('cannot start psql')));
      p.on('close', (code) => (code === 0 ? resolve(out) : reject(new SafeError(`the database step failed (psql exit ${code}); check the result with --dry-run before trying again`))));
      p.stdin.end(sql);
    });
}

export function psqlDb(run: (sql: string) => Promise<string>): Db {
  return {
    async fetchExercises(ids) {
      const out = await run(buildFetchSql(ids));
      const line = out.split('\n').find((l) => l.startsWith('['));
      if (!line) throw new SafeError('the database gave no exercise list');
      return JSON.parse(line) as DbRow[];
    },
    async apply(items) {
      return parseCounts(await run(buildApplySql(items)), 'applied', 'skipped');
    },
    async undo(items) {
      return parseCounts(await run(buildUndoSql(items)), 'cleared', 'skipped');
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

/** Saves (merging by id) what this script is about to set, readable only by the owner. */
export async function writePlan(file: string, items: readonly PlanItem[]): Promise<void> {
  assertOutsideRepo(file);
  const old = existsSync(file) ? (JSON.parse(await readFile(file, 'utf8')) as PlanFile).items : [];
  const merged = new Map(old.map((i) => [i.id, i]));
  for (const i of items) merged.set(i.id, { ...i, settled: false });
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify({ items: [...merged.values()] }, null, 1), { mode: 0o600 });
  await chmod(file, 0o600);
}

async function readPlan(file: string): Promise<PlanItem[]> {
  if (!existsSync(file)) throw new SafeError('no plan file; nothing to undo');
  return (JSON.parse(await readFile(file, 'utf8')) as PlanFile).items;
}

async function setSettled(file: string, ids: ReadonlySet<string>, settled: boolean): Promise<void> {
  const items = (await readPlan(file)).map((i) => (ids.has(i.id) ? { ...i, settled } : i));
  await writeFile(file, JSON.stringify({ items }, null, 1), { mode: 0o600 });
  await chmod(file, 0o600);
}

// ---------- Apply and undo ----------

export interface ApplyResult {
  candidates: number;
  skipped: number;
  uploaded: number;
  applied: number;
}

export interface ApplyOptions {
  coachJson: string;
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
  const input = await loadInput(o.coachJson, o.drawingsDir, o.aliases);
  const rows = new Map((await o.db.fetchExercises(input.map((i) => i.id))).map((r) => [r.id, r]));
  const known = existsSync(o.planFile) ? await readPlan(o.planFile) : [];
  // Our pictures are already on the row (a commit whose answer was lost): settle them now.
  const lost = known.filter((k) => !k.settled && rows.get(k.id)?.image_paths.join('\n') === k.paths.join('\n'));
  if (lost.length > 0 && !o.dryRun) await setSettled(o.planFile, new Set(lost.map((k) => k.id)), true);
  const settled = new Set([...known.filter((k) => k.settled).map((k) => k.id), ...lost.map((k) => k.id)]);
  const candidates = input.filter((i) => {
    const r = rows.get(i.id);
    return !settled.has(i.id) && r !== undefined && r.source === 'custom' && r.workspace_id !== null && r.name === i.name && r.image_paths.length === 0;
  });
  const skippedBefore = input.length - candidates.length;
  log(`${input.length} exercises listed, ${candidates.length} to do, ${skippedBefore} skipped (changed, deleted or already have a picture)`);
  const result: ApplyResult = { candidates: candidates.length, skipped: skippedBefore, uploaded: 0, applied: 0 };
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
    plan.push({ id: c.id, name: c.name, workspace: r.workspace_id!, createdBy: r.created_by, paths });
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
  const { applied, skipped } = await o.db.apply(plan);
  await setSettled(o.planFile, new Set(plan.map((p) => p.id)), true);
  result.applied = applied;
  result.skipped += skipped;
  log(`database: ${applied} exercises got pictures, ${skipped} no longer matched and were skipped`);
  return result;
}

export async function runUndo(o: { planFile: string; db: Db; log?: (m: string) => void }): Promise<{ cleared: number; skipped: number }> {
  const items = await readPlan(o.planFile);
  const r = await o.db.undo(items);
  await setSettled(o.planFile, new Set(items.map((i) => i.id)), false);
  (o.log ?? (() => undefined))(`undo: ${r.cleared} cleared, ${r.skipped} left alone (changed since or already cleared)`);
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
      drawings: { type: 'string' },
      aliases: { type: 'string' },
      'plan-file': { type: 'string' },
      'dry-run': { type: 'boolean' },
      undo: { type: 'boolean' },
    },
  });
  const productionRef = (await readFile(path.join(here, 'guard', 'production-ref.txt'), 'utf8')).trim();
  const dbUrl = process.env.DATABASE_URL;
  const target = checkDbTarget({ target: values.target, projectRef: values['project-ref'], confirmProduction: values['confirm-production'], dbUrl, productionRef });
  const lib = path.join(os.homedir(), 'sovafit-ops/exercise-drawings/library-2026-12-24');
  const planFile = values['plan-file'] ?? path.join(os.homedir(), 'sovafit-ops/coach-pictures-plans', `${target}.json`);
  const log = (m: string) => console.log(m);
  const db = psqlDb(psqlRunner(dbUrl!));
  if (values.undo) {
    await runUndo({ planFile, db, log });
    return;
  }
  const url = process.env.SUPABASE_URL;
  if (!values['dry-run']) checkTarget({ target: values.target, projectRef: values['project-ref'], confirmProduction: values['confirm-production'], url, productionRef });
  const key = values['dry-run'] ? '' : secretSupabaseKey(process.env.SUPABASE_SECRET_KEY, process.env.SUPABASE_SERVICE_ROLE_KEY);
  const bucket = values['dry-run'] ? ({} as Bucket) : supabaseBucket(url!, key);
  const aliases = values.aliases ? (JSON.parse(await readFile(values.aliases, 'utf8')) as Record<string, string>) : {};
  const r = await runApply({
    coachJson: values['coach-json'] ?? path.join(lib, 'coach-made.json'),
    drawingsDir: values.drawings ?? path.join(lib, 'out'),
    aliases,
    planFile,
    db,
    bucket,
    dryRun: values['dry-run'] === true,
    log,
  });
  log(`done: ${r.candidates} to do, ${r.uploaded} files uploaded, ${r.applied} exercises changed, ${r.skipped} skipped`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e: unknown) => {
    console.error(e instanceof SafeError ? e.message : 'unexpected error (details hidden: logs hold counts only)');
    process.exit(1);
  });
}
