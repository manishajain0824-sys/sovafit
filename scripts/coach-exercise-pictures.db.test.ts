// Proves coach-exercise-pictures.ts against a real LOCAL Supabase (REST API and storage). Skipped unless
// COACH_PICTURES_PROOF_URL (a 127.0.0.1/localhost address) and COACH_PICTURES_PROOF_KEY are set. Creates its own marked
// workspace, exercises and files, and removes them again.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { restDb, runApply, runUndo, tolerantBucket, type Db, type PlanItem } from './coach-exercise-pictures';
import { supabaseBucket } from './exercise-pictures-red-upload';

const url = process.env.COACH_PICTURES_PROOF_URL;
const key = process.env.COACH_PICTURES_PROOF_KEY;
const local = url !== undefined && key !== undefined && /^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url);

describe.skipIf(!local)('coach exercise pictures on a real local Supabase', () => {
  const admin = createClient(url ?? 'http://127.0.0.1:1', key ?? 'x', { auth: { persistSession: false } });
  const db = restDb(url ?? 'http://127.0.0.1:1', key ?? 'x');
  const ws = randomUUID();
  const made: string[] = [];
  const uploaded: string[] = [];
  const pathFor = (id: string) => `custom/${ws}/${id}/${randomUUID()}.webp`;
  const get = async (id: string) => (await admin.from('exercises').select('image_paths').eq('id', id).single()).data!.image_paths as string[];
  const mkRow = async (name: string, image_paths: string[] = []) => {
    const id = randomUUID();
    const { error } = await admin.from('exercises').insert({ id, workspace_id: ws, source: 'custom', name, tracking_type: 'reps', image_paths });
    expect(error).toBeNull();
    made.push(id);
    return id;
  };
  const item = (id: string, name: string): PlanItem => ({ id, name, workspace: ws, createdBy: null, paths: [pathFor(id)] });

  beforeAll(async () => {
    const { error } = await admin.from('workspaces').insert({ id: ws, name: 'zz-proof-marker' });
    expect(error).toBeNull();
  });
  afterAll(async () => {
    if (uploaded.length > 0) await admin.storage.from('exercise-images').remove(uploaded);
    await admin.from('exercises').delete().eq('workspace_id', ws);
    await admin.from('workspaces').delete().eq('id', ws);
  });

  it('applies matching rows and skips renamed, picture-holding and deleted ones', async () => {
    const ok = await mkRow('proof ok');
    const renamed = await mkRow('proof renamed');
    const has = await mkRow('proof has', ['custom/own.webp']);
    const gone = randomUUID();
    expect(await db.apply(item(ok, 'proof ok'))).toBe('done');
    expect(await db.apply(item(renamed, 'proof OTHER'))).toBe('skipped');
    expect(await db.apply(item(has, 'proof has'))).toBe('skipped');
    expect(await db.apply(item(gone, 'proof gone'))).toBe('skipped');
    expect(await get(ok)).toHaveLength(1);
    expect(await get(renamed)).toEqual([]);
    expect(await get(has)).toEqual(['custom/own.webp']);
  });

  it('a second update on the same row changes nothing', async () => {
    const id = await mkRow('proof twice');
    expect(await db.apply(item(id, 'proof twice'))).toBe('done');
    expect(await db.apply(item(id, 'proof twice'))).toBe('skipped');
  });

  it('matches names exactly: quotes, commas, parentheses, dots, backslash, *, %, _, emoji, spaces', async () => {
    const odd = ["q'uote", 'a,b', '(p)', 'a.b', 'back\\slash', 'a*c', 'a%c', 'a_c', 'emoji \u{1F642}', ' lead', 'trail ', 'a"b', 'a&b=c', 'a+b', 'a#b', 'x;y', 'a|b', '{a,b}', 'not.eq.x', 'in.(1,2)'];
    const decoys = await Promise.all(['abc', 'axc', 'lead', 'trail', 'emoji', 'a b', 'a', 'x', 'y', 'not', 'in'].map((n) => mkRow(`decoy ${n}`).then((id) => id)));
    const decoys2 = await Promise.all(['abc', 'axc', 'lead', 'trail', 'a_c', 'a%c', 'a*c'].map((n) => mkRow(n)));
    for (const n of odd) {
      const id = await mkRow(n);
      const trimmed = n.trim();
      const wrong = trimmed !== n ? trimmed : `${n} `; // a different spelling must not match
      expect(await db.apply(item(id, wrong))).toBe('skipped');
      expect(await get(id)).toEqual([]);
      expect(await db.apply(item(id, n))).toBe('done');
      expect(await get(id)).toHaveLength(1);
    }
    for (const d of [...decoys, ...decoys2]) expect(await get(d)).toEqual([]);
  });

  it('a request that cannot be answered is unknown, never done', async () => {
    const bad = restDb('http://127.0.0.1:1', key!);
    const id = await mkRow('proof offline');
    expect(await bad.apply(item(id, 'proof offline'))).toBe('unknown');
    expect(await get(id)).toEqual([]);
  });

  it('undo clears only what is still exactly ours; after a coach upload it leaves the row alone', async () => {
    const a = await mkRow('proof undo a');
    const b = await mkRow('proof undo b');
    const ia = item(a, 'proof undo a');
    const ib = item(b, 'proof undo b');
    expect(await db.apply(ia)).toBe('done');
    expect(await db.apply(ib)).toBe('done');
    await admin.from('exercises').update({ image_paths: [`custom/${ws}/${b}/${randomUUID()}.webp`] }).eq('id', b);
    expect(await db.undo(ia)).toBe('cleared');
    expect(await db.undo(ib)).toBe('skipped');
    expect(await get(a)).toEqual([]);
    expect(await get(b)).toHaveLength(1);
    expect(await db.undo(ia)).toBe('skipped');
  });

  it('refuses to use a path that is not an exercise picture path', async () => {
    const id = await mkRow('proof badpath');
    await expect(db.apply({ ...item(id, 'proof badpath'), paths: ['custom/own.webp,other'] })).rejects.toThrow();
    expect(await get(id)).toEqual([]);
  });

  async function listAndDrawings(names: string[]) {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'cep-real-'));
    await mkdir(path.join(dir, 'out'));
    const img = await sharp({ create: { width: 30, height: 20, channels: 3, background: '#a33' } }).png().toBuffer();
    const ids: string[] = [];
    const list: { id: string; name: string }[] = [];
    for (const [i, n] of names.entries()) {
      const id = await mkRow(n);
      ids.push(id);
      list.push({ id, name: n });
      await writeFile(path.join(dir, `out/coach-real-${i}-hold.png`), img);
    }
    await writeFile(path.join(dir, 'list.json'), JSON.stringify(list));
    await writeFile(path.join(dir, 'aliases.json'), JSON.stringify(Object.fromEntries(names.map((n, i) => [n, `coach-real-${i}`]))));
    return { dir, ids, list };
  }
  const real = (dir: string, list: { id: string; name: string }[], plan: string, wrap?: (d: Db) => Db) => ({
    coachJson: path.join(dir, 'list.json'),
    expectExercises: list.length,
    drawingsDir: path.join(dir, 'out'),
    aliases: Object.fromEntries(list.map((l, i) => [l.name, `coach-real-${i}`])),
    planFile: plan,
    db: wrap ? wrap(db) : db,
    bucket: tolerantBucket(supabaseBucket(url!, key!)),
  });
  const track = async (ids: string[]) => {
    for (const id of ids) for (const p of await get(id)) uploaded.push(p);
  };

  it('two runs at the same time: every exercise is changed exactly once, nothing is overwritten', async () => {
    const { dir, ids, list } = await listAndDrawings(['proof race 1', 'proof race 2', 'proof race 3']);
    const [a, b] = await Promise.all([runApply(real(dir, list, path.join(dir, 'planA.json'))), runApply(real(dir, list, path.join(dir, 'planB.json')))]);
    await track(ids);
    expect(a.applied + b.applied).toBe(3);
    expect(a.failed + b.failed).toBe(0);
    for (const id of ids) expect(await get(id)).toHaveLength(1);
    const again = await runApply(real(dir, list, path.join(dir, 'planA.json')));
    expect(again).toMatchObject({ applied: 0, candidates: 0, uploaded: 0 });
  });

  it('a lost answer: the update happened, the next run settles it without a second update', async () => {
    const { dir, ids, list } = await listAndDrawings(['proof lost 1', 'proof lost 2']);
    const plan = path.join(dir, 'plan.json');
    const lose = (d: Db): Db => ({ ...d, fetchExercises: (i) => d.fetchExercises(i), undo: (i) => d.undo(i), apply: async (i) => (await d.apply(i), 'unknown' as const) });
    const first = await runApply(real(dir, list, plan, lose));
    await track(ids);
    expect(first).toMatchObject({ applied: 0, failed: 2 });
    const before = await Promise.all(ids.map(get));
    expect(await runApply(real(dir, list, plan))).toMatchObject({ candidates: 0, applied: 0, failed: 0 });
    expect(await Promise.all(ids.map(get))).toEqual(before);
    await admin.from('exercises').update({ image_paths: [] }).eq('id', ids[0]!);
    expect(await runApply(real(dir, list, plan))).toMatchObject({ candidates: 0 }); // settled: the coach's removal stays
  });

  it('run, coach removes our picture, undo, run again: it stays removed', async () => {
    const { dir, ids, list } = await listAndDrawings(['proof s1 a', 'proof s1 b']);
    const plan = path.join(dir, 'plan.json');
    await runApply(real(dir, list, plan));
    await track(ids);
    await admin.from('exercises').update({ image_paths: [] }).eq('id', ids[0]!);
    expect(await runUndo({ planFile: plan, db })).toMatchObject({ cleared: 1, skipped: 1 });
    expect(await runApply(real(dir, list, plan))).toMatchObject({ candidates: 1, applied: 1 });
    expect(await get(ids[0]!)).toEqual([]);
    expect(await get(ids[1]!)).toHaveLength(1);
    await track(ids);
  });

  it('the command line: a dry run reads, uploads and changes nothing; a wrong count stops first', async () => {
    const { dir, ids, list } = await listAndDrawings(['proof cli 1', 'proof cli 2']);
    const env = { ...process.env, SUPABASE_URL: url!, SUPABASE_SECRET_KEY: key! };
    const args = ['coach-exercise-pictures.ts', '--target', 'local', '--coach-json', path.join(dir, 'list.json'), '--drawings', path.join(dir, 'out'), '--aliases', path.join(dir, 'aliases.json'), '--plan-file', path.join(dir, 'plan.json')];
    const tsx = path.join(process.cwd(), 'node_modules/.bin/tsx');
    const r = spawnSync(tsx, [...args, '--expect-exercises', String(list.length), '--dry-run'], { env, encoding: 'utf8' });
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/2 exercises listed, 2 to do, 0 skipped/);
    expect(r.stdout).not.toMatch(/proof|custom\//);
    for (const id of ids) expect(await get(id)).toEqual([]);
    const bad = spawnSync(tsx, [...args, '--expect-exercises', '5'], { env, encoding: 'utf8' });
    expect(bad.status).toBe(1);
    for (const id of ids) expect(await get(id)).toEqual([]);
    const live = spawnSync(tsx, [...args, '--expect-exercises', '2'], { env, encoding: 'utf8' });
    expect(live.status).toBe(0);
    expect(live.stdout).toMatch(/2 exercises changed/);
    expect(live.stdout + live.stderr).not.toContain(key!);
    await track(ids);
    expect((JSON.parse(await readFile(path.join(dir, 'plan.json'), 'utf8')) as { items: unknown[] }).items).toHaveLength(2);
  });
});
