import { mkdtemp, mkdir, writeFile, stat, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  loadInput,
  pictureUuid,
  runApply,
  runUndo,
  slugOf,
  checkPlanPath,
  tolerantBucket,
  writePlan,
  type ApplyOutcome,
  type UndoOutcome,
  type Db,
  type DbRow,
  type PlanItem,
} from './coach-exercise-pictures';
import type { Bucket } from './exercise-pictures-red-upload';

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
  applied: PlanItem[] = [];
  /** 'lose' = the update happens but the answer is lost; 'drop' = nothing happens and the answer is lost. */
  mode: 'normal' | 'lose' | 'drop' = 'normal';
  fetchExercises(ids: readonly string[]) {
    return Promise.resolve(ids.flatMap((i) => (this.rows.has(i) ? [this.rows.get(i)!] : [])));
  }
  apply(it: PlanItem): Promise<ApplyOutcome> {
    this.applied.push(it);
    if (this.mode === 'drop') return Promise.resolve('unknown');
    const r = this.rows.get(it.id);
    const ok = !!r && r.name === it.name && r.workspace_id === it.workspace && r.created_by === it.createdBy && r.source === 'custom' && r.image_paths.length === 0;
    if (ok) r.image_paths = [...it.paths];
    if (this.mode === 'lose') return Promise.resolve('unknown');
    return Promise.resolve(ok ? 'done' : 'skipped');
  }
  undo(it: PlanItem): Promise<UndoOutcome> {
    const r = this.rows.get(it.id);
    if (r && JSON.stringify(r.image_paths) === JSON.stringify(it.paths)) {
      r.image_paths = [];
      return Promise.resolve('cleared');
    }
    return Promise.resolve('skipped');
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
  const base = { coachJson: json, expectExercises: 2, drawingsDir: dir, planFile: plan, db, bucket, log: (m: string) => logs.push(m) };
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

describe('runApply', () => {
  it('uploads, then changes the rows once each', async () => {
    const { base, db, bucket, logs } = await setup();
    const r = await runApply(base);
    expect(r).toMatchObject({ candidates: 2, skipped: 0, uploaded: 3, applied: 2, failed: 0 });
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
    expect(await runApply(base)).toMatchObject({ candidates: 0, skipped: 2, uploaded: 0, applied: 0 });
    expect(JSON.stringify([...db.rows.values()])).toBe(before);
    expect(bucket.uploads).toBe(up);
    expect(db.applied).toHaveLength(2);
  });

  it('skips a row the coach gave a picture meanwhile, a renamed one, a deleted one and a built-in', async () => {
    const { base, db } = await setup();
    db.rows.get(ID_A)!.image_paths = ['custom/own.webp'];
    db.rows.get(ID_B)!.name = 'Renamed';
    expect(await runApply(base)).toMatchObject({ candidates: 0, skipped: 2, applied: 0 });
    db.rows.delete(ID_B);
    db.rows.set(ID_A, row(ID_A, 'Zorb Lift', { source: 'builtin', workspace_id: null }));
    expect(await runApply(base)).toMatchObject({ candidates: 0, skipped: 2 });
    expect(db.applied).toHaveLength(0);
  });

  it('counts a row that no longer matches at update time (picture added after the check)', async () => {
    const { base, db } = await setup();
    const real = db.apply.bind(db);
    db.apply = (it) => {
      if (it.id === ID_A) db.rows.get(ID_A)!.image_paths = ['custom/own.webp'];
      return real(it);
    };
    expect(await runApply(base)).toMatchObject({ candidates: 2, applied: 1, skipped: 1, failed: 0 });
    expect(db.rows.get(ID_A)!.image_paths).toEqual(['custom/own.webp']);
  });

  it('finishes every upload before the first update', async () => {
    const { base, db, bucket } = await setup();
    const seen: number[] = [];
    const real = db.apply.bind(db);
    db.apply = (it) => {
      seen.push(bucket.files.size);
      return real(it);
    };
    await runApply(base);
    expect(seen).toEqual([3, 3]);
  });

  it('leaves the database untouched when an upload fails', async () => {
    const { base, db, bucket, plan } = await setup();
    bucket.failUpload = true;
    const err = await runApply(base).catch((e: Error) => e);
    expect((err as Error).message).toMatch(/no database change/);
    expect((err as Error).message).not.toMatch(/Zorb|zorb|custom\/|boom/);
    expect(db.applied).toHaveLength(0);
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
    expect(await runApply({ ...base, dryRun: true })).toMatchObject({ candidates: 2, uploaded: 0, applied: 0 });
    expect(bucket.files.size).toBe(0);
    expect(db.applied).toHaveLength(0);
    await expect(stat(plan)).rejects.toThrow();
  });

  it('logs and errors hold no names, ids, paths or uuids', async () => {
    const { base, bucket, db } = await setup();
    const msgs: string[] = [];
    await runApply({ ...base, log: (m) => msgs.push(m) });
    db.rows.get(ID_A)!.image_paths = [];
    db.rows.get(ID_B)!.image_paths = [];
    await runUndo({ planFile: base.planFile, db, log: (m) => msgs.push(m) });
    bucket.failUpload = true;
    bucket.files.clear();
    const e = await runApply({ ...base, planFile: base.planFile + '2', log: (m) => msgs.push(m) }).catch((x: Error) => x);
    msgs.push((e as Error).message);
    const all = msgs.join('\n');
    expect(all.length).toBeGreaterThan(50);
    for (const bad of ['Zorb', 'Quux', 'zorb', ID_A, ID_B, W, U, 'custom/', '.webp']) expect(all).not.toContain(bad);
  });

  it('writes the plan outside the repo with mode 600, and refuses a path inside the repo', async () => {
    const { base, plan } = await setup();
    await runApply(base);
    expect((await stat(plan)).mode & 0o777).toBe(0o600);
    const saved = JSON.parse(await readFile(plan, 'utf8')) as { items: { status: string }[] };
    expect(saved.items.map((i) => i.status)).toEqual(['done', 'done']);
    await expect(writePlan(path.join(process.cwd(), 'plan.json'), [])).rejects.toThrow(/outside the repo/);
  });

  it('checks the plan path before any upload', async () => {
    const { base, bucket, db } = await setup();
    await expect(runApply({ ...base, planFile: path.join(process.cwd(), 'plan.json') })).rejects.toThrow(/outside the repo/);
    await expect(runApply({ ...base, planFile: '/proc/nope/plan.json' })).rejects.toThrow(/cannot be written/);
    expect(bucket.uploads).toBe(0);
    expect(db.applied).toHaveLength(0);
    await expect(checkPlanPath(path.join(os.tmpdir(), 'cep-x', 'p.json'), true)).resolves.toBeUndefined();
  });

  it('replaces the plan atomically: a temporary file in the same folder, then a rename', async () => {
    const { base, plan } = await setup();
    await runApply(base);
    const { readdir } = await import('node:fs/promises');
    expect(await readdir(path.dirname(plan))).toEqual(['plan.json']);
  });

  it('stops on a wrong list length, a bad count or a missing list before any database or bucket call', async () => {
    const { base, db, bucket } = await setup();
    const spy = { fetch: 0 };
    const real = db.fetchExercises.bind(db);
    db.fetchExercises = (ids) => ((spy.fetch += 1), real(ids));
    await expect(runApply({ ...base, expectExercises: 3 })).rejects.toThrow(/list has 2 exercises/);
    await expect(runApply({ ...base, expectExercises: 0 })).rejects.toThrow(/--expect-exercises/);
    await expect(runApply({ ...base, coachJson: base.coachJson + '.none' })).rejects.toThrow(/coach list/);
    expect(spy.fetch).toBe(0);
    expect(bucket.uploads).toBe(0);
  });
});

describe('one failed item does not stop the others', () => {
  it('records failed, finishes the rest, and the next run settles or retries', async () => {
    const { base, db } = await setup();
    const real = db.apply.bind(db);
    db.apply = (it) => (it.id === ID_A ? Promise.resolve('unknown' as const) : real(it));
    const r = await runApply(base);
    expect(r).toMatchObject({ applied: 1, failed: 1 });
    expect(db.rows.get(ID_B)!.image_paths).toHaveLength(1);
    db.apply = real;
    expect(await runApply(base)).toMatchObject({ candidates: 1, applied: 1, failed: 0 });
  });
  it('a lost answer (the update happened) is settled by the next run without another update', async () => {
    const { base, db } = await setup();
    db.mode = 'lose';
    expect(await runApply(base)).toMatchObject({ applied: 0, failed: 2 });
    db.mode = 'normal';
    db.applied = [];
    expect(await runApply(base)).toMatchObject({ candidates: 0, applied: 0, failed: 0 });
    expect(db.applied).toHaveLength(0);
    db.rows.get(ID_A)!.image_paths = [];
    expect(await runApply(base)).toMatchObject({ candidates: 0 });
  });
  it('an update that did not happen is retried', async () => {
    const { base, db } = await setup();
    db.mode = 'drop';
    expect(await runApply(base)).toMatchObject({ failed: 2 });
    db.mode = 'normal';
    expect(await runApply(base)).toMatchObject({ candidates: 2, applied: 2 });
  });
});

describe('settled items', () => {
  it('a coach who removes our picture does not get it back on a rerun', async () => {
    const { base, db, bucket } = await setup();
    await runApply(base);
    db.rows.get(ID_A)!.image_paths = [];
    const up = bucket.uploads;
    expect(await runApply(base)).toMatchObject({ candidates: 0, applied: 0, uploaded: 0 });
    expect(db.rows.get(ID_A)!.image_paths).toEqual([]);
    expect(bucket.uploads).toBe(up);
  });
  it('undo then a run applies again, for the items undo cleared', async () => {
    const { base, db } = await setup();
    await runApply(base);
    await runUndo({ planFile: base.planFile, db, log: base.log });
    expect(await runApply(base)).toMatchObject({ candidates: 2, applied: 2 });
  });
  it('undo reopens nothing it left alone: run, coach removes our picture, undo, run = stays removed', async () => {
    const { base, db } = await setup();
    await runApply(base);
    db.rows.get(ID_A)!.image_paths = [];
    expect(await runUndo({ planFile: base.planFile, db, log: base.log })).toMatchObject({ cleared: 1, skipped: 1 });
    expect(await runApply(base)).toMatchObject({ candidates: 1, applied: 1 });
    expect(db.rows.get(ID_A)!.image_paths).toEqual([]);
    expect(db.rows.get(ID_B)!.image_paths).toHaveLength(1);
  });
});

describe('tolerantBucket', () => {
  it('accepts "already there" when it is exactly our file (two runs at once), but not another file', async () => {
    const b = new FakeBucket();
    const t = tolerantBucket(b);
    const bytes = new Uint8Array([1, 2]);
    await b.upload('p', bytes);
    await expect(t.upload('p', bytes, { contentType: 'image/webp', upsert: false })).resolves.toBeUndefined();
    await expect(t.upload('p', new Uint8Array([9]), { contentType: 'image/webp', upsert: false })).rejects.toThrow();
  });
});

// Each test starts the script as its own process (tsx loads supabase-js, the image library and the shared package). On
// a busy CI runner one start took about 7 s, over vitest's 5 s default, and one test starts it twice. The limit covers
// two starts at the 60 s each start is allowed.
describe('command line', { timeout: 130_000 }, () => {
  // node with tsx loaded into it: the tsx command would start a second node each time.
  const start = (args: string[], over: NodeJS.ProcessEnv = {}) =>
    spawnSync(process.execPath, ['--import', 'tsx', 'coach-exercise-pictures.ts', ...args], { env: { ...env, ...over }, encoding: 'utf8', timeout: 60_000 });
  // The address is unreachable on purpose: these must stop before any network call.
  const env = { ...process.env, SUPABASE_URL: 'http://127.0.0.1:1', SUPABASE_SECRET_KEY: 'sb_secret_hunter2hunter2hunter2' };
  const run = (...args: string[]) => start(['--target', 'local', ...args]);
  it('refuses a run without a list', () => {
    const r = run('--expect-exercises', '2');
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/--coach-json/);
  });
  it('refuses a run (also a dry run) without the count', async () => {
    const { json } = await fixture();
    for (const extra of [[], ['--dry-run']]) {
      const r = run('--coach-json', json, ...extra);
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/--expect-exercises/);
    }
  });
  it('refuses a wrong count before any network call, printing no secrets and no names', async () => {
    const { json, dir } = await fixture();
    const r = run('--coach-json', json, '--drawings', dir, '--expect-exercises', '3', '--dry-run', '--plan-file', path.join(os.tmpdir(), 'cep-cli-plan.json'));
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/list has 2 exercises, but --expect-exercises is 3/);
    expect(r.stderr + r.stdout).not.toMatch(/hunter2|Zorb|ECONNREFUSED|unexpected/);
  });
  it('an undo needs neither the list nor the count (it stops only for lack of a plan)', () => {
    const r = run('--undo', '--plan-file', path.join(os.tmpdir(), 'cep-no-such-plan.json'));
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/no plan file/);
  });
  it('refuses production without the extra confirm', () => {
    const r = start(['--target', 'production', '--project-ref', 'abcdefghijklmnop', '--coach-json', 'x', '--expect-exercises', '1'], { SUPABASE_URL: 'https://abcdefghijklmnop.supabase.co' });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/production|project/);
  });
});

describe('runUndo', () => {
  it('clears only pictures that are still ours, and twice does nothing more', async () => {
    const { base, db } = await setup();
    await runApply(base);
    db.rows.get(ID_B)!.image_paths = ['custom/coach-own.webp'];
    expect(await runUndo({ planFile: base.planFile, db, log: base.log })).toMatchObject({ cleared: 1, skipped: 1 });
    expect(db.rows.get(ID_A)!.image_paths).toEqual([]);
    expect(db.rows.get(ID_B)!.image_paths).toEqual(['custom/coach-own.webp']);
    expect(await runUndo({ planFile: base.planFile, db, log: base.log })).toMatchObject({ cleared: 0, skipped: 2 });
  });
  it('stops without a plan file', async () => {
    const { db, base } = await setup();
    await expect(runUndo({ planFile: base.planFile + '.none', db, log: () => undefined })).rejects.toThrow(/plan file/);
  });
});
