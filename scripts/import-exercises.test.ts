import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { exerciseImageObjectPath, thumbPathOf, type Database, type FreeExercise } from '@caltracker/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PINNED_SHA, importExercises } from './import-exercises';
import { loadManifest } from './exercise-images';
import { loadOwnImages, ownImageObjectPaths } from './caltracker-exercise-images';
import { DEFS_FILE, type LibraryExercise } from './exercise-pictures-library-11';

const admin = createClient<Database>(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

const fixtureDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'free-exercise-db');
const quiet = () => undefined;

let subsetDir: string;
let subset: FreeExercise[];
let server: Server;

beforeAll(async () => {
  const all = JSON.parse(await readFile(path.join(fixtureDir, 'exercises.json'), 'utf8')) as FreeExercise[];
  subset = all.filter((e) => ['Barbell_Squat', 'Plank', 'Rope_Jumping'].includes(e.id));
  expect(subset).toHaveLength(3);
  subsetDir = await mkdtemp(path.join(os.tmpdir(), 'fedb-'));
  await writeFile(path.join(subsetDir, 'exercises.json'), JSON.stringify(subset));
  for (const e of subset) await cp(path.join(fixtureDir, e.id), path.join(subsetDir, e.id), { recursive: true });

  // Mimics raw.githubusercontent.com for the pinned commit.
  server = createServer((req, res) => {
    const url = decodeURIComponent(req.url ?? '');
    const prefix = `/${PINNED_SHA}/`;
    if (!url.startsWith(prefix)) return void res.writeHead(404).end();
    const rel = url.slice(prefix.length);
    const file = rel === 'dist/exercises.json' ? 'exercises.json' : rel.replace(/^exercises\//, '');
    readFile(path.join(subsetDir, file)).then(
      (b) => res.writeHead(200).end(b),
      () => res.writeHead(404).end(),
    );
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
});

afterAll(async () => {
  server?.close();
  if (subsetDir) await rm(subsetDir, { recursive: true, force: true });
});

async function state() {
  const ids = subset.map((e) => e.id);
  const { data, error } = await admin
    .from('exercises')
    .select('external_id, source, workspace_id, tracking_type')
    .in('external_id', ids);
  expect(error).toBeNull();
  let objects = 0;
  for (const id of ids) {
    const { data: files } = await admin.storage.from('exercise-images').list(`free-exercise-db/${id}`);
    objects += files?.length ?? 0;
  }
  return { rows: data ?? [], objects };
}

const imageCount = () => subset.reduce((n, e) => n + e.images.length, 0);
/** Every source picture is stored twice: the WebP and its thumbnail. */
const objectPaths = () => subset.flatMap((e) => e.images.map(exerciseImageObjectPath)).flatMap((p) => [p, thumbPathOf(p)]);

describe('importExercises', () => {
  it('imports from --fixture twice without duplicates', async () => {
    const first = await importExercises(admin, { fixtureDir: subsetDir, log: quiet });
    const second = await importExercises(admin, { fixtureDir: subsetDir, log: quiet });
    expect(first.exercises).toBe(3);
    expect(first.imagesFailed + second.imagesFailed).toBe(0);
    expect(second.imagesUploaded).toBe(0);
    expect(second.imagesSkipped).toBe(imageCount());

    const { rows, objects } = await state();
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.source === 'builtin' && r.workspace_id === null)).toBe(true);
    expect(objects).toBe(2 * imageCount());

    // Rope_Jumping has no CalTracker picture, so it keeps its free-exercise-db ones.
    const { data } = await admin.from('exercises').select('image_paths').eq('external_id', 'Rope_Jumping').single();
    expect(data?.image_paths).toEqual(subset.find((e) => e.id === 'Rope_Jumping')!.images.map(exerciseImageObjectPath));
    const full = await admin.storage.from('exercise-images').download(data!.image_paths[0]!);
    expect(full.data?.type).toBe('image/webp');
    const thumb = await admin.storage.from('exercise-images').download(thumbPathOf(data!.image_paths[0]!));
    expect(thumb.data?.type).toBe('image/webp');
  });

  it('upserts the CalTracker extras once as built-ins: own pictures where CalTracker has them, else none when their match is not in the import', async () => {
    const extras = JSON.parse(
      await readFile(path.join(path.dirname(fileURLToPath(import.meta.url)), 'caltracker-extra-exercises.json'), 'utf8'),
    ) as { id: string; trackingType: string }[];
    const first = await importExercises(admin, { fixtureDir: subsetDir, log: quiet });
    expect(first.extras).toBe(extras.length);
    const { data, error } = await admin
      .from('exercises')
      .select('external_id, source, workspace_id, tracking_type, image_paths')
      .like('external_id', 'caltracker:%');
    expect(error).toBeNull();
    // Ours come from two places: this import, and the 11 + 4 + 6 that migrations add (library-exercises-11.json, -four.json, -29dec.json). Nothing else, nothing twice.
    const fromMigration = [
      ...(JSON.parse(await readFile(DEFS_FILE, 'utf8')) as LibraryExercise[]),
      ...(JSON.parse(await readFile(path.join(path.dirname(DEFS_FILE), 'library-exercises-four.json'), 'utf8')) as LibraryExercise[]),
      ...(JSON.parse(await readFile(path.join(path.dirname(DEFS_FILE), 'library-exercises-29dec.json'), 'utf8')) as LibraryExercise[]),
    ];
    expect(data!.map((r) => r.external_id).sort()).toEqual([...extras.map((e) => e.id), ...fromMigration.map((d) => d.externalId)].sort());
    expect(data!.every((r) => r.source === 'builtin' && r.workspace_id === null)).toBe(true);
    const own = await loadOwnImages();
    for (const r of data!) {
      const entry = own.exercises[r.external_id!];
      expect(r.image_paths, r.external_id!).toEqual(entry ? ownImageObjectPaths(entry) : []);
    }
    const pull = data!.find((r) => r.external_id === 'caltracker:machine-assisted-pull-up');
    expect(pull?.tracking_type).toBe(extras.find((e) => e.id === pull?.external_id)?.trackingType);
  });

  it('leaves the 11 exercises a migration added exactly as they are: not hidden, renamed, doubled or without their pictures', async () => {
    const ids = (JSON.parse(await readFile(DEFS_FILE, 'utf8')) as LibraryExercise[]).map((d) => d.externalId);
    const read = async () => {
      const { data, error } = await admin.from('exercises').select('*').in('external_id', ids).order('external_id');
      expect(error).toBeNull();
      return data!;
    };
    const setPictures = async (image_paths: string[]) =>
      expect((await admin.from('exercises').update({ image_paths }).eq('external_id', ids[0]!)).error).toBeNull();
    const original = (await read()).find((r) => r.external_id === ids[0])!.image_paths;
    try {
      await setPictures(['caltracker/red/test-start.webp', 'caltracker/red/test-end.webp']); // as after their picture wave
      const before = await read();
      expect(before).toHaveLength(ids.length);
      await importExercises(admin, { fixtureDir: subsetDir, log: quiet });
      expect(await read()).toEqual(before);
      const { data: named } = await admin.from('exercises').select('name').is('workspace_id', null).in('name', before.map((r) => r.name));
      expect(named).toHaveLength(ids.length);
    } finally {
      await setPictures(original);
    }
  });

  it('fails loudly on a bad extras file and writes nothing', async () => {
    const bad = path.join(subsetDir, 'bad-extras.json');
    await writeFile(bad, JSON.stringify([{ id: 'Barbell_Squat', name: 'X' }]));
    await expect(importExercises(admin, { fixtureDir: subsetDir, extrasFile: bad, log: quiet })).rejects.toThrow(
      /must start with/,
    );
  });

  it('applies tracking overrides', async () => {
    const { rows } = await state();
    expect(rows.find((r) => r.external_id === 'Plank')?.tracking_type).toBe('time');
    expect(rows.find((r) => r.external_id === 'Rope_Jumping')?.tracking_type).toBe('time');
  });

  it('downloads from the (stubbed) GitHub host', async () => {
    const { port } = server.address() as AddressInfo;
    const removed = await admin.storage.from('exercise-images').remove(objectPaths());
    expect(removed.error).toBeNull();
    const summary = await importExercises(admin, { rawBase: `http://127.0.0.1:${port}`, log: quiet });
    expect(summary.exercises).toBe(3);
    expect(summary.imagesFailed).toBe(0);
    expect(summary.imagesUploaded).toBe(imageCount());
    const { rows, objects } = await state();
    expect(rows).toHaveLength(3);
    expect(objects).toBe(2 * imageCount());
  });

  it('refuses a picture whose sha256 differs from the manifest and leaves it off the exercise', async () => {
    const plank = subset.find((e) => e.id === 'Rope_Jumping')!; // no CalTracker picture, so image_paths shows the failure
    const file = path.join(subsetDir, plank.images[0]!);
    const original = await readFile(file);
    await admin.storage.from('exercise-images').remove([exerciseImageObjectPath(plank.images[0]!), thumbPathOf(exerciseImageObjectPath(plank.images[0]!))]);
    await cp(path.join(fixtureDir, 'Barbell_Squat', '0.jpg'), file); // a real picture, but not the pinned one
    try {
      const summary = await importExercises(admin, { fixtureDir: subsetDir, log: quiet });
      expect(summary.imagesFailed).toBe(1);
      const { data } = await admin.from('exercises').select('image_paths').eq('external_id', 'Rope_Jumping').single();
      expect(data?.image_paths).toEqual(plank.images.slice(1).map(exerciseImageObjectPath));
      const gone = await admin.storage.from('exercise-images').download(exerciseImageObjectPath(plank.images[0]!));
      expect(gone.error).not.toBeNull();
    } finally {
      await writeFile(file, original);
      await importExercises(admin, { fixtureDir: subsetDir, log: quiet });
    }
  });

  it('uploads CalTracker\'s own pictures once, each with a thumbnail', async () => {
    const own = await loadOwnImages();
    const paths = Object.entries(own.exercises).filter(([id]) => id.startsWith('caltracker:') || subset.some((e) => e.id === id)).flatMap(([, e]) => ownImageObjectPaths(e));
    await admin.storage.from('exercise-images').remove(paths.flatMap((p) => [p, thumbPathOf(p)]));
    const first = await importExercises(admin, { fixtureDir: subsetDir, log: quiet });
    const second = await importExercises(admin, { fixtureDir: subsetDir, log: quiet });
    expect(first.imagesFailed + second.imagesFailed).toBe(0);
    expect(first.ownImagesUploaded).toBe(paths.length);
    expect(second.ownImagesUploaded).toBe(0);
    expect(second.ownImagesSkipped).toBe(paths.length);
    for (const p of [paths[0]!, thumbPathOf(paths[0]!)]) {
      const file = await admin.storage.from('exercise-images').download(p);
      expect(file.data?.type).toBe('image/webp');
    }
  });

  it('shows CalTracker\'s own pictures instead of free-exercise-db ones, keeping the scraped photos in the bucket', async () => {
    await importExercises(admin, { fixtureDir: subsetDir, log: quiet });
    const own = await loadOwnImages();
    const { data } = await admin.from('exercises').select('image_paths').eq('external_id', 'Barbell_Squat').single();
    expect(data?.image_paths).toEqual(ownImageObjectPaths(own.exercises.Barbell_Squat!));
    const squat = subset.find((e) => e.id === 'Barbell_Squat')!;
    const scraped = await admin.storage.from('exercise-images').download(exerciseImageObjectPath(squat.images[0]!));
    expect(scraped.data?.type).toBe('image/webp');
  });

  it('gives a CalTracker extra the pictures of its alias match', async () => {
    const real = await loadManifest();
    const manifestFile = path.join(subsetDir, 'manifest.json');
    const squat = real.exercises.Barbell_Squat!;
    const manifest = { ...real, exercises: { ...real.exercises, 'caltracker:half-kneeling-adductor-stretch': { ...squat, match: 'alias' } } };
    await writeFile(manifestFile, JSON.stringify(manifest));
    try {
      await importExercises(admin, { fixtureDir: subsetDir, manifestFile, log: quiet });
      const { data } = await admin.from('exercises').select('image_paths').eq('external_id', 'caltracker:half-kneeling-adductor-stretch').single();
      expect(data?.image_paths).toEqual(squat.images.map((i) => exerciseImageObjectPath(i.path)));
    } finally {
      await importExercises(admin, { fixtureDir: subsetDir, log: quiet });
    }
    const { data } = await admin.from('exercises').select('image_paths').eq('external_id', 'caltracker:half-kneeling-adductor-stretch').single();
    expect(data?.image_paths).toEqual([]);
  });
});
