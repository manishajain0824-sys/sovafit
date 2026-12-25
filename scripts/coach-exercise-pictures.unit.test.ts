import { mkdtemp, mkdir, writeFile, stat, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  checkDbTarget,
  loadInput,
  pictureUuid,
  runApply,
  runUndo,
  slugOf,
  buildApplySql,
  buildUndoSql,
  parseCounts,
  writePlan,
  type Db,
  type DbRow,
  type PlanItem,
} from './coach-exercise-pictures';
import type { Bucket } from './exercise-pictures-red-upload';

const PROD = 'prodprodprodprodprod';
const STAG = 'stagstagstagstagstag';
const W = '11111111-1111-4111-8111-111111111111';
const U = '22222222-2222-4222-8222-222222222222';
const ID_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ID_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ID_C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const png = (c: number) => sharp({ create: { width: 40, height: 30, channels: 3, background: { r: c, g: 10, b: 10 } } }).png().toBuffer();

async function fixture(): Promise<{ json: string; dir: string }> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'cep-'));
  const dir = path.join(root, 'out');
  await mkdir(dir);
  await writeFile(path.join(dir, 'coach-zorb-lift-start.png'), await png(1));
  await writeFile(path.join(dir, 'coach-zorb-lift-end.png'), await png(2));
  await writeFile(path.join(dir, 'coach-quux-hold-hold.png'), await png(3));
  const json = path.join(root, 'made.json');
  await writeFile(json, JSON.stringify([{ id: ID_A, name: 'Zorb Lift' }, { id: ID_B, name: 'Quux Hold' }]));
  return { json, dir };
}

class FakeBucket implements Bucket {
  files = new Map<string, Uint8Array>();
  failUpload = false;
  uploads = 0;
  download(p: string) {
    return Promise.resolve(this.files.get(p) ?? null);
  }
  upload(p: string, bytes: Uint8Array) {
    if (this.failUpload) return Promise.reject(new Error(`boom for ${p}`));
    if (this.files.has(p)) return Promise.reject(new Error('exists'));
    this.files.set(p, bytes);
    this.uploads++;
    return Promise.resolve();
  }
}

class FakeDb implements Db {
  rows = new Map<string, DbRow>();
  applied: PlanItem[][] = [];
  undone: PlanItem[][] = [];
  fetchExercises(ids: readonly string[]) {
    return Promise.resolve(ids.flatMap((i) => (this.rows.has(i) ? [this.rows.get(i)!] : [])));
  }
  apply(items: readonly PlanItem[]) {
    this.applied.push([...items]);
    let applied = 0;
    for (const it of items) {
      const r = this.rows.get(it.id);
      if (r && r.name === it.name && r.workspace_id === it.workspace && r.image_paths.length === 0) {
        r.image_paths = [...it.paths];
        applied++;
      }
    }
    return Promise.resolve({ applied, skipped: items.length - applied });
  }
  undo(items: readonly PlanItem[]) {
    this.undone.push([...items]);
    let cleared = 0;
    for (const it of items) {
      const r = this.rows.get(it.id);
      if (r && JSON.stringify(r.image_paths) === JSON.stringify(it.paths)) {
        r.image_paths = [];
        cleared++;
      }
    }
    return Promise.resolve({ cleared, skipped: items.length - cleared });
  }
}

const row = (id: string, name: string, over: Partial<DbRow> = {}): DbRow => ({ id, name, workspace_id: W, created_by: U, source: 'custom', image_paths: [], ...over });

async function setup() {
  const { json, dir } = await fixture();
  const db = new FakeDb();
  db.rows.set(ID_A, row(ID_A, 'Zorb Lift'));
  db.rows.set(ID_B, row(ID_B, 'Quux Hold'));
  const bucket = new FakeBucket();
  const logs: string[] = [];
  const plan = path.join(await mkdtemp(path.join(os.tmpdir(), 'cep-plan-')), 'plan.json');
  const base = { coachJson: json, drawingsDir: dir, planFile: plan, db, bucket, log: (m: string) => logs.push(m) };
  return { db, bucket, logs, plan, base };
}

describe('slugOf / pictureUuid', () => {
  it('slugs a name like the drawing file names', () => {
    expect(slugOf('Side ABCs')).toBe('side-abcs');
    expect(slugOf('  A  b/c ')).toBe('a-b-c');
  });
  it('makes the same uuid for the same input and a valid one for the bucket policy', () => {
    const a = pictureUuid(ID_A, 'start', 'ab'.repeat(32));
    expect(a).toBe(pictureUuid(ID_A, 'start', 'ab'.repeat(32)));
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(a).not.toBe(pictureUuid(ID_A, 'end', 'ab'.repeat(32)));
  });
});

describe('loadInput', () => {
  it('finds start+end, or the single hold drawing', async () => {
    const { json, dir } = await fixture();
    const items = await loadInput(json, dir);
    expect(items.map((i) => i.slots.map((s) => s.slot))).toEqual([['start', 'end'], ['hold']]);
  });
  it('uses an alias for a drawing that is reused or named differently', async () => {
    const { json, dir } = await fixture();
    await writeFile(path.join(dir, 'reused-start.png'), await png(4));
    await writeFile(path.join(dir, 'reused-end.png'), await png(5));
    await writeFile(json, JSON.stringify([{ id: ID_C, name: 'Typo Namme' }]));
    const items = await loadInput(json, dir, { 'Typo Namme': 'reused' });
    expect(items[0]!.slots.map((x) => path.basename(x.file))).toEqual(['reused-start.png', 'reused-end.png']);
  });
  it('fails with a count only when a drawing is missing', async () => {
    const { json, dir } = await fixture();
    await writeFile(json, JSON.stringify([{ id: ID_C, name: 'Secret Name' }]));
    const err = await loadInput(json, dir).catch((e: Error) => e);
    expect((err as Error).message).toMatch(/1 of 1/);
    expect((err as Error).message).not.toMatch(/Secret|secret/);
  });
});

describe('checkDbTarget', () => {
  const ok = { productionRef: PROD, confirmProduction: undefined };
  const local = 'postgresql://postgres:pw@127.0.0.1:54322/postgres';
  it('local only takes a local database', () => {
    expect(checkDbTarget({ ...ok, target: 'local', projectRef: undefined, dbUrl: local })).toBe('local');
    expect(() => checkDbTarget({ ...ok, target: 'local', projectRef: undefined, dbUrl: `postgresql://postgres.${PROD}:pw@aws-0.pooler.supabase.com:6543/postgres` })).toThrow(/local/);
  });
  it('needs the named target and the matching project', () => {
    expect(() => checkDbTarget({ ...ok, target: undefined, projectRef: undefined, dbUrl: local })).toThrow(/--target/);
    expect(() => checkDbTarget({ ...ok, target: 'staging', projectRef: STAG, dbUrl: undefined })).toThrow(/database URL/);
    expect(checkDbTarget({ ...ok, target: 'staging', projectRef: STAG, dbUrl: `postgresql://postgres.${STAG}:pw@aws-0.pooler.supabase.com:6543/postgres` })).toBe('staging');
    expect(checkDbTarget({ ...ok, target: 'staging', projectRef: STAG, dbUrl: `postgresql://postgres:pw@db.${STAG}.supabase.co:5432/postgres` })).toBe('staging');
    expect(() => checkDbTarget({ ...ok, target: 'staging', projectRef: STAG, dbUrl: `postgresql://postgres:pw@db.${PROD}.supabase.co:5432/postgres` })).toThrow(/project-ref/);
    expect(() => checkDbTarget({ ...ok, target: 'staging', projectRef: PROD, dbUrl: `postgresql://postgres:pw@db.${PROD}.supabase.co:5432/postgres` })).toThrow(/is production/);
  });
  it('production needs the extra confirm', () => {
    const u = `postgresql://postgres:pw@db.${PROD}.supabase.co:5432/postgres`;
    expect(() => checkDbTarget({ ...ok, target: 'production', projectRef: PROD, dbUrl: u })).toThrow(/confirm-production/);
    expect(checkDbTarget({ ...ok, target: 'production', projectRef: PROD, confirmProduction: PROD, dbUrl: u, productionRef: PROD })).toBe('production');
  });
  it('never puts the password in an error', () => {
    try {
      checkDbTarget({ ...ok, target: 'local', projectRef: undefined, dbUrl: `postgresql://postgres:hunter2@db.${PROD}.supabase.co:5432/postgres` });
    } catch (e) {
      expect((e as Error).message).not.toMatch(/hunter2/);
    }
  });
});

describe('runApply', () => {
  it('uploads, then changes the rows once', async () => {
    const { base, db, bucket, logs } = await setup();
    const r = await runApply(base);
    expect(r).toMatchObject({ candidates: 2, skipped: 0, uploaded: 3, applied: 2 });
    expect(db.rows.get(ID_A)!.image_paths).toHaveLength(2);
    expect(db.rows.get(ID_B)!.image_paths).toHaveLength(1);
    expect(db.rows.get(ID_A)!.image_paths[0]).toMatch(new RegExp(`^custom/${W}/${ID_A}/[0-9a-f-]{36}\\.webp$`));
    expect(bucket.files.size).toBe(3);
    expect(logs.length).toBeGreaterThan(0);
  });

  it('a second run changes nothing', async () => {
    const { base, db, bucket } = await setup();
    await runApply(base);
    const before = JSON.stringify([...db.rows.values()]);
    const up = bucket.uploads;
    const r = await runApply(base);
    expect(r).toMatchObject({ candidates: 0, skipped: 2, uploaded: 0, applied: 0 });
    expect(JSON.stringify([...db.rows.values()])).toBe(before);
    expect(bucket.uploads).toBe(up);
    expect(db.applied).toHaveLength(1);
  });

  it('skips a row the coach gave a picture meanwhile, a renamed one, a deleted one and a built-in', async () => {
    const { base, db } = await setup();
    db.rows.get(ID_A)!.image_paths = ['custom/own.webp'];
    db.rows.get(ID_B)!.name = 'Renamed';
    const r = await runApply(base);
    expect(r).toMatchObject({ candidates: 0, skipped: 2, applied: 0 });
    db.rows.delete(ID_B);
    db.rows.set(ID_A, row(ID_A, 'Zorb Lift', { source: 'builtin', workspace_id: null }));
    expect(await runApply(base)).toMatchObject({ candidates: 0, skipped: 2 });
    expect(db.applied).toHaveLength(0);
  });

  it('counts a row the transaction no longer matches (picture added after the check)', async () => {
    const { base, db } = await setup();
    const real = db.apply.bind(db);
    db.apply = async (items) => {
      db.rows.get(ID_A)!.image_paths = ['custom/own.webp'];
      return real(items);
    };
    const r = await runApply(base);
    expect(r).toMatchObject({ candidates: 2, applied: 1, skipped: 1 });
    expect(db.rows.get(ID_A)!.image_paths).toEqual(['custom/own.webp']);
  });

  it('leaves the database untouched when an upload fails', async () => {
    const { base, db, bucket, plan } = await setup();
    bucket.failUpload = true;
    const err = await runApply(base).catch((e: Error) => e);
    expect((err as Error).message).toMatch(/no database change/);
    expect((err as Error).message).not.toMatch(/Zorb|zorb|custom\/|boom/);
    expect(db.applied).toHaveLength(0);
    expect(db.rows.get(ID_A)!.image_paths).toEqual([]);
    await expect(stat(plan)).rejects.toThrow();
  });

  it('a failed verify (file changed after upload) also leaves the database untouched', async () => {
    const { base, db, bucket } = await setup();
    const realUp = bucket.upload.bind(bucket);
    bucket.upload = async (p: string, b: Uint8Array) => {
      await realUp(p, b);
      bucket.files.set(p, new Uint8Array([1, 2, 3]));
    };
    await expect(runApply(base)).rejects.toThrow(/no database change/);
    expect(db.applied).toHaveLength(0);
  });

  it('dry run changes and writes nothing', async () => {
    const { base, db, bucket, plan } = await setup();
    const r = await runApply({ ...base, dryRun: true });
    expect(r).toMatchObject({ candidates: 2, uploaded: 0, applied: 0 });
    expect(bucket.files.size).toBe(0);
    expect(db.applied).toHaveLength(0);
    await expect(stat(plan)).rejects.toThrow();
  });

  it('logs and errors hold no names, ids, paths or uuids', async () => {
    const { base, bucket, logs, db } = await setup();
    db.rows.get(ID_B)!.name = 'Other';
    const msgs = [...logs];
    await runApply({ ...base, log: (m) => msgs.push(m) });
    bucket.failUpload = true;
    db.rows.get(ID_A)!.image_paths = [];
    db.rows.get(ID_B)!.name = 'Quux Hold';
    const e = await runApply({ ...base, log: (m) => msgs.push(m) }).catch((x: Error) => x);
    msgs.push((e as Error).message);
    const all = msgs.join('\n');
    for (const bad of ['Zorb', 'Quux', 'zorb', ID_A, ID_B, W, U, 'custom/', '.webp']) expect(all).not.toContain(bad);
  });

  it('writes the plan outside the repo with mode 600, and refuses a path inside the repo', async () => {
    const { base, plan } = await setup();
    await runApply(base);
    expect((await stat(plan)).mode & 0o777).toBe(0o600);
    const saved = JSON.parse(await readFile(plan, 'utf8')) as { items: unknown[] };
    expect(saved.items).toHaveLength(2);
    await expect(writePlan(path.join(process.cwd(), 'plan.json'), [])).rejects.toThrow(/outside the repo/);
  });
});

describe('settled items', () => {
  it('a coach who removes our picture does not get it back on a rerun', async () => {
    const { base, db, bucket } = await setup();
    await runApply(base);
    db.rows.get(ID_A)!.image_paths = [];
    const up = bucket.uploads;
    const r = await runApply(base);
    expect(r).toMatchObject({ candidates: 0, applied: 0, uploaded: 0 });
    expect(db.rows.get(ID_A)!.image_paths).toEqual([]);
    expect(bucket.uploads).toBe(up);
  });
  it('a failed database step can be retried', async () => {
    const { base, db } = await setup();
    const real = db.apply.bind(db);
    let first = true;
    db.apply = (items) => (first ? ((first = false), Promise.reject(new Error('lost'))) : real(items));
    await expect(runApply(base)).rejects.toThrow();
    expect(await runApply(base)).toMatchObject({ candidates: 2, applied: 2 });
  });
  it('after a commit whose answer was lost, a rerun is harmless and settles the rows', async () => {
    const { base, db } = await setup();
    const real = db.apply.bind(db);
    let first = true;
    db.apply = async (items) => {
      const r = await real(items);
      if (first) {
        first = false;
        throw new Error('connection dropped');
      }
      return r;
    };
    await expect(runApply(base)).rejects.toThrow();
    expect(await runApply(base)).toMatchObject({ candidates: 0, applied: 0 });
    db.rows.get(ID_A)!.image_paths = [];
    expect(await runApply(base)).toMatchObject({ candidates: 0, applied: 0 });
  });
  it('undo un-settles, so a run after an undo applies again', async () => {
    const { base, db } = await setup();
    await runApply(base);
    await runUndo({ planFile: base.planFile, db, log: base.log });
    expect(await runApply(base)).toMatchObject({ candidates: 2, applied: 2 });
  });
});

describe('command line', () => {
  it('refuses without a named target, printing no secrets', () => {
    const r = spawnSync(path.join(process.cwd(), 'node_modules/.bin/tsx'), ['coach-exercise-pictures.ts', '--dry-run'], { env: { ...process.env, DATABASE_URL: 'postgresql://postgres:hunter2@127.0.0.1:1/x' }, encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/--target/);
    expect(r.stderr + r.stdout).not.toMatch(/hunter2/);
  });
});

describe('runUndo', () => {
  it('clears only pictures that are still ours, and twice does nothing more', async () => {
    const { base, db } = await setup();
    await runApply(base);
    db.rows.get(ID_B)!.image_paths = ['custom/coach-own.webp'];
    const r = await runUndo({ planFile: base.planFile, db, log: base.log });
    expect(r).toEqual({ cleared: 1, skipped: 1 });
    expect(db.rows.get(ID_A)!.image_paths).toEqual([]);
    expect(db.rows.get(ID_B)!.image_paths).toEqual(['custom/coach-own.webp']);
    expect(await runUndo({ planFile: base.planFile, db, log: base.log })).toEqual({ cleared: 0, skipped: 2 });
  });
  it('stops without a plan file', async () => {
    const { db, base } = await setup();
    await expect(runUndo({ planFile: base.planFile + '.none', db, log: () => undefined })).rejects.toThrow(/plan file/);
  });
});

describe('SQL', () => {
  const item: PlanItem = { id: ID_A, name: "O'Brien $x$ press", workspace: W, createdBy: U, paths: [`custom/${W}/${ID_A}/${'0'.repeat(8)}-0000-4000-8000-${'0'.repeat(12)}.webp`] };
  it('is one transaction that locks and re-checks each row', () => {
    const s = buildApplySql([item]);
    expect(s).toMatch(/^begin;/);
    expect(s).toMatch(/commit;\s*$/);
    expect(s).toMatch(/for update/);
    expect(s).toMatch(/cardinality\(e\.image_paths\) = 0/);
    expect(s).toMatch(/lock_timeout/);
  });
  it('cannot be broken out of by a name', () => {
    const s = buildApplySql([item]);
    expect(s).toContain("O'Brien $x$ press");
    const tag = /\$(j[0-9a-f]+)\$/.exec(s)![1]!;
    expect(item.name).not.toContain(tag);
  });
  it('undo only clears an exact match', () => {
    expect(buildUndoSql([item])).toMatch(/e\.image_paths = /);
  });
  it('reads the counts and nothing else', () => {
    expect(parseCounts('NOTICE:  COUNTS applied=3 skipped=1\n', 'applied', 'skipped')).toEqual({ applied: 3, skipped: 1 });
    expect(() => parseCounts('garbage', 'applied', 'skipped')).toThrow(/counts/);
  });
});
