// Proves the SQL of coach-exercise-pictures.ts against a real local database. Skipped unless COACH_PICTURES_PROOF_DB_URL
// names a LOCAL database (127.0.0.1/localhost). Creates its own marked workspace and exercises and deletes them again.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { psqlDb, psqlRunner, type PlanItem } from './coach-exercise-pictures';

const url = process.env.COACH_PICTURES_PROOF_DB_URL;
const local = url !== undefined && /@(127\.0\.0\.1|localhost)[:/]/.test(url);

describe.skipIf(!local)('coach exercise pictures: SQL on a real database', () => {
  const run = psqlRunner(url ?? 'postgresql://x@127.0.0.1/x');
  const db = psqlDb(run);
  const ws = randomUUID();
  const mk = () => ({ id: randomUUID(), paths: [`custom/${ws}/x/${randomUUID()}.webp`] });
  const rows = { ok: mk(), renamed: mk(), hasPicture: mk(), deleted: mk(), second: mk() };
  const item = (k: keyof typeof rows, name: string): PlanItem => ({ id: rows[k].id, name, workspace: ws, createdBy: null, paths: rows[k].paths });
  const pathsOf = async (id: string) => (await run(`select image_paths::text from public.exercises where id = '${id}';`)).trim();

  beforeAll(async () => {
    await run(`insert into public.workspaces (id, name) values ('${ws}', 'zz-proof-marker');`);
    for (const [k, v] of Object.entries(rows)) {
      if (k === 'deleted') continue;
      const pics = k === 'hasPicture' ? `array['custom/own.webp']` : `'{}'`;
      await run(`insert into public.exercises (id, workspace_id, source, name, tracking_type, image_paths) values ('${v.id}', '${ws}', 'custom', 'proof ${k}', 'reps', ${pics});`);
    }
  });
  afterAll(async () => {
    await run(`delete from public.exercises where workspace_id = '${ws}'; delete from public.workspaces where id = '${ws}';`);
  });

  it('applies matching rows in one transaction and skips renamed, picture-holding and deleted rows', async () => {
    const r = await db.apply([item('ok', 'proof ok'), item('renamed', 'proof OTHER'), item('hasPicture', 'proof hasPicture'), item('deleted', 'proof deleted'), item('second', 'proof second')]);
    expect(r).toEqual({ applied: 2, skipped: 3 });
    expect(await pathsOf(rows.ok.id)).toBe(`{${rows.ok.paths[0]}}`);
    expect(await pathsOf(rows.renamed.id)).toBe('{}');
    expect(await pathsOf(rows.hasPicture.id)).toBe('{custom/own.webp}');
  });

  it('a second run changes nothing', async () => {
    expect(await db.apply([item('ok', 'proof ok'), item('second', 'proof second')])).toEqual({ applied: 0, skipped: 2 });
  });

  it('a name with quotes and dollar signs cannot break the statement', async () => {
    const tricky: PlanItem = { ...item('renamed', "proof 'x' $$ ; drop"), id: rows.renamed.id };
    expect(await db.apply([tricky])).toEqual({ applied: 0, skipped: 1 });
  });

  it('a failing statement rolls everything back', async () => {
    const bad = { ...item('renamed', 'proof renamed'), workspace: 'not-a-uuid' };
    await expect(db.apply([item('hasPicture', 'proof hasPicture'), bad])).rejects.toThrow(/--dry-run/);
    expect(await pathsOf(rows.renamed.id)).toBe('{}');
  });

  it('undo clears only what is still exactly ours', async () => {
    await run(`update public.exercises set image_paths = array['custom/coach-later.webp'] where id = '${rows.second.id}';`);
    const r = await db.undo([item('ok', 'proof ok'), item('second', 'proof second'), item('deleted', 'x')]);
    expect(r).toEqual({ cleared: 1, skipped: 2 });
    expect(await pathsOf(rows.ok.id)).toBe('{}');
    expect(await pathsOf(rows.second.id)).toBe('{custom/coach-later.webp}');
    expect(await db.undo([item('ok', 'proof ok')])).toEqual({ cleared: 0, skipped: 1 });
  });

  it('reads rows back for the check before the upload', async () => {
    const got = await db.fetchExercises([rows.ok.id, rows.deleted.id]);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ id: rows.ok.id, name: 'proof ok', workspace_id: ws, source: 'custom', image_paths: [] });
  });

  it('the command line runs a dry run against the database and changes nothing', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'cep-cli-'));
    await mkdir(path.join(dir, 'out'));
    const img = await sharp({ create: { width: 20, height: 20, channels: 3, background: '#888' } }).png().toBuffer();
    await writeFile(path.join(dir, 'out/coach-proof-ok-hold.png'), img);
    await writeFile(path.join(dir, 'list.json'), JSON.stringify([{ id: rows.ok.id, name: 'proof ok' }, { id: rows.renamed.id, name: 'proof ok' }]));
    await writeFile(path.join(dir, 'aliases.json'), JSON.stringify({ 'proof ok': 'coach-proof-ok' }));
    const plan = path.join(dir, 'plan.json');
    const before = await pathsOf(rows.ok.id);
    const r = spawnSync(path.join(process.cwd(), 'node_modules/.bin/tsx'), ['coach-exercise-pictures.ts', '--target', 'local', '--dry-run', '--coach-json', path.join(dir, 'list.json'), '--drawings', path.join(dir, 'out'), '--aliases', path.join(dir, 'aliases.json'), '--plan-file', plan], { env: { ...process.env, DATABASE_URL: url }, encoding: 'utf8' });
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/2 exercises listed, 1 to do, 1 skipped/);
    expect(r.stdout).not.toMatch(/proof|custom\//);
    expect(await pathsOf(rows.ok.id)).toBe(before);
  });
});
