// Wave 2 of the red-muscle exercise pictures: the exact list in the drawing library's wave-2-list.csv (slug,name,pictures
// = start+end | hold | reuse). Same recipe, processing and bucket paths as wave 1 (exercise-pictures-red.ts); the output goes to a
// NEW folder (default ~/sovafit-ops/exercise-drawings/upload-red-wave-<n>) and earlier waves' folders are only read.
// --wave 3 and --wave 4 use the same script with that wave's list (waveSettings).
//
//   pnpm --filter @caltracker/scripts exec tsx exercise-pictures-wave-2.ts [--library <dir>] [--dest <dir>] [--wave1 <upload-red dir>]
//     [--wave 2|3|4] [--dry-run] [--migration supabase/migrations/20261224146000_exercise_pictures_wave_2.sql]
//
// Rules: every list slug must match exactly one built-in external_id of the library (exercises.json; the "caltracker:" prefix
// is optional in the list); the six held-back exercises, the coach-made exercises and every wave-1 exercise stop the script;
// a "reuse" row takes the source recorded in status.csv ("reuse of <slug>") and uses that exercise's picture paths (no copy;
// the source is a wave-1 or a wave-2 exercise; none recorded or no such source = the row is listed and left out);
// SWAP_ORDER exercises get their two pictures in the other order. Nothing is uploaded; no picture goes in the repo.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { processExerciseImage } from './exercise-images';
import { csvObjects, formatManifest, patchMigration, redObjectPaths, renderNames, versionOf, type ManifestRow } from './exercise-pictures-red';

export const WAVE_NAME = 'wave-2';

/** Exercises that wait (owner, 25 Dec): never in this wave. Compared without the "caltracker:" prefix, lower case. */
export const HELD_BACK = ['Close-Grip_Barbell_Bench_Press', 'Barbell_Deadlift', 'Sumo_Deadlift', 'One-Arm_Kettlebell_Swings', 'Mountain_Climbers', 'jumping-jack'];

/** Exercises whose two pictures are shown in the other order (owner, 25 Dec): the library has start and end the wrong way round. */
export const SWAP_ORDER = ['Triceps_Overhead_Extension_with_Rope'];

/** The six held back in wave 2, released for wave 3 (Manager, 25 Dec): pictures only, no muscle label changes. Wave 3's list is wave-3-list.csv plus wave-3-extra.csv with these. */
export const WAVE_3_RELEASED = ['Barbell_Deadlift', 'Sumo_Deadlift', 'One-Arm_Kettlebell_Swings', 'Mountain_Climbers', 'jumping-jack', 'Rope_Jumping'];

/** Not in wave 4 (28 Dec): four exercises whose rows are not live yet and two drawings that failed review. */
export const WAVE_4_KEPT_OUT = ['torso-rotation-machine', 'lateral-raise-machine', 'dragon-flag', 'barbell-single-leg-romanian-deadlift', 'Bench_Sprint', 'Linear_Acceleration_Wall_Drill'];

export interface ListRow {
  slug: string;
  name: string;
  pictures: 'start+end' | 'hold' | 'reuse';
}

const bare = (s: string): string => s.replace(/^caltracker:/, '');
const key = (s: string): string => bare(s).toLowerCase();

export function parseWaveList(text: string): ListRow[] {
  const rows = csvObjects(text).map((r) => {
    if (!['start+end', 'hold', 'reuse'].includes(r.pictures ?? '') || !r.slug) throw new Error(`wave list: bad row ${JSON.stringify(r)}`);
    return { slug: r.slug, name: r.name ?? '', pictures: r.pictures as ListRow['pictures'] };
  });
  const seen = new Set<string>();
  for (const r of rows) {
    if (seen.has(key(r.slug))) throw new Error(`wave list: ${r.slug} listed twice`);
    seen.add(key(r.slug));
  }
  return rows;
}

/** Slug in the list -> the library's real external_id. Throws listing every slug that matches none or several. Pure. */
export function matchSlugs(slugs: readonly string[], externalIds: ReadonlySet<string>): Map<string, string> {
  const out = new Map<string, string>();
  const bad: string[] = [];
  for (const s of slugs) {
    const hits = [...new Set([s, bare(s), `caltracker:${bare(s)}`])].filter((c) => externalIds.has(c));
    if (hits.length === 1) out.set(s, hits[0]!);
    else bad.push(`${s} (${hits.length === 0 ? 'matches none' : `matches ${hits.join(' and ')}`})`);
  }
  if (bad.length > 0) throw new Error(`wave list: slugs without exactly one built-in exercise: ${bad.join('; ')}`);
  return out;
}

/** Names in the list that differ from the library's name for the same exercise. Pure. */
export function nameDifferences(rows: readonly ListRow[], ids: ReadonlyMap<string, string>, names: ReadonlyMap<string, string>): { slug: string; list: string; library: string }[] {
  return rows.flatMap((r) => {
    const lib = names.get(ids.get(r.slug) ?? '');
    return lib !== undefined && lib !== r.name ? [{ slug: r.slug, list: r.name, library: lib }] : [];
  });
}

/** Throws when the list holds a held-back, a coach-made or a wave-1 exercise. Pure. */
export function checkExcluded(input: { ids: readonly string[]; names: ReadonlyMap<string, string>; coachNames: readonly string[]; wave1: ReadonlySet<string>; /** held-back exercises the Manager has released for this wave (slug, with or without caltracker:) */ released?: readonly string[]; /** exercises this wave must not hold */ keptOut?: readonly string[] }): void {
  const kept = new Set((input.keptOut ?? []).map(key));
  const released = new Set((input.released ?? []).map(key));
  const held = new Set(HELD_BACK.map(key).filter((k) => !released.has(k)));
  const coach = new Set(input.coachNames.map((n) => n.trim().toLowerCase()));
  const w1 = new Set([...input.wave1].map(key));
  const problems = input.ids.flatMap((id) => [
    ...(held.has(key(id)) ? [`${id} is held back`] : []),
    ...(kept.has(key(id)) ? [`${id} is kept out of this wave`] : []),
    ...(coach.has((input.names.get(id) ?? '').trim().toLowerCase()) ? [`${id} has the name of a coach-made exercise`] : []),
    ...(w1.has(key(id)) ? [`${id} is in an earlier wave`] : []),
  ]);
  if (problems.length > 0) throw new Error(`wave list: ${problems.join('; ')}`);
}

/** status.csv: slug of a reuse row -> source slug ("reuse of X" in its result column). Rows without a recorded source are returned apart. Pure. */
export function reuseSources(list: readonly ListRow[], status: readonly { slug: string; picture: string; result: string }[]): { sources: Map<string, string>; unknown: string[] } {
  const sources = new Map<string, string>();
  const unknown: string[] = [];
  for (const r of list.filter((x) => x.pictures === 'reuse')) {
    const hit = status.find((s) => bare(s.slug) === bare(r.slug) && s.picture === 'reuse' && /^reuse of \S+$/.test(s.result));
    if (hit) sources.set(r.slug, hit.result.replace(/^reuse of /, ''));
    else unknown.push(r.slug);
  }
  return { sources, unknown };
}

/** The shown pictures in the order the app should use them (start, end); swapped for SWAP_ORDER exercises. Pure. */
export function orderPaths(externalId: string, paths: readonly string[]): string[] {
  return SWAP_ORDER.map(key).includes(key(externalId)) ? [...paths].reverse() : [...paths];
}

export interface WaveEntry {
  external_id: string;
  paths: string[];
}

/** The wave: one entry per exercise, own pictures from `own`, reuse rows from `own` or `wave1` (shown paths of wave 1). Throws on a source found nowhere. Pure. */
export function composeWave(input: {
  list: readonly ListRow[];
  ids: ReadonlyMap<string, string>;
  own: ReadonlyMap<string, string[]>;
  wave1: ReadonlyMap<string, string[]>;
  sources: ReadonlyMap<string, string>;
  /** source slug (as in status.csv) -> its external_id */
  sourceIds: ReadonlyMap<string, string>;
}): { wave: WaveEntry[]; noSource: { slug: string; why: string }[] } {
  const wave: WaveEntry[] = [];
  const noSource: { slug: string; why: string }[] = [];
  for (const r of input.list) {
    const id = input.ids.get(r.slug)!;
    if (r.pictures !== 'reuse') {
      const p = input.own.get(id);
      if (!p) throw new Error(`no pictures built for ${id}`);
      wave.push({ external_id: id, paths: orderPaths(id, p) });
      continue;
    }
    const src = input.sources.get(r.slug);
    if (!src) {
      noSource.push({ slug: r.slug, why: 'no source recorded in status.csv' });
      continue;
    }
    const srcId = input.sourceIds.get(src);
    const paths = srcId ? (input.own.get(srcId) ?? input.wave1.get(srcId)) : undefined;
    if (!paths) noSource.push({ slug: r.slug, why: `source ${src} is in neither wave 1 nor this wave` });
    else wave.push({ external_id: id, paths: orderPaths(id, paths) });
  }
  return { wave, noSource };
}

/** manifest.tsv must hold exactly the files the wave needs: a picture and a preview for each distinct own picture. Pure. */
export function expectedFileCount(own: ReadonlyMap<string, string[]>): number {
  return [...own.values()].reduce((n, p) => n + p.length * 2, 0);
}

export interface Wave2Result {
  wave: WaveEntry[];
  noSource: { slug: string; why: string }[];
  nameDiffs: ReturnType<typeof nameDifferences>;
  files: number;
  bytes: number;
  added: number;
  alreadyThere: number;
}

export interface BuildOptions {
  library: string;
  dest: string;
  /** Wave 1's folder (only read). */
  wave1Dir: string;
  /** More earlier waves' folders (only read), e.g. wave 2 when building wave 3. */
  priorDirs?: readonly string[];
  /** Name of the list in the library folder (default wave-2-list.csv). */
  listFile?: string;
  /** Wave number, for the names file (default 2). */
  waveNumber?: number;
  /** Held-back exercises released for this wave. */
  released?: readonly string[];
  /** Exercises that must not be in this wave. */
  keptOut?: readonly string[];
  /** More list rows (same format) appended to the list, e.g. the exercises released from the hold. */
  extraListFile?: string;
  /** The list must hold exactly this many exercises. */
  expectExercises?: number;
  dryRun?: boolean;
  namesFile?: string;
  migrationFile?: string;
}

export async function buildWave2(opts: BuildOptions): Promise<Wave2Result> {
  const { library, dest } = opts;
  const priorDirs = [opts.wave1Dir, ...(opts.priorDirs ?? [])];
  if (priorDirs.some((d) => path.resolve(dest) === path.resolve(d))) throw new Error('dest must not be an earlier wave folder');
  let list = parseWaveList(await readFile(path.join(library, opts.listFile ?? 'wave-2-list.csv'), 'utf8'));
  if (opts.extraListFile) list = parseWaveList([await readFile(path.join(library, opts.listFile ?? 'wave-2-list.csv'), 'utf8'), (await readFile(opts.extraListFile, 'utf8')).split('\n').slice(1).join('\n')].join('\n'));
  if (opts.expectExercises !== undefined && list.length !== opts.expectExercises) throw new Error(`wave list holds ${list.length} exercises, expected ${opts.expectExercises}`);
  const lib = JSON.parse(await readFile(path.join(library, 'exercises.json'), 'utf8')) as { slug: string; name: string }[];
  const names = new Map(lib.map((e) => [e.slug, e.name]));
  const ids = matchSlugs(list.map((r) => r.slug), new Set(names.keys()));
  const wave1: WaveEntry[] = [];
  for (const d of priorDirs) wave1.push(...(JSON.parse(await readFile(path.join(d, 'wave.json'), 'utf8')) as WaveEntry[]));
  const coach = JSON.parse(await readFile(path.join(library, 'coach-made.json'), 'utf8')) as { name: string }[];
  checkExcluded({ ids: [...ids.values()], names, coachNames: coach.map((c) => c.name), wave1: new Set(wave1.map((w) => w.external_id)), released: opts.released ?? [], keptOut: opts.keptOut ?? [] });
  const status = csvObjects(await readFile(path.join(library, 'status.csv'), 'utf8')) as { slug: string; picture: string; result: string }[];
  const reuse0 = reuseSources(list, status);
  // A reuse row whose source is a library drawing that is not an exercise of its own: build its own files from that drawing.
  const fileSlug = new Map<string, string>();
  for (const [slug, source] of reuse0.sources) {
    const isExercise = [source, `caltracker:${bare(source)}`].some((c) => names.has(c));
    if (!isExercise && ['start', 'end'].every((p) => existsSync(path.join(library, 'out', `${bare(source)}-${p}.png`)))) fileSlug.set(slug, source);
  }
  list = list.map((r) => (fileSlug.has(r.slug) ? { ...r, pictures: 'start+end' as const } : r));
  const sources = new Map([...reuse0.sources].filter(([k]) => !fileSlug.has(k)));
  const unknown = reuse0.unknown;
  const src = (slug: string, picture: string) => path.join(library, 'out', `${bare(fileSlug.get(slug) ?? slug)}-${picture}.png`);

  const manifestFile = path.join(dest, 'manifest.tsv');
  const manifest: ManifestRow[] = [];
  const own = new Map<string, string[]>();
  let added = 0;
  let alreadyThere = 0;
  const hash = (b: Buffer) => createHash('sha256').update(b).digest('hex');
  for (const r of list.filter((x) => x.pictures !== 'reuse')) {
    const id = ids.get(r.slug)!;
    const pics = r.pictures === 'hold' ? ['hold'] : ['start', 'end'];
    const made: { full: Buffer; thumb: Buffer }[] = [];
    for (const p of pics) {
      if (!existsSync(src(r.slug, p))) throw new Error(`picture file missing: ${src(r.slug, p)}`);
      made.push(await processExerciseImage(await readFile(src(r.slug, p))));
    }
    const paths = redObjectPaths(id, versionOf(made.map((m) => hash(m.full))), pics.length);
    own.set(id, paths.filter((p) => !p.endsWith('-thumb.webp')));
    const files = made.flatMap((m, i) => [[paths[i * 2]!, m.full], [paths[i * 2 + 1]!, m.thumb]] as const);
    for (const [p, b] of files) {
      manifest.push({ externalId: id, objectPath: p, bytes: b.length, sha256: hash(b) });
      const file = path.join(dest, 'files', p);
      if (existsSync(file)) {
        if (hash(await readFile(file)) !== hash(b)) throw new Error(`Refusing to overwrite ${file}`);
        alreadyThere++;
      } else {
        added++;
        if (!opts.dryRun) {
          await mkdir(path.dirname(file), { recursive: true });
          await writeFile(file, b);
        }
      }
    }
  }
  const { wave, noSource } = composeWave({ list, ids, own, wave1: new Map(wave1.map((w) => [w.external_id, w.paths])), sources, sourceIds: new Map([...sources.values()].flatMap((s) => { const hit = [s, `caltracker:${bare(s)}`].filter((c) => names.has(c)); return hit.length === 1 ? [[s, hit[0]!] as const] : []; })) });
  if (manifest.length !== expectedFileCount(own)) throw new Error('manifest does not hold the expected number of files');
  if (!opts.dryRun) {
    await mkdir(dest, { recursive: true });
    await writeFile(manifestFile, formatManifest(manifest));
    await writeFile(path.join(dest, 'wave.json'), JSON.stringify(wave, null, 2) + '\n');
    await writeFile(path.join(dest, 'skipped.tsv'), ['slug\treason', ...unknown.map((u) => `${u}\tno source recorded in status.csv`), ...noSource.map((n) => `${n.slug}\t${n.why}`)].join('\n') + '\n');
    const nameOf = new Map(list.map((r) => [ids.get(r.slug)!, r]));
    await writeFile(
      opts.namesFile ?? path.join(dest, `wave-${opts.waveNumber ?? 2}-names.md`),
      renderNames({
        included: wave.map((w) => ({ name: names.get(w.external_id) ?? w.external_id, slug: w.external_id, pictures: nameOf.get(w.external_id)?.pictures === 'hold' ? 1 : w.paths.length })),
        waiting: noSource.map((n) => ({ name: n.slug, reason: n.why })),
        recheck: new Set<string>(),
      }).replace('# Wave 1:', `# Wave ${opts.waveNumber ?? 2}:`),
    );
    if (opts.migrationFile) await writeFile(opts.migrationFile, patchMigration(await readFile(opts.migrationFile, 'utf8'), wave));
  }
  return { wave, noSource, nameDiffs: nameDifferences(list, ids, names), files: manifest.length, bytes: manifest.reduce((n, m) => n + m.bytes, 0), added, alreadyThere };
}

/** The command line's settings for one wave: the output folder and what differs from the defaults. `ops` holds all the upload folders. Pure. */
export function waveSettings(wave: number, ops: string): { dest: string; options: Partial<BuildOptions> } {
  if (wave !== 2 && wave !== 3 && wave !== 4) throw new Error('--wave 2|3|4');
  const folder = (n: number) => path.join(ops, `upload-red-wave-${n}`);
  return {
    dest: folder(wave),
    options: {
      waveNumber: wave,
      listFile: `wave-${wave}-list.csv`,
      ...(wave === 3 && { priorDirs: [folder(2)], expectExercises: 197, extraListFile: path.join(ops, 'wave-3-extra.csv'), released: WAVE_3_RELEASED }),
      ...(wave === 4 && { priorDirs: [folder(2), folder(3)], expectExercises: 153, keptOut: WAVE_4_KEPT_OUT }),
    },
  };
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { library: { type: 'string' }, dest: { type: 'string' }, wave1: { type: 'string' }, wave: { type: 'string' }, 'dry-run': { type: 'boolean' }, migration: { type: 'string' } } });
  const home = os.homedir();
  const ops = path.join(home, 'sovafit-ops/exercise-drawings');
  const wave = Number(values.wave ?? '2');
  const settings = waveSettings(wave, ops);
  const library = values.library ?? path.join(ops, 'library-2026-12-24');
  const dest = values.dest ?? settings.dest;
  const wave1Dir = values.wave1 ?? path.join(ops, 'upload-red');
  if (path.resolve(dest).startsWith(path.resolve(library))) throw new Error('dest must not be inside the library (read-only)');
  if (path.resolve(dest).startsWith(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'))) throw new Error('dest must be outside the repo');
  const r = await buildWave2({
    ...settings.options,
    library, dest, wave1Dir, dryRun: values['dry-run'] === true,
    ...(values.migration !== undefined && { migrationFile: values.migration }),
  });
  console.log(`Wave ${wave}: ${r.wave.length} exercises, ${r.files} files (${(r.bytes / 1048576).toFixed(1)} MB); added ${r.added}, already there ${r.alreadyThere}; left out ${r.noSource.length}; name differences ${r.nameDiffs.length}`);
  for (const n of r.noSource) console.log(`  left out ${n.slug}: ${n.why}`);
  for (const d of r.nameDiffs) console.log(`  name differs ${d.slug}: list "${d.list}" / library "${d.library}"`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
